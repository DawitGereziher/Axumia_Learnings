import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  Injectable,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { AgeGateService } from './age-gate.service';

/** On unless PRIVACY_PARTICIPATION_GATE=off (for a staged roll-out while apps update). */
export function participationGateOn(value: string | undefined): boolean {
  return (value ?? '').trim().toLowerCase() !== 'off';
}

/**
 * Runs after the global AuthGuard. Refuses people who have not given their date of birth and
 * accepted the current terms (403 PRIVACY_ONBOARDING_REQUIRED), and learners under the consent
 * age whose parent or guardian has not approved (403 GUARDIAN_CONSENT_REQUIRED). Admins pass.
 */
@Injectable()
export class ParticipationGuard implements CanActivate {
  constructor(
    private readonly ageGate: AgeGateService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    if (
      !participationGateOn(
        this.config.get<string>('PRIVACY_PARTICIPATION_GATE'),
      )
    ) {
      return true;
    }
    const req = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    if (!req.user) return true; // the AuthGuard has already refused signed-out requests
    await this.ageGate.assertMayParticipate(req.user.id, req.user.role);
    return true;
  }
}

/** For routes that pay, book, post publicly or teach (Ethiopia PDP 1321/2024, GDPR Art. 8). */
export const RequireParticipation = () =>
  applyDecorators(UseGuards(ParticipationGuard));
