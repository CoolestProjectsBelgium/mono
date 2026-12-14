import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sign } from 'jsonwebtoken';
import type { StringValue } from 'ms';

/** How long a "Log in as user" link stays usable. */
export const LOGIN_AS_TOKEN_TTL_SECONDS = 5 * 60;

@Injectable()
export class TokensService {
  constructor(private readonly config: ConfigService) {}
  generateRegistrationToken(registration_id: number) {
    return sign(
      {
        registrationID: registration_id,
        iat: Math.floor(Date.now() / 1000) - 30,
      },
      this.config.getOrThrow<string>('api.jwt'),
      { expiresIn: this.config.get<StringValue>('api.expires') || '6d' },
    );
  }
  generateLoginToken(user_id: number) {
    return sign(
      {
        userID: user_id,
        iat: Math.floor(Date.now() / 1000) - 30,
      },
      this.config.getOrThrow<string>('api.jwt'),
      { expiresIn: this.config.get<StringValue>('api.expires') || '6d' },
    );
  }

  /**
   * A login token a staff member creates to log in as this user (the admin's
   * "Log in as user" action). Same shape as a login-mail token, so the
   * registration app's /login page accepts it, but valid for only
   * LOGIN_AS_TOKEN_TTL_SECONDS, and it records which staff member made it.
   */
  generateLoginAsToken(user_id: number, impersonatedBy: string) {
    return sign(
      {
        userID: user_id,
        impersonatedBy,
        iat: Math.floor(Date.now() / 1000),
      },
      this.config.getOrThrow<string>('api.jwt'),
      { expiresIn: LOGIN_AS_TOKEN_TTL_SECONDS },
    );
  }
}
