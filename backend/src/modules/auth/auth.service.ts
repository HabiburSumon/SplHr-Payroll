import { BadRequestException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { IsNull, Repository } from 'typeorm';
import { UserStatus } from '../../common/enums';
import { AuthUser, RequestMeta } from '../../common/types';
import { checkPassword } from '../../common/utils/password-policy';
import { AuditService } from '../audit/audit.service';
import { RbacService } from '../rbac/rbac.service';
import { User } from '../users/user.entity';
import { Employee } from '../employees/employee.entity';
import { ARGON_OPTS } from '../users/users.service';
import { RefreshToken } from './refresh-token.entity';

export interface Session {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  mustChangePassword: boolean;
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const GENERIC = 'Invalid email or password';

@Injectable()
export class AuthService {
  private dummyHash: Promise<string>;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    @InjectRepository(RefreshToken) private readonly tokens: Repository<RefreshToken>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly rbac: RbacService,
    private readonly audit: AuditService,
  ) {
    // Used to equalise timing when the email does not exist.
    this.dummyHash = argon2.hash('not-a-real-password', ARGON_OPTS);
  }

  private get maxAttempts() {
    return this.config.get<number>('LOGIN_MAX_ATTEMPTS', 5);
  }
  private get lockMinutes() {
    return this.config.get<number>('LOGIN_LOCK_MINUTES', 15);
  }

  async login(emailRaw: string, password: string, meta: RequestMeta): Promise<Session> {
    const email = emailRaw.trim().toLowerCase();
    const user = await this.users.findOne({
      where: { email },
      select: { id: true, email: true, passwordHash: true, status: true, mustChangePassword: true, failedLoginAttempts: true, lockedUntil: true },
    });

    if (!user) {
      await argon2.verify(await this.dummyHash, password).catch(() => false);
      await this.audit.log({ action: 'auth.login.failed', after: { email, reason: 'unknown_user' }, meta });
      throw new UnauthorizedException(GENERIC);
    }
    if (user.status !== UserStatus.ACTIVE) {
      await this.audit.log({ action: 'auth.login.failed', actor: user, entity: 'user', entityId: user.id, after: { reason: 'inactive' }, meta });
      throw new UnauthorizedException(GENERIC);
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.audit.log({ action: 'auth.login.locked', actor: user, entity: 'user', entityId: user.id, meta });
      throw new HttpException(
        { message: 'Account is temporarily locked after too many failed attempts. Try again later or contact HR.', code: 'ACCOUNT_LOCKED' },
        HttpStatus.LOCKED,
      );
    }

    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) {
      const attempts = user.failedLoginAttempts + 1;
      const lock = attempts >= this.maxAttempts;
      await this.users.update(user.id, {
        failedLoginAttempts: lock ? 0 : attempts,
        lockedUntil: lock ? new Date(Date.now() + this.lockMinutes * 60_000) : null,
      });
      await this.audit.log({
        action: lock ? 'auth.account.locked' : 'auth.login.failed',
        actor: user,
        entity: 'user',
        entityId: user.id,
        after: { reason: 'bad_password', attempts },
        meta,
      });
      throw new UnauthorizedException(GENERIC);
    }

    await this.users.update(user.id, { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() });
    await this.audit.log({ action: 'auth.login', actor: user, entity: 'user', entityId: user.id, meta });
    return this.issue(user, randomUUID(), meta);
  }

  private async issue(user: Pick<User, 'id' | 'email' | 'mustChangePassword'>, familyId: string, meta: RequestMeta): Promise<Session> {
    const accessToken = await this.jwt.signAsync({ sub: user.id, email: user.email });
    const refreshToken = randomBytes(48).toString('base64url');
    const refreshExpiresAt = new Date(Date.now() + this.config.get<number>('REFRESH_TTL_DAYS', 7) * 86_400_000);
    await this.tokens.insert({
      userId: user.id,
      familyId,
      tokenHash: sha256(refreshToken),
      expiresAt: refreshExpiresAt,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent?.slice(0, 255) ?? null,
    });
    return { accessToken, refreshToken, refreshExpiresAt, mustChangePassword: user.mustChangePassword };
  }

  /** Rotating refresh tokens with reuse detection: replaying a used token revokes the whole family. */
  async refresh(raw: string | undefined, meta: RequestMeta): Promise<Session> {
    if (!raw) throw new UnauthorizedException('Missing refresh token');
    const row = await this.tokens.findOne({ where: { tokenHash: sha256(raw) } });
    if (!row) throw new UnauthorizedException('Invalid refresh token');
    if (row.revokedAt) {
      await this.tokens.update({ familyId: row.familyId, revokedAt: IsNull() }, { revokedAt: new Date() });
      await this.audit.log({ action: 'auth.refresh.reuse', entity: 'user', entityId: row.userId, meta });
      throw new UnauthorizedException('Refresh token reuse detected; please sign in again');
    }
    if (row.expiresAt < new Date()) throw new UnauthorizedException('Refresh token expired');
    const user = await this.users.findOne({ where: { id: row.userId } });
    if (!user || user.status !== UserStatus.ACTIVE) throw new UnauthorizedException('Account is not active');
    await this.tokens.update(row.id, { revokedAt: new Date() });
    return this.issue(user, row.familyId, meta);
  }

  async logout(raw: string | undefined, actor?: AuthUser, meta: RequestMeta = {}) {
    if (!raw) return;
    const row = await this.tokens.findOne({ where: { tokenHash: sha256(raw) } });
    if (row) await this.tokens.update({ familyId: row.familyId, revokedAt: IsNull() }, { revokedAt: new Date() });
    if (actor) await this.audit.log({ action: 'auth.logout', actor, entity: 'user', entityId: actor.id, meta });
  }

  async changePassword(actor: AuthUser, current: string, next: string, meta: RequestMeta): Promise<Session> {
    const user = await this.users.findOne({ where: { id: actor.id }, select: { id: true, email: true, passwordHash: true, mustChangePassword: true } });
    if (!user || !(await argon2.verify(user.passwordHash, current).catch(() => false))) {
      throw new BadRequestException({ message: 'Current password is incorrect', code: 'BAD_CURRENT_PASSWORD' });
    }
    if (current === next) throw new BadRequestException({ message: 'New password must differ from the current one', code: 'WEAK_PASSWORD' });
    const check = checkPassword(next, { email: user.email });
    if (!check.valid) throw new BadRequestException({ message: `Password ${check.problems.join(', ')}`, code: 'WEAK_PASSWORD' });

    await this.users.update(user.id, {
      passwordHash: await argon2.hash(next, ARGON_OPTS),
      mustChangePassword: false,
      passwordChangedAt: new Date(),
    });
    // Sign out every other session, then start a fresh one for this device.
    await this.tokens.update({ userId: user.id, revokedAt: IsNull() }, { revokedAt: new Date() });
    await this.audit.log({ action: 'auth.password.changed', actor, entity: 'user', entityId: user.id, meta });
    return this.issue({ id: user.id, email: user.email, mustChangePassword: false }, randomUUID(), meta);
  }

  async buildAuthUser(userId: string): Promise<AuthUser | null> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user || user.status !== UserStatus.ACTIVE) return null;
    const access = await this.rbac.resolveAccess(userId);
    let photoUrl: string | null = null;
    if (user.employeeId) {
      const emp = await this.employees.findOne({ where: { id: user.employeeId }, select: { photoUrl: true } });
      photoUrl = emp?.photoUrl ?? null;
    }
    return {
      id: user.id,
      email: user.email,
      employeeId: user.employeeId,
      photoUrl,
      mustChangePassword: user.mustChangePassword,
      ...access,
    };
  }
}
