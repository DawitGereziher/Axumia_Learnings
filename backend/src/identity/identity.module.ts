import { Global, Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditService } from './audit.service';
import { AuthGuard } from './auth.guard';
import { AuditInterceptor } from './audit.interceptor';
import { SessionAuthService } from './session-auth.service';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    SessionAuthService,
    AuditService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
  exports: [SessionAuthService, AuditService],
})
export class IdentityModule {}
