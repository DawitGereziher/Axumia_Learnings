import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  DEFAULT_VAT_BP,
  invoiceLines,
  invoiceNumber,
  validTin,
} from './billing';

type Viewer = { id: string; role: string };

export interface ProfileInput {
  legal_name: string;
  tin?: string | null;
  vat_registered?: boolean;
  address?: string | null;
  billing_email?: string | null;
}

/**
 * Seat invoices for organisations. Axumia staff make and issue them; owners and admins of the
 * organisation see them and keep the billing details up to date. Payment is recorded by staff
 * (bank transfer), so nothing here moves money.
 */
@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** Price per seat per month in santim, or null when the owner has not set prices yet. */
  get seatPriceCents(): number | null {
    const raw = this.config.get<string>('ORG_SEAT_MONTHLY_PRICE_ETB');
    const v = raw ? Number(raw) : NaN;
    return Number.isFinite(v) && v > 0 ? Math.round(v * 100) : null;
  }
  get vatBp(): number {
    const v = Number(this.config.get<string>('BILLING_VAT_BP'));
    return Number.isInteger(v) && v >= 0 && v <= 5000 ? v : DEFAULT_VAT_BP;
  }
  get seller() {
    const tin = this.config.get<string>('BILLING_SELLER_TIN') || null;
    return {
      name:
        this.config.get<string>('BILLING_SELLER_NAME') || 'Axumia Learnings',
      tin: tin && validTin(tin) ? tin : null,
      vat_number: this.config.get<string>('BILLING_SELLER_VAT_NUMBER') || null,
      address: this.config.get<string>('BILLING_SELLER_ADDRESS') || null,
    };
  }

  private async mayView(orgId: string, viewer: Viewer) {
    if (viewer.role === 'admin') return;
    const m = await this.prisma.orgMember.findUnique({
      where: { org_id_user_id: { org_id: orgId, user_id: viewer.id } },
    });
    if (!m || !['owner', 'admin'].includes(m.role))
      throw new NotFoundException('Organisation not found');
  }

  async settings() {
    return {
      seat_price_cents: this.seatPriceCents,
      vat_rate_bp: this.vatBp,
      seller: this.seller,
    };
  }

  async profile(orgId: string, viewer: Viewer) {
    await this.mayView(orgId, viewer);
    return this.prisma.orgBillingProfile.findUnique({
      where: { org_id: orgId },
    });
  }

  async saveProfile(orgId: string, viewer: Viewer, dto: ProfileInput) {
    await this.mayView(orgId, viewer);
    if (dto.tin && !validTin(dto.tin))
      throw new BadRequestException('A TIN has 10 digits.');
    const data = {
      legal_name: dto.legal_name.trim(),
      tin: dto.tin || null,
      vat_registered: dto.vat_registered ?? false,
      address: dto.address?.trim() || null,
      billing_email: dto.billing_email?.trim().toLowerCase() || null,
    };
    return this.prisma.orgBillingProfile.upsert({
      where: { org_id: orgId },
      create: { org_id: orgId, ...data },
      update: data,
    });
  }

  async invoices(orgId: string, viewer: Viewer) {
    await this.mayView(orgId, viewer);
    return this.prisma.orgInvoice.findMany({
      where: {
        org_id: orgId,
        ...(viewer.role === 'admin' ? {} : { status: { not: 'draft' } }),
      },
      orderBy: { created_at: 'desc' },
    });
  }

  async invoice(orgId: string, id: string, viewer: Viewer) {
    await this.mayView(orgId, viewer);
    const inv = await this.prisma.orgInvoice.findFirst({
      where: { id, org_id: orgId },
    });
    if (!inv || (inv.status === 'draft' && viewer.role !== 'admin'))
      throw new NotFoundException('Invoice not found');
    const org = await this.prisma.organisation.findUnique({
      where: { id: orgId },
      select: { name: true },
    });
    return { ...inv, organisation: org?.name ?? null };
  }

  /** A draft for a period, at the organisation's seat count and today's price. Staff only. */
  async createDraft(
    orgId: string,
    adminId: string,
    dto: { period_start: string; period_end: string; seats?: number },
  ) {
    const price = this.seatPriceCents;
    if (price === null) {
      throw new BadRequestException(
        'Set ORG_SEAT_MONTHLY_PRICE_ETB before making invoices.',
      );
    }
    const org = await this.prisma.organisation.findUnique({
      where: { id: orgId },
    });
    if (!org) throw new NotFoundException('Organisation not found');
    const start = new Date(`${dto.period_start}T00:00:00Z`);
    const end = new Date(`${dto.period_end}T00:00:00Z`);
    if (!(end > start))
      throw new BadRequestException('The period must end after it starts.');
    const profile = await this.prisma.orgBillingProfile.findUnique({
      where: { org_id: orgId },
    });
    const lines = invoiceLines(
      dto.seats ?? org.seat_limit,
      price,
      start,
      end,
      this.vatBp,
    );
    return this.prisma.orgInvoice.create({
      data: {
        org_id: orgId,
        period_start: start,
        period_end: end,
        seats: lines.seats,
        unit_price_cents: lines.unit_price_cents,
        subtotal_cents: lines.subtotal_cents,
        vat_rate_bp: lines.vat_rate_bp,
        vat_cents: lines.vat_cents,
        total_cents: lines.total_cents,
        buyer: {
          name: profile?.legal_name ?? org.name,
          tin: profile?.tin ?? null,
          address: profile?.address ?? null,
          months: lines.months,
        },
        created_by: adminId,
      },
    });
  }

  /** Gives the draft a number and freezes the seller and buyer details. Needs the seller's TIN. */
  async issue(orgId: string, id: string, dueDays = 30, now = new Date()) {
    const seller = this.seller;
    if (!seller.tin)
      throw new BadRequestException(
        'Set BILLING_SELLER_TIN (10 digits) before issuing invoices.',
      );
    const profile = await this.prisma.orgBillingProfile.findUnique({
      where: { org_id: orgId },
    });
    if (!profile)
      throw new BadRequestException(
        'The organisation has no billing details yet.',
      );
    for (let attempt = 0; attempt < 3; attempt++) {
      const year = now.getUTCFullYear();
      const count = await this.prisma.orgInvoice.count({
        where: { number: { startsWith: `AXM-${year}-` } },
      });
      try {
        const done = await this.prisma.orgInvoice.updateMany({
          where: { id, org_id: orgId, status: 'draft' },
          data: {
            status: 'issued',
            number: invoiceNumber(year, count + 1),
            issued_at: now,
            due_on: new Date(now.getTime() + dueDays * 86_400_000),
            seller,
            buyer: {
              name: profile.legal_name,
              tin: profile.tin,
              address: profile.address,
              vat_registered: profile.vat_registered,
            },
          },
        });
        if (done.count !== 1)
          throw new BadRequestException('Only a draft can be issued.');
        return this.prisma.orgInvoice.findUniqueOrThrow({ where: { id } });
      } catch (e) {
        if (
          e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === 'P2002'
        )
          continue;
        throw e;
      }
    }
    throw new BadRequestException('Could not number the invoice. Try again.');
  }

  async markPaid(orgId: string, id: string, ref: string, now = new Date()) {
    const done = await this.prisma.orgInvoice.updateMany({
      where: { id, org_id: orgId, status: 'issued' },
      data: { status: 'paid', paid_at: now, payment_ref: ref },
    });
    if (done.count !== 1)
      throw new BadRequestException(
        'Only an issued invoice can be marked paid.',
      );
    return this.prisma.orgInvoice.findUniqueOrThrow({ where: { id } });
  }

  /** Drafts are deleted; issued invoices are voided and kept, as tax rules expect. */
  async voidInvoice(orgId: string, id: string, reason: string) {
    const inv = await this.prisma.orgInvoice.findFirst({
      where: { id, org_id: orgId },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    if (inv.status === 'draft') {
      await this.prisma.orgInvoice.delete({ where: { id } });
      return { deleted: true };
    }
    if (inv.status === 'paid')
      throw new ForbiddenException(
        'A paid invoice cannot be voided. Issue a credit instead.',
      );
    if (inv.status === 'void') return inv;
    return this.prisma.orgInvoice.update({
      where: { id },
      data: { status: 'void', void_reason: reason },
    });
  }
}
