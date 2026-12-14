import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { DataScope, EmployeeStatus } from '../../common/enums';
import { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { Employee } from '../employees/employee.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateDepartmentDto, UpdateDepartmentDto } from './departments.dto';
import { Department } from './department.entity';

export interface DepartmentNode {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  costCenter: string | null;
  isActive: boolean;
  head: { id: string; employeeNo: string; name: string } | null;
  headcount: number;
  children: DepartmentNode[];
}

/** Pure helper (unit-tested): would moving `id` under `newParentId` create a loop? */
export function wouldCreateCycle(id: string, newParentId: string | null, parentOf: Map<string, string | null>): boolean {
  let cursor = newParentId;
  const seen = new Set<string>();
  while (cursor) {
    if (cursor === id) return true;
    if (seen.has(cursor)) return true; // pre-existing loop, refuse to extend it
    seen.add(cursor);
    cursor = parentOf.get(cursor) ?? null;
  }
  return false;
}

@Injectable()
export class DepartmentsService {
  constructor(
    @InjectRepository(Department) private readonly repo: Repository<Department>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Ids of a department and every department below it. */
  async subtreeIds(rootIds: string[]): Promise<string[]> {
    if (!rootIds.length) return [];
    const rows: { id: string }[] = await this.repo.query(
      `WITH RECURSIVE tree AS (
         SELECT id FROM departments WHERE id = ANY($1::uuid[])
         UNION
         SELECT d.id FROM departments d JOIN tree t ON d.parent_id = t.id
       ) SELECT id FROM tree`,
      [rootIds],
    );
    return rows.map((r) => r.id);
  }

  async tree(includeInactive = false): Promise<DepartmentNode[]> {
    const depts = await this.repo.find({ relations: { head: true }, order: { name: 'ASC' } });
    const counts: { department_id: string; n: string }[] = await this.repo.query(
      `SELECT department_id, COUNT(*) AS n FROM employees
        WHERE deleted_at IS NULL AND status IN ('active','on_notice') AND department_id IS NOT NULL
        GROUP BY department_id`,
    );
    const headcount = new Map(counts.map((c) => [c.department_id, Number(c.n)]));
    const nodes = new Map<string, DepartmentNode>();
    for (const d of depts) {
      if (!includeInactive && !d.isActive) continue;
      nodes.set(d.id, {
        id: d.id,
        code: d.code,
        name: d.name,
        parentId: d.parentId,
        costCenter: d.costCenter,
        isActive: d.isActive,
        head: d.head ? { id: d.head.id, employeeNo: d.head.employeeNo, name: `${d.head.firstName} ${d.head.lastName ?? ''}`.trim() } : null,
        headcount: headcount.get(d.id) ?? 0,
        children: [],
      });
    }
    const roots: DepartmentNode[] = [];
    for (const n of nodes.values()) {
      const parent = n.parentId ? nodes.get(n.parentId) : undefined;
      (parent ? parent.children : roots).push(n);
    }
    return roots;
  }

  async list(includeInactive = false) {
    return this.repo.find({ where: includeInactive ? {} : { isActive: true }, order: { name: 'ASC' } });
  }

  async get(id: string) {
    const d = await this.repo.findOne({ where: { id }, relations: { head: true, parent: true } });
    if (!d) throw new NotFoundException('Department not found');
    const headcount = await this.employees.count({ where: { departmentId: id, deletedAt: IsNull() } });
    return { ...d, headcount };
  }

  private async assertHead(headEmployeeId?: string | null) {
    if (!headEmployeeId) return;
    const emp = await this.employees.findOne({ where: { id: headEmployeeId, deletedAt: IsNull() } });
    if (!emp) throw new BadRequestException('Department head must be an existing employee');
  }

  async create(dto: CreateDepartmentDto, actor: AuthUser, meta: RequestMeta) {
    if (await this.repo.exists({ where: { code: dto.code } })) throw new ConflictException('Department code already exists');
    if (dto.parentId && !(await this.repo.exists({ where: { id: dto.parentId, isActive: true } }))) {
      throw new BadRequestException('Parent department not found or inactive');
    }
    await this.assertHead(dto.headEmployeeId);
    const saved = await this.repo.save(
      this.repo.create({
        code: dto.code,
        name: dto.name,
        parentId: dto.parentId ?? null,
        headEmployeeId: dto.headEmployeeId ?? null,
        costCenter: dto.costCenter ?? null,
      }),
    );
    await this.audit.log({ action: 'department.create', actor, entity: 'department', entityId: saved.id, after: { ...saved }, meta });
    if (saved.headEmployeeId) {
      await this.notifications.notifyEmployees([saved.headEmployeeId], {
        category: 'department',
        action: 'department.head.assigned',
        title: 'Assigned as department head',
        message: `You were assigned as head of ${saved.name} (${saved.code}).`,
        link: '/departments',
        actor,
        entity: 'department',
        entityId: saved.id,
      });
    }
    return this.get(saved.id);
  }

  async update(id: string, dto: UpdateDepartmentDto, actor: AuthUser, meta: RequestMeta) {
    const dept = await this.repo.findOne({ where: { id } });
    if (!dept) throw new NotFoundException('Department not found');
    const before = { ...dept };

    if (dto.parentId !== undefined && dto.parentId !== dept.parentId) {
      if (dto.parentId) {
        if (!(await this.repo.exists({ where: { id: dto.parentId, isActive: true } }))) {
          throw new BadRequestException('Parent department not found or inactive');
        }
        const all = await this.repo.find({ select: { id: true, parentId: true } });
        const parentOf = new Map(all.map((d) => [d.id, d.parentId]));
        if (wouldCreateCycle(id, dto.parentId, parentOf)) {
          throw new BadRequestException('A department cannot be placed under itself or one of its sub-departments');
        }
      }
      dept.parentId = dto.parentId ?? null;
    }
    if (dto.headEmployeeId !== undefined) {
      await this.assertHead(dto.headEmployeeId);
      dept.headEmployeeId = dto.headEmployeeId ?? null;
    }
    if (dto.name !== undefined) dept.name = dto.name;
    if (dto.costCenter !== undefined) dept.costCenter = dto.costCenter ?? null;

    if (dto.isActive === false && dept.isActive) {
      const [children, people] = await Promise.all([
        this.repo.count({ where: { parentId: id, isActive: true } }),
        this.employees.count({ where: { departmentId: id, deletedAt: IsNull() } }),
      ]);
      if (children) throw new ConflictException('Deactivate or move the sub-departments first');
      if (people) throw new ConflictException(`${people} employee(s) still belong to this department; reassign them first`);
      dept.isActive = false;
    } else if (dto.isActive === true) {
      dept.isActive = true;
    }

    await this.repo.save(dept);
    await this.audit.log({ action: 'department.update', actor, entity: 'department', entityId: id, before, after: { ...dept }, meta });
    if (dept.headEmployeeId && dept.headEmployeeId !== before.headEmployeeId) {
      await this.notifications.notifyEmployees([dept.headEmployeeId], {
        category: 'department',
        action: 'department.head.assigned',
        title: 'Assigned as department head',
        message: `You were assigned as head of ${dept.name} (${dept.code}).`,
        link: '/departments',
        actor,
        entity: 'department',
        entityId: id,
      });
    }
    return this.get(id);
  }

  /** Department-wise employees list respecting caller data scope. */
  async listEmployees(id: string, user: AuthUser) {
    const dept = await this.repo.findOne({ where: { id } });
    if (!dept) throw new NotFoundException('Department not found');

    const qb = this.employees
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.designation', 'desig')
      .leftJoinAndSelect('e.grade', 'g')
      .leftJoinAndSelect('e.manager', 'mgr')
      .where('e.departmentId = :id', { id })
      .andWhere('e.deletedAt IS NULL')
      .andWhere('e.status IN (:...st)', { st: [EmployeeStatus.ACTIVE, EmployeeStatus.ON_NOTICE, EmployeeStatus.INACTIVE] });

    if (user.scope !== DataScope.ALL) {
      const me = user.employeeId;
      if (!me) {
        qb.andWhere('1 = 0');
      } else if (user.scope === DataScope.OWN) {
        qb.andWhere('e.id = :me', { me });
      } else if (user.scope === DataScope.TEAM) {
        qb.andWhere('(e.id = :me OR e.managerId = :me)', { me });
      } else if (user.scope === DataScope.DEPARTMENT) {
        const own = await this.repo.query('SELECT department_id FROM employees WHERE id = $1', [me]);
        const headed = await this.repo.find({ where: { headEmployeeId: me }, select: { id: true } });
        const roots = [...new Set([own[0]?.department_id, ...headed.map((d) => d.id)].filter(Boolean))] as string[];
        const allowed = await this.subtreeIds(roots);
        if (!allowed.length) qb.andWhere('e.id = :me', { me });
        else qb.andWhere('(e.id = :me OR e.departmentId IN (:...allowed))', { me, allowed });
      }
    }

    const rows = await qb.orderBy('e.employeeNo', 'ASC').getMany();
    return rows.map((e) => ({
      id: e.id,
      employeeNo: e.employeeNo,
      firstName: e.firstName,
      lastName: e.lastName,
      workEmail: e.workEmail,
      phone: e.phone,
      photoUrl: e.photoUrl,
      status: e.status,
      employmentType: e.employmentType,
      joiningDate: e.joiningDate,
      designation: e.designation ? { id: e.designation.id, name: e.designation.name } : null,
      grade: e.grade ? { id: e.grade.id, code: e.grade.code, name: e.grade.name } : null,
      manager: e.manager
        ? { id: e.manager.id, employeeNo: e.manager.employeeNo, firstName: e.manager.firstName, lastName: e.manager.lastName }
        : null,
    }));
  }

  async remove(id: string, force: boolean, actor: AuthUser, meta: RequestMeta) {
    const dept = await this.repo.findOne({ where: { id } });
    if (!dept) throw new NotFoundException('Department not found');

    const [activeEmployees, children, desigRows, activeReqRows] = await Promise.all([
      this.employees.count({ where: { departmentId: id, deletedAt: IsNull() } }),
      this.repo.count({ where: { parentId: id } }),
      this.repo.query('SELECT COUNT(*)::int AS n FROM designations WHERE department_id = $1', [id]),
      this.repo.query('SELECT COUNT(*)::int AS n FROM requisitions WHERE department_id = $1 AND deleted_at IS NULL', [id]),
    ]);
    const designations = Number(desigRows[0]?.n ?? 0);
    const activeReqs = Number(activeReqRows[0]?.n ?? 0);

    if (activeReqs > 0) {
      throw new ConflictException(
        `Cannot delete "${dept.name}": ${activeReqs} active recruitment requisition(s) belong to this department. Reassign them first.`,
      );
    }

    if (!force && (activeEmployees > 0 || children > 0 || designations > 0)) {
      const parts = [
        activeEmployees > 0 ? `${activeEmployees} employee(s)` : '',
        children > 0 ? `${children} sub-department(s)` : '',
        designations > 0 ? `${designations} designation(s)` : '',
      ].filter(Boolean);
      throw new ConflictException(
        `Department "${dept.name}" still has ${parts.join(', ')}. Choose Force Delete to unassign them and delete.`,
      );
    }

    await this.repo.manager.transaction(async (m) => {
      await m.query('UPDATE employees SET department_id = NULL WHERE department_id = $1', [id]);
      await m.query('UPDATE departments SET parent_id = $2 WHERE parent_id = $1', [id, dept.parentId ?? null]);
      await m.query('UPDATE designations SET department_id = NULL WHERE department_id = $1', [id]);
      await m.query('UPDATE leave_type_configs SET department_id = NULL WHERE department_id = $1', [id]);
      await m.query('DELETE FROM requisitions WHERE department_id = $1 AND deleted_at IS NOT NULL', [id]);
      await m.query('DELETE FROM departments WHERE id = $1', [id]);
    });

    await this.audit.log({
      action: 'department.delete',
      actor,
      entity: 'department',
      entityId: id,
      before: { ...dept },
      after: { force, clearedEmployees: activeEmployees, reparentedChildren: children, detachedDesignations: designations },
      meta,
    });
  }
}
