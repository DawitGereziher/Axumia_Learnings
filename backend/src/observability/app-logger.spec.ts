import { Logger } from '@nestjs/common';
import { AppLogger, loggerOptionsFromEnv, routeConsoleTo } from './app-logger';
import { runWithContext } from './request-context';

function jsonLogger(level: 'info' | 'debug' | 'warn' = 'info') {
  const lines: Record<string, unknown>[] = [];
  const logger = new AppLogger({
    format: 'json',
    level,
    base: { service: 'axumia-api', env: 'test' },
    write: (line) => lines.push(JSON.parse(line) as Record<string, unknown>),
  });
  return { logger, lines };
}

describe('AppLogger (JSON)', () => {
  it('writes one object per call with level, context and the request ID', () => {
    const { logger, lines } = jsonLogger();
    runWithContext({ requestId: 'req-12345678' }, () =>
      logger.log('Course published', 'CoursesService'),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'info',
      service: 'axumia-api',
      env: 'test',
      context: 'CoursesService',
      msg: 'Course published',
      requestId: 'req-12345678',
    });
    expect(typeof lines[0].time).toBe('string');
  });

  it('puts a Nest-style stack under err and extra values under data', () => {
    const { logger, lines } = jsonLogger();
    const stack = 'Error: boom\n    at handler (file.ts:1:1)';
    logger.error('Unhandled', stack, 'ExceptionFilter');
    logger.error('Prisma error P2034', { code: 'P2034' }, 'ExceptionFilter');
    expect(lines[0]).toMatchObject({ level: 'error', err: { stack } });
    expect(lines[1]).toMatchObject({ data: { code: 'P2034' } });
  });

  it('takes msg from an object message and keeps the rest as data', () => {
    const { logger, lines } = jsonLogger();
    logger.warn({ msg: 'client error', platform: 'ios' }, 'ClientError');
    expect(lines[0]).toMatchObject({
      msg: 'client error',
      context: 'ClientError',
      data: { platform: 'ios' },
    });
  });

  it('redacts secrets and emails in messages and data', () => {
    const { logger, lines } = jsonLogger();
    logger.warn(
      'Login failed for amina@example.com',
      { password: 'p' },
      'Auth',
    );
    expect(lines[0].msg).toBe('Login failed for a***@example.com');
    expect(lines[0].data).toEqual({ password: '[redacted]' });
  });

  it('skips levels below LOG_LEVEL', () => {
    const { logger, lines } = jsonLogger('warn');
    logger.log('quiet');
    logger.debug('quieter');
    logger.warn('loud');
    expect(lines.map((l) => l.msg)).toEqual(['loud']);
  });

  it('serves Nest Logger instances once installed', () => {
    const { logger, lines } = jsonLogger();
    Logger.overrideLogger(logger);
    new Logger('Payments').log('settled');
    Logger.overrideLogger(false);
    expect(lines[0]).toMatchObject({ context: 'Payments', msg: 'settled' });
  });

  it('writes structured events with their own fields', () => {
    const { logger, lines } = jsonLogger();
    logger.event('log', 'http', 'GET /api/courses 200', {
      requestId: 'req-abcdefgh',
      status: 200,
      durationMs: 12,
    });
    expect(lines[0]).toMatchObject({
      context: 'http',
      status: 200,
      durationMs: 12,
      requestId: 'req-abcdefgh',
    });
  });

  it('routes console calls through the logger', () => {
    const { logger, lines } = jsonLogger();
    const saved = { ...console };
    try {
      routeConsoleTo(logger);
      console.error('D-auth: %s', 'smtp down');
    } finally {
      Object.assign(console, saved);
    }
    expect(lines[0]).toMatchObject({
      level: 'error',
      context: 'console',
      msg: 'D-auth: smtp down',
    });
  });
});

describe('loggerOptionsFromEnv', () => {
  it('uses JSON in production and readable text elsewhere', () => {
    expect(loggerOptionsFromEnv({ NODE_ENV: 'production' }).format).toBe(
      'json',
    );
    expect(loggerOptionsFromEnv({ NODE_ENV: 'development' }).format).toBe(
      'pretty',
    );
    expect(
      loggerOptionsFromEnv({ NODE_ENV: 'production', LOG_FORMAT: 'pretty' })
        .format,
    ).toBe('pretty');
  });

  it('falls back to info for unknown levels', () => {
    expect(loggerOptionsFromEnv({ LOG_LEVEL: 'loud' }).level).toBe('info');
    expect(loggerOptionsFromEnv({ LOG_LEVEL: 'debug' }).level).toBe('debug');
  });
});
