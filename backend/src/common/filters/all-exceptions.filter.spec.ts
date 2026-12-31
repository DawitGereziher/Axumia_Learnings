import { ForbiddenException, HttpStatus, Logger } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { reportError } from '../../observability/error-reporter';

jest.mock('../../observability/error-reporter', () => ({
  reportError: jest.fn(),
}));

function run(exception: unknown, request: Record<string, unknown> = {}) {
  const json = jest.fn<void, [Record<string, unknown>]>();
  const response = { status: jest.fn((_code: number) => ({ json })) };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ url: '/api/x', method: 'GET', ...request }),
      getResponse: () => response,
    }),
  };
  new AllExceptionsFilter().catch(exception, host as never);
  return {
    status: response.status.mock.calls[0][0] as number,
    body: json.mock.calls[0][0] as Record<string, unknown>,
  };
}

describe('AllExceptionsFilter', () => {
  beforeEach(() => jest.mocked(reportError).mockClear());

  it('returns the request ID so a user can quote it to support', () => {
    const { body } = run(new ForbiddenException('no'), { id: 'req-12345678' });
    expect(body.requestId).toBe('req-12345678');
  });

  it('reports unexpected errors and not expected answers', () => {
    Logger.overrideLogger(false);
    run(new Error('db down'), {
      route: { path: '/api/x' },
      user: { id: 'u1' },
    });
    run(new ForbiddenException('no'));
    Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose']);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), {
      source: 'http',
      method: 'GET',
      route: '/api/x',
      userId: 'u1',
    });
  });

  it('keeps a machine-readable code from the thrower', () => {
    const { status, body } = run(
      new ForbiddenException({
        code: 'MFA_REQUIRED',
        message: 'Turn on 2-step verification',
      }),
    );
    expect(status).toBe(HttpStatus.FORBIDDEN);
    expect(body).toMatchObject({
      code: 'MFA_REQUIRED',
      message: 'Turn on 2-step verification',
    });
  });

  it('drops codes that are not plain constants', () => {
    const { body } = run(
      new ForbiddenException({ code: '<script>', message: 'x' }),
    );
    expect(body).not.toHaveProperty('code');
  });
});
