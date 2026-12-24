import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import * as ExcelJS from 'exceljs';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { DataSource, Repository } from 'typeorm';
import { toPage } from '../../common/dto/pagination.dto';
import { DataScope } from '../../common/enums';
import { monthRange } from '../../common/hr';
import { AuthUser, RequestMeta } from '../../common/types';
import {
  PDF_MIME,
  SMART_PROPERTIES_PAD,
  XLSX_MIME,
  buildLetterheadPdf,
} from '../../export/letterhead/smartPropertiesPad';
import { AuditService } from '../audit/audit.service';
import { Employee } from '../employees/employee.entity';
import { CreateDailyLabourDto, ExportDailyLabourDto, ListDailyLabourDto, UpdateDailyLabourDto } from './daily-labour.dto';
import { DailyLabourItem, DailyLabourReport } from './daily-labour.entity';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const IMAGE_FILE_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function detectImage(buf: Buffer): { ext: 'jpg' | 'png' | 'webp'; mime: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

@Injectable()
export class DailyLabourService {
  private readonly attachDir = resolve(process.env.UPLOAD_DIR || join(process.cwd(), 'uploads'), 'daily-labour');
  private resolvedAttachDir: string | null = null;

  constructor(
    private readonly ds: DataSource,
    @InjectRepository(DailyLabourReport) private readonly reportRepo: Repository<DailyLabourReport>,
    @InjectRepository(Employee) private readonly empRepo: Repository<Employee>,
    private readonly audit: AuditService,
  ) {}

  private async getAttachDir(): Promise<string> {
    if (this.resolvedAttachDir) return this.resolvedAttachDir;
    try {
      await fs.mkdir(this.attachDir, { recursive: true });
      this.resolvedAttachDir = this.attachDir;
      return this.attachDir;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
        const fallback = join(tmpdir(), 'hr-payroll-uploads', 'daily-labour');
        await fs.mkdir(fallback, { recursive: true });
        this.resolvedAttachDir = fallback;
        return fallback;
      }
      throw err;
    }
  }

  async uploadImage(file: { buffer: Buffer; originalname: string }, actor: AuthUser) {
    if (file.buffer.length > 5 * 1024 * 1024) {
      throw new BadRequestException('Image must be 5 MB or smaller');
    }
    const detected = detectImage(file.buffer);
    if (!detected) {
      throw new BadRequestException('Upload a valid JPG, PNG, or WebP image (max 5 MB)');
    }
    const filename = `${randomUUID()}.${detected.ext}`;
    const dir = await this.getAttachDir();
    await fs.writeFile(join(dir, filename), file.buffer);
    return { imageUrl: `/api/daily-labour/attachments/${filename}`, actorId: actor.id };
  }

  async readImage(file: string): Promise<{ buffer: Buffer; mime: string }> {
    if (!IMAGE_FILE_RE.test(file)) throw new NotFoundException('Image not found');
    const ext = file.split('.').pop() ?? '';
    const mime = MIME_BY_EXT[ext];
    if (!mime) throw new NotFoundException('Image not found');
    try {
      const dir = await this.getAttachDir();
      const buffer = await fs.readFile(join(dir, file));
      return { buffer, mime };
    } catch {
      throw new NotFoundException('Image not found');
    }
  }

  private sanitizeImageUrls(urls?: string[]): string[] {
    if (!Array.isArray(urls)) return [];
    const prefix = '/api/daily-labour/attachments/';
    return [...new Set(urls.filter((u) => typeof u === 'string' && u.startsWith(prefix) && IMAGE_FILE_RE.test(u.slice(prefix.length))))].slice(0, 10);
  }

  private async resolveSubmitterName(actor: AuthUser): Promise<string> {
    if (actor.employeeId) {
      const emp = await this.empRepo.findOne({ where: { id: actor.employeeId }, select: { firstName: true, lastName: true } });
      if (emp) return `${emp.firstName} ${emp.lastName ?? ''}`.trim();
    }
    return actor.email;
  }

  async listDepartments(): Promise<{ id: string; name: string }[]> {
    return this.ds.query(
      `SELECT id, name FROM departments WHERE is_active = true ORDER BY name ASC`,
    );
  }

  private async resolveDepartmentName(id: string): Promise<string> {
    const rows = await this.ds.query<{ name: string }[]>(
      `SELECT name FROM departments WHERE id = $1 AND is_active = true`,
      [id],
    );
    if (!rows.length) throw new BadRequestException('Select an active department');
    return rows[0].name;
  }

  private decorate(r: DailyLabourReport) {
    const items = [...(r.items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
    return {
      id: r.id,
      departmentId: r.departmentId ?? null,
      projectName: r.projectName,
      locationAddress: r.locationAddress,
      reportDate: r.reportDate,
      note: r.note,
      totalLabour: Number(r.totalLabour ?? 0),
      totalAmount: round2(Number(r.totalAmount ?? 0)),
      imageUrls: Array.isArray(r.imageUrls) ? r.imageUrls : [],
      submittedByUserId: r.submittedByUserId,
      submittedByName: r.submittedByName ?? '—',
      employeeId: r.employeeId,
      items: items.map((i) => ({
        id: i.id,
        labourType: i.labourType,
        count: Number(i.count),
        unit: i.unit || 'Nos.',
        amount: round2(Number(i.amount ?? 0)),
        sortOrder: i.sortOrder,
      })),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }

  async listProjects(): Promise<string[]> {
    const [deptRows, reportRows, empRows] = await Promise.all([
      this.ds.query<{ name: string }[]>(
        `SELECT name FROM departments WHERE is_active = true ORDER BY name ASC`,
      ),
      this.reportRepo
        .createQueryBuilder('r')
        .select('DISTINCT r.projectName', 'name')
        .orderBy('r.projectName', 'ASC')
        .getRawMany<{ name: string }>(),
      this.ds.query<{ name: string }[]>(
        `SELECT DISTINCT project_location AS name FROM employees WHERE deleted_at IS NULL AND project_location IS NOT NULL AND TRIM(project_location) <> '' ORDER BY name ASC`,
      ),
    ]);
    return [...new Set([...deptRows.map((r) => r.name), ...reportRows.map((r) => r.name), ...empRows.map((r) => r.name)].filter(Boolean))];
  }

  async list(q: ListDailyLabourDto) {
    const { page = 1, limit = 20, search, departmentId, projectName, fromDate, toDate, month } = q;
    const period = month ? monthRange(month) : null;
    const qb = this.reportRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.items', 'it');

    if (departmentId) qb.andWhere('r.departmentId = :departmentId', { departmentId });
    if (projectName) {
      qb.andWhere('r.projectName ILIKE :proj', { proj: `%${projectName.replace(/[\\%_]/g, '\\$&')}%` });
    }
    if (period) qb.andWhere('r.reportDate BETWEEN :mFrom AND :mTo', { mFrom: period.from, mTo: period.to });
    if (fromDate) qb.andWhere('r.reportDate >= :fromDate', { fromDate });
    if (toDate) qb.andWhere('r.reportDate <= :toDate', { toDate });
    if (search) {
      const t = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere(
        `(r.projectName ILIKE :t OR r.locationAddress ILIKE :t OR r.note ILIKE :t OR r.submittedByName ILIKE :t OR EXISTS (SELECT 1 FROM daily_labour_items di WHERE di.report_id = r.id AND di.labour_type ILIKE :t))`,
        { t },
      );
    }

    const [rows, total] = await qb
      .orderBy('r.reportDate', 'DESC')
      .addOrderBy('r.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    const summaryQb = this.reportRepo
      .createQueryBuilder('r')
      .select('COUNT(*)::int', 'totalReports')
      .addSelect('COALESCE(SUM(r.totalLabour), 0)::int', 'totalLabour')
      .addSelect('COALESCE(SUM(r.totalAmount), 0)::numeric', 'totalAmount')
      .addSelect('COUNT(DISTINCT r.projectName)::int', 'projectsCount');
    if (departmentId) summaryQb.andWhere('r.departmentId = :departmentId', { departmentId });
    if (projectName) {
      summaryQb.andWhere('r.projectName ILIKE :proj', { proj: `%${projectName.replace(/[\\%_]/g, '\\$&')}%` });
    }
    if (period) summaryQb.andWhere('r.reportDate BETWEEN :mFrom AND :mTo', { mFrom: period.from, mTo: period.to });
    if (fromDate) summaryQb.andWhere('r.reportDate >= :fromDate', { fromDate });
    if (toDate) summaryQb.andWhere('r.reportDate <= :toDate', { toDate });
    if (search) {
      const t = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      summaryQb.andWhere(
        `(r.projectName ILIKE :t OR r.locationAddress ILIKE :t OR r.note ILIKE :t OR r.submittedByName ILIKE :t OR EXISTS (SELECT 1 FROM daily_labour_items di WHERE di.report_id = r.id AND di.labour_type ILIKE :t))`,
        { t },
      );
    }
    const summaryRaw = await summaryQb.getRawOne<{ totalReports: number; totalLabour: number; totalAmount: string; projectsCount: number }>();

    return {
      ...toPage(rows.map((r) => this.decorate(r)), total, page, limit),
      summary: {
        totalReports: Number(summaryRaw?.totalReports ?? 0),
        totalLabour: Number(summaryRaw?.totalLabour ?? 0),
        totalAmount: round2(Number(summaryRaw?.totalAmount ?? 0)),
        projectsCount: Number(summaryRaw?.projectsCount ?? 0),
      },
    };
  }

  async getOne(id: string) {
    const row = await this.reportRepo.findOne({ where: { id }, relations: { items: true } });
    if (!row) throw new NotFoundException('Daily labour status not found');
    return this.decorate(row);
  }

  async create(dto: CreateDailyLabourDto, actor: AuthUser, meta: RequestMeta) {
    const submittedByName = await this.resolveSubmitterName(actor);
    const projectName = dto.departmentId ? await this.resolveDepartmentName(dto.departmentId) : dto.projectName.trim();
    const items = dto.items.map((it, idx) => ({
      labourType: it.labourType.trim(),
      count: Number(it.count),
      unit: (it.unit || 'Nos.').trim(),
      amount: round2(Math.max(0, Number(it.amount ?? 0))),
      sortOrder: idx,
    }));
    const totalLabour = items.reduce((s, it) => s + it.count, 0);
    const totalAmount = round2(items.reduce((s, it) => s + it.amount, 0));
    const imageUrls = this.sanitizeImageUrls(dto.imageUrls);

    const createdId = await this.ds.transaction(async (m) => {
      const report = m.create(DailyLabourReport, {
        departmentId: dto.departmentId ?? null,
        projectName,
        locationAddress: dto.locationAddress?.trim() || null,
        reportDate: dto.reportDate,
        note: dto.note?.trim() || null,
        totalLabour,
        totalAmount,
        imageUrls,
        submittedByUserId: actor.id,
        submittedByName,
        employeeId: actor.employeeId ?? null,
      });
      const saved = await m.save(DailyLabourReport, report);
      await m.save(
        DailyLabourItem,
        items.map((it) => m.create(DailyLabourItem, { ...it, reportId: saved.id })),
      );
      return saved.id;
    });

    await this.audit.log({
      action: 'daily_labour.create',
      actor,
      entity: 'daily_labour_report',
      entityId: createdId,
      after: { departmentId: dto.departmentId ?? null, projectName, reportDate: dto.reportDate, totalLabour, totalAmount, images: imageUrls.length },
      meta,
    });
    return this.getOne(createdId);
  }

  async update(id: string, dto: UpdateDailyLabourDto, actor: AuthUser, meta: RequestMeta) {
    const existing = await this.reportRepo.findOne({ where: { id }, relations: { items: true } });
    if (!existing) throw new NotFoundException('Daily labour status not found');
    if (actor.scope === DataScope.OWN && existing.submittedByUserId !== actor.id) {
      throw new ForbiddenException('You can only edit your own daily labour status reports');
    }

    const before = { projectName: existing.projectName, reportDate: existing.reportDate, totalLabour: existing.totalLabour, totalAmount: existing.totalAmount };
    let nextTotal = existing.totalLabour;
    let nextAmount = Number(existing.totalAmount ?? 0);
    const departmentName = dto.departmentId ? await this.resolveDepartmentName(dto.departmentId) : null;

    await this.ds.transaction(async (m) => {
      const patch: Partial<DailyLabourReport> = {};
      if (dto.departmentId !== undefined) patch.departmentId = dto.departmentId ?? null;
      if (departmentName) patch.projectName = departmentName;
      else if (dto.projectName !== undefined) patch.projectName = dto.projectName.trim();
      if (dto.locationAddress !== undefined) patch.locationAddress = dto.locationAddress?.trim() || null;
      if (dto.reportDate !== undefined) patch.reportDate = dto.reportDate;
      if (dto.note !== undefined) patch.note = dto.note?.trim() || null;
      if (dto.imageUrls !== undefined) patch.imageUrls = this.sanitizeImageUrls(dto.imageUrls);

      if (dto.items) {
        const items = dto.items.map((it, idx) => ({
          labourType: it.labourType.trim(),
          count: Number(it.count),
          unit: (it.unit || 'Nos.').trim(),
          amount: round2(Math.max(0, Number(it.amount ?? 0))),
          sortOrder: idx,
        }));
        nextTotal = items.reduce((s, it) => s + it.count, 0);
        nextAmount = round2(items.reduce((s, it) => s + it.amount, 0));
        patch.totalLabour = nextTotal;
        patch.totalAmount = nextAmount;
        await m.delete(DailyLabourItem, { reportId: id });
        await m.save(
          DailyLabourItem,
          items.map((it) => m.create(DailyLabourItem, { ...it, reportId: id })),
        );
      }

      if (Object.keys(patch).length > 0) {
        await m.update(DailyLabourReport, { id }, patch);
      }
    });

    await this.audit.log({
      action: 'daily_labour.update',
      actor,
      entity: 'daily_labour_report',
      entityId: id,
      before,
      after: { totalLabour: nextTotal, totalAmount: nextAmount },
      meta,
    });
    return this.getOne(id);
  }

  async exportMonthlySummary(q: ExportDailyLabourDto, actor: AuthUser, meta: RequestMeta) {
    const period = monthRange(q.month);
    const departmentNames = await this.ds.query<{ id: string; name: string }[]>(
      `SELECT id, name FROM departments`,
    );
    const departmentNameById = new Map(departmentNames.map((d) => [d.id, d.name]));
    const qb = this.reportRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.items', 'it')
      .where('r.reportDate BETWEEN :from AND :to', { from: period.from, to: period.to });

    if (q.departmentId) qb.andWhere('r.departmentId = :departmentId', { departmentId: q.departmentId });
    if (q.projectName) {
      qb.andWhere('r.projectName ILIKE :proj', { proj: `%${q.projectName.replace(/[\\%_]/g, '\\$&')}%` });
    }
    const reports = await qb.orderBy('r.projectName', 'ASC').addOrderBy('r.reportDate', 'ASC').getMany();

    // Aggregate by Department / Project
    const byProject = new Map<string, { name: string; dates: Set<string>; reports: number; labour: number; amount: number }>();
    // Aggregate by Department + Labour Category
    const byTrade = new Map<string, { project: string; labourType: string; unit: string; qty: number; amount: number }>();
    // Flat daily detail rows
    const detailRows: (string | number)[][] = [];

    let grandLabour = 0;
    let grandAmount = 0;

    for (const r of reports) {
      const departmentName = (r.departmentId && departmentNameById.get(r.departmentId)) || r.projectName;
      const departmentKey = r.departmentId || `name:${departmentName}`;
      const p = byProject.get(departmentKey) ?? { name: departmentName, dates: new Set<string>(), reports: 0, labour: 0, amount: 0 };
      p.dates.add(r.reportDate);
      p.reports += 1;
      const items = [...(r.items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
      for (const it of items) {
        const qty = Number(it.count ?? 0);
        const amt = round2(Number(it.amount ?? 0));
        p.labour += qty;
        p.amount = round2(p.amount + amt);
        grandLabour += qty;
        grandAmount = round2(grandAmount + amt);

        const tk = `${departmentKey}||${it.labourType.toLowerCase()}`;
        const tr = byTrade.get(tk) ?? { project: departmentName, labourType: it.labourType, unit: it.unit || 'Nos.', qty: 0, amount: 0 };
        tr.qty += qty;
        tr.amount = round2(tr.amount + amt);
        byTrade.set(tk, tr);

        detailRows.push([
          r.reportDate,
          departmentName,
          r.locationAddress ?? '',
          it.labourType,
          qty,
          it.unit || 'Nos.',
          amt,
          r.note ?? '',
          r.submittedByName ?? '',
        ]);
      }
      byProject.set(r.projectName, p);
    }

    const projectSummaryRows = [...byProject.values()].map((s) => [
      s.name,
      s.dates.size,
      s.reports,
      s.labour,
      s.amount,
    ]);
    const tradeSummaryRows = [...byTrade.values()]
      .sort((a, b) => a.project.localeCompare(b.project) || a.labourType.localeCompare(b.labourType))
      .map((t) => [t.project, t.labourType, t.qty, t.unit, t.amount]);

    const fmt = q.format ?? 'xlsx';
    await this.audit.log({
      action: `daily_labour.export.${fmt}`,
      actor,
      entity: 'daily_labour_report',
      after: { month: period.month, departmentId: q.departmentId ?? null, projectName: q.projectName ?? null, grandLabour, grandAmount },
      meta,
    });

    if (fmt === 'pdf') {
      const buf = buildLetterheadPdf({
        title: `MONTHLY DAILY LABOUR SUMMARY — ${period.month}`,
        subtitle: q.departmentId
          ? `Department: ${departmentNameById.get(q.departmentId) ?? q.departmentId}`
          : q.projectName ? `Department: ${q.projectName}` : 'All Departments',
        metaPairs: [
          ['Period', `${period.from} to ${period.to}`],
          ['Total Labour', `${grandLabour} Nos.`],
          ['Total Amount', `BDT ${grandAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`],
          ['Reports', String(reports.length)],
        ],
        headers: ['Department / Project', 'Active Days', 'Reports', 'Total Labour (Nos.)', 'Total Amount (BDT)'],
        widths: [2.6, 1, 0.9, 1.2, 1.4],
        rightAlignCols: [1, 2, 3, 4],
        subtotalCols: [2, 3, 4],
        rows: projectSummaryRows.length ? projectSummaryRows : [['No records found', 0, 0, 0, 0]],
        orientation: 'portrait',
        letterhead: true,
        signatures: [
          { label: 'Prepared By', sub: 'Project Engineer / Site' },
          { label: 'Checked By', sub: 'HR & Admin' },
          { label: 'Approved By', sub: 'Management' },
        ],
      });
      return { buf, type: PDF_MIME, filename: `daily-labour-summary-${period.month}.pdf` };
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = SMART_PROPERTIES_PAD.companyName;
    wb.created = new Date();

    const styleTitleBanner = (ws: ExcelJS.Worksheet, title: string, colCount: number) => {
      ws.mergeCells(1, 1, 1, colCount);
      const c1 = ws.getCell(1, 1);
      c1.value = SMART_PROPERTIES_PAD.companyName;
      c1.font = { size: 15, bold: true, color: { argb: 'FF16386F' } };
      c1.alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(1).height = 24;

      ws.mergeCells(2, 1, 2, colCount);
      const c2 = ws.getCell(2, 1);
      c2.value = title;
      c2.font = { size: 11, bold: true, color: { argb: 'FF2D4A7C' } };
      c2.alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(2).height = 20;
    };

    const fillTable = (
      ws: ExcelJS.Worksheet,
      headers: string[],
      widths: number[],
      rows: (string | number)[][],
      moneyCols: number[],
      totalRow?: (string | number)[],
    ) => {
      const hRow = ws.getRow(4);
      hRow.values = headers;
      hRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      hRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D4A7C' } };
      hRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      hRow.height = 24;
      headers.forEach((_, idx) => {
        ws.getColumn(idx + 1).width = widths[idx] ?? 16;
      });
      rows.forEach((vals, rIdx) => {
        const row = ws.getRow(5 + rIdx);
        row.values = vals;
        row.height = 20;
        row.eachCell((cell, colNum) => {
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
            left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
            bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
            right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
          };
          if (moneyCols.includes(colNum - 1)) {
            cell.numFmt = '#,##0.00';
            cell.alignment = { horizontal: 'right', vertical: 'middle' };
          }
        });
      });
      if (totalRow) {
        const tr = ws.getRow(5 + rows.length);
        tr.values = totalRow;
        tr.height = 22;
        tr.font = { bold: true, size: 10 };
        tr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2F7' } };
        tr.eachCell((cell, colNum) => {
          cell.border = {
            top: { style: 'medium', color: { argb: 'FF2D4A7C' } },
            left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
            bottom: { style: 'medium', color: { argb: 'FF2D4A7C' } },
            right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
          };
          if (moneyCols.includes(colNum - 1)) {
            cell.numFmt = '#,##0.00';
            cell.alignment = { horizontal: 'right', vertical: 'middle' };
          }
        });
      }
      ws.views = [{ state: 'frozen', ySplit: 4 }];
    };

    const ws1 = wb.addWorksheet('Monthly Summary');
    styleTitleBanner(ws1, `Daily Labour Monthly Summary — ${period.month}${q.projectName ? ` (${q.projectName})` : ''}`, 5);
    fillTable(
      ws1,
      ['Department / Project', 'Active Days', 'Reports', 'Total Labour (Nos.)', 'Total Amount (BDT)'],
      [28, 14, 12, 20, 22],
      projectSummaryRows,
      [4],
      ['GRAND TOTAL', '', reports.length, grandLabour, grandAmount],
    );

    const ws2 = wb.addWorksheet('By Labour Type');
    styleTitleBanner(ws2, `Daily Labour Breakdown by Category — ${period.month}`, 5);
    fillTable(
      ws2,
      ['Department / Project', 'Labour Category', 'Total Qty', 'Unit', 'Total Amount (BDT)'],
      [28, 26, 14, 10, 22],
      tradeSummaryRows,
      [4],
      ['GRAND TOTAL', '', grandLabour, 'Nos.', grandAmount],
    );

    const ws3 = wb.addWorksheet('Daily Details');
    styleTitleBanner(ws3, `Daily Labour Detailed Entries — ${period.month}`, 9);
    fillTable(
      ws3,
      ['Date', 'Department / Project', 'Location / Plot & Block', 'Labour Category', 'Qty', 'Unit', 'Amount (BDT)', 'Note', 'Submitted By'],
      [13, 24, 28, 22, 10, 9, 18, 30, 20],
      detailRows,
      [6],
      ['', 'GRAND TOTAL', '', '', grandLabour, 'Nos.', grandAmount, '', ''],
    );

    const raw = await wb.xlsx.writeBuffer();
    return {
      buf: Buffer.from(raw),
      type: XLSX_MIME,
      filename: `daily-labour-summary-${period.month}.xlsx`,
    };
  }

  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    const existing = await this.reportRepo.findOne({ where: { id } });
    if (!existing) throw new NotFoundException('Daily labour status not found');
    if (actor.scope === DataScope.OWN && existing.submittedByUserId !== actor.id) {
      throw new ForbiddenException('You can only delete your own daily labour status reports');
    }
    await this.reportRepo.delete(id);
    await this.audit.log({
      action: 'daily_labour.delete',
      actor,
      entity: 'daily_labour_report',
      entityId: id,
      before: { projectName: existing.projectName, reportDate: existing.reportDate, totalLabour: existing.totalLabour },
      meta,
    });
  }
}
