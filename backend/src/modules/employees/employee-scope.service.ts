import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { DataScope } from '../../common/enums';
import { AuthUser } from '../../common/types';
import { DepartmentsService } from '../departments/departments.service';
import { Department } from '../departments/department.entity';
import { Employee } from './employee.entity';

/**
 * Row-level data scope (SRS ADM-ROL-02): own record, direct reports, own department
 * (and its sub-departments), or everyone. Applied to every employee query.
 */
@Injectable()
export class EmployeeScopeService {
  constructor(
    @InjectRepository(Department) private readonly departments: Repository<Department>,
    private readonly deptService: DepartmentsService,
  ) {}

  async apply(qb: SelectQueryBuilder<Employee>, alias: string, user: AuthUser): Promise<void> {
    if (user.scope === DataScope.ALL) return;
    const me = user.employeeId;
    if (!me) {
      qb.andWhere('1 = 0'); // a login without an employee record sees nobody
      return;
    }
    switch (user.scope) {
      case DataScope.OWN:
        qb.andWhere(`${alias}.id = :scopeMe`, { scopeMe: me });
        break;
      case DataScope.TEAM:
        qb.andWhere(`(${alias}.id = :scopeMe OR ${alias}.managerId = :scopeMe)`, { scopeMe: me });
        break;
      case DataScope.DEPARTMENT: {
        const own = await this.departments.query('SELECT department_id FROM employees WHERE id = $1', [me]);
        const headed = await this.departments.find({ where: { headEmployeeId: me }, select: { id: true } });
        const roots = [...new Set([own[0]?.department_id, ...headed.map((d) => d.id)].filter(Boolean))] as string[];
        const ids = await this.deptService.subtreeIds(roots);
        if (!ids.length) qb.andWhere(`${alias}.id = :scopeMe`, { scopeMe: me });
        else qb.andWhere(`(${alias}.id = :scopeMe OR ${alias}.departmentId IN (:...scopeDepts))`, { scopeMe: me, scopeDepts: ids });
        break;
      }
    }
  }
}
