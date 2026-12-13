import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** Body of `POST /presentation/heartbeat`; empty from older `sync-deck.sh`. */
export class HeartbeatDto {
  /** The Pi's hostname, so devices behind one NAT get a check-in row each. */
  @ApiPropertyOptional({ example: 'display-hall-a', maxLength: 63 })
  @IsOptional()
  @IsString()
  @MaxLength(63)
  @Matches(/^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/, {
    message: 'deviceName must be a hostname (letters, digits, dashes)',
  })
  deviceName?: string;
}
