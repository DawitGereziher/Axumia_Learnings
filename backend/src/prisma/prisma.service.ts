import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

/**
 * User columns that no API response may ever contain: the password hash and the session and lockout
 * internals. Omitted from every query by default; D-auth reads them through its own connection.
 */
export const PRIVATE_USER_FIELDS = {
  password_hash: true,
  token_version: true,
  failed_login_count: true,
  locked_until: true,
} as const;

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    // Prisma 7 requires a driver adapter — it no longer reads DATABASE_URL automatically
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const adapter = new PrismaPg(pool);
    super({ adapter, omit: { user: PRIVATE_USER_FIELDS } });
  }

  async onModuleInit() {
    await this.$connect();
    console.log('[Prisma] Connected to database');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
