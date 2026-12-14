import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as ExcelJS from 'exceljs';
import request from 'supertest';
import type { Response } from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { buildDataSourceOptions } from '../src/database/typeorm.config';
import { seed } from '../src/database/seeds/seed';

const ADMIN = 'admin@test.local';
const ADMIN_PW = 'Adm1n!Passw0rd#9';
const TEMP_PW = 'Temp!Passw0rd#1';
const FINAL_PW = 'Final!Passw0rd#1';

describe('HR & Payroll foundation (e2e, real PostgreSQL)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let http: ReturnType<typeof request>;
  let admin: string;
  const roleId: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};

  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const cookieOf = (res: Response) =>
    ((res.headers['set-cookie'] as unknown as string[]) ?? []).find((c) => c.startsWith('refresh_token='))?.split(';')[0] ?? '';

  async function login(email: string, password: string) {
    return http.post('/api/auth/login').send({ email, password });
  }
  async function activate(email: string, from: string, to: string) {
    const l = await login(email, from);
    expect(l.status).toBe(200);
    expect(l.body.mustChangePassword).toBe(true);
    const c = await http.post('/api/auth/change-password').set(bearer(l.body.accessToken)).send({ currentPassword: from, newPassword: to });
    expect(c.status).toBe(200);
    return c.body.accessToken as string;
  }
  async function createUser(key: string, role: string, employeeId?: string) {
    const email = `${key}@test.local`;
    const r = await http.post('/api/users').set(bearer(admin)).send({ email, roleIds: [roleId[role]], employeeId, password: TEMP_PW });
    expect(r.status).toBe(201);
    tokens[key] = await activate(email, TEMP_PW, FINAL_PW);
  }
  const emp = (body: Record<string, unknown>) =>
    http.post('/api/employees').set(bearer(admin)).send({ employmentType: 'permanent', joiningDate: '2026-01-15', ...body });

  beforeAll(async () => {
    const opts = buildDataSourceOptions(process.env);
    ds = new DataSource(opts);
    await ds.initialize();
    await ds.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await ds.runMigrations({ transaction: 'each' });
    await seed(ds, { adminEmail: ADMIN, adminPassword: ADMIN_PW });

    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app?.close();
    await ds?.destroy();
  });

  // ------------------------------------------------------------------ auth
  describe('authentication', () => {
    it('rejects unauthenticated requests', async () => {
      expect((await http.get('/api/employees')).status).toBe(401);
      expect((await http.get('/api/health/ready')).status).toBe(200);
    });

    it('returns a generic error for wrong email or password', async () => {
      const a = await login(ADMIN, 'wrong-password');
      const b = await login('nobody@test.local', 'whatever1!A');
      expect(a.status).toBe(401);
      expect(b.status).toBe(401);
      expect(a.body.message).toBe(b.body.message);
    });

    it('forces a password change on first login, then unlocks the API', async () => {
      const l = await login(ADMIN, ADMIN_PW);
      expect(l.status).toBe(200);
      expect(l.body.mustChangePassword).toBe(true);
      expect(cookieOf(l)).toContain('refresh_token=');
      expect(String(l.headers['set-cookie'])).toMatch(/HttpOnly/i);

      const blocked = await http.get('/api/employees').set(bearer(l.body.accessToken));
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

      const weak = await http.post('/api/auth/change-password').set(bearer(l.body.accessToken)).send({ currentPassword: ADMIN_PW, newPassword: 'short' });
      expect(weak.status).toBe(400);
      expect(weak.body.code).toBe('WEAK_PASSWORD');

      const ok = await http.post('/api/auth/change-password').set(bearer(l.body.accessToken)).send({ currentPassword: ADMIN_PW, newPassword: FINAL_PW });
      expect(ok.status).toBe(200);
      admin = ok.body.accessToken;
      expect((await http.get('/api/employees').set(bearer(admin))).status).toBe(200);
      expect((await login(ADMIN, ADMIN_PW)).status).toBe(401); // old password is dead
    });

    it('rotates refresh tokens and revokes the family when one is replayed', async () => {
      const l = await login(ADMIN, FINAL_PW);
      const c1 = cookieOf(l);
      const r1 = await http.post('/api/auth/refresh').set('Cookie', c1);
      expect(r1.status).toBe(200);
      const c2 = cookieOf(r1);
      expect(c2).not.toBe(c1);

      const replay = await http.post('/api/auth/refresh').set('Cookie', c1);
      expect(replay.status).toBe(401);
      const afterReplay = await http.post('/api/auth/refresh').set('Cookie', c2);
      expect(afterReplay.status).toBe(401); // whole family revoked
    });

    it('logout revokes the session', async () => {
      const l = await login(ADMIN, FINAL_PW);
      const c = cookieOf(l);
      await http.post('/api/auth/logout').set('Cookie', c).expect(204);
      expect((await http.post('/api/auth/refresh').set('Cookie', c)).status).toBe(401);
    });
  });

  // ----------------------------------------------------------------- roles
  describe('roles, users and lockout', () => {
    it('lists seeded system roles', async () => {
      const r = await http.get('/api/roles').set(bearer(admin));
      expect(r.status).toBe(200);
      for (const role of r.body) roleId[role.name] = role.id;
      expect(Object.keys(roleId)).toEqual(expect.arrayContaining(['Super Admin', 'HR Manager', 'HR Executive', 'Department Head', 'Line Manager', 'Employee']));
    });

    it('locks an account after repeated failures, even for the right password', async () => {
      await createUser('locktest', 'Employee');
      for (let i = 0; i < 5; i++) expect((await login('locktest@test.local', 'Wrong!Passw0rd#1')).status).toBe(401);
      const locked = await login('locktest@test.local', FINAL_PW);
      expect(locked.status).toBe(423);
      expect(locked.body.code).toBe('ACCOUNT_LOCKED');
      const users = await http.get('/api/users?search=locktest').set(bearer(admin));
      expect(users.body.data[0].lockedUntil).not.toBeNull();
      await http.post(`/api/users/${users.body.data[0].id}/unlock`).set(bearer(admin)).expect(200);
      expect((await login('locktest@test.local', FINAL_PW)).status).toBe(200); // admin unlock works
    });

    it('never lets the last Super Admin be removed or deactivate themselves', async () => {
      const users = await http.get('/api/users').set(bearer(admin));
      const me = users.body.data.find((u: { email: string }) => u.email === ADMIN);
      const self = await http.patch(`/api/users/${me.id}`).set(bearer(admin)).send({ status: 'inactive' });
      expect(self.status).toBe(400);
      const strip = await http.patch(`/api/users/${me.id}`).set(bearer(admin)).send({ roleIds: [roleId['HR Executive']] });
      expect(strip.status).toBe(400);
      expect(strip.body.message).toMatch(/Super Admin/);
    });

    it('protects the Super Admin role and rejects unknown permissions', async () => {
      const edit = await http.patch(`/api/roles/${roleId['Super Admin']}`).set(bearer(admin)).send({ permissions: ['employee:read'] });
      expect(edit.status).toBe(400);
      const bad = await http.post('/api/roles').set(bearer(admin)).send({ name: 'Ghost', dataScope: 'own', permissions: ['nothing:here'] });
      expect(bad.status).toBe(400);
      const good = await http.post('/api/roles').set(bearer(admin)).send({ name: 'Auditor', dataScope: 'all', permissions: ['audit:read'] });
      expect(good.status).toBe(201);
      await http.delete(`/api/roles/${good.body.id}`).set(bearer(admin)).expect(204);
    });
  });

  // ----------------------------------------------------- org structure + HR
  describe('departments, designations and employees', () => {
    it('builds the organisation', async () => {
      const fin = await http.post('/api/departments').set(bearer(admin)).send({ code: 'fin', name: 'Finance', costCenter: 'CC-100' });
      expect(fin.status).toBe(201);
      expect(fin.body.code).toBe('FIN');
      ids.fin = fin.body.id;
      const acc = await http.post('/api/departments').set(bearer(admin)).send({ code: 'ACC', name: 'Accounts', parentId: ids.fin });
      ids.acc = acc.body.id;
      const hr = await http.post('/api/departments').set(bearer(admin)).send({ code: 'HR', name: 'Human Resources' });
      ids.hr = hr.body.id;
      expect((await http.post('/api/departments').set(bearer(admin)).send({ code: 'FIN', name: 'Dup' })).status).toBe(409);

      const grades = await http.get('/api/grades').set(bearer(admin));
      ids.g5 = grades.body.find((g: { code: string }) => g.code === 'G5').id;
      const d1 = await http.post('/api/designations').set(bearer(admin)).send({ name: 'Accountant', departmentId: ids.acc, gradeId: ids.g5 });
      expect(d1.status).toBe(201);
      ids.accountant = d1.body.id;
      const d2 = await http.post('/api/designations').set(bearer(admin)).send({ name: 'HR Officer', departmentId: ids.hr });
      ids.hrOfficer = d2.body.id;
    });

    it('creates employees with auto numbers, validation and defaults from the designation', async () => {
      const hana = await emp({ firstName: 'Hana', lastName: 'Akter', workEmail: 'hana@corp.test', departmentId: ids.fin });
      expect(hana.status).toBe(201);
      expect(hana.body.employeeNo).toBe('EMP-000001');
      ids.hana = hana.body.id;

      const manik = await emp({ firstName: 'Manik', workEmail: 'manik@corp.test', departmentId: ids.acc, designationId: ids.accountant, managerId: ids.hana });
      expect(manik.body.employeeNo).toBe('EMP-000002');
      expect(manik.body.gradeId).toBe(ids.g5); // inherited from the designation
      ids.manik = manik.body.id;

      const emon = await emp({ firstName: 'Emon', workEmail: 'emon@corp.test', departmentId: ids.acc, designationId: ids.accountant, managerId: ids.manik });
      ids.emon = emon.body.id;
      const eva = await emp({ firstName: 'Eva', workEmail: 'eva@corp.test', departmentId: ids.hr, designationId: ids.hrOfficer });
      ids.eva = eva.body.id;

      expect((await emp({ firstName: '', joiningDate: 'nope' })).status).toBe(400);
      expect((await emp({ firstName: 'X', unknownField: 1 })).status).toBe(400); // whitelist
      expect((await emp({ firstName: 'Dup', workEmail: 'hana@corp.test' })).status).toBe(409);
      expect((await emp({ firstName: 'Bad', departmentId: ids.hr, designationId: ids.accountant })).status).toBe(400);
    });

    it('encrypts NID and bank numbers at rest and masks them without permission', async () => {
      const made = await emp({ firstName: 'Sara', workEmail: 'sara@corp.test', nid: '1234567890123', bankAccountNumber: '0123456789' });
      expect(made.status).toBe(201);
      ids.sara = made.body.id;
      expect(made.body.nidEncrypted).toBeUndefined();

      const raw = await ds.query('SELECT nid_encrypted, nid_hash, bank_account_number_encrypted FROM employees WHERE id = $1', [ids.sara]);
      expect(raw[0].nid_encrypted).toMatch(/^v1:/);
      expect(JSON.stringify(raw[0])).not.toContain('1234567890123');
      expect(JSON.stringify(raw[0])).not.toContain('0123456789');

      await createUser('hrexec', 'HR Executive');
      const masked = await http.get(`/api/employees/${ids.sara}`).set(bearer(tokens.hrexec));
      expect(masked.status).toBe(200);
      expect(masked.body.nid).toBe('*********0123');
      expect(masked.body.bankAccountNumber).toBe('******6789');

      const full = await http.get(`/api/employees/${ids.sara}`).set(bearer(admin));
      expect(full.body.nid).toBe('1234567890123');
      const log = await ds.query(`SELECT 1 FROM audit_logs WHERE action = 'employee.sensitive.view' AND entity_id = $1`, [ids.sara]);
      expect(log.length).toBeGreaterThan(0);

      expect((await emp({ firstName: 'Twin', nid: '1234567890123' })).status).toBe(409);
    });

    it('records field-level history with readable names', async () => {
      const bad = await http.patch(`/api/employees/${ids.emon}`).set(bearer(admin)).send({ departmentId: ids.hr });
      expect(bad.status).toBe(400); // still holds an Accounts designation

      const ok = await http.patch(`/api/employees/${ids.emon}`).set(bearer(admin)).send({ departmentId: ids.hr, designationId: ids.hrOfficer, phone: '+8801712345678' });
      expect(ok.status).toBe(200);
      const h = await http.get(`/api/employees/${ids.emon}/history`).set(bearer(admin));
      const dept = h.body.find((c: { field: string }) => c.field === 'departmentId');
      expect(dept.oldValue).toBe('Accounts (ACC)');
      expect(dept.newValue).toBe('Human Resources (HR)');
      expect(h.body.map((c: { field: string }) => c.field)).toEqual(expect.arrayContaining(['designationId', 'phone']));

      // Move Emon back so later scope tests have a known layout.
      await http.patch(`/api/employees/${ids.emon}`).set(bearer(admin)).send({ departmentId: ids.acc, designationId: ids.accountant });
    });

    it('prevents reporting loops and self-management', async () => {
      expect((await http.patch(`/api/employees/${ids.hana}`).set(bearer(admin)).send({ managerId: ids.emon })).status).toBe(400);
      expect((await http.patch(`/api/employees/${ids.hana}`).set(bearer(admin)).send({ managerId: ids.hana })).status).toBe(400);
    });

    it('keeps the department tree acyclic and blocks deactivating populated departments', async () => {
      expect((await http.patch(`/api/departments/${ids.fin}`).set(bearer(admin)).send({ parentId: ids.acc })).status).toBe(400);
      expect((await http.patch(`/api/departments/${ids.acc}`).set(bearer(admin)).send({ isActive: false })).status).toBe(409);
      const head = await http.patch(`/api/departments/${ids.fin}`).set(bearer(admin)).send({ headEmployeeId: ids.hana });
      expect(head.status).toBe(200);
      const tree = await http.get('/api/departments/tree').set(bearer(admin));
      const fin = tree.body.find((d: { code: string }) => d.code === 'FIN');
      expect(fin.head.name).toBe('Hana Akter');
      expect(fin.children[0].code).toBe('ACC');
      expect(fin.children[0].headcount).toBe(2);
    });

    it('blocks deleting a designation that is assigned (HR-DSG-03)', async () => {
      const r = await http.delete(`/api/designations/${ids.accountant}`).set(bearer(admin));
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('DESIGNATION_IN_USE');
    });
  });

  // ------------------------------------------------------------ data scope
  describe('data scope (own / team / department / all)', () => {
    beforeAll(async () => {
      await createUser('staff', 'Employee', ids.emon);
      await createUser('linemgr', 'Line Manager', ids.manik);
      await createUser('depthead', 'Department Head', ids.hana);
    });

    const names = async (t: string) => {
      const r = await http.get('/api/employees?limit=100').set(bearer(t));
      expect(r.status).toBe(200);
      return r.body.data.map((e: { firstName: string }) => e.firstName).sort();
    };

    it('Employee sees only themselves', async () => {
      expect(await names(tokens.staff)).toEqual(['Emon']);
      expect((await http.get(`/api/employees/${ids.eva}`).set(bearer(tokens.staff))).status).toBe(404);
      expect((await http.patch(`/api/employees/${ids.emon}`).set(bearer(tokens.staff)).send({ phone: '+8801700000000' })).status).toBe(403);
    });

    it('Line Manager sees self and direct reports', async () => {
      expect(await names(tokens.linemgr)).toEqual(['Emon', 'Manik']);
    });

    it('Department Head sees their department and sub-departments only', async () => {
      expect(await names(tokens.depthead)).toEqual(['Emon', 'Hana', 'Manik']);
    });

    it('HR Executive sees everyone but cannot manage roles', async () => {
      expect((await names(tokens.hrexec)).length).toBe(5);
      expect((await http.get('/api/roles').set(bearer(tokens.hrexec))).status).toBe(403);
      expect((await http.get('/api/audit-logs').set(bearer(tokens.hrexec))).status).toBe(403);
    });

    it('permission changes apply on the next request', async () => {
      const r = await http.post('/api/roles').set(bearer(admin)).send({ name: 'Temp Reader', dataScope: 'all', permissions: ['employee:read'] });
      await createUser('tempreader', 'Employee');
      const users = await http.get('/api/users?search=tempreader').set(bearer(admin));
      const uid = users.body.data[0].id;
      expect((await http.get('/api/audit-logs').set(bearer(tokens.tempreader))).status).toBe(403);
      await http.patch(`/api/users/${uid}`).set(bearer(admin)).send({ roleIds: [r.body.id] }).expect(200);
      expect((await http.get('/api/employees').set(bearer(tokens.tempreader))).body.meta.total).toBe(5);
      await http.patch(`/api/users/${uid}`).set(bearer(admin)).send({ status: 'inactive' }).expect(200);
      expect((await http.get('/api/employees').set(bearer(tokens.tempreader))).status).toBe(401);
    });
  });

  // ---------------------------------------------------------- list / export
  describe('search, export and import', () => {
    it('searches, filters, sorts and paginates', async () => {
      const s = await http.get('/api/employees?search=man&limit=1&page=1&sortBy=name&sortDir=desc').set(bearer(admin));
      expect(s.status).toBe(200);
      expect(s.body.meta.limit).toBe(1);
      expect(s.body.data[0].firstName).toBe('Manik');
      const byDept = await http.get(`/api/employees?departmentId=${ids.acc}`).set(bearer(admin));
      expect(byDept.body.meta.total).toBe(2);
      expect((await http.get('/api/employees?limit=1000').set(bearer(admin))).status).toBe(400);
      expect((await http.get('/api/employees?search=%25').set(bearer(admin))).body.meta.total).toBe(0); // LIKE wildcards are escaped
    });

    it('exports to xlsx', async () => {
      const r = await http.get('/api/employees/export').set(bearer(admin)).buffer(true).parse((res: any, cb: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toContain('spreadsheetml');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(r.body as never);
      expect(wb.worksheets[0].rowCount).toBe(6); // header + 5 employees
    });

    async function sheet(rows: unknown[][]) {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Employees');
      ws.addRow(['firstName', 'lastName', 'workEmail', 'employmentType', 'joiningDate', 'departmentCode', 'designationName', 'nid']);
      rows.forEach((r) => ws.addRow(r));
      return Buffer.from(await wb.xlsx.writeBuffer());
    }
    const upload = (buf: Buffer, q = '') =>
      http.post(`/api/employees/import${q}`).set(bearer(admin)).attach('file', buf, 'employees.xlsx');

    it('reports row-level errors and creates nothing when any row is invalid', async () => {
      const before = (await http.get('/api/employees').set(bearer(admin))).body.meta.total;
      const buf = await sheet([
        ['Ok', 'Person', 'ok.person@corp.test', 'permanent', '2026-03-01', 'ACC', 'Accountant', ''],
        ['Bad', 'Row', 'hana@corp.test', 'robot', '2026-03-01', 'NOPE', '', '123'],
      ]);
      const r = await upload(buf);
      expect(r.status).toBe(200);
      expect(r.body.created).toBe(0);
      expect(r.body.errors).toHaveLength(1);
      expect(r.body.errors[0].row).toBe(3);
      expect(r.body.errors[0].messages.join(' ')).toMatch(/departmentCode|employmentType|workEmail|nid/);
      expect((await http.get('/api/employees').set(bearer(admin))).body.meta.total).toBe(before);
    });

    it('supports dry runs, then imports a clean file atomically', async () => {
      const buf = await sheet([
        ['Imp', 'One', 'imp.one@corp.test', 'Contract', '2026-03-01', 'ACC', 'Accountant', ''],
        ['Imp', 'Two', 'imp.two@corp.test', 'permanent', new Date('2026-03-02T00:00:00Z'), 'HR', 'HR Officer', '9876543210'],
      ]);
      const dry = await upload(buf, '?dryRun=true');
      expect(dry.body).toMatchObject({ dryRun: true, total: 2, valid: 2, created: 0 });
      const real = await upload(buf);
      expect(real.body).toMatchObject({ total: 2, created: 2, errors: [] });
      const again = await upload(buf);
      expect(again.body.created).toBe(0); // emails now exist
      expect(again.body.errors.length).toBeGreaterThan(0);
      expect((await http.post('/api/employees/import').set(bearer(admin))).status).toBe(400);
    });
  });

  // ---------------------------------------------------------------- delete
  describe('deleting employees', () => {
    it('blocks deleting people who head a department or manage others, then soft-deletes', async () => {
      expect((await http.delete(`/api/employees/${ids.hana}`).set(bearer(admin))).status).toBe(409);
      expect((await http.delete(`/api/employees/${ids.manik}`).set(bearer(admin))).status).toBe(409);
      await http.delete(`/api/employees/${ids.sara}`).set(bearer(admin)).expect(204);
      expect((await http.get(`/api/employees/${ids.sara}`).set(bearer(admin))).status).toBe(404);
      const row = await ds.query('SELECT deleted_at FROM employees WHERE id = $1', [ids.sara]);
      expect(row[0].deleted_at).not.toBeNull(); // retained, not erased
    });

    it('deactivates and signs out the linked login', async () => {
      await http.patch(`/api/employees/${ids.emon}`).set(bearer(admin)).send({ managerId: ids.hana }).expect(200);
      await http.delete(`/api/employees/${ids.emon}`).set(bearer(admin)).expect(204);
      expect((await http.get('/api/employees').set(bearer(tokens.staff))).status).toBe(401);
    });
  });

  // ----------------------------------------------------------------- audit
  describe('audit log', () => {
    it('records who did what and is append-only', async () => {
      const r = await http.get('/api/audit-logs?action=employee.create&limit=50').set(bearer(admin));
      expect(r.status).toBe(200);
      expect(r.body.data.length).toBeGreaterThan(3);
      expect(r.body.data[0].actorEmail).toBe(ADMIN);

      const failed = await http.get('/api/audit-logs?action=auth.login.failed').set(bearer(admin));
      expect(failed.body.meta.total).toBeGreaterThan(0);

      await expect(ds.query(`UPDATE audit_logs SET action = 'tampered'`)).rejects.toThrow(/append-only/);
      await expect(ds.query(`DELETE FROM audit_logs`)).rejects.toThrow(/append-only/);
      await expect(ds.query(`TRUNCATE audit_logs`)).rejects.toThrow(/append-only/);
    });

    it('never stores secrets in audit entries', async () => {
      const rows = await ds.query(`SELECT before::text AS b, after::text AS a FROM audit_logs`);
      const blob = JSON.stringify(rows);
      expect(blob).not.toContain('1234567890123');
      expect(blob).not.toContain(FINAL_PW);
      expect(blob).not.toContain('argon2');
    });
  });
});
