import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// DATABASE_URL is read leniently so that `prisma generate` (and CI type checks)
// work without a database. Commands that need one (migrate, db, studio) fail
// with Prisma's own connection error when it is missing.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});
