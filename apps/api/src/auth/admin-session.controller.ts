import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { AdminSessionDto } from '../dto/admin-session.dto';
import { OptionalAdminCookieGuard } from './optional-admin-cookie.guard';

interface OptionalAdminRequest {
  user?: {
    isAdmin?: boolean;
    adminUser?: { email?: string };
  } | null;
}

/**
 * Lets the registration app see whether the browser also has a staff
 * session (the `adminjs` cookie). With one, `POST /registration` activates
 * the registration at once, so the app shows that it runs in "admin mode".
 * A missing, expired or invalid cookie is simply `isAdmin: false`.
 */
@Controller('admin')
@ApiTags('admin')
export class AdminSessionController {
  @Get('session')
  @ApiCookieAuth('admin-cookie')
  @UseGuards(OptionalAdminCookieGuard)
  getSession(@Req() req: OptionalAdminRequest): AdminSessionDto {
    if (req.user?.isAdmin !== true) {
      return { isAdmin: false };
    }
    const email = req.user.adminUser?.email;
    return email ? { isAdmin: true, email } : { isAdmin: true };
  }
}
