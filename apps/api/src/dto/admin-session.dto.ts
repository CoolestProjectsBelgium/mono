import { ApiPropertyOptional } from '@nestjs/swagger';

/** Response of `GET /admin/session`. */
export class AdminSessionDto {
  /** True when the request carries a valid AdminJS staff session cookie. */
  isAdmin!: boolean;

  @ApiPropertyOptional({ example: 'staff@coolestprojects.be' })
  email?: string;
}
