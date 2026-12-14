import {
  Controller,
  Body,
  Post,
  Request,
  UseGuards,
  UseInterceptors,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  ApiCookieAuth,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { verify } from 'jsonwebtoken';
import type { Response } from 'express';
import { InjectModel } from '@nestjs/sequelize';
import { User, Registration } from '@coolestprojects/database';
import { LoginActivateDto } from '../dto/login-activate.dto';
import { LoginDto } from '../dto/login.dto';
import { LoginMailDto } from '../dto/logon-mail.dto';
import { InfoDto } from '../dto/info.dto';
import { Info } from '../info.decorator';
import { RegistrationService } from '../registration/registration.service';
import { TokensService } from '../tokens/tokens.service';
import { MailerService } from '../mailer/mailer.service';
import {
  UserCookieInterceptor,
  buildAppCookieOptions,
} from '../user-cookie.interceptor';
import { ConfigService } from '@nestjs/config';

@Controller('login')
@ApiTags('login')
export class LoginController {
  constructor(
    private readonly registrationService: RegistrationService,
    private readonly tokensService: TokensService,
    private readonly mailerService: MailerService,
    @InjectModel(User) private readonly userModel: typeof User,
    @InjectModel(Registration)
    private readonly registrationModel: typeof Registration,
    private readonly config: ConfigService,
  ) {}

  private buildLoginDto(user: User): LoginDto {
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const language = user.language ?? 'nl';
    return {
      api_key: '',
      expires,
      language,
    };
  }

  @Post()
  @ApiSecurity('csrf')
  @UseInterceptors(UserCookieInterceptor)
  @ApiResponse({ status: 500, description: 'Internal server error.' })
  async activateLogin(
    @Body() loginActivateDto: LoginActivateDto,
    @Request() req: { user?: User },
  ): Promise<LoginDto> {
    let payload: {
      registrationID?: number;
      userID?: number;
      impersonatedBy?: unknown;
    };
    try {
      payload = verify(
        loginActivateDto.jwt,
        this.config.getOrThrow<string>('api.jwt'),
      ) as {
        registrationID?: number;
        userID?: number;
        impersonatedBy?: unknown;
      };
    } catch {
      throw new UnauthorizedException('Invalid token');
    }

    let user: User | null = null;
    if (payload.registrationID) {
      user = await this.registrationService.activateRegistration(
        payload.registrationID,
      );
    } else if (payload.userID) {
      user = await this.userModel.findByPk(payload.userID);
    }

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    req.user = user;
    const login = this.buildLoginDto(user);
    // A "Log in as user" token from the admin (TokensService.generateLoginAsToken).
    if (
      payload.userID &&
      typeof payload.impersonatedBy === 'string' &&
      payload.impersonatedBy
    ) {
      login.impersonatedBy = payload.impersonatedBy;
    }
    return login;
  }

  @Post('logout')
  @ApiCookieAuth('jwt-user-cookie')
  @ApiSecurity('csrf')
  @ApiResponse({ status: 500, description: 'Internal server error.' })
  async logout(
    @Res({ passthrough: true }) res: Response,
    @Request()
    req: {
      secure?: boolean;
      headers?: Record<string, string | string[] | undefined>;
    },
  ) {
    const cookieOptions = buildAppCookieOptions(this.config, req);
    res.clearCookie('jwt', {
      signed: true,
      path: cookieOptions.path,
      ...(cookieOptions.domain ? { domain: cookieOptions.domain } : {}),
    });
    return { success: true };
  }

  @Post('mailToken')
  @ApiSecurity('csrf')
  @ApiResponse({ status: 500, description: 'Internal server error.' })
  // Sends an email and doubles as an email-enumeration/spam vector — throttle
  // tighter than the module default (see security-assessment-2026-09.md H1).
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async mailToken(
    @Info() info: InfoDto,
    @Body() loginMailDto: LoginMailDto,
  ): Promise<LoginDto> {
    const user = await this.userModel.findOne({
      where: { eventId: info.currentEvent, email: loginMailDto.email },
    });

    if (user) {
      const token = this.tokensService.generateLoginToken(user.id);
      await this.mailerService.loginMail(user, token);
      if (process.env.NODE_ENV === 'development') {
        console.info(`Login token for ${user.email}: ${token}`);
      }
      return this.buildLoginDto(user);
    }

    const registration = await this.registrationModel.findOne({
      where: { eventId: info.currentEvent, email: loginMailDto.email },
      order: [['id', 'DESC']],
    });

    if (registration) {
      const token = this.tokensService.generateRegistrationToken(
        registration.id,
      );
      await this.mailerService.registrationMail(registration, token);
      if (process.env.NODE_ENV === 'development') {
        console.info(`Registration token for ${registration.email}: ${token}`);
      }
    }

    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    return {
      api_key: '',
      expires,
      language: 'nl',
    };
  }
}
