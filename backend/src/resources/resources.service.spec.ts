import { NotFoundException } from '@nestjs/common';
import { ResourcesService } from './resources.service';

function build(fileUrl: string | null, isActive = true) {
  const prisma = {
    resource: {
      findUnique: jest.fn().mockResolvedValue(
        fileUrl === null
          ? null
          : {
              id: 'r1',
              title: 'Notes',
              file_type: 'pdf',
              file_url: fileUrl,
              is_active: isActive,
            },
      ),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const storage = {
    getSignedUrl: jest.fn((key: string) =>
      Promise.resolve(`https://signed.example/${key}?sig=1`),
    ),
  };
  return {
    svc: new ResourcesService(prisma as never, storage as never),
    prisma,
    storage,
  };
}

describe('resource downloads', () => {
  it('presigns an R2 key and counts the download', async () => {
    const { svc, prisma, storage } = build('resource/u1/notes.pdf');
    await expect(svc.download('r1')).resolves.toMatchObject({
      url: 'https://signed.example/resource/u1/notes.pdf?sig=1',
    });
    expect(storage.getSignedUrl).toHaveBeenCalledWith('resource/u1/notes.pdf');
    expect(prisma.resource.update).toHaveBeenCalled();
  });

  it('returns a web link as it is', async () => {
    const { svc, storage } = build('https://example.org/file.pdf');
    await expect(svc.download('r1')).resolves.toMatchObject({
      url: 'https://example.org/file.pdf',
    });
    expect(storage.getSignedUrl).not.toHaveBeenCalled();
  });

  it('404s for placeholder links, removed or missing resources, without counting', async () => {
    for (const [url, active] of [
      ['#', true],
      ['', true],
      ['resource/x.pdf', false],
      [null, true],
    ] as const) {
      const { svc, prisma } = build(url, active);
      await expect(svc.download('r1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.resource.update).not.toHaveBeenCalled();
    }
  });

  it('has no boot-time seed', () => {
    expect(
      (ResourcesService.prototype as unknown as Record<string, unknown>).seed,
    ).toBeUndefined();
  });
});
