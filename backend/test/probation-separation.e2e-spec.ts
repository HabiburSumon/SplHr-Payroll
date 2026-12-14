import { Ctx, FINAL_PW, bearer, bootstrap } from './helpers';

const AREAS = ['jobKnowledge', 'workQuality', 'communicationSkill', 'attendanceDiscipline', 'teamwork', 'learningAbility', 'initiative', 'overallPerformance'];
const ratings = (n = 4) => Object.fromEntries(AREAS.map((a) => [a, { rating: n, comment: a === 'teamwork' ? 'Good collaborator' : undefined }]));
const todayStr = () => new Date().toISOString().slice(0, 10);
const addDay = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

describe('Probation tracker and separations (e2e)', () => {
  let c: Ctx;
  const ids: Record<string, string> = {};
  const recs: Record<string, string> = {};
  const A = () => bearer(c.admin);
  const mkEmp = (body: object) => c.http.post('/api/employees').set(A()).send({ employmentType: 'probation', joiningDate: '2026-01-10', departmentId: ids.sales, ...body });
  const record = async (key: string) => (await c.http.get(`/api/probation/by-employee/${ids[key]}`).set(A())).body;

  beforeAll(async () => {
    c = await bootstrap();
    ids.sales = (await c.http.post('/api/departments').set(A()).send({ code: 'SAL', name: 'Sales' })).body.id;
    ids.it = (await c.http.post('/api/departments').set(A()).send({ code: 'IT', name: 'IT' })).body.id;
    ids.mia = (await mkEmp({ firstName: 'Mia', employmentType: 'permanent', workEmail: 'mia@corp.test' })).body.id;
    ids.nora = (await mkEmp({ firstName: 'Nora', employmentType: 'permanent', departmentId: ids.it })).body.id;
    for (const [k, name, join] of [['pia', 'Pia', '2026-01-10'], ['rex', 'Rex', '2026-01-14'], ['tom', 'Tom', '2026-01-20'], ['uma', 'Uma', '2026-01-25'], ['quin', 'Quin', '2026-02-15']] as const) {
      const r = await mkEmp({ firstName: name, joiningDate: join, managerId: ids.mia });
      expect(r.status).toBe(201);
      ids[k] = r.body.id;
    }
  });
  afterAll(() => c.close());

  describe('automatic probation records', () => {
    it('creates one per probationer with the HR period rule (10 Jan + 6 months ends 9 Jul)', async () => {
      const list = await c.http.get('/api/probation/records?limit=50').set(A());
      expect(list.body.meta.total).toBe(5);
      const pia = list.body.data.find((r: { name: string }) => r.name === 'Pia');
      expect(pia).toMatchObject({ probationPeriod: '6 Months', originalEndDate: '2026-07-09', endDate: '2026-07-09', evaluationReceived: 'Pending', finalDecisionLabel: 'Pending' });
      recs.pia = pia.id;
      for (const n of ['rex', 'tom', 'uma', 'quin']) recs[n] = (await record(n)).id;
      expect((await record('quin')).endDate).toBe('2026-08-14');
    });

    it('starts tracking when someone is moved onto probation, and backfills on request', async () => {
      const wes = await mkEmp({ firstName: 'Wes', employmentType: 'permanent', joiningDate: '2026-09-01' });
      expect((await c.http.get(`/api/probation/by-employee/${wes.body.id}`).set(A())).status).toBe(404);
      await c.http.patch(`/api/employees/${wes.body.id}`).set(A()).send({ employmentType: 'probation' }).expect(200);
      const r = await c.http.get(`/api/probation/by-employee/${wes.body.id}`).set(A());
      expect(r.body.endDate).toBe('2027-02-28'); // 1 Sep + 6 months - 1 day
      // a pre-existing probationer without a record (simulating data from before this release)
      const old = await mkEmp({ firstName: 'Old', joiningDate: '2026-08-01' });
      await c.ds.query('DELETE FROM probation_records WHERE employee_id = $1', [old.body.id]);
      const sync = await c.http.post('/api/probation/sync').set(A());
      expect(sync.body.created).toBe(1);
      expect((await c.http.post('/api/probation/sync').set(A())).body.created).toBe(0);
    });
  });

  describe('manager evaluation and access', () => {
    beforeAll(async () => {
      await c.createUser('mia', 'Line Manager', ids.mia);
      await c.createUser('nora', 'Line Manager', ids.nora);
      await c.createUser('hrexec', 'HR Executive');
      await c.createUser('staffpia', 'Employee', ids.pia);
    });

    it('lets a manager see only their own probationers', async () => {
      const mine = await c.http.get('/api/probation/records?limit=50').set(bearer(c.tokens.mia));
      expect(mine.body.data.map((r: { name: string }) => r.name).sort()).toEqual(['Pia', 'Quin', 'Rex', 'Tom', 'Uma']);
      expect((await c.http.get('/api/probation/records?limit=50').set(bearer(c.tokens.nora))).body.meta.total).toBe(0);
      expect((await c.http.get(`/api/probation/records/${recs.pia}`).set(bearer(c.tokens.nora))).status).toBe(404);
      expect((await c.http.get('/api/probation/records').set(bearer(c.tokens.staffpia))).status).toBe(403);
    });

    it('validates the evaluation form', async () => {
      const post = (token: string, body: object) => c.http.post(`/api/probation/records/${recs.pia}/evaluations`).set(bearer(token)).send(body);
      const partial = { ...ratings() };
      delete (partial as Record<string, unknown>).initiative;
      expect((await post(c.tokens.mia, { ratings: partial, recommendation: 'confirm' })).status).toBe(400);
      expect((await post(c.tokens.mia, { ratings: ratings(6), recommendation: 'confirm' })).status).toBe(400);
      expect((await post(c.tokens.mia, { ratings: { ...ratings(), bogus: { rating: 3 } }, recommendation: 'confirm' })).status).toBe(400);
      expect((await post(c.tokens.mia, { ratings: ratings(), recommendation: 'maybe' })).status).toBe(400);
    });

    it('accepts an evaluation from the reporting manager and marks it received', async () => {
      const ok = await c.http.post(`/api/probation/records/${recs.pia}/evaluations`).set(bearer(c.tokens.mia)).send({ ratings: ratings(4), recommendation: 'confirm' });
      expect(ok.status).toBe(201);
      expect(ok.body.evaluationReceived).toBe('Yes');
      expect(ok.body.evaluations).toHaveLength(1);
      expect(ok.body.evaluations[0].ratings.teamwork).toEqual({ rating: 4, comment: 'Good collaborator' });
    });

    it('refuses evaluations from people who are not the manager, but allows HR', async () => {
      const as = (token: string) => c.http.post(`/api/probation/records/${recs.rex}/evaluations`).set(bearer(token)).send({ ratings: ratings(3), recommendation: 'extend' });
      expect((await as(c.tokens.nora)).status).toBe(404); // cannot even see the record
      expect((await as(c.tokens.staffpia)).status).toBe(403);
      expect((await as(c.tokens.hrexec)).status).toBe(201);
    });
  });

  describe('confirm, extend, terminate', () => {
    it('requires an evaluation before a decision unless HR gives a reason', async () => {
      const r = await c.http.post(`/api/probation/records/${recs.quin}/decision`).set(A()).send({ decision: 'confirm' });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('EVALUATION_REQUIRED');
      expect((await c.http.post(`/api/probation/records/${recs.quin}/decision`).set(A()).send({ decision: 'confirm', overrideReason: 'x' })).status).toBe(400);
    });

    it('confirmation makes the employee permanent and writes history', async () => {
      const r = await c.http.post(`/api/probation/records/${recs.pia}/decision`).set(A()).send({ decision: 'confirm', date: '2026-07-05' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ status: 'confirmed', confirmationStatus: 'Confirmed', confirmationDate: '2026-07-05', finalDecisionLabel: 'Permanent' });
      const emp = await c.http.get(`/api/employees/${ids.pia}`).set(A());
      expect(emp.body).toMatchObject({ employmentType: 'permanent', confirmationDate: '2026-07-05' });
      const hist = await c.http.get(`/api/employees/${ids.pia}/history`).set(A());
      expect(hist.body.map((h: { field: string }) => h.field)).toEqual(expect.arrayContaining(['employmentType', 'confirmationDate']));
      expect((await c.http.post(`/api/probation/records/${recs.pia}/decision`).set(A()).send({ decision: 'confirm' })).status).toBe(400); // already ended
    });

    it('confirms without an evaluation only with an override reason, and records it', async () => {
      const r = await c.http.post(`/api/probation/records/${recs.quin}/decision`).set(A()).send({ decision: 'confirm', date: '2026-08-10', overrideReason: 'Manager on leave, HR verified performance' });
      expect(r.status).toBe(200);
      expect(r.body.remarks).toMatch(/Decided without evaluation/);
    });

    it('extends probation, moves the end date and asks for a fresh evaluation', async () => {
      const bad = await c.http.post(`/api/probation/records/${recs.rex}/decision`).set(A()).send({ decision: 'extend', date: '2026-07-10' });
      expect(bad.status).toBe(400); // months and reason missing
      const r = await c.http.post(`/api/probation/records/${recs.rex}/decision`).set(A()).send({ decision: 'extend', date: '2026-07-10', extensionMonths: 3, reason: 'Performance Improvement Needed' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ status: 'extended', endDate: '2026-10-13', originalEndDate: '2026-07-13', extensionPeriod: '3 Months', extensionReason: 'Performance Improvement Needed', evaluationReceived: 'Pending' });
      expect((await c.http.get(`/api/employees/${ids.rex}`).set(A())).body.probationEndDate).toBe('2026-10-13');
      const again = await c.http.post(`/api/probation/records/${recs.rex}/decision`).set(A()).send({ decision: 'confirm' });
      expect(again.status).toBe(409); // the old evaluation does not count for the new cycle
    });

    it('terminating probation records an involuntary separation and puts the employee on notice', async () => {
      await c.http.post(`/api/probation/records/${recs.tom}/evaluations`).set(A()).send({ ratings: ratings(2), recommendation: 'terminate' }).expect(201);
      const r = await c.http.post(`/api/probation/records/${recs.tom}/decision`).set(A()).send({ decision: 'terminate', date: '2026-07-18', lastWorkingDate: '2026-07-31', reason: 'Did not meet expectations' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ status: 'terminated', closedOn: '2026-07-18', finalDecisionLabel: 'Terminated' });
      const seps = await c.http.get('/api/separations?search=Tom').set(A());
      expect(seps.body.data[0]).toMatchObject({ exitCategory: 'involuntary', reasonForLeaving: 'terminated_during_probation', status: 'accepted', lastWorkingDate: '2026-07-31' });
      expect((await c.http.get(`/api/employees/${ids.tom}`).set(A())).body.status).toBe('on_notice');
    });
  });

  describe('separations', () => {
    it('records an HR-entered resignation during probation and ends the probation episode', async () => {
      const s = await c.http.post('/api/separations').set(A()).send({
        employeeId: ids.uma, resignationDate: '2026-07-12', lastWorkingDate: '2026-08-11', reasonForLeaving: 'better_opportunity', exitCategory: 'voluntary',
        replacementRequired: true, criticalPosition: false, exitInterviewCompleted: true, remarks: 'Joining a competitor',
      });
      expect(s.status).toBe(201);
      expect(s.body).toMatchObject({ status: 'accepted', lengthOfService: '6 Months', snapshot: { employeeNo: expect.stringMatching(/^EMP-/), department: 'Sales', manager: 'Mia' } });
      const prob = await record('uma');
      expect(prob).toMatchObject({ status: 'resigned', confirmationStatus: 'Resigned During Probation', closedOn: '2026-07-12' });
      const dup = await c.http.post('/api/separations').set(A()).send({ employeeId: ids.uma, resignationDate: '2026-07-13', lastWorkingDate: '2026-08-12', reasonForLeaving: 'personal_reason', exitCategory: 'voluntary' });
      expect(dup.status).toBe(409);
      expect((await c.http.post('/api/separations').set(A()).send({ employeeId: ids.nora, resignationDate: '2026-07-13', lastWorkingDate: '2026-07-01', reasonForLeaving: 'personal_reason', exitCategory: 'voluntary' })).status).toBe(400);
    });

    it('lets an employee submit a resignation; HR can reject it and probation resumes', async () => {
      const vic = await mkEmp({ firstName: 'Vic', joiningDate: '2026-09-01', workEmail: 'vic@corp.test' });
      ids.vic = vic.body.id;
      await c.createUser('vic', 'Employee', ids.vic);
      const sub = await c.http.post('/api/separations/resign').set(bearer(c.tokens.vic)).send({ reasonForLeaving: 'higher_studies', remarks: 'Going abroad' });
      expect(sub.status).toBe(201);
      expect(sub.body).toMatchObject({ status: 'submitted', exitCategory: 'voluntary', resignationDate: todayStr(), lastWorkingDate: addDay(todayStr(), 30) });
      expect((await record('vic')).status).toBe('resigned');
      expect((await c.http.get(`/api/employees/${ids.vic}`).set(A())).body.status).toBe('active'); // not yet accepted
      expect((await c.http.post('/api/separations/resign').set(bearer(c.tokens.vic)).send({ reasonForLeaving: 'other' })).status).toBe(409);
      expect((await c.http.get('/api/separations').set(bearer(c.tokens.vic))).status).toBe(403); // employees see only their own via /mine
      expect((await c.http.get('/api/separations/mine').set(bearer(c.tokens.vic))).body).toHaveLength(1);

      const rej = await c.http.post(`/api/separations/${sub.body.id}/reject`).set(A()).send({ reason: 'Retention discussion successful' });
      expect(rej.body.status).toBe('rejected');
      expect((await record('vic')).status).toBe('under_probation'); // probation resumes
    });

    it('accepting puts the employee on notice; withdrawing restores them', async () => {
      const sub = await c.http.post('/api/separations/resign').set(bearer(c.tokens.vic)).send({ reasonForLeaving: 'relocation' });
      await c.http.post(`/api/separations/${sub.body.id}/accept`).set(A()).send({ lastWorkingDate: addDay(todayStr(), 20) }).expect(200);
      expect((await c.http.get(`/api/employees/${ids.vic}`).set(A())).body.status).toBe('on_notice');
      expect((await c.http.post(`/api/separations/${sub.body.id}/complete`).set(A())).status).toBe(400); // last working day not reached
      await c.http.post(`/api/separations/${sub.body.id}/withdraw`).set(bearer(c.tokens.vic)).expect(200); // the employee may withdraw
      expect((await c.http.get(`/api/employees/${ids.vic}`).set(A())).body.status).toBe('active');
      expect((await record('vic')).status).toBe('under_probation');
    });

    it('completes due separations: employee separated and login switched off', async () => {
      const past = addDay(todayStr(), -1);
      const s = await c.http.post('/api/separations').set(A()).send({ employeeId: ids.nora, resignationDate: addDay(past, -30), lastWorkingDate: past, reasonForLeaving: 'career_growth', exitCategory: 'voluntary', criticalPosition: true });
      expect(s.status).toBe(201);
      expect((await c.http.get('/api/employees').set(bearer(c.tokens.nora))).status).toBe(200);
      const run = await c.http.post('/api/separations/complete-due').set(A());
      expect(run.body.completed).toBeGreaterThanOrEqual(1);
      expect((await c.http.get(`/api/employees/${ids.nora}`).set(A())).body.status).toBe('separated');
      expect((await c.http.get('/api/employees').set(bearer(c.tokens.nora))).status).toBe(401); // login is dead
      expect((await c.login('nora@test.local', FINAL_PW)).status).toBe(401);
      const done = await c.http.get(`/api/separations?search=Nora`).set(A());
      expect(done.body.data[0]).toMatchObject({ status: 'completed', completedOn: todayStr() });
    });

    it('will not complete someone who still heads a department', async () => {
      const boss = await mkEmp({ firstName: 'Boss', employmentType: 'permanent', departmentId: ids.it });
      await c.http.patch(`/api/departments/${ids.it}`).set(A()).send({ headEmployeeId: boss.body.id }).expect(200);
      const past = addDay(todayStr(), -2);
      await c.http.post('/api/separations').set(A()).send({ employeeId: boss.body.id, resignationDate: addDay(past, -10), lastWorkingDate: past, reasonForLeaving: 'retirement', exitCategory: 'voluntary' }).expect(201);
      const run = await c.http.post('/api/separations/complete-due').set(A());
      expect(run.body.failed.length).toBe(1);
      expect(run.body.failed[0].reason).toMatch(/heads a department/);
      expect((await c.http.get(`/api/employees/${boss.body.id}`).set(A())).body.status).toBe('on_notice');
    });

    it('records historical exits that already happened', async () => {
      const old = await mkEmp({ firstName: 'Ola', employmentType: 'permanent', joiningDate: '2024-01-10' });
      const r = await c.http.post('/api/separations').set(A()).send({ employeeId: old.body.id, resignationDate: '2026-05-05', lastWorkingDate: '2026-06-04', reasonForLeaving: 'better_opportunity', exitCategory: 'voluntary', status: 'completed', exitInterviewCompleted: true });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ status: 'completed', lengthOfService: '2 Years 4 Months' });
      expect((await c.http.get(`/api/employees/${old.body.id}`).set(A())).body.status).toBe('separated');
    });
  });

  describe('dashboards, exports and permissions', () => {
    it('builds the July probation dashboard', async () => {
      const d = await c.http.get('/api/probation/dashboard?month=2026-07').set(A());
      expect(d.status).toBe(200);
      const k = Object.fromEntries(d.body.kpis.map((x: { key: string }) => [x.key, x]));
      expect(k.due.actual).toBe(4); // Pia, Rex, Tom, Uma end in July
      expect(k.confirmed.detail).toBe('1 of 4');
      expect(k.confirmed.actual).toBe(25);
      expect(k.confirmed.light).toBe('red');
      expect(k.extensions.actual).toBe(1);
      expect(k.terminated.actual).toBe(1);
      expect(k.resigned.actual).toBe(1);
      const sales = d.body.departments.find((x: { department: string }) => x.department === 'Sales');
      expect(sales).toMatchObject({ due: 4, confirmed: 1, extended: 1 });
      expect(d.body.extensions[0]).toMatchObject({ name: 'Rex', months: 3, reason: 'Performance Improvement Needed' });
      expect(d.body.insights.maxExtensionsDepartment).toEqual({ name: 'Sales', count: 1 });
      const asManager = await c.http.get('/api/probation/dashboard?month=2026-07').set(bearer(c.tokens.mia));
      expect(asManager.status).toBe(200); // managers get a dashboard of their own team
      expect((await c.http.get('/api/probation/dashboard').set(bearer(c.tokens.nora))).status).toBe(401);
    });

    it('builds separation analytics', async () => {
      const a = await c.http.get('/api/separations/analytics?month=2026-12').set(A());
      expect(a.status).toBe(200);
      expect(a.body.ytd.exits).toBeGreaterThanOrEqual(4); // Ola, Tom, Uma, Nora and the one still on notice
      expect(a.body.reasons.map((r: { reason: string }) => r.reason)).toEqual(expect.arrayContaining(['better_opportunity']));
      expect(a.body.trend).toHaveLength(12);
      expect(a.body.ytd.attritionRatePct).toBeGreaterThan(0);
    });

    it('exports both trackers in the HR layouts', async () => {
      const ExcelJS = await import('exceljs');
      const get = async (path: string) => {
        const r = await c.http.get(path).set(A()).buffer(true).parse((res: any, cb: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
          const chunks: Buffer[] = [];
          res.on('data', (x: Buffer) => chunks.push(x));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
        expect(r.status).toBe(200);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(r.body as never);
        return wb.worksheets[0];
      };
      const p = await get('/api/probation/export');
      expect(p.getCell('A2').value).toBe('STANDARD PROBATION ASSESSMENT & CONFIRMATION TRACKER');
      expect(p.getRow(4).cellCount).toBe(18);
      const pia = p.getRows(5, p.rowCount)!.find((r) => r.getCell(3).value === 'Pia')!;
      expect(pia.getCell(13).value).toBe('Confirmed');
      expect(pia.getCell(17).value).toBe('Permanent');
      const s = await get('/api/separations/export');
      expect(s.getRow(4).cellCount).toBe(19);
      expect(s.getRow(4).getCell(12).value).toBe('LENGTH OF SERVICE');
      const ola = s.getRows(5, s.rowCount)!.find((r) => String(r.getCell(3).value) === 'Ola')!;
      expect(ola.getCell(12).value).toBe('2 Years 4 Months');
      expect(ola.getCell(15).value).toBe('Voluntary');
    });

    it('keeps HR trackers away from staff and managers', async () => {
      expect((await c.http.get('/api/separations/analytics').set(bearer(c.tokens.mia))).status).toBe(403);
      expect((await c.http.post('/api/separations').set(bearer(c.tokens.mia)).send({})).status).toBe(403);
      expect((await c.http.get('/api/probation/export').set(bearer(c.tokens.mia))).status).toBe(403);
      expect((await c.http.post(`/api/probation/records/${recs.rex}/decision`).set(bearer(c.tokens.mia)).send({ decision: 'confirm' })).status).toBe(403);
    });
  });
});
