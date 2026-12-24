import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import { UserStatus } from '../../common/enums';
import { ARGON_OPTS } from '../../modules/users/users.service';
import { Grade } from '../../modules/designations/grade.entity';
import { Employee } from '../../modules/employees/employee.entity';
import {
  GradeSalaryScale,
  PayComponent,
  PayRun,
  Payslip,
  PayslipItem,
  SalaryStructure,
  SalaryStructureItem,
} from '../../modules/payroll/payroll.entity';
import {
  buildLinesFromScale,
  calculateStructureBreakdown,
  formatMonthTitle,
  recalcPayslipTotals,
  round2,
} from '../../modules/payroll/payroll.util';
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

  // Idempotent realistic Payroll seeding when employees exist and no salary structures are assigned yet.
  await seedPayrollDefaults(ds);

  return result;
}

const DEFAULT_GRADE_SCALES: Record<string, { gross: number; basic: number; hra: number; med: number; conv: number; pf: number; tax: number }> = {
  G1: { gross: 25000, basic: 50, hra: 50, med: 10, conv: 2500, pf: 5, tax: 0 },
  G2: { gross: 40000, basic: 50, hra: 50, med: 10, conv: 3000, pf: 5, tax: 0 },
  G3: { gross: 65000, basic: 50, hra: 50, med: 10, conv: 4000, pf: 5, tax: 2 },
  G4: { gross: 95000, basic: 50, hra: 50, med: 10, conv: 5000, pf: 5, tax: 5 },
  G5: { gross: 140000, basic: 50, hra: 50, med: 10, conv: 6000, pf: 5, tax: 8 },
};

