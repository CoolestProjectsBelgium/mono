import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class LoginDto {
  api_key!: string;
  expires!: Date;
  @ApiProperty({ enum: ['nl', 'fr', 'en'] })
  language!: string;
  /**
   * Set when the login token came from the admin's "Log in as user" action:
   * the staff member who created it. The registration app shows a banner.
   */
  @ApiPropertyOptional({ example: 'staff@coolestprojects.be' })
  impersonatedBy?: string;
}
