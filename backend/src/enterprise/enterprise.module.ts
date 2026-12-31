import { Module } from '@nestjs/common';
import { OrganisationsModule } from '../organisations/organisations.module';
import {
  AdminEnterpriseController,
  OrgEnterpriseController,
  ScimController,
  SsoController,
} from './enterprise.controller';
import { SsoService } from './sso.service';
import { ScimService } from './scim.service';
import { BillingService } from './billing.service';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [OrganisationsModule],
  controllers: [
    SsoController,
    ScimController,
    OrgEnterpriseController,
    AdminEnterpriseController,
  ],
  providers: [SsoService, ScimService, BillingService, DashboardService],
})
export class EnterpriseModule {}
