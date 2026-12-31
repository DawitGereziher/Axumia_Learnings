import { Global, Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditService } from './audit.service';
import { AuthGuard } from './auth.guard';
import { AuditInterceptor } from './audit.interceptor';
import { SessionAuthService } from './session-auth.service';
import { ExternalSessionBridge } from './external-session.bridge';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    SessionAuthService,
    AuditService,
    ExternalSessionBridge,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
  exports: [SessionAuthService, AuditService, ExternalSessionBridge],
})
export class IdentityModule {}
