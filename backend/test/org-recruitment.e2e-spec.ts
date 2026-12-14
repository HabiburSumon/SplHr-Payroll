import { Ctx, bearer, bootstrap } from './helpers';

describe('Business concerns, KPI settings and recruitment tracker (e2e)', () => {
  let c: Ctx;
  const ids: Record<string, string> = {};
  const A = () => bearer(c.admin);

  beforeAll(async () => {
    c = await bootstrap();
  });
  afterAll(() => c.close());

  describe('business concerns and employee numbering', () => {
    it('creates businesses and units, rejecting duplicates and bad codes', async () => {
      const stbl = await c.http.post('/api/businesses').set(A()).send({ code: 'stbl', name: 'STBL Limited' });
      expect(stbl.status).toBe(201);
      expect(stbl.body.code).toBe('STBL');
      ids.stbl = stbl.body.id;
      ids.uni = (await c.http.post('/api/businesses').set(A()).send({ code: 'UNI', name: 'Unisoft' })).body.id;
      expect((await c.http.post('/api/businesses').set(A()).send({ code: 'STBL', name: 'Dup' })).status).toBe(409);
      expect((await c.http.post('/api/businesses').set(A()).send({ code: 'bad code!', name: 'X' })).status).toBe(400);
      const u = await c.http.post(`/api/businesses/${ids.stbl}/units`).set(A()).send({ name: 'Head Office' });
      expect(u.status).toBe(201);
      ids.ho = u.body.id;
      expect((await c.http.post(`/api/businesses/${ids.stbl}/units`).set(A()).send({ name: 'Head Office' })).status).toBe(409);
      const list = await c.http.get('/api/businesses').set(A());
      expect(list.body.find((b: { code: string }) => b.code === 'STBL').units).toHaveLength(1);
    });

    it('numbers employees per business (STBL-001, STBL-002, UNI-001) and keeps the group sequence otherwise', async () => {
      const dep = await c.http.post('/api/departments').set(A()).send({ code: 'SAL', name: 'Sales' });
      ids.sales = dep.body.id;
      const mk = (body: object) => c.http.post('/api/employees').set(A()).send({ employmentType: 'permanent', joiningDate: '2026-01-10', ...body });
      const a = await mk({ firstName: 'Ahmed', lastName: 'Hasan', businessId: ids.stbl, unitId: ids.ho, departmentId: ids.sales });
      const b = await mk({ firstName: 'Bina', businessId: ids.stbl });
      const d = await mk({ firstName: 'Dara', businessId: ids.uni });
      const e = await mk({ firstName: 'Eli' });
      expect([a.body.employeeNo, b.body.employeeNo, d.body.employeeNo, e.body.employeeNo]).toEqual(['STBL-001', 'STBL-002', 'UNI-001', 'EMP-000001']);
      ids.ahmed = a.body.id;
      // concurrency: parallel creates must never collide
      const many = await Promise.all(Array.from({ length: 8 }, (_, i) => mk({ firstName: `Par${i}`, businessId: ids.uni })));
      const nos = many.map((r) => r.body.employeeNo).sort();
      expect(new Set(nos).size).toBe(8);
      expect(nos[0]).toBe('UNI-002');
    });

    it('rejects a unit from another business and filters the list by business', async () => {
      expect((await c.http.post('/api/employees').set(A()).send({ firstName: 'X', employmentType: 'permanent', joiningDate: '2026-01-10', businessId: ids.uni, unitId: ids.ho })).status).toBe(400);
      const r = await c.http.get(`/api/employees?businessId=${ids.stbl}`).set(A());
      expect(r.body.meta.total).toBe(2);
      expect(r.body.data[0].business.code).toBe('STBL');
    });
  });

  describe('KPI settings', () => {
    it('serves defaults, updates them, and validates input', async () => {
      const s = await c.http.get('/api/settings/kpi').set(A());
      expect(s.body['training.annualHoursTarget']).toBe(24);
      expect(s.body['probation.confirmationRatePct']).toBe(85);
      const u = await c.http.patch('/api/settings/kpi').set(A()).send({ values: { 'recruitment.timeToFillDays': 25 } });
      expect(u.body['recruitment.timeToFillDays']).toBe(25);
      expect((await c.http.patch('/api/settings/kpi').set(A()).send({ values: { nonsense: 1 } })).status).toBe(400);
      expect((await c.http.patch('/api/settings/kpi').set(A()).send({ values: { 'recruitment.timeToFillDays': -5 } })).status).toBe(400);
      await c.http.patch('/api/settings/kpi').set(A()).send({ values: { 'recruitment.timeToFillDays': 30 } }).expect(200);
    });
  });

  describe('recruitment tracker', () => {
    const req = (o: object = {}) => ({
      requisitionDate: '2026-05-05', businessId: undefined as string | undefined, departmentId: ids.sales, position: 'Territory Manager', gradeLevel: 'Mid-Level',
      vacancyQty: 2, requestedBy: 'Head of Sales', recruitmentOwner: 'Rabeya', source: 'bdjobs', ...o,
    });

    it('creates the HR sample row and computes days to fill', async () => {
      const r = await c.http.post('/api/recruitment/requisitions').set(A()).send(req({
        businessId: ids.stbl, jobCircularDate: '2026-05-01', cvShortlistedDate: '2026-05-10', firstInterviewDate: '2026-05-14',
        offerDate: '2026-05-18', offerDecision: 'accepted', joiningDate: '2026-05-25', status: 'closed',
      }));
      expect(r.status).toBe(201);
      expect(r.body.reqNo).toBe('REQ-000001');
      expect(r.body.totalDaysToFill).toBe(20);
      expect(r.body.totalDaysLabel).toBe('20 Days');
      expect(r.body.withinKpi).toBe(true);
      ids.r1 = r.body.id;
    });

    it('rejects impossible rows with readable messages', async () => {
      const bad = await c.http.post('/api/recruitment/requisitions').set(A()).send(req({ cvShortlistedDate: '2026-05-10', firstInterviewDate: '2026-05-08' }));
      expect(bad.status).toBe(400);
      expect(bad.body.message.join(' ')).toMatch(/1st interview date cannot be before cv shortlisted/i);
      expect((await c.http.post('/api/recruitment/requisitions').set(A()).send(req({ status: 'joined' }))).status).toBe(400);
      expect((await c.http.post('/api/recruitment/requisitions').set(A()).send(req({ departmentId: '00000000-0000-4000-8000-000000000000' }))).status).toBe(400);
      expect((await c.http.post('/api/recruitment/requisitions').set(A()).send(req({ vacancyQty: 0 }))).status).toBe(400);
    });

    it('tracks open positions and shows them as running', async () => {
      const r2 = await c.http.post('/api/recruitment/requisitions').set(A()).send(req({ requisitionDate: '2026-05-08', position: 'ERP Executive', critical: true, source: 'linkedin', status: 'pipeline', delayReason: 'skill_shortage', recruitmentOwner: 'HR Team' }));
      expect(r2.status).toBe(201);
      expect(r2.body.totalDaysLabel).toBe('Running');
      expect(r2.body.ageDays).toBeGreaterThan(30);
      ids.r2 = r2.body.id;
      const r3 = await c.http.post('/api/recruitment/requisitions').set(A()).send(req({ requisitionDate: '2026-05-10', position: 'HR Executive', source: 'referral', offerDate: '2026-05-20', offerDecision: 'rejected', status: 'pipeline', delayReason: 'salary_mismatch' }));
      expect(r3.status).toBe(201);
      ids.r3 = r3.body.id;
      const upd = await c.http.patch(`/api/recruitment/requisitions/${ids.r2}`).set(A()).send({ remarks: 'Urgent', delayReason: null });
      expect(upd.body.remarks).toBe('Urgent');
      expect(upd.body.delayReason).toBeNull();
    });

    it('lists, filters and searches', async () => {
      const all = await c.http.get('/api/recruitment/requisitions').set(A());
      expect(all.body.meta.total).toBe(3);
      expect((await c.http.get('/api/recruitment/requisitions?status=pipeline').set(A())).body.meta.total).toBe(2);
      expect((await c.http.get('/api/recruitment/requisitions?critical=true').set(A())).body.meta.total).toBe(1);
      expect((await c.http.get('/api/recruitment/requisitions?search=erp').set(A())).body.meta.total).toBe(1);
      expect((await c.http.get('/api/recruitment/requisitions?month=2026-05').set(A())).body.meta.total).toBe(3);
      expect((await c.http.get('/api/recruitment/requisitions?month=2026-06').set(A())).body.meta.total).toBe(0);
    });

    it('builds the monthly KPI dashboard like the HR sheet', async () => {
      const d = await c.http.get('/api/recruitment/dashboard?month=2026-05').set(A());
      expect(d.status).toBe(200);
      const k = Object.fromEntries(d.body.kpis.map((x: { key: string }) => [x.key, x]));
      expect(k.received.actual).toBe(3);
      expect(k.closed.actual).toBe(1);
      expect(k.timeToFill.actual).toBe(20);
      expect(k.timeToFill.label).toBe('Achieved');
      expect(k.acceptance.actual).toBe(50); // 1 accepted, 1 rejected in May
      expect(k.openCritical.actual).toBe(1);
      expect(d.body.aging).toHaveLength(4);
      expect(d.body.sources.map((s: { name: string }) => s.name).sort()).toEqual(['bdjobs', 'linkedin', 'referral']);
      expect(d.body.owners.find((o: { name: string }) => o.name === 'HR Team').open).toBe(1);
    });

    it('exports the tracker in HR\'s column layout', async () => {
      const ExcelJS = await import('exceljs');
      const r = await c.http.get('/api/recruitment/export').set(A()).buffer(true).parse((res: any, cb: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        const chunks: Buffer[] = [];
        res.on('data', (x: Buffer) => chunks.push(x));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      expect(r.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(r.body as never);
      const ws = wb.worksheets[0];
      expect(ws.getCell('A2').value).toBe('STANDARD RECRUITMENT KPI TRACKER FORMAT');
      expect(ws.getRow(4).values).toEqual(expect.arrayContaining(['REQUISITION DATE', 'OFFER ACCEPT/REJECT', 'TOTAL DAYS TO FILL', 'DELAY REASON']));
      expect(ws.getRow(4).cellCount).toBe(22);
      expect(ws.getRow(5).getCell(19).value).toBe('20 Days');
      expect(ws.getRow(5).getCell(20).value).toBe('Closed');
    });
  });

  describe('month-end review notes and permissions', () => {
    it('saves and reads review notes per module and month', async () => {
      const put = await c.http.put('/api/reviews/recruitment/2026-05').set(A()).send({ keyObservations: 'IT hiring delayed', correctiveActions: 'Build LinkedIn sourcing' });
      expect(put.status).toBe(200);
      const get = await c.http.get('/api/reviews/recruitment/2026-05').set(A());
      expect(get.body.keyObservations).toBe('IT hiring delayed');
      expect((await c.http.get('/api/reviews/recruitment/2026-06').set(A())).body.keyObservations).toBeNull();
      expect((await c.http.put('/api/reviews/bogus/2026-05').set(A()).send({})).status).toBe(400);
      expect((await c.http.put('/api/reviews/recruitment/2026-13').set(A()).send({})).status).toBe(400);
    });

    it('keeps the tracker HR-only', async () => {
      await c.createUser('hrexec', 'HR Executive');
      await c.createUser('staff', 'Employee', ids.ahmed);
      expect((await c.http.get('/api/recruitment/requisitions').set(bearer(c.tokens.hrexec))).status).toBe(200);
      expect((await c.http.get('/api/recruitment/requisitions').set(bearer(c.tokens.staff))).status).toBe(403);
      expect((await c.http.get('/api/reviews/recruitment/2026-05').set(bearer(c.tokens.staff))).status).toBe(403);
      expect((await c.http.patch('/api/settings/kpi').set(bearer(c.tokens.hrexec)).send({ values: {} })).status).toBe(403);
      await c.http.delete(`/api/recruitment/requisitions/${ids.r3}`).set(bearer(c.tokens.hrexec)).expect(204);
      expect((await c.http.get(`/api/recruitment/requisitions/${ids.r3}`).set(A())).status).toBe(404);
    });
  });
});
