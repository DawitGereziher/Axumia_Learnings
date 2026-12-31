import {
  currentRequestId,
  resolveRequestId,
  runWithContext,
} from './request-context';

describe('request IDs', () => {
  it('keeps a safe ID sent by the caller', () => {
    expect(resolveRequestId('lb-7f3a9c21-01')).toBe('lb-7f3a9c21-01');
    expect(resolveRequestId(['abcdefgh1234', 'second'])).toBe('abcdefgh1234');
  });

  it('replaces IDs that could forge log lines or are too short or long', () => {
    for (const bad of [
      'bad id with spaces',
      'line\nbreak-1234',
      '"quoted"12345',
      'short',
      'x'.repeat(129),
      undefined,
      42,
    ]) {
      const id = resolveRequestId(bad);
      expect(id).not.toBe(bad);
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
  });

  it('keeps the ID across awaits inside one request and nowhere else', async () => {
    expect(currentRequestId()).toBeUndefined();
    await runWithContext({ requestId: 'req-abcdefgh' }, async () => {
      await new Promise((r) => setTimeout(r, 1));
      expect(currentRequestId()).toBe('req-abcdefgh');
    });
    expect(currentRequestId()).toBeUndefined();
  });
});
