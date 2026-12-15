import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

/**
 * Asserts that the global AuthGuard found a signed-in user. Authentication itself (token, session,
 * account status) happens once, in identity/auth.guard.ts; this guard stays on routes as a readable
 * marker and a second line of defence if a route is ever marked @Public() by mistake.
 */
@Injectable()
export class DAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    if (!req.user) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'NO_TOKEN',
        message: 'Sign in to continue',
      });
    }
    return true;
  }
}
