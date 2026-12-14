/** Response of `POST /admin/users/:id/login-link`. */
export class LoginAsLinkDto {
  /** The registration app's /login page with a short-lived login token. */
  url!: string;
  /** When the token in `url` stops working (ISO 8601). */
  expiresAt!: string;
}
