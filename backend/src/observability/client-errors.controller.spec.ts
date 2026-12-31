import { ValidationPipe } from '@nestjs/common';
import {
  ClientErrorsController,
  stripQueries,
} from './client-errors.controller';
import { ClientErrorDto } from './client-errors.dto';
import * as reporter from './error-reporter';
import { appMetrics } from './metrics';

describe('ClientErrorsController', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  const validate = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: ClientErrorDto });

  afterEach(() => jest.restoreAllMocks());

  it('reports a client error without personal data or query strings', async () => {
    const spy = jest
      .spyOn(reporter, 'reportClientError')
      .mockImplementation(() => undefined);
    const before =
      (await appMetrics.clientErrors.get()).values.find(
        (v) => v.labels.platform === 'web',
      )?.value ?? 0;
    const dto = await validate({
      platform: 'web',
      kind: 'TypeError',
      message: 'Cannot read title of undefined for abebe@example.com',
      stack:
        'at render (https://learn.axumia.com/_next/static/chunk.js?token=abc123:1:20)',
      where: '/courses/[slug]',
      release: '1.4.0+12',
      environment: 'production',
    });
    new ClientErrorsController().report(dto as ClientErrorDto);

    const sent = spy.mock.calls[0][0];
    expect(sent.message).toBe(
      'Cannot read title of undefined for a***@example.com',
    );
    expect(sent.stack).toBe(
      'at render (https://learn.axumia.com/_next/static/chunk.js:1:20)',
    );
    expect(sent.platform).toBe('web');
    const after =
      (await appMetrics.clientErrors.get()).values.find(
        (v) => v.labels.platform === 'web',
      )?.value ?? 0;
    expect(after).toBe(before + 1);
  });

  it('refuses unknown platforms, extra fields and full addresses as the place', async () => {
    await expect(
      validate({ platform: 'desktop', kind: 'E', message: 'x' }),
    ).rejects.toBeDefined();
    await expect(
      validate({ platform: 'ios', kind: 'E', message: 'x', email: 'a@b.c' }),
    ).rejects.toBeDefined();
    await expect(
      validate({
        platform: 'ios',
        kind: 'E',
        message: 'x',
        where: 'https://learn.axumia.com/x?y=1',
      }),
    ).rejects.toBeDefined();
    await expect(
      validate({ platform: 'android', kind: 'E', message: 'x'.repeat(1001) }),
    ).rejects.toBeDefined();
  });

  it('strips queries and fragments from every address in a text', () => {
    expect(stripQueries('a https://x.y/p?q=1#f b http://z/w?k')).toBe(
      'a https://x.y/p b http://z/w',
    );
  });
});
