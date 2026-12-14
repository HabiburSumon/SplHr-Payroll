import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { Department } from '../departments/department.entity';
import { Employee } from '../employees/employee.entity';
import { Designation } from './designation.entity';
import { CreateDesignationDto, CreateGradeDto, UpdateDesignationDto, UpdateGradeDto } from './designations.dto';
import { Grade } from './grade.entity';

@Injectable()
export class DesignationsService {
  constructor(
    @InjectRepository(Designation) private readonly designations: Repository<Designation>,
    @InjectRepository(Grade) private readonly grades: Repository<Grade>,
    @InjectRepository(Department) private readonly departments: Repository<Department>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    private readonly audit: AuditService,
  ) {}

  // ---- Grades ----
  listGrades(includeInactive = false) {
    return this.grades.find({ where: includeInactive ? {} : { isActive: true }, order: { level: 'ASC' } });
  }

  async createGrade(dto: CreateGradeDto, actor: AuthUser, meta: RequestMeta) {
    if (await this.grades.exists({ where: { code: dto.code } })) throw new ConflictException('Grade code already exists');
    const g = await this.grades.save(this.grades.create(dto));
    await this.audit.log({ action: 'grade.create', actor, entity: 'grade', entityId: g.id, after: { ...g }, meta });
    return g;
  }

  async updateGrade(id: string, dto: UpdateGradeDto, actor: AuthUser, meta: RequestMeta) {
    const g = await this.grades.findOne({ where: { id } });
    if (!g) throw new NotFoundException('Grade not found');
    const before = { ...g };
    Object.assign(g, dto);
    await this.grades.save(g);
    await this.audit.log({ action: 'grade.update', actor, entity: 'grade', entityId: id, before, after: { ...g }, meta });
    return g;
  }

  async deleteGrade(id: string, actor: AuthUser, meta: RequestMeta) {
    const g = await this.grades.findOne({ where: { id } });
    if (!g) throw new NotFoundException('Grade not found');
    const [d, e] = await Promise.all([
      this.designations.count({ where: { gradeId: id } }),
      this.employees.count({ where: { gradeId: id, deletedAt: IsNull() } }),
    ]);
    if (d || e) throw new ConflictException('Grade is in use. Deactivate it instead of deleting.');
    await this.grades.delete(id);
    await this.audit.log({ action: 'grade.delete', actor, entity: 'grade', entityId: id, before: { ...g }, meta });
  }

  // ---- Designations ----
  async listDesignations(opts: { departmentId?: string; includeInactive?: boolean }) {
    const qb = this.designations
      .createQueryBuilder('d')
      .leftJoinAndSelect('d.grade', 'g')
      .leftJoinAndSelect('d.department', 'dep')
      .orderBy('d.name', 'ASC');
    if (!opts.includeInactive) qb.andWhere('d.isActive = true');
    // Designations with no department apply company-wide, so they are always offered.
    if (opts.departmentId) qb.andWhere('(d.departmentId = :dep OR d.departmentId IS NULL)', { dep: opts.departmentId });
    const rows = await qb.getMany();
    const counts: { designation_id: string; n: string }[] = await this.designations.query(
      `SELECT designation_id, COUNT(*) AS n FROM employees WHERE deleted_at IS NULL AND designation_id IS NOT NULL GROUP BY designation_id`,
    );
    const m = new Map(counts.map((c) => [c.designation_id, Number(c.n)]));
    return rows.map((d) => ({ ...d, employeeCount: m.get(d.id) ?? 0 }));
  }

  private async checkRefs(gradeId?: string | null, departmentId?: string | null) {
    if (gradeId && !(await this.grades.exists({ where: { id: gradeId, isActive: true } }))) {
      throw new BadRequestException('Grade not found or inactive');
    }
    if (departmentId && !(await this.departments.exists({ where: { id: departmentId, isActive: true } }))) {
      throw new BadRequestException('Department not found or inactive');
    }
  }

  async createDesignation(dto: CreateDesignationDto, actor: AuthUser, meta: RequestMeta) {
    await this.checkRefs(dto.gradeId, dto.departmentId);
    const dup = await this.designations.exists({ where: { name: dto.name, departmentId: dto.departmentId ?? IsNull() } });
    if (dup) throw new ConflictException('This designation already exists in the department');
    const d = await this.designations.save(
      this.designations.create({ name: dto.name, gradeId: dto.gradeId ?? null, departmentId: dto.departmentId ?? null }),
    );
    await this.audit.log({ action: 'designation.create', actor, entity: 'designation', entityId: d.id, after: { ...d }, meta });
    return d;
  }

  async updateDesignation(id: string, dto: UpdateDesignationDto, actor: AuthUser, meta: RequestMeta) {
    const d = await this.designations.findOne({ where: { id } });
    if (!d) throw new NotFoundException('Designation not found');
    await this.checkRefs(dto.gradeId, dto.departmentId);
    const before = { ...d };
    if (dto.name !== undefined) d.name = dto.name;
    if (dto.gradeId !== undefined) d.gradeId = dto.gradeId ?? null;
    if (dto.departmentId !== undefined) d.departmentId = dto.departmentId ?? null;
    if (dto.isActive !== undefined) d.isActive = dto.isActive;
    await this.designations.save(d);
    await this.audit.log({ action: 'designation.update', actor, entity: 'designation', entityId: id, before, after: { ...d }, meta });
    return d;
  }

  /** HR-DSG-03: a designation assigned to employees cannot be deleted. */
  async deleteDesignation(id: string, actor: AuthUser, meta: RequestMeta) {
    const d = await this.designations.findOne({ where: { id } });
    if (!d) throw new NotFoundException('Designation not found');
    const inUse = await this.employees.count({ where: { designationId: id, deletedAt: IsNull() } });
    if (inUse) {
      throw new ConflictException({
        message: `${inUse} employee(s) hold this designation. Reassign them or deactivate the designation instead.`,
        code: 'DESIGNATION_IN_USE',
      });
    }
    await this.designations.delete(id);
    await this.audit.log({ action: 'designation.delete', actor, entity: 'designation', entityId: id, before: { ...d }, meta });
  }
}
