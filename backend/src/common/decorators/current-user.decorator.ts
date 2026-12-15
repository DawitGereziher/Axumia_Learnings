import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/** The signed-in user, set by the global AuthGuard from the access token and the database. */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  isEmailVerified: boolean;
  /** Session id (refresh-token family) */
  sid?: string;
  /** RFC 8176 authentication methods of this session: pwd, otp, mfa, fed */
  amr?: string[];
  /** True when this session passed two-step verification */
  mfa?: boolean;
}

/** Extract the authenticated user from the request */
export const CurrentUser = createParamDecorator(
  (data: keyof AuthUser | undefined, ctx: ExecutionContext) => {
    const req = ctx.switchToHttp().getRequest();
    const user: AuthUser = req.user;
    return data ? user?.[data] : user;
  },
);
