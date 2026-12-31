import { ConsoleLogger, LoggerService, LogLevel } from '@nestjs/common';
import { format } from 'util';
import { currentRequestId } from './request-context';
import { redact, redactValue } from './redact';

export type LogFormat = 'json' | 'pretty';

/** LOG_LEVEL values, lowest to highest. `info` is Nest's `log`. */
export const LOG_LEVELS = [
  'verbose',
  'debug',
  'info',
  'warn',
  'error',
] as const;
export type LogLevelSetting = (typeof LOG_LEVELS)[number];

const NEST_LEVELS: Record<LogLevelSetting, LogLevel[]> = {
  verbose: ['verbose', 'debug', 'log', 'warn', 'error', 'fatal'],
  debug: ['debug', 'log', 'warn', 'error', 'fatal'],
  info: ['log', 'warn', 'error', 'fatal'],
  warn: ['warn', 'error', 'fatal'],
  error: ['error', 'fatal'],
};

/** Names used in the JSON `level` field (the common syslog-style names log tools expect). */
const LEVEL_NAME: Record<LogLevel, string> = {
  verbose: 'trace',
  debug: 'debug',
  log: 'info',
  warn: 'warn',
  error: 'error',
  fatal: 'fatal',
};

export interface AppLoggerOptions {
  format: LogFormat;
  level: LogLevelSetting;
  /** Added to every JSON line, e.g. service and environment. */
  base?: Record<string, string>;
  /** Where JSON lines go; defaults to stdout (stderr for warn and above). */
  write?: (line: string, level: LogLevel) => void;
}

/** Reads LOG_FORMAT and LOG_LEVEL; JSON in production, readable text elsewhere. */
export function loggerOptionsFromEnv(
  env: Record<string, string | undefined> = process.env,
): AppLoggerOptions {
  const isProd = env.NODE_ENV === 'production';
  const formatSetting =
    env.LOG_FORMAT === 'pretty' || env.LOG_FORMAT === 'json'
      ? env.LOG_FORMAT
      : isProd
        ? 'json'
        : 'pretty';
  const level = (LOG_LEVELS as readonly string[]).includes(env.LOG_LEVEL ?? '')
    ? (env.LOG_LEVEL as LogLevelSetting)
    : 'info';
  return {
    format: formatSetting,
    level,
    base: {
      service: env.SERVICE_NAME || 'axumia-api',
      env: env.NODE_ENV || 'development',
      ...(env.APP_VERSION ? { version: env.APP_VERSION } : {}),
    },
  };
}

const STACK_LINE = /\n\s+at\s/;

/**
 * The API's logger. Every Nest `Logger` in the code writes through it.
 *
 * In JSON mode each call becomes one line: `time`, `level`, `context`, `msg`, the `requestId`
 * of the request being served (when there is one), and `err` or `data` for extra values. Text is
 * passed through {@link redact} first, so tokens, passwords and email addresses don't reach the
 * log store even when a message includes them by mistake.
 */
export class AppLogger implements LoggerService {
  private readonly enabled: Set<LogLevel>;
  private readonly pretty?: ConsoleLogger;
  private readonly write: (line: string, level: LogLevel) => void;

  constructor(private readonly options: AppLoggerOptions) {
    this.enabled = new Set(NEST_LEVELS[options.level]);
    if (options.format === 'pretty') {
      this.pretty = new ConsoleLogger({
        logLevels: NEST_LEVELS[options.level],
      });
    }
    this.write =
      options.write ??
      ((line, level) => {
        const stream =
          level === 'error' || level === 'fatal' || level === 'warn'
            ? process.stderr
            : process.stdout;
        stream.write(line + '\n');
      });
  }

  log(message: unknown, ...params: unknown[]) {
    this.emit('log', message, params);
  }
  error(message: unknown, ...params: unknown[]) {
    this.emit('error', message, params);
  }
  warn(message: unknown, ...params: unknown[]) {
    this.emit('warn', message, params);
  }
  debug(message: unknown, ...params: unknown[]) {
    this.emit('debug', message, params);
  }
  verbose(message: unknown, ...params: unknown[]) {
    this.emit('verbose', message, params);
  }
  fatal(message: unknown, ...params: unknown[]) {
    this.emit('fatal', message, params);
  }

