import { Ctx, bearer, bootstrap } from './helpers';

describe('Training tracker (e2e)', () => {
  let c: Ctx;
  const ids: Record<string, string> = {};
  const A = () => bearer(c.admin);
  const emp = (key: string, dept: string, extra: object = {}) =>
    c.http.post('/api/employees').set(A()).send({ firstName: key, employmentType: 'permanent', joiningDate: '2025-01-10', departmentId: ids[dept], ...extra }).then((r) => {
      expect(r.status).toBe(201);
      ids[key] = r.body.id;
    });
  const session = (o: object) => c.http.post('/api/training/sessions').set(A()).send({ trainer: 'Internal HR', source: 'internal', nature: 'development', ...o });
  const enrol = (sid: string, employeeIds: string[]) => c.http.post(`/api/training/sessions/${sid}/participants`).set(A()).send({ employeeIds });
  const setPart = async (sid: string, empId: string, body: object) => {
    const d = await c.http.get(`/api/training/sessions/${sid}`).set(A());
    const p = d.body.participants.find((x: { employeeId: string }) => x.employeeId === empId);
    return c.http.patch(`/api/training/sessions/${sid}/participants/${p.id}`).set(A()).send(body);
  };

  beforeAll(async () => {
    c = await bootstrap();
    ids.sales = (await c.http.post('/api/departments').set(A()).send({ code: 'SAL', name: 'Sales' })).body.id;
    ids.it = (await c.http.post('/api/departments').set(A()).send({ code: 'IT', name: 'IT' })).body.id;
    await emp('a1', 'sales');
    await emp('a2', 'sales', { managerId: ids.a1 });
    await emp('a3', 'sales', { managerId: ids.a1 });
    await emp('a4', 'sales');
    await emp('b1', 'it');
    await emp('b2', 'it');
  });
  afterAll(() => c.close());

  describe('sessions and participants', () => {
    it('creates sessions with numbers and validates input', async () => {
      const s1 = await session({ topic: 'Fire Safety Awareness', category: 'safety', trainingDate: '2026-06-10', durationHours: 2, nature: 'mandatory', status: 'completed' });
      expect(s1.status).toBe(201);
      expect(s1.body.sessionNo).toBe('TRN-000001');
      ids.s1 = s1.body.id;
      const s2 = await session({ topic: 'Advanced Excel', category: 'technical', trainingDate: '2026-06-20', durationHours: 4, source: 'external', trainer: 'ABC Institute', status: 'completed', businessImpact: 'Faster monthly reporting' });
      ids.s2 = s2.body.id;
      const s3 = await session({ topic: 'Leadership Workshop', category: 'leadership', trainingDate: '2030-01-15', durationHours: 8 });
      ids.s3 = s3.body.id;
      expect(s3.body.status).toBe('planned');
      expect((await session({ topic: 'Bad', category: 'safety', trainingDate: '2030-01-15', durationHours: 2, status: 'completed' })).status).toBe(400); // future completion
      expect((await session({ topic: 'Zero', category: 'safety', trainingDate: '2026-06-10', durationHours: 0 })).status).toBe(400);
      expect((await session({ topic: 'X', category: 'nonsense', trainingDate: '2026-06-10', durationHours: 1 })).status).toBe(400);
    });

    it('enrols people individually, by department, and ignores duplicates', async () => {
      const all = await enrol(ids.s1, [ids.a1, ids.a2, ids.a3, ids.a4, ids.b1, ids.b2]);
      expect(all.body).toEqual({ added: 6, alreadyEnrolled: 0 });
      expect((await enrol(ids.s2, [ids.a1, ids.a2, ids.b1])).body.added).toBe(3);
      expect((await enrol(ids.s3, [ids.b1])).body.added).toBe(1);
      const byDept = await c.http.post(`/api/training/sessions/${ids.s3}/participants`).set(A()).send({ departmentId: ids.it });
      expect(byDept.body).toEqual({ added: 1, alreadyEnrolled: 1 });
      expect((await enrol(ids.s1, [ids.a1])).body).toEqual({ added: 0, alreadyEnrolled: 1 });
      expect((await enrol(ids.s1, ['00000000-0000-4000-8000-000000000000'])).status).toBe(400);
      expect((await c.http.post(`/api/training/sessions/${ids.s1}/participants`).set(A()).send({})).status).toBe(400);
    });

    it('records attendance and scores; evaluation is suggested from the gain', async () => {
      await setPart(ids.s1, ids.b2, { attendance: 'absent', preScore: 50 }).then((r) => {
        expect(r.status).toBe(200);
        expect(r.body.preScore).toBeNull(); // absentees have no scores
      });
      expect((await setPart(ids.s2, ids.a1, { preScore: 101 })).status).toBe(400);
      const a1 = await setPart(ids.s2, ids.a1, { preScore: 55, postScore: 76, feedbackScore: 90 });
      expect(a1.body.evaluation).toBe('good');
      const a2 = await setPart(ids.s2, ids.a2, { preScore: 50, postScore: 60, feedbackScore: 85 });
      expect(a2.body.evaluation).toBe('need_improvement');
      await setPart(ids.s2, ids.b1, { feedbackScore: 70, evaluation: 'average', remarks: 'Needs practice' });
      const detail = await c.http.get(`/api/training/sessions/${ids.s2}`).set(A());
      expect(detail.body.participants).toHaveLength(3);
      expect(detail.body.participants.find((p: { name: string }) => p.name === 'b1')).toMatchObject({ evaluation: 'average', remarks: 'Needs practice' });
    });

    it('only lets a planned session be deleted', async () => {
      expect((await c.http.delete(`/api/training/sessions/${ids.s1}`).set(A())).status).toBe(409);
      const tmp = await session({ topic: 'Temporary', category: 'other', trainingDate: '2030-02-01', durationHours: 1 });
      await c.http.delete(`/api/training/sessions/${tmp.body.id}`).set(A()).expect(204);
    });
  });

  describe('KPIs like the HR sheet (June 2026)', () => {
    it('builds the monthly dashboard', async () => {
      const d = await c.http.get('/api/training/dashboard?month=2026-06').set(A());
      expect(d.status).toBe(200);
      const k = Object.fromEntries(d.body.kpis.map((x: { key: string }) => [x.key, x]));
      expect(k.sessions.actual).toBe(2); // the planned session never counts
      expect(k.trained.actual).toBe(5); // b2 was absent
      expect(k.avgHours.actual).toBe(4.4); // (2h x 5 people + 4h x 3 people) / 5 trained
      expect(k.avgHours.light).toBe('red'); // 12 hours expected by June
      expect(k.mandatory.actual).toBe(83.3);
      expect(k.mandatory.light).toBe('red');
      expect(k.coverage.actual).toBe(83.3);
      expect(k.coverage.detail).toBe('5 of 6 employees');
      expect(k.internal.actual).toBe(1);
      expect(k.external.actual).toBe(1);
      expect(k.feedback.actual).toBe(81.7);
      expect(k.feedback.light).toBe('green');
      expect(d.body.totals).toEqual({ employees: 6, trainedYtd: 5, hoursYtd: 22 });
    });

    it('analyses departments, categories and effectiveness', async () => {
      const d = (await c.http.get('/api/training/dashboard?month=2026-06').set(A())).body;
      const sales = d.departments.find((x: { department: string }) => x.department === 'Sales');
      expect(sales).toMatchObject({ totalEmployees: 4, trained: 4, coveragePct: 100, totalHours: 16, avgHoursPerEmployee: 4, status: 'Good' });
      const it = d.departments.find((x: { department: string }) => x.department === 'IT');
      expect(it).toMatchObject({ totalEmployees: 2, trained: 1, coveragePct: 50, status: 'Critical', action: 'Immediate action' });
      expect(d.departments[0].department).toBe('IT'); // worst first
      expect(d.categories.find((x: { category: string }) => x.category === 'safety')).toMatchObject({ sessions: 1, participants: 5, hours: 10 });
      expect(d.categories.find((x: { category: string }) => x.category === 'technical')).toMatchObject({ sessions: 1, participants: 3, hours: 12, external: 1 });
      const ex = d.effectiveness.find((x: { topic: string }) => x.topic === 'Advanced Excel');
      expect(ex).toMatchObject({ participants: 3, feedbackScore: 81.7, avgGain: 15.5, knowledgeImprovement: 'Good', businessImpact: 'Faster monthly reporting', followUpRequired: false });
    });

    it('lists every employee against the 24-hour target', async () => {
      const r = await c.http.get('/api/training/employee-summary?month=2026-06').set(A());
      expect(r.body.target).toBe(24);
      expect(r.body.expected).toBe(12);
      expect(r.body.meta.total).toBe(6);
      expect(r.body.data[0]).toMatchObject({ name: 'b2', ytdHours: 0, gap: 24, light: 'red' });
      const a1 = r.body.data.find((x: { name: string }) => x.name === 'a1');
      expect(a1).toMatchObject({ monthHours: 6, ytdHours: 6, gap: 18, status: 'Behind' });
      const later = await c.http.get('/api/training/employee-summary?month=2026-01').set(A());
      expect(later.body.expected).toBe(2);
      expect((await c.http.get('/api/training/employee-summary?month=2026-06&departmentId=' + ids.it).set(A())).body.meta.total).toBe(2);
    });

    it('re-rates when HR changes the target', async () => {
      await c.http.patch('/api/settings/kpi').set(A()).send({ values: { 'training.annualHoursTarget': 8 } }).expect(200);
      const r = await c.http.get('/api/training/employee-summary?month=2026-06').set(A());
      expect(r.body.data.find((x: { name: string }) => x.name === 'a1')).toMatchObject({ ytdHours: 6, light: 'green' }); // 4 hours expected by June
      await c.http.patch('/api/settings/kpi').set(A()).send({ values: { 'training.annualHoursTarget': 24 } }).expect(200);
    });
  });

  describe('access and export', () => {
    beforeAll(async () => {
      await c.createUser('staff', 'Employee', ids.a2);
      await c.createUser('mgr', 'Line Manager', ids.a1);
      await c.createUser('hrexec', 'HR Executive');
    });

    it('lets employees see only their own training', async () => {
      const list = await c.http.get('/api/training/sessions').set(bearer(c.tokens.staff));
      expect(list.body.data.map((s: { topic: string }) => s.topic).sort()).toEqual(['Advanced Excel', 'Fire Safety Awareness']);
      expect((await c.http.get(`/api/training/sessions/${ids.s3}`).set(bearer(c.tokens.staff))).status).toBe(404);
      const detail = await c.http.get(`/api/training/sessions/${ids.s1}`).set(bearer(c.tokens.staff));
      expect(detail.body.participants).toHaveLength(1); // not their colleagues
      const sum = await c.http.get('/api/training/employee-summary?month=2026-06').set(bearer(c.tokens.staff));
      expect(sum.body.data.map((x: { name: string }) => x.name)).toEqual(['a2']);
    });

    it('lets a manager see their team and nobody else', async () => {
      const sum = await c.http.get('/api/training/employee-summary?month=2026-06').set(bearer(c.tokens.mgr));
      expect(sum.body.data.map((x: { name: string }) => x.name).sort()).toEqual(['a1', 'a2', 'a3']);
      const dash = await c.http.get('/api/training/dashboard?month=2026-06').set(bearer(c.tokens.mgr));
      expect(dash.body.totals).toEqual({ employees: 3, trainedYtd: 3, hoursYtd: 14 }); // 3 people x 2h safety + 2 people x 4h Excel; nobody else's hours leak in
      const own = await c.http.get('/api/training/dashboard?month=2026-06').set(bearer(c.tokens.staff));
      expect(own.body.totals).toEqual({ employees: 1, trainedYtd: 1, hoursYtd: 6 });
    });

    it('restricts writing to HR', async () => {
      expect((await c.http.post('/api/training/sessions').set(bearer(c.tokens.staff)).send({})).status).toBe(403);
      expect((await c.http.post('/api/training/sessions').set(bearer(c.tokens.mgr)).send({})).status).toBe(403);
      expect((await c.http.get('/api/training/export').set(bearer(c.tokens.mgr))).status).toBe(403);
      const ok = await c.http.post('/api/training/sessions').set(bearer(c.tokens.hrexec)).send({ topic: 'Safety refresher', category: 'safety', trainingDate: '2026-07-01', durationHours: 1, trainer: 'HR', source: 'internal', nature: 'mandatory' });
      expect(ok.status).toBe(201);
    });

    it('exports the tracker in the HR layout', async () => {
      const ExcelJS = await import('exceljs');
      const r = await c.http.get('/api/training/export?month=2026-06').set(A()).buffer(true).parse((res: any, cb: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        const chunks: Buffer[] = [];
        res.on('data', (x: Buffer) => chunks.push(x));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      expect(r.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(r.body as never);
      const ws = wb.worksheets[0];
      expect(ws.getCell('A2').value).toBe('STANDARD TRAINING TRACKER FORMAT');
      expect(ws.getRow(4).cellCount).toBe(19);
      expect(ws.rowCount - 4).toBe(9); // 6 attendees of the safety session + 3 of Excel
      const absent = ws.getRows(5, ws.rowCount)!.find((row) => row.getCell(3).value === 'b2')!;
      expect(absent.getCell(15).value).toBe('Absent');
    });
  });
});
