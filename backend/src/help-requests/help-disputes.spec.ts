import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { HelpDisputesService, sniffEvidence } from './help-disputes.service';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const PDF = Buffer.from('%PDF-1.7\n...');

function setup(status = 'disputed', resolved: Date | null = null) {
  const prisma = {
    helpSession: {
      findUnique: jest.fn().mockResolvedValue({
        id: 's1',
        status,
        student_id: 'stu',
        resolved_at: resolved,
        helper: { user_id: 'helper' },
      }),
      update: jest.fn().mockResolvedValue({}),
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        status,
        student_id: 'stu',
        dispute_reason: 'No show',
        helper_response: null,
        evidence: [
          {
            id: 'e1',
            uploaded_by: 'helper',
            storage_key: 'k',
            filename: 'chat.png',
            content_type: 'image/png',
            size_bytes: 10,
            note: null,
            created_at: new Date(),
          },
        ],
      }),
    },
    helpDisputeEvidence: {
      count: jest.fn().mockResolvedValue(0),
      create: jest
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ id: 'e2', ...data }),
        ),
    },
  };
  const storage = {
    privateStorageReady: jest.fn().mockReturnValue(true),
    uploadBuffer: jest.fn().mockResolvedValue(undefined),
    getSignedUrl: jest.fn().mockResolvedValue('https://signed/k'),
  };
  return {
    svc: new HelpDisputesService(prisma as never, storage as never),
    prisma,
    storage,
  };
}

const student = { id: 'stu', role: 'student' };
const helper = { id: 'helper', role: 'instructor' };

describe('help session disputes (part 25)', () => {
  it('knows a file by its first bytes, not its name', () => {
    expect(sniffEvidence(PNG)).toBe('image/png');
    expect(sniffEvidence(PDF)).toBe('application/pdf');
    expect(sniffEvidence(Buffer.from('<html>'))).toBeNull();
  });

  it('stores evidence privately, named by the server', async () => {
    const { svc, storage, prisma } = setup();
    await svc.addEvidence(
      's1',
      student,
      { buffer: PNG, originalname: '../../chat<1>.png', size: PNG.length },
      'Our chat',
    );
    const key = storage.uploadBuffer.mock.calls[0][2] as string;
    expect(storage.uploadBuffer.mock.calls[0][1]).toBe('private');
    expect(key).toMatch(/^help-disputes\/s1\/[0-9a-f-]{36}\.png$/);
    expect(
      prisma.helpDisputeEvidence.create.mock.calls[0][0].data.filename,
    ).not.toContain('/');
  });

  it('refuses a file that is not a picture or PDF, and anything once decided', async () => {
    await expect(
      setup().svc.addEvidence('s1', student, {
        buffer: Buffer.from('MZ'),
        originalname: 'a.png',
        size: 2,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      setup('disputed', new Date()).svc.addEvidence('s1', student, {
        buffer: PNG,
        originalname: 'a.png',
        size: 10,
      }),
    ).rejects.toThrow('while the dispute is open');
  });

  it('lets only the helper answer, and nobody outside the session look', async () => {
    await expect(
      setup().svc.respond('s1', student, 'x'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      setup().svc.respond('s1', helper, 'We met for an hour'),
    ).resolves.toEqual({ saved: true });
    await expect(
      setup().svc.view('s1', { id: 'other', role: 'student' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const v = await setup().svc.view('s1', { id: 'a', role: 'admin' });
    expect(v.evidence[0]).toMatchObject({
      from: 'helper',
      url: 'https://signed/k',
    });
  });
});