  /** One structured line with fields of its own, e.g. the access log. */
  event(
    level: LogLevel,
    context: string,
    msg: string,
    fields: Record<string, unknown>,
  ) {
    if (!this.enabled.has(level)) return;
    if (this.pretty) {
      const extra = Object.entries(fields)
        .map(
          ([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`,
        )
        .join(' ');
      this.pretty[level === 'log' ? 'log' : level](
        `${msg} ${extra}`.trim(),
        context,
      );
      return;
    }
    this.write(
      JSON.stringify({
        time: new Date().toISOString(),
        level: LEVEL_NAME[level],
        ...this.options.base,
        context,
        msg: redact(msg),
        ...(redactValue(fields) as Record<string, unknown>),
        ...this.requestField(fields),
      }),
      level,
    );
  }

  setLogLevels(levels: LogLevel[]) {
    this.enabled.clear();
    for (const l of levels) this.enabled.add(l);
    this.pretty?.setLogLevels(levels);
  }

  private requestField(fields?: Record<string, unknown>) {
    if (fields && 'requestId' in fields) return {};
    const requestId = currentRequestId();
    return requestId ? { requestId } : {};
  }

  private emit(level: LogLevel, message: unknown, params: unknown[]) {
    if (!this.enabled.has(level)) return;
    const rest = [...params];
    // Nest puts the context (the logger's name) last when it is a string.
    const context =
      rest.length > 0 && typeof rest[rest.length - 1] === 'string'
        ? (rest.pop() as string)
        : undefined;

    if (this.pretty) {
      const requestId = currentRequestId();
      const text =
        typeof message === 'string' ? message : format('%o', message);
      const line = requestId ? `${text} [req ${requestId}]` : text;
      const method = level === 'log' ? 'log' : level;
      this.pretty[method](line, ...rest, ...(context ? [context] : []));
      return;
    }

    let msg: string;
    let data: unknown;
    let err: unknown;
    if (message instanceof Error) {
      msg = message.message;
      err = message;
    } else if (typeof message === 'string') {
      msg = message;
    } else if (
      message &&
      typeof message === 'object' &&
      typeof (message as { msg?: unknown }).msg === 'string'
    ) {
      // log.warn({ msg: 'client error', platform }) → msg plus the other fields as data
      const { msg: text, ...rest } = message as { msg: string };
      msg = text;
      data = rest;
    } else {
      msg = '';
      data = message;
    }
    // error(message, stack) — Nest passes the stack as a string
    if (
      (level === 'error' || level === 'fatal') &&
      typeof rest[0] === 'string' &&
      STACK_LINE.test(rest[0])
    ) {
      err = { stack: rest.shift() };
    }
    const extra =
      rest.length === 0 ? undefined : rest.length === 1 ? rest[0] : rest;
    if (extra instanceof Error && !err) err = extra;
    else if (extra !== undefined)
      data = data === undefined ? extra : [data, extra];

    this.write(
      JSON.stringify({
        time: new Date().toISOString(),
        level: LEVEL_NAME[level],
        ...this.options.base,
        ...(context ? { context } : {}),
        msg: redact(msg),
        ...this.requestField(),
        ...(err !== undefined ? { err: redactValue(err) } : {}),
        ...(data !== undefined ? { data: redactValue(data) } : {}),
      }),
      level,
    );
  }
}

/**
 * Sends `console.*` calls (from D-auth and older code) through the logger, so in production
 * every line on stdout is JSON that the log store can parse.
 */
export function routeConsoleTo(logger: AppLogger) {
  const send =
    (level: 'log' | 'warn' | 'error' | 'debug') =>
    (...args: unknown[]) =>
      logger[level](format(...(args as [unknown, ...unknown[]])), 'console');
  console.log = send('log');
  console.info = send('log');
  console.warn = send('warn');
  console.error = send('error');
  console.debug = send('debug');
}
