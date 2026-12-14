import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { Employee } from '../employees/employee.entity';
import { CreateBusinessDto, CreateUnitDto, UpdateBusinessDto, UpdateUnitDto } from './organisation.dto';
import { BusinessConcern, Unit } from './organisation.entity';

@Injectable()
export class OrganisationService {
  constructor(
    @InjectRepository(BusinessConcern) private readonly businesses: Repository<BusinessConcern>,
    @InjectRepository(Unit) private readonly units: Repository<Unit>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    private readonly audit: AuditService,
  ) {}

  async list(includeInactive = false) {
    const [bs, us] = await Promise.all([
      this.businesses.find({ order: { code: 'ASC' } }),
      this.units.find({ order: { name: 'ASC' } }),
    ]);
    const counts: { business_id: string; n: string }[] = await this.businesses.query(
      `SELECT business_id, COUNT(*) AS n FROM employees WHERE deleted_at IS NULL AND business_id IS NOT NULL AND status IN ('active','on_notice') GROUP BY business_id`,
    );
    const headcount = new Map(counts.map((c) => [c.business_id, Number(c.n)]));
    return bs
      .filter((b) => includeInactive || b.isActive)
      .map((b) => ({ ...b, headcount: headcount.get(b.id) ?? 0, units: us.filter((u) => u.businessId === b.id && (includeInactive || u.isActive)) }));
  }

  async createBusiness(dto: CreateBusinessDto, actor: AuthUser, meta: RequestMeta) {
    if (await this.businesses.exists({ where: { code: dto.code } })) throw new ConflictException('Business code already exists');
    const b = await this.businesses.save(this.businesses.create(dto));
    await this.audit.log({ action: 'business.create', actor, entity: 'business', entityId: b.id, after: { ...b }, meta });
    return { ...b, units: [], headcount: 0 };
  }

  async updateBusiness(id: string, dto: UpdateBusinessDto, actor: AuthUser, meta: RequestMeta) {
    const b = await this.businesses.findOne({ where: { id } });
    if (!b) throw new NotFoundException('Business not found');
    const before = { ...b };
    Object.assign(b, dto);
    await this.businesses.save(b);
    await this.audit.log({ action: 'business.update', actor, entity: 'business', entityId: id, before, after: { ...b }, meta });
    return b;
  }

  async createUnit(businessId: string, dto: CreateUnitDto, actor: AuthUser, meta: RequestMeta) {
    if (!(await this.businesses.exists({ where: { id: businessId, isActive: true } }))) throw new NotFoundException('Business not found or inactive');
    if (await this.units.exists({ where: { businessId, name: dto.name } })) throw new ConflictException('This business already has a unit with that name');
    const u = await this.units.save(this.units.create({ businessId, name: dto.name }));
    await this.audit.log({ action: 'unit.create', actor, entity: 'unit', entityId: u.id, after: { ...u }, meta });
    return u;
  }

  async updateUnit(id: string, dto: UpdateUnitDto, actor: AuthUser, meta: RequestMeta) {
    const u = await this.units.findOne({ where: { id } });
    if (!u) throw new NotFoundException('Unit not found');
    if (dto.isActive === false) {
      const n = await this.employees.count({ where: { unitId: id, deletedAt: IsNull() } });
      if (n) throw new ConflictException(`${n} employee(s) belong to this unit; move them first`);
    }
    if (dto.name && dto.name !== u.name && (await this.units.exists({ where: { businessId: u.businessId, name: dto.name } }))) {
      throw new ConflictException('This business already has a unit with that name');
    }
    const before = { ...u };
    Object.assign(u, dto);
    await this.units.save(u);
    await this.audit.log({ action: 'unit.update', actor, entity: 'unit', entityId: id, before, after: { ...u }, meta });
    return u;
  }
}
