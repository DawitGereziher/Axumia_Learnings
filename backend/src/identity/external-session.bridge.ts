import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Request, Response } from 'express';

export interface ExternalSessionOptions {
  amr: string[];
  delivery: 'cookie' | 'body';
  method: string;
}

export type ExternalSessionIssuer = (
  req: Request,
  res: Response,
  userId: string,
  opts: ExternalSessionOptions,
) => Promise<Record<string, unknown>>;

/**
 * Lets Nest services start a D-auth session after they have proven who the user is themselves
 * (an LTI launch). main.ts binds it to D-auth's issueExternalSession once D-auth is created.
 */
@Injectable()
export class ExternalSessionBridge {
  private issuer: ExternalSessionIssuer | null = null;

  bind(issuer: ExternalSessionIssuer): void {
    this.issuer = issuer;
  }

  issue(
    req: Request,
    res: Response,
    userId: string,
    opts: ExternalSessionOptions,
  ): Promise<Record<string, unknown>> {
    if (!this.issuer) {
      throw new ServiceUnavailableException('Sign-in is not ready yet.');
    }
    return this.issuer(req, res, userId, opts);
  }
}
