import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DataScope, SCOPE_RANK } from '../../common/enums';
import { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Permission } from './permission.entity';
import { CreateRoleDto, UpdateRoleDto } from './rbac.dto';
import { Role } from './role.entity';

export const SUPER_ADMIN = 'Super Admin';

export function widestScope(scopes: DataScope[]): DataScope {
  return scopes.reduce<DataScope>((acc, s) => (SCOPE_RANK[s] > SCOPE_RANK[acc] ? s : acc), DataScope.OWN);
}

@Injectable()
export class RbacService {
  constructor(
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    @InjectRepository(Permission) private readonly perms: Repository<Permission>,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  listPermissions() {
    return this.perms.find({ order: { module: 'ASC', code: 'ASC' } });
  }

  async listRoles() {
    const roles = await this.roles.find({ relations: { permissions: true }, order: { name: 'ASC' } });
    const counts: { role_id: string; n: string }[] = await this.roles.query(
      'SELECT role_id, COUNT(*) AS n FROM user_roles GROUP BY role_id',
    );
    const byRole = new Map(counts.map((c) => [c.role_id, Number(c.n)]));
    return roles.map((r) => ({
      ...r,
      permissions: r.permissions.map((p) => p.code).sort(),
      userCount: byRole.get(r.id) ?? 0,
    }));
  }

  async getRole(id: string) {
    const role = await this.roles.findOne({ where: { id }, relations: { permissions: true } });
    if (!role) throw new NotFoundException('Role not found');
    return { ...role, permissions: role.permissions.map((p) => p.code).sort() };
  }

  private async permissionsByCodes(codes: string[]): Promise<Permission[]> {
    const found = await this.perms.find({ where: { code: In(codes) } });
    const missing = codes.filter((c) => !found.some((p) => p.code === c));
    if (missing.length) throw new BadRequestException(`Unknown permissions: ${missing.join(', ')}`);
    return found;
  }

  async createRole(dto: CreateRoleDto, actor: AuthUser, meta: RequestMeta) {
    if (await this.roles.exists({ where: { name: dto.name } })) throw new ConflictException('Role name already exists');
    const role = await this.roles.save(
      this.roles.create({
        name: dto.name,
        description: dto.description ?? null,
        dataScope: dto.dataScope,
        isSystem: false,
        permissions: await this.permissionsByCodes(dto.permissions),
      }),
    );
    await this.audit.log({
      action: 'role.create',
      actor,
      entity: 'role',
      entityId: role.id,
      after: { name: role.name, dataScope: role.dataScope, permissions: dto.permissions.join(',') },
      meta,
    });
    return this.getRole(role.id);
  }

  async updateRole(id: string, dto: UpdateRoleDto, actor: AuthUser, meta: RequestMeta) {
    const role = await this.roles.findOne({ where: { id }, relations: { permissions: true } });
    if (!role) throw new NotFoundException('Role not found');
    if (role.name === SUPER_ADMIN && (dto.permissions || dto.dataScope || dto.name)) {
      throw new BadRequestException('The Super Admin role cannot be modified');
    }
    if (role.isSystem && dto.name && dto.name !== role.name) {
      throw new BadRequestException('System roles cannot be renamed');
    }
    if (dto.name && dto.name !== role.name && (await this.roles.exists({ where: { name: dto.name } }))) {
      throw new ConflictException('Role name already exists');
    }
    const before = { name: role.name, dataScope: role.dataScope, permissions: role.permissions.map((p) => p.code).sort().join(',') };
    if (dto.name !== undefined) role.name = dto.name;
    if (dto.description !== undefined) role.description = dto.description;
    if (dto.dataScope !== undefined) role.dataScope = dto.dataScope;
    if (dto.permissions) role.permissions = await this.permissionsByCodes(dto.permissions);
    await this.roles.save(role);
    await this.audit.log({
      action: 'role.update',
      actor,
      entity: 'role',
      entityId: id,
      before,
      after: { name: role.name, dataScope: role.dataScope, permissions: role.permissions.map((p) => p.code).sort().join(',') },
      meta,
    });
    await this.notifications.notifyByRole(id, {
      category: 'account',
      action: 'role.update',
      title: 'Role permissions updated',
      message: `Access permissions or data scope for role "${role.name}" were updated by ${actor.email}.`,
      link: '/',
      actor,
      entity: 'role',
      entityId: id,
    });
    return this.getRole(id);
  }

  async deleteRole(id: string, actor: AuthUser, meta: RequestMeta) {
    const role = await this.roles.findOne({ where: { id } });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem) throw new BadRequestException('System roles cannot be deleted');
    const [{ n }] = await this.roles.query('SELECT COUNT(*) AS n FROM user_roles WHERE role_id = $1', [id]);
    if (Number(n) > 0) throw new ConflictException('Role is assigned to users; unassign it first');
    await this.roles.delete(id);
    await this.audit.log({ action: 'role.delete', actor, entity: 'role', entityId: id, before: { name: role.name }, meta });
  }

  /** Effective permissions and the widest data scope across a user's roles. */
  async resolveAccess(userId: string): Promise<{ roles: string[]; permissions: string[]; scope: DataScope }> {
    const roles = await this.roles
      .createQueryBuilder('r')
      .innerJoin('user_roles', 'ur', 'ur.role_id = r.id AND ur.user_id = :userId', { userId })
      .leftJoinAndSelect('r.permissions', 'p')
      .getMany();
    return {
      roles: roles.map((r) => r.name),
      permissions: [...new Set(roles.flatMap((r) => r.permissions.map((p) => p.code)))].sort(),
      scope: roles.length ? widestScope(roles.map((r) => r.dataScope)) : DataScope.OWN,
    };
  }
}
