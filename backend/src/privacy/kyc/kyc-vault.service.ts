import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import {
  FieldCipher,
  resolveEncryptionKey,
} from '../../common/crypto/field-cipher';

/** Everything an instructor gives for the identity check. Stored only encrypted. */
export interface KycApplication {
  legal_name?: string | null;
  phone?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  country?: string | null;
  region?: string | null;
  residential_address?: string | null;
  id_type?: string | null;
  id_number?: string | null;
  id_expiry?: string | null;
  fayda_fan_number?: string | null;
  tin_number?: string | null;
  id_front_doc?: string | null;
  id_back_doc?: string | null;
  selfie_doc?: string | null;
  certificate_doc?: string | null;
  /** Other document keys sent through the older profile endpoints */
  other_docs?: string[];
  education_level?: string | null;
  institution?: string | null;
  notes?: string | null;
}

export interface KycSummary {
  fayda_masked: string | null;
  tin_masked: string | null;
  doc_count: number;
  submitted_at: Date;
  /** Other instructor profiles that gave the same Fayda number or TIN */
  shared_with_profiles: string[];
}

const APPLICATION_FIELDS: (keyof KycApplication)[] = [
  'legal_name',
  'phone',
  'date_of_birth',
  'gender',
  'country',
  'region',
  'residential_address',
  'id_type',
  'id_number',
  'id_expiry',
  'fayda_fan_number',
  'tin_number',
  'id_front_doc',
  'id_back_doc',
  'selfie_doc',
  'certificate_doc',
  'other_docs',
  'education_level',
  'institution',
  'notes',
];

/** Keep only known fields and drop empty strings, so nothing unexpected is stored. */
export function normaliseApplication(input: KycApplication): KycApplication {
  const out: KycApplication = {};
  for (const key of APPLICATION_FIELDS) {
    const value = input[key];
    if (key === 'other_docs') {
      const docs = Array.isArray(value)
        ? (value as unknown[]).filter(
            (d): d is string => typeof d === 'string' && d.trim() !== '',
          )
        : [];
      if (docs.length) out.other_docs = Array.from(new Set(docs));
      continue;
    }
    if (typeof value === 'string' && value.trim() !== '') {
      (out as Record<string, unknown>)[key] = value.trim();
    }
  }
  return out;
}

/** Storage keys of every document in the application, without duplicates. */
export function documentKeys(app: KycApplication): string[] {
  return Array.from(
    new Set(
      [
        app.id_front_doc,
        app.id_back_doc,
        app.selfie_doc,
        app.certificate_doc,
        ...(app.other_docs ?? []),
      ].filter((k): k is string => typeof k === 'string' && k !== ''),
    ),
  );
}

/** "••••1234": enough to recognise a number, not enough to use it. */
export function maskIdentifier(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const compact = value.replace(/[\s-]/g, '');
  if (compact.length <= 4) return '••••';
  return `••••${compact.slice(-4)}`;
}

/** Identifiers are compared without spaces, dashes or case. */
export function canonicalIdentifier(value: string): string {
  return value.replace(/[\s-]/g, '').toUpperCase();
}

/**
 * Keeps instructor identity check applications encrypted (D-02). Callers never see the
 * ciphertext: they save an application object and read one back.
 */
@Injectable()
export class KycVaultService {
  private readonly cipher: FieldCipher;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.cipher = new FieldCipher(
      resolveEncryptionKey({
        NODE_ENV: config.get<string>('NODE_ENV'),
        ENCRYPTION_KEY: config.get<string>('ENCRYPTION_KEY'),
      }),
      'kyc',
    );
  }

  /** Encrypted columns for an application, for use inside a caller's transaction. */
  sealed(application: KycApplication) {
    const app = normaliseApplication(application);
    const fp = (v?: string | null) =>
      v ? this.cipher.fingerprint(canonicalIdentifier(v)) : null;
    return {
      data_encrypted: this.cipher.encrypt(JSON.stringify(app)),
      fayda_masked: maskIdentifier(app.fayda_fan_number),
      fayda_fingerprint: fp(app.fayda_fan_number),
      tin_masked: maskIdentifier(app.tin_number),
      tin_fingerprint: fp(app.tin_number),
      doc_count: documentKeys(app).length,
    };
  }

  open(dataEncrypted: string): KycApplication {
    return JSON.parse(this.cipher.decrypt(dataEncrypted)) as KycApplication;
  }

  async save(
    profileId: string,
    application: KycApplication,
    submittedAt = new Date(),
  ) {
    const sealed = this.sealed(application);
    await this.prisma.instructorKyc.upsert({
      where: { profile_id: profileId },
      create: {
        profile_id: profileId,
        ...sealed,
        submitted_at: submittedAt,
      },
      update: { ...sealed, submitted_at: submittedAt, purge_after: null },
    });
    return sealed;
  }

  async read(profileId: string): Promise<KycApplication | null> {
    const row = await this.prisma.instructorKyc.findUnique({
      where: { profile_id: profileId },
      select: { data_encrypted: true },
    });
    return row ? this.open(row.data_encrypted) : null;
  }

  /** Adds document keys from the older profile endpoints to the application. */
  async addDocuments(profileId: string, keys: string[]) {
    const clean = keys.filter((k) => typeof k === 'string' && k.trim() !== '');
    if (!clean.length) return;
    const current = (await this.read(profileId)) ?? {};
    const known = new Set(documentKeys(current));
    const other = [
      ...(current.other_docs ?? []),
      ...clean.filter((k) => !known.has(k)),
    ];
    await this.save(profileId, { ...current, other_docs: other });
  }

  /** Masked numbers and reuse warnings for a set of profiles, for the admin queue. */
  async summaries(profileIds: string[]): Promise<Map<string, KycSummary>> {
    const rows = await this.prisma.instructorKyc.findMany({
      where: { profile_id: { in: profileIds } },
      select: {
        profile_id: true,
        fayda_masked: true,
        fayda_fingerprint: true,
        tin_masked: true,
        tin_fingerprint: true,
        doc_count: true,
        submitted_at: true,
      },
    });
    const prints = rows.flatMap((r) =>
      [r.fayda_fingerprint, r.tin_fingerprint].filter((p): p is string => !!p),
    );
    const sharing = prints.length
      ? await this.prisma.instructorKyc.findMany({
          where: {
            OR: [
              { fayda_fingerprint: { in: prints } },
              { tin_fingerprint: { in: prints } },
            ],
          },
          select: {
            profile_id: true,
            fayda_fingerprint: true,
            tin_fingerprint: true,
          },
        })
      : [];
    const out = new Map<string, KycSummary>();
    for (const r of rows) {
      const shared = sharing
        .filter(
          (s) =>
            s.profile_id !== r.profile_id &&
            ((r.fayda_fingerprint &&
              s.fayda_fingerprint === r.fayda_fingerprint) ||
              (r.tin_fingerprint && s.tin_fingerprint === r.tin_fingerprint)),
        )
        .map((s) => s.profile_id);
      out.set(r.profile_id, {
        fayda_masked: r.fayda_masked,
        tin_masked: r.tin_masked,
        doc_count: r.doc_count,
        submitted_at: r.submitted_at,
        shared_with_profiles: Array.from(new Set(shared)),
      });
    }
    return out;
  }
}
