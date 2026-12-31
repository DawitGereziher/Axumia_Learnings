import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { HelpSessionStatus } from '../common/enums';

export const EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;
export const EVIDENCE_MAX_FILES = 10;

/** What a file really is, from its first bytes, so a renamed file can't pass (part 25). */
export function sniffEvidence(
  buf: Buffer,
): 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf' | null {
  if (
    buf.length >= 8 &&
    buf
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return 'image/jpeg';
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp';
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-')
    return 'application/pdf';
  return null;
}

const EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
} as const;

/**
 * Both sides of a disputed help session: the helper's account of it, and files either side
 * adds. Only the student, the helper and admins see them.
 */
@Injectable()
export class HelpDisputesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  private async sessionFor(
    sessionId: string,
    user: { id: string; role: string },
  ) {
    const session = await this.prisma.helpSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        status: true,
        student_id: true,
        resolved_at: true,
        helper: { select: { user_id: true } },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    const side =
      session.student_id === user.id
        ? 'student'
        : session.helper?.user_id === user.id
          ? 'helper'
          : user.role === 'admin'
            ? 'admin'
            : null;
    if (!side) throw new NotFoundException('Session not found');
    return { session, side };
  }

  private assertOpenDispute(session: {
    status: string;
    resolved_at: Date | null;
  }) {
    if (session.status !== HelpSessionStatus.DISPUTED || session.resolved_at) {
      throw new BadRequestException(
        'Evidence can be added only while the dispute is open',
      );
    }
  }

  async respond(
    sessionId: string,
    user: { id: string; role: string },
    text: string,
  ) {
    const { session, side } = await this.sessionFor(sessionId, user);
    if (side !== 'helper')
      throw new ForbiddenException('Only the helper gives this answer');
    this.assertOpenDispute(session);
    const body = text.trim();
    if (!body) throw new BadRequestException("The answer can't be empty");
    await this.prisma.helpSession.update({
      where: { id: sessionId },
      data: { helper_response: body.slice(0, 2000) },
    });
    return { saved: true };
  }

  async addEvidence(
    sessionId: string,
    user: { id: string; role: string },
    file: { buffer: Buffer; originalname: string; size: number } | undefined,
    note?: string,
  ) {
    const { session, side } = await this.sessionFor(sessionId, user);
    if (side === 'admin')
      throw new ForbiddenException(
        'Admins read evidence; the two sides add it',
      );
    this.assertOpenDispute(session);
    if (!file) throw new BadRequestException('Choose a file');
    if (file.size > EVIDENCE_MAX_BYTES)
      throw new BadRequestException('Files can be up to 10 MB');
    const type = sniffEvidence(file.buffer);
    if (!type)
      throw new BadRequestException(
        'Add a PNG, JPEG or WebP picture, or a PDF',
      );
    const count = await this.prisma.helpDisputeEvidence.count({
      where: { session_id: sessionId },
    });
    if (count >= EVIDENCE_MAX_FILES)
      throw new BadRequestException(
        `A dispute can have up to ${EVIDENCE_MAX_FILES} files`,
      );
    if (!this.storage.privateStorageReady()) {
      throw new ServiceUnavailableException(
        "Evidence can't be stored right now. Try again later.",
      );
    }
    const key = `help-disputes/${sessionId}/${randomUUID()}.${EXT[type]}`;
    await this.storage.uploadBuffer(file.buffer, 'private', key, type);
    const filename =
      file.originalname.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 200) ||
      `evidence.${EXT[type]}`;
    return this.prisma.helpDisputeEvidence.create({
      data: {
        session_id: sessionId,
        uploaded_by: user.id,
        storage_key: key,
        filename,
        content_type: type,
        size_bytes: file.size,
        note: note?.trim().slice(0, 500) || null,
      },
      select: {
        id: true,
        filename: true,
        content_type: true,
        size_bytes: true,
        note: true,
        created_at: true,
      },
    });
  }

  /** The dispute as both sides and admins see it, with short-lived links to each file. */
  async view(sessionId: string, user: { id: string; role: string }) {
    const { side } = await this.sessionFor(sessionId, user);
    const s = await this.prisma.helpSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: {
        status: true,
        student_id: true,
        dispute_reason: true,
        disputed_at: true,
        helper_response: true,
        resolution_note: true,
        resolved_at: true,
        evidence: { orderBy: { created_at: 'asc' } },
      },
    });
    const evidence = await Promise.all(
      s.evidence.map(async (e) => ({
        id: e.id,
        filename: e.filename,
        content_type: e.content_type,
        size_bytes: e.size_bytes,
        note: e.note,
        created_at: e.created_at,
        from: e.uploaded_by === s.student_id ? 'student' : 'helper',
        url: await this.storage
          .getSignedUrl(e.storage_key, 600)
          .catch(() => null),
      })),
    );
    return {
      viewer: side,
      status: s.status,
      dispute_reason: s.dispute_reason,
      disputed_at: s.disputed_at,
      helper_response: s.helper_response,
      resolution_note: s.resolution_note,
      resolved_at: s.resolved_at,
      evidence,
    };
  }
}
