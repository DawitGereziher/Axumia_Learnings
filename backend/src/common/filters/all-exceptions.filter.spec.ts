import { ForbiddenException, HttpStatus } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

function run(exception: unknown) {
  const json = jest.fn<void, [Record<string, unknown>]>();
  const response = { status: jest.fn((_code: number) => ({ json })) };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ url: '/api/x', method: 'GET' }),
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
