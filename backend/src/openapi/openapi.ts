import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

/**
 * The partner API contract (phase 5, I-05): OpenAPI 3.1 with a semantic version. The committed
 * copy in docs/api/openapi.json is checked in CI, so every contract change is reviewed.
 *
 * Raise CONTRACT_VERSION with the change: major for anything that breaks a client, minor for
 * additions, patch for wording.
 */
export const CONTRACT_VERSION = '1.1.0';

/** Routes served at the root instead of under /api. */
export const API_PREFIX_EXCLUDE = [
  'auth',
  'auth/{*path}',
  'health',
  'health/live',
  'health/ready',
  'lti/login',
  'lti/launch',
  'lti/jwks',
  'lti/session',
  'content/{*path}',
];

export function applyGlobalPrefix(app: INestApplication): void {
  app.setGlobalPrefix('api', { exclude: API_PREFIX_EXCLUDE });
}

export function buildOpenApiDocument(
  app: INestApplication,
  version: string = CONTRACT_VERSION,
): Record<string, unknown> {
  const config = new DocumentBuilder()
    .setTitle('Axumia Learnings API')
    .setDescription(
      'The Axumia Learnings platform API. Browser clients use the session cookie and send the ' +
        'CSRF token header on changes; apps and partners send a bearer token.',
    )
    .setVersion(version)
    .addBearerAuth()
    .addCookieAuth('axm_at')
    .build();
  const doc = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controller, method) =>
      `${controller.replace(/Controller$/, '')}_${method}`,
  });
  return toOpenApi31(doc);
}

type Json = unknown;

/**
 * @nestjs/swagger writes OpenAPI 3.0. The 3.1 differences that matter here:
 * `nullable` becomes a `null` type, numeric `exclusiveMinimum/Maximum`, `example` becomes
 * `examples`, and binary uploads use `contentMediaType`.
 */
export function toOpenApi31(doc: OpenAPIObject): Record<string, unknown> {
  const convert = (node: Json, inSchema: boolean): Json => {
    if (Array.isArray(node)) return node.map((n) => convert(n, inSchema));
    if (!node || typeof node !== 'object') return node;
    const src = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src)) {
      const childIsSchema =
        k === 'schema' ||
        k === 'items' ||
        k === 'additionalProperties' ||
        k === 'not' ||
        (inSchema && (k === 'allOf' || k === 'anyOf' || k === 'oneOf'));
      if (inSchema && k === 'properties' && v && typeof v === 'object') {
        out[k] = Object.fromEntries(
          Object.entries(v as Record<string, unknown>).map(([p, s]) => [
            p,
            convert(s, true),
          ]),
        );
      } else if (k === 'schemas' && v && typeof v === 'object' && !inSchema) {
        out[k] = Object.fromEntries(
          Object.entries(v as Record<string, unknown>).map(([p, s]) => [
            p,
            convert(s, true),
          ]),
        );
      } else {
        out[k] = convert(v, inSchema || childIsSchema);
      }
    }
    if (!inSchema) return out;

    if (out.nullable === true) {
      delete out.nullable;
      if (typeof out.type === 'string') out.type = [out.type, 'null'];
      else if (out.$ref || out.allOf || out.oneOf || out.anyOf) {
        const { description, ...rest } = out;
        return {
          ...(description ? { description } : {}),
          anyOf: [rest, { type: 'null' }],
        };
      } else if (out.enum) out.enum = [...(out.enum as unknown[]), null];
    } else if (out.nullable === false) {
      delete out.nullable;
    }
    for (const [flag, bound] of [
      ['exclusiveMinimum', 'minimum'],
      ['exclusiveMaximum', 'maximum'],
    ] as const) {
      if (out[flag] === true && typeof out[bound] === 'number') {
        out[flag] = out[bound];
        delete out[bound];
      } else if (out[flag] === false) delete out[flag];
    }
    if ('example' in out) {
      out.examples = [out.example];
      delete out.example;
    }
    if (out.type === 'string' && out.format === 'binary') {
      delete out.format;
      out.contentMediaType = 'application/octet-stream';
    }
    return out;
  };
  const converted = convert(doc, false) as Record<string, unknown>;
  converted.openapi = '3.1.0';
  return sortKeys(converted) as Record<string, unknown>;
}

/** Stable key order, so the committed file only changes when the contract does. */
export function sortKeys(node: Json): Json {
  if (Array.isArray(node)) return node.map(sortKeys);
  if (!node || typeof node !== 'object') return node;
  const src = node as Record<string, unknown>;
  const first = ['openapi', 'info', 'servers', 'tags', 'paths', 'components'];
  const keys = Object.keys(src).sort((a, b) => {
    const ia = first.indexOf(a);
    const ib = first.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return Object.fromEntries(keys.map((k) => [k, sortKeys(src[k])]));
}

export const openApiJson = (doc: Record<string, unknown>) =>
  `${JSON.stringify(doc, null, 2)}\n`;
