import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import { UserStatus } from '../../common/enums';
import { ARGON_OPTS } from '../../modules/users/users.service';
import { Grade } from '../../modules/designations/grade.entity';
import { Permission } from '../../modules/rbac/permission.entity';
import { PERMISSIONS, SYSTEM_ROLES } from '../../modules/rbac/permissions';
import { Role } from '../../modules/rbac/role.entity';
import { User } from '../../modules/users/user.entity';

const DEFAULT_GRADES = [
  { code: 'G1', name: 'Grade 1', level: 10 },
  { code: 'G2', name: 'Grade 2', level: 20 },
  { code: 'G3', name: 'Grade 3', level: 30 },
  { code: 'G4', name: 'Grade 4', level: 40 },
  { code: 'G5', name: 'Grade 5', level: 50 },
];

export interface SeedResult {
  adminEmail: string;
  adminPassword?: string; // only set when a new admin was created with a generated password
}

/**
 * Idempotent. Safe to run on every deploy: permissions and system roles are
 * reconciled to the catalog in code, and the first Super Admin is created once.
 */
export async function seed(ds: DataSource, opts: { adminEmail: string; adminPassword?: string }): Promise<SeedResult> {
  const permRepo = ds.getRepository(Permission);
  const roleRepo = ds.getRepository(Role);
  const userRepo = ds.getRepository(User);

  const newlyAdded = new Set<string>();
  for (const p of PERMISSIONS) {
    const existing = await permRepo.findOne({ where: { code: p.code } });
    if (!existing) {
      await permRepo.save(permRepo.create(p));
      newlyAdded.add(p.code);
    }
    else if (existing.description !== p.description || existing.module !== p.module) {
      await permRepo.update(existing.id, { description: p.description, module: p.module });
    }
  }
  const allPerms = await permRepo.find();
  const byCode = new Map(allPerms.map((p) => [p.code, p]));

  for (const def of SYSTEM_ROLES) {
    let role = await roleRepo.findOne({ where: { name: def.name }, relations: { permissions: true } });
    if (!role) {
      role = roleRepo.create({ name: def.name, description: def.description, dataScope: def.dataScope, isSystem: true });
      role.permissions = def.permissions.map((c) => byCode.get(c)!).filter(Boolean);
      await roleRepo.save(role);
    } else if (def.name === 'Super Admin') {
      // Super Admin always holds every permission, including ones added in new releases.
      role.permissions = allPerms;
      role.isSystem = true;
      await roleRepo.save(role);
    } else {
      // Other system roles: grant only permissions introduced by this release (so a new module is usable
      // after upgrade), and never re-add or remove anything an admin has since configured.
      const have = new Set(role.permissions.map((p) => p.code));
      const grant = def.permissions.filter((c) => newlyAdded.has(c) && !have.has(c));
      role.permissions = [...role.permissions, ...grant.map((c) => byCode.get(c)!).filter(Boolean)];
      role.isSystem = true;
      await roleRepo.save(role);
    }
  }

  for (const g of DEFAULT_GRADES) {
    if (!(await ds.getRepository(Grade).exists({ where: { code: g.code } }))) {
      await ds.getRepository(Grade).save(ds.getRepository(Grade).create(g));
    }
  }

  const adminEmail = opts.adminEmail.toLowerCase();
  const superAdminRole = await roleRepo.findOneOrFail({ where: { name: 'Super Admin' } });
  const hasSuperAdmin = await userRepo
    .createQueryBuilder('u')
    .innerJoin('u.roles', 'r', 'r.name = :n', { n: 'Super Admin' })
    .getExists();

  const result: SeedResult = { adminEmail };
  if (!hasSuperAdmin) {
    const password = opts.adminPassword ?? `${randomBytes(9).toString('base64url')}aA1!`;
    await userRepo.save(
      userRepo.create({
        email: adminEmail,
        passwordHash: await argon2.hash(password, ARGON_OPTS),
        status: UserStatus.ACTIVE,
        mustChangePassword: true,
        roles: [superAdminRole],
      }),
    );
    if (!opts.adminPassword) result.adminPassword = password;
  }
  return result;
}