async function seedPayrollDefaults(ds: DataSource): Promise<void> {
  const compRepo = ds.getRepository(PayComponent);
  const comps = await compRepo.find();
  if (!comps.length) return;
  const compByCode = new Map(comps.map((c) => [c.code, c]));

  const gradeRepo = ds.getRepository(Grade);
  const scaleRepo = ds.getRepository(GradeSalaryScale);
  const grades = await gradeRepo.find({ order: { level: 'ASC' } });
  for (const g of grades) {
    if (await scaleRepo.exists({ where: { gradeId: g.id } })) continue;
    const preset = DEFAULT_GRADE_SCALES[g.code] ?? { gross: 45000, basic: 50, hra: 50, med: 10, conv: 3000, pf: 5, tax: 2 };
    await scaleRepo.save(
      scaleRepo.create({
        gradeId: g.id,
        defaultGross: preset.gross,
        basicPercent: preset.basic,
        houseRentPercent: preset.hra,
        medicalPercent: preset.med,
        conveyanceFixed: preset.conv,
        pfPercent: preset.pf,
        taxPercent: preset.tax,
        notes: `Default scale for ${g.name}`,
      }),
    );
  }

  const structRepo = ds.getRepository(SalaryStructure);
  if ((await structRepo.count()) > 0) return;

  const employees = await ds.getRepository(Employee).find({
    relations: { business: true, department: true, designation: true, grade: true },
    order: { employeeNo: 'ASC' },
  });
  if (!employees.length) return;

  const scales = await scaleRepo.find();
  const scaleByGrade = new Map(scales.map((s) => [s.gradeId, s]));
  const structItemRepo = ds.getRepository(SalaryStructureItem);
  const runRepo = ds.getRepository(PayRun);
  const slipRepo = ds.getRepository(Payslip);
  const slipItemRepo = ds.getRepository(PayslipItem);

  const createdStructures = new Map<string, { st: SalaryStructure; items: SalaryStructureItem[] }>();
  const methods: ('bank_transfer' | 'cash' | 'cheque' | 'mobile_banking')[] = ['bank_transfer', 'bank_transfer', 'bank_transfer', 'mobile_banking', 'cash'];

  for (let i = 0; i < employees.length; i++) {
    const emp = employees[i];
    const scale = (emp.gradeId ? scaleByGrade.get(emp.gradeId) : undefined) ?? {
      defaultGross: 38000 + (i % 6) * 12000,
      basicPercent: 50,
      houseRentPercent: 50,
      medicalPercent: 10,
      conveyanceFixed: 3000,
      pfPercent: 5,
      taxPercent: i % 3 === 0 ? 3 : 0,
    };
    const lines = buildLinesFromScale(scale, compByCode);
    const calc = calculateStructureBreakdown(scale.defaultGross, lines);
    const st = await structRepo.save(
      structRepo.create({
        employeeId: emp.id,
        grossSalary: calc.grossSalary,
        basicSalary: calc.basicSalary,
        totalAllowances: calc.totalAllowances,
        totalDeductions: calc.totalDeductions,
        netSalary: calc.netSalary,
        paymentMethod: methods[i % methods.length],
        effectiveFrom: emp.joiningDate,
        effectiveTo: null,
        isActive: true,
        notes: 'Initial seeded salary structure',
      }),
    );
    const items = await structItemRepo.save(calc.items.map((it) => structItemRepo.create({ ...it, structureId: st.id })));
    createdStructures.set(emp.id, { st, items });
  }

  // Seed one realistic paid pay run for the previous calendar month
  const now = new Date();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const prevMonth = prev.toISOString().slice(0, 7);
  const runNo = `PR-${prevMonth}-001`;
  if (await runRepo.exists({ where: { runNo } })) return;

  const eligible = employees.filter((e) => e.status !== 'inactive');
  if (!eligible.length) return;

  const run = await runRepo.save(
    runRepo.create({
      runNo,
      month: prevMonth,
      status: 'paid',
      paymentDate: new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 1)).toISOString().slice(0, 10),
      workingDays: 22,
      includeOnNotice: true,
      includeSeparatedSettlement: true,
      includeConveyance: true,
      conveyanceTaxable: false,
      notes: `Seeded historical payroll for ${formatMonthTitle(prevMonth)}`,
      paidAt: new Date(),
    }),
  );

  let totalGross = 0;
  let totalDeductions = 0;
  let totalNet = 0;
  const compactMonth = prevMonth.replace('-', '');

  for (let i = 0; i < eligible.length; i++) {
    const emp = eligible[i];
    const pack = createdStructures.get(emp.id);
    if (!pack) continue;
    const baseItems = pack.items.map((it) => ({
      componentId: it.componentId,
      code: it.code,
      name: it.name,
      category: it.category,
      amount: round2(it.computedAmount),
      isTaxable: it.isTaxable,
      isAdjustment: false,
      source: 'structure' as const,
      note: it.calcType === 'percentage' ? `${it.rateOrAmount}% of ${it.percentBase ?? 'basic'}` : 'Fixed',
      sortOrder: it.sortOrder,
    }));
    const totals = recalcPayslipTotals(baseItems);
    const flags: string[] = [];
    if (emp.employmentType === 'probation') flags.push('probation');
    if (emp.status === 'on_notice') flags.push('on_notice', 'final_settlement');
    if (emp.status === 'separated') flags.push('separated', 'final_settlement');

    const slip = await slipRepo.save(
      slipRepo.create({
        payslipNo: `PS-${compactMonth}-01${String(i + 1).padStart(3, '0')}`,
        payRunId: run.id,
        employeeId: emp.id,
        snapshot: {
          employeeNo: emp.employeeNo,
          name: `${emp.firstName} ${emp.lastName ?? ''}`.trim(),
          email: emp.workEmail,
          business: emp.business?.name ?? null,
          businessCode: emp.business?.code ?? null,
          department: emp.department?.name ?? null,
          designation: emp.designation?.name ?? null,
          grade: emp.grade?.code ?? null,
          employmentType: emp.employmentType,
          employeeStatus: emp.status,
          joiningDate: emp.joiningDate,
          bankName: emp.bankName,
          bankBranch: emp.bankBranch,
          bankAccountName: emp.bankAccountName,
          bankAccountMasked: null,
        },
        month: prevMonth,
        workingDays: 22,
        presentDays: 22,
        unpaidLeaveDays: 0,
        absentDays: 0,
        lateDays: 0,
        overtimeHours: 0,
        conveyanceAmount: 0,
        grossEarnings: totals.grossEarnings,
        totalDeductions: totals.totalDeductions,
        netPay: totals.netPay,
        paymentMethod: pack.st.paymentMethod,
        paymentDate: run.paymentDate,
        payStatus: 'paid',
        isFinalSettlement: emp.status === 'on_notice' || emp.status === 'separated',
        flags,
        notes: null,
      }),
    );
    await slipItemRepo.save(baseItems.map((it) => slipItemRepo.create({ ...it, payslipId: slip.id })));
    totalGross = round2(totalGross + totals.grossEarnings);
    totalDeductions = round2(totalDeductions + totals.totalDeductions);
    totalNet = round2(totalNet + totals.netPay);
  }

  await runRepo.update(run.id, { employeeCount: eligible.length, totalGross, totalDeductions, totalNet });
}
