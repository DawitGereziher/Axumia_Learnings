import { BadRequestException } from '@nestjs/common';
import { checkUpload, isOwnUploadKey } from './upload-policy';

describe('upload policy', () => {
  it('allows images in public folders', () => {
    expect(() => checkUpload('public', 'thumbnail', 'image/png')).not.toThrow();
  });

  it('refuses HTML and SVG in the public bucket', () => {
    expect(() => checkUpload('public', 'profile', 'text/html')).toThrow(
      BadRequestException,
    );
    expect(() => checkUpload('public', 'profile', 'image/svg+xml')).toThrow(
      BadRequestException,
    );
  });

  it('refuses private folders in the public bucket', () => {
    expect(() => checkUpload('public', 'kyc', 'image/png')).toThrow(
      BadRequestException,
    );
  });

  it('allows videos only in the video folder', () => {
    expect(() => checkUpload('private', 'video', 'video/mp4')).not.toThrow();
    expect(() => checkUpload('private', 'material', 'video/mp4')).toThrow(
      BadRequestException,
    );
    expect(() => checkUpload('private', 'video', 'application/pdf')).toThrow(
      BadRequestException,
    );
  });

  it("accepts only the caller's own keys", () => {
    const me = '11111111-1111-1111-1111-111111111111';
    expect(isOwnUploadKey(`material/${me}/1-a.pdf`, me, ['material'])).toBe(
      true,
    );
    expect(isOwnUploadKey(`kyc/${me}/1-id.png`, me, ['material'])).toBe(false);
    expect(
      isOwnUploadKey('material/someone-else/1-a.pdf', me, ['material']),
    ).toBe(false);
    expect(isOwnUploadKey(`material/${me}/../x`, me, ['material'])).toBe(false);
    expect(isOwnUploadKey('https://example.org/a.pdf', me, ['material'])).toBe(
      true,
    );
  });
});
