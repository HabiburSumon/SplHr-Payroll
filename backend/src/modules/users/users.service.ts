import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { In, IsNull, Repository } from 'typeorm';
import { UserStatus } from '../../common/enums';
import { Page, toPage } from '../../common/dto/pagination.dto';
import { AuthUser, RequestMeta } from '../../common/types';
import { checkPassword, generateTempPassword } from '../../common/utils/password-policy';
import { RefreshToken } from '../auth/refresh-token.entity';
import { AuditService } from '../audit/audit.service';
import { Employee } from '../employees/employee.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { SUPER_ADMIN } from '../rbac/rbac.service';
import { Role } from '../rbac/role.entity';
import { CreateUserDto, ListUsersDto, UpdateUserDto } from './users.dto';
import { User } from './user.entity';

export const ARGON_OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    @InjectRepository(RefreshToken) private readonly tokens: Repository<RefreshToken>,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private view(u: User) {
    return {
      id: u.id,
      email: u.email,
      status: u.status,
      employeeId: u.employeeId,
      mustChangePassword: u.mustChangePassword,
      lockedUntil: u.lockedUntil,
      lastLoginAt: u.lastLoginAt,
      roles: (u.roles ?? []).map((r) => ({ id: r.id, name: r.name })),
      createdAt: u.createdAt,
    };
  }

  async list(q: ListUsersDto): Promise<Page<ReturnType<UsersService['view']>>> {
    const qb = this.users.createQueryBuilder('u').leftJoinAndSelect('u.roles', 'r').orderBy('u.email', 'ASC');
    if (q.search) qb.andWhere('u.email ILIKE :s', { s: `%${q.search.replace(/[%_]/g, '\\$&')}%` });
    if (q.status) qb.andWhere('u.status = :st', { st: q.status });
    const [rows, total] = await qb.skip((q.page - 1) * q.limit).take(q.limit).getManyAndCount();
    return toPage(rows.map((u) => this.view(u)), total, q.page, q.limit);
  }

  async get(id: string) {
    const u = await this.users.findOne({ where: { id }, relations: { roles: true } });
    if (!u) throw new NotFoundException('User not found');
    return this.view(u);
  }

  private async rolesByIds(ids: string[]): Promise<Role[]> {
    if (!ids.length) throw new BadRequestException('At least one role is required');
    const found = await this.roles.find({ where: { id: In(ids) } });
    if (found.length !== ids.length) throw new BadRequestException('One or more roles do not exist');
    return found;
  }

  async create(dto: CreateUserDto, actor: AuthUser, meta: RequestMeta) {
    const email = dto.email.trim().toLowerCase();
    if (await this.users.exists({ where: { email } })) throw new ConflictException('A user with this email already exists');
    if (dto.employeeId) {
      const emp = await this.employees.findOne({ where: { id: dto.employeeId, deletedAt: IsNull() } });
      if (!emp) throw new BadRequestException('Employee not found');
      if (await this.users.exists({ where: { employeeId: dto.employeeId } })) {
        throw new ConflictException('This employee already has a login');
      }
    }
    let password = dto.password;
    let generated = false;
    if (password) {
      const check = checkPassword(password, { email });
      if (!check.valid) throw new BadRequestException({ message: `Password ${check.problems.join(', ')}`, code: 'WEAK_PASSWORD' });
    } else {
      password = generateTempPassword();
      generated = true;
    }
    const user = await this.users.save(
      this.users.create({
        email,
        passwordHash: await argon2.hash(password, ARGON_OPTS),
        employeeId: dto.employeeId ?? null,
        mustChangePassword: true,
        status: UserStatus.ACTIVE,
        roles: await this.rolesByIds(dto.roleIds),
      }),
    );
    await this.audit.log({
      action: 'user.create',
      actor,
      entity: 'user',
      entityId: user.id,
      after: { email, employeeId: dto.employeeId ?? null, roles: dto.roleIds.join(',') },
      meta,
    });
    await this.notifications.notifyUsers([user.id], {
      category: 'account',
      action: 'user.create',
      title: 'Welcome to HR & Payroll',
      message: `Your login account was created by ${actor.email}.`,
      link: dto.employeeId ? `/employees/${dto.employeeId}` : '/',
      actor,
      entity: 'user',
      entityId: user.id,
    });
    return { user: await this.get(user.id), temporaryPassword: generated ? password : undefined };
  }

  /** The system must always keep at least one active Super Admin. */
  private async assertNotLastSuperAdmin(userId: string) {
    const [{ n }] = await this.users.query(
      `SELECT COUNT(*) AS n FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
        WHERE r.name = $1 AND u.status = 'active' AND u.id <> $2`,
      [SUPER_ADMIN, userId],
    );
    if (Number(n) === 0) throw new BadRequestException('At least one active Super Admin must remain');
  }

  async update(id: string, dto: UpdateUserDto, actor: AuthUser, meta: RequestMeta) {
    const user = await this.users.findOne({ where: { id }, relations: { roles: true } });
    if (!user) throw new NotFoundException('User not found');
    const wasSuperAdmin = user.roles.some((r) => r.name === SUPER_ADMIN);
    const before = { status: user.status, roles: user.roles.map((r) => r.name).sort().join(',') };

    if (dto.status && dto.status !== user.status) {
      if (dto.status === UserStatus.INACTIVE) {
        if (id === actor.id) throw new BadRequestException('You cannot deactivate your own account');
        if (wasSuperAdmin) await this.assertNotLastSuperAdmin(id);
      }
      user.status = dto.status;
    }
    if (dto.roleIds) {
      const roles = await this.rolesByIds(dto.roleIds);
      if (wasSuperAdmin && !roles.some((r) => r.name === SUPER_ADMIN)) await this.assertNotLastSuperAdmin(id);
      user.roles = roles;
    }
    await this.users.save(user);
    if (user.status === UserStatus.INACTIVE) await this.revokeAllSessions(id);
    await this.audit.log({
      action: 'user.update',
      actor,
      entity: 'user',
      entityId: id,
      before,
      after: { status: user.status, roles: user.roles.map((r) => r.name).sort().join(',') },
      meta,
    });
    await this.notifications.notifyUsers([id], {
      category: 'account',
      action: 'user.update',
      title: 'Account updated',
      message: `Your account roles or status were updated by ${actor.email}.`,
      link: '/',
      actor,
      entity: 'user',
      entityId: id,
    });
    return this.get(id);
  }

  async resetPassword(id: string, actor: AuthUser, meta: RequestMeta) {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    const temporaryPassword = generateTempPassword();
    await this.users.update(id, {
      passwordHash: await argon2.hash(temporaryPassword, ARGON_OPTS),
      mustChangePassword: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordChangedAt: new Date(),
    });
    await this.revokeAllSessions(id);
    await this.audit.log({ action: 'user.password.reset', actor, entity: 'user', entityId: id, meta });
    await this.notifications.notifyUsers([id], {
      category: 'account',
      action: 'user.password.reset',
      title: 'Password reset by administrator',
      message: `Your password was reset by ${actor.email}.`,
      link: '/',
      actor,
      entity: 'user',
      entityId: id,
    });
    return { temporaryPassword };
  }

  async unlock(id: string, actor: AuthUser, meta: RequestMeta) {
    const res = await this.users.update(id, { failedLoginAttempts: 0, lockedUntil: null });
    if (!res.affected) throw new NotFoundException('User not found');
    await this.audit.log({ action: 'user.unlock', actor, entity: 'user', entityId: id, meta });
    return this.get(id);
  }

  async revokeAllSessions(userId: string) {
    await this.tokens.update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    if (id === actor.id) throw new BadRequestException('You cannot delete your own account');
    const user = await this.users.findOne({ where: { id }, relations: { roles: true } });
    if (!user) throw new NotFoundException('User not found');
    const wasSuperAdmin = user.roles.some((r) => r.name === SUPER_ADMIN);
    if (wasSuperAdmin) await this.assertNotLastSuperAdmin(id);

    const before = { email: user.email, status: user.status, employeeId: user.employeeId, roles: user.roles.map((r) => r.name).sort().join(',') };

    try {
      await this.users.manager.transaction(async (m) => {
        await m.query(`DELETE FROM refresh_tokens WHERE user_id = $1`, [id]);
        await m.query(`DELETE FROM user_roles WHERE user_id = $1`, [id]);
        await m.query(`DELETE FROM notifications WHERE user_id = $1`, [id]);
        await m.query(`DELETE FROM approval_delegations WHERE delegator_user_id = $1 OR delegate_user_id = $1`, [id]);
        await m.delete(User, id);
      });
    } catch (e: unknown) {
      const code = (e as { code?: string; driverError?: { code?: string } })?.code ?? (e as { driverError?: { code?: string } })?.driverError?.code;
      if (code === '23503') {
        throw new ConflictException('Cannot delete this user because linked records reference it. Deactivate the account instead.');
      }
      throw e;
    }

    await this.audit.log({ action: 'user.delete', actor, entity: 'user', entityId: id, before, meta });
  }
}
