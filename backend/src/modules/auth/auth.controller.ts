import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { AllowPendingPasswordChange, CurrentUser, Public, ReqMeta } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { ChangePasswordDto, LoginDto } from './auth.dto';
import { AuthService, Session } from './auth.service';

export const REFRESH_COOKIE = 'refresh_token';
// Brute-force protection on the credential endpoints, per client IP. Tunable per environment.
const LOGIN_LIMIT = Number(process.env.LOGIN_THROTTLE_LIMIT ?? 10);
const REFRESH_LIMIT = Number(process.env.REFRESH_THROTTLE_LIMIT ?? 30);

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly config: ConfigService) {}

  private setCookie(res: Response, s: Session) {
    res.cookie(REFRESH_COOKIE, s.refreshToken, {
      httpOnly: true,
      secure: this.config.get<boolean>('COOKIE_SECURE', false),
      sameSite: 'strict',
      path: '/api/auth',
      expires: s.refreshExpiresAt,
    });
  }

  private body(s: Session) {
    return { accessToken: s.accessToken, mustChangePassword: s.mustChangePassword };
  }

  @Public()
  @Throttle({ default: { limit: LOGIN_LIMIT, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    const s = await this.auth.login(dto.email, dto.password, meta);
    this.setCookie(res, s);
    return this.body(s);
  }

  @Public()
  @Throttle({ default: { limit: REFRESH_LIMIT, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    const s = await this.auth.refresh(req.cookies?.[REFRESH_COOKIE], meta);
    this.setCookie(res, s);
    return this.body(s);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
  }

  @ApiBearerAuth()
  @AllowPendingPasswordChange()
  @Post('change-password')
  @HttpCode(200)
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const s = await this.auth.changePassword(user, dto.currentPassword, dto.newPassword, meta);
    this.setCookie(res, s);
    return this.body(s);
  }

  @ApiBearerAuth()
  @AllowPendingPasswordChange()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
