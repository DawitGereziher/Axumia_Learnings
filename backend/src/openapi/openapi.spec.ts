import type { OpenAPIObject } from '@nestjs/swagger';
import { sortKeys, toOpenApi31 } from './openapi';

const base = (
  schemas: Record<string, unknown>,
  paths: Record<string, unknown> = {},
) =>
  ({
    openapi: '3.0.0',
    info: { title: 't', version: '1.0.0' },
    paths,
    components: { schemas },
  }) as unknown as OpenAPIObject;

describe('OpenAPI 3.1 conversion', () => {
  it('sets the 3.1 version', () => {
    expect(toOpenApi31(base({})).openapi).toBe('3.1.0');
  });

  it('turns nullable into a null type', () => {
    const out = toOpenApi31(
      base({
        A: {
          type: 'object',
          properties: {
            name: { type: 'string', nullable: true },
            kind: { enum: ['a', 'b'], nullable: true },
            other: {
              $ref: '#/components/schemas/B',
              nullable: true,
              description: 'd',
            },
            plain: { type: 'integer', nullable: false },
          },
        },
      }),
    ) as {
      components: { schemas: { A: { properties: Record<string, unknown> } } };
    };
    const p = out.components.schemas.A.properties;
    expect(p.name).toEqual({ type: ['string', 'null'] });
    expect(p.kind).toEqual({ enum: ['a', 'b', null] });
    expect(p.other).toEqual({
      description: 'd',
      anyOf: [{ $ref: '#/components/schemas/B' }, { type: 'null' }],
    });
    expect(p.plain).toEqual({ type: 'integer' });
  });

  it('uses numeric exclusive bounds, examples and contentMediaType', () => {
    const out = toOpenApi31(
      base({
        N: { type: 'number', minimum: 0, exclusiveMinimum: true, example: 5 },
        F: { type: 'string', format: 'binary' },
      }),
    ) as { components: { schemas: Record<string, unknown> } };
    expect(out.components.schemas.N).toEqual({
      type: 'number',
      exclusiveMinimum: 0,
      examples: [5],
    });
    expect(out.components.schemas.F).toEqual({
      type: 'string',
      contentMediaType: 'application/octet-stream',
    });
  });

  it('converts schemas inside request bodies but leaves operation examples alone', () => {
    const out = toOpenApi31(
      base(
        {},
        {
          '/x': {
            post: {
              requestBody: {
                content: {
                  'application/json': {
                    schema: { type: 'string', nullable: true },
                    example: 'kept',
                  },
                },
              },
            },
          },
        },
      ),
    ) as {
      paths: {
        '/x': {
          post: {
            requestBody: { content: Record<string, Record<string, unknown>> };
          };
        };
      };
    };
    const media = out.paths['/x'].post.requestBody.content['application/json'];
    expect(media.schema).toEqual({ type: ['string', 'null'] });
    expect(media.example).toBe('kept');
  });

  it('sorts keys so the committed file is stable', () => {
    expect(
      Object.keys(
        sortKeys({ paths: 1, b: 2, openapi: 3, a: 4, info: 5 }) as object,
      ),
    ).toEqual(['openapi', 'info', 'paths', 'a', 'b']);
  });
});
