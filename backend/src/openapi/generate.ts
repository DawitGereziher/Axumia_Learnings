/**
 * Writes the API contract to docs/api/openapi.json, or with --check fails when the committed file
 * differs from the code. Run after `nest build`:
 *
 *   node dist/openapi/generate.js           # write
 *   node dist/openapi/generate.js --check   # CI
 *
 * Uses Nest's preview mode, so no database, mail or storage connection is opened.
 */
import { NestFactory } from '@nestjs/core';
import { promises as fs } from 'fs';
import { resolve } from 'path';
import {
  applyGlobalPrefix,
  buildOpenApiDocument,
  openApiJson,
} from './openapi';

const TARGET = resolve(__dirname, '../../../docs/api/openapi.json');

/** Placeholders so the settings check passes; preview mode never connects with them. */
const PLACEHOLDERS: Record<string, string> = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://openapi:openapi@127.0.0.1:1/openapi',
  JWT_SECRET: 'openapi-generator-placeholder-secret-0123456789abcdef',
};

async function main(): Promise<void> {
  for (const [k, v] of Object.entries(PLACEHOLDERS)) process.env[k] ??= v;
  // Loaded after the placeholders, because the settings check runs on import.
  const { AppModule } = await import('../app.module');
  const app = await NestFactory.create(AppModule, {
    preview: true,
    logger: false,
    abortOnError: false,
  });
  applyGlobalPrefix(app);
  const json = openApiJson(buildOpenApiDocument(app));
  await app.close();
  if (process.argv.includes('--check')) {
    const committed = await fs.readFile(TARGET, 'utf8').catch(() => '');
    if (committed !== json) {
      console.error(
        'docs/api/openapi.json is out of date. Run `npm run openapi:write` in backend, review the ' +
          'change, raise CONTRACT_VERSION in src/openapi/openapi.ts if it changes the contract, ' +
          'and commit the file.',
      );
      process.exit(1);
    }
    console.log('docs/api/openapi.json matches the code.');
    return;
  }
  await fs.mkdir(resolve(TARGET, '..'), { recursive: true });
  await fs.writeFile(TARGET, json);
  console.log(`Wrote ${TARGET}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
