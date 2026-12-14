# Core HR & Payroll Management

NestJS + PostgreSQL + React implementation of the Core HR & Payroll SRS.

**Status: phases 1 and 2.** Phase 1 is the foundation (employees, org structure, access control, audit). Phase 2 turns the HR team's four Excel trackers into working modules with KPI dashboards: recruitment, probation, training, and resignation/separation. Attendance, leave and payroll come next.

| In this release | SRS reference |
|---|---|
| Employee master (personal, job, bank, education, experience, change history, import/export) | A.1 `HR-EMP-01…07` |
| Departments (hierarchy, head, cost center, headcount) | A.2 `HR-DEP-01…03` |
| Designations and grades | A.3 `HR-DSG-01…03` |
| User accounts, password policy, lockout, forced password change | D.1 `ADM-USR-01…03` |
| Roles, permissions, row-level data scope | D.2 `ADM-ROL-01…04` |
| Append-only audit trail, field-level encryption, access logging | Non-functional: security, audit, privacy |
| **Phase 2:** business concerns and units, per-business employee IDs (`STBL-001`) | HR sheets: Business / Unit columns |
| **Phase 2:** recruitment tracker + KPI dashboard | A.4, HR sheet *Recruitment KPI Tracker* |
| **Phase 2:** probation tracker, manager evaluation form, confirm / extend / terminate | A.5, A.6, HR sheet *Probation Confirmation* |
| **Phase 2:** training sessions, attendance, scores, yearly hours per employee, KPIs | A.7, HR sheet *Training Tracker* |
| **Phase 2:** resignation and separation record, self-service resignation, attrition analytics | A.11, HR sheet *Resignation & Separation Record* |

Not in this release (see [Roadmap](#roadmap)): onboarding checklist, promotion and transfer, document management, attendance, leave, payroll, generic approvals workflow, notifications.

---

## Quick start

### Docker (recommended)

```bash
cp .env.example .env
# fill in the four secrets:
#   DB_PASSWORD, JWT_ACCESS_SECRET (openssl rand -base64 48),
#   FIELD_ENCRYPTION_KEY and FIELD_HASH_KEY (openssl rand -base64 32, two different values)
docker compose up --build
```

Open http://localhost:8080. The first start applies migrations and creates a Super Admin. Read the generated one-time password from the logs:

```bash
docker compose logs migrate | grep "one-time password"
```

You are forced to choose a new password at first sign-in.

### Local development

```bash
# 1. database
createdb hr_payroll && createdb hr_payroll_test

# 2. API  (http://localhost:3000, Swagger at /api/docs)
cd backend
cp .env.example .env        # set NODE_ENV=development, DB_HOST=localhost and the secrets
npm ci --legacy-peer-deps
npm run migration:run
npm run seed
npm run start:dev

# 3. UI  (http://localhost:5173, proxies /api to :3000)
cd ../frontend
npm ci --legacy-peer-deps
npm run dev
```

> `--legacy-peer-deps` is needed because a few tooling packages declare overlapping peer ranges. It does not affect runtime.

### Tests

```bash
cd backend  && npm test            # 68 unit tests, no database
cd backend  && npm run test:e2e    # 74 end-to-end tests against a real PostgreSQL (TEST_DB_* env vars)
cd frontend && npm test            # 16 unit/component tests
```

The e2e suite drops and rebuilds the schema of `hr_payroll_test`, runs the real migrations and seed, and exercises the full HTTP pipeline (guards, validation, encryption, scope rules, audit immutability). **Never point it at a database you care about.**

---

## Architecture

```
React (Vite, TypeScript)  --/api-->  NestJS API  --->  PostgreSQL
 in-memory access token               JWT + RBAC        migrations only
 httpOnly refresh cookie              audit, crypto     append-only audit_logs
```

```
backend/src
  common/        guards, decorators, crypto (AES-256-GCM), password policy, error filter
  config/        environment validation (the app refuses to boot with bad config)
  database/      entities config, migrations, idempotent seed
  modules/
    auth/        login, refresh rotation, change password, JWT strategy
    users/       accounts, roles assignment, reset/unlock
    rbac/        roles, permissions catalog, data scope
    employees/   master data, history, import/export, scope service
    departments/ hierarchy, cycle protection, head, headcount
    designations/ designations and grades
    audit/       append-only log + query API
    health/      /api/health/live and /api/health/ready
frontend/src     pages, API client with single-flight token refresh, auth context
```

### Data model

```mermaid
erDiagram
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : granted
  roles ||--o{ role_permissions : holds
  permissions ||--o{ role_permissions : in
  users |o--o| employees : "logs in as"
  users ||--o{ refresh_tokens : sessions
  employees }o--o| departments : "works in"
  employees }o--o| designations : holds
  employees }o--o| grades : paid_at
  employees }o--o| employees : "reports to"
  employees ||--o{ employee_changes : history
  employees ||--o{ employee_education : has
  employees ||--o{ employee_experience : has
  departments }o--o| departments : parent
  departments }o--o| employees : head
  designations }o--o| grades : maps_to
  designations }o--o| departments : belongs_to
```

---

## Security design

| Concern | What is done |
|---|---|
| Passwords | argon2id (19 MiB, t=2). Policy: 10+ chars, upper, lower, digit, symbol, not common, not your email name. |
| Brute force | Per-IP throttling on login/refresh, plus per-account lockout (5 failures, 15 min). Generic error for unknown email vs wrong password; timing is equalised. |
| Sessions | 15-minute access JWT held **in memory only**. Refresh token is opaque, stored hashed, `httpOnly; SameSite=Strict; Path=/api/auth`, rotated on every use. Replaying an old token revokes the whole family. Changing or resetting a password signs out all sessions. |
| Authorisation | Global guards: JWT, forced-password-change, permission check. Permissions and roles are re-read from the database **on every request**, so role changes and deactivation take effect immediately. |
| Data scope | `own`, `team` (direct reports), `department` (own and sub-departments, plus departments they head), `all`. Applied in SQL to every employee read and write. Out-of-scope records return 404, not 403. |
| Sensitive data | NID and bank account numbers are encrypted with AES-256-GCM (random IV, authenticated). NID uniqueness uses a separate HMAC key. API returns masked values unless the role holds `employee:view-sensitive`; each unmasked read is audited. |
| Audit | Append-only table: a database trigger rejects UPDATE, DELETE and TRUNCATE. Secrets are redacted before writing. Failed logins, lockouts, token reuse, exports and imports are recorded. |
| Input | Global validation pipe with `whitelist` and `forbidNonWhitelisted`; UUID pipes on ids; LIKE wildcards escaped in searches; file uploads limited to 5 MB and 2000 rows. |
| Integrity | CHECK constraints for enums, no self-manager, no self-parent department; partial unique indexes ignore soft-deleted rows. Employees are soft-deleted, never erased. |
| Transport/headers | `helmet`, CORS allow-list, nginx CSP and security headers, `x-powered-by` off. Terminate TLS in front and enable HSTS there. |
| Operations | Env validation at boot; structured JSON logs with credentials redacted and a request id; liveness and readiness probes; non-root container; migrations run as a separate step. |

### Default roles

| Role | Scope | Can |
|---|---|---|
| Super Admin | everyone | everything, always (cannot be edited) |
| HR Manager | everyone | all HR, users and audit; cannot edit roles |
| HR Executive | everyone | employees, import/export, view departments/designations |
| Department Head | own department tree | read employees in it |
| Line Manager | direct reports | read them |
| Employee | own record | read own profile |

Roles are editable (except Super Admin) from the UI. The system always keeps at least one active Super Admin.

---

## API overview

Interactive docs: `/api/docs` (disabled in production unless `ENABLE_SWAGGER=true`). All routes are under `/api`; all except `/auth/login`, `/auth/refresh`, `/auth/logout` and `/health/*` need a bearer token.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login` · `/auth/refresh` · `/auth/logout` · `/auth/change-password` · `GET /auth/me` |
| Employees | `GET/POST /employees` · `GET/PATCH/DELETE /employees/:id` · `GET /employees/:id/history` · `POST/DELETE /employees/:id/education\|experience` · `GET /employees/export` · `GET /employees/import/template` · `POST /employees/import?dryRun=true` |
| Departments | `GET /departments` · `/departments/tree` · `GET/POST/PATCH /departments/:id` |
| Designations | `GET/POST /designations` · `PATCH/DELETE /designations/:id` · same for `/grades` |
| Users | `GET/POST /users` · `GET/PATCH /users/:id` · `POST /users/:id/reset-password\|unlock` |
| Roles | `GET /permissions` · `GET/POST /roles` · `GET/PATCH/DELETE /roles/:id` |
| Audit | `GET /audit-logs?action=&entity=&entityId=&actorUserId=&from=&to=` |
| Organisation | `GET/POST /businesses` · `PATCH /businesses/:id` · `POST /businesses/:id/units` · `PATCH /units/:id` · `GET/PATCH /settings/kpi` |
| Recruitment | `GET/POST /recruitment/requisitions` · `GET/PATCH/DELETE /recruitment/requisitions/:id` · `GET /recruitment/dashboard?month=` · `GET /recruitment/export` |
| Probation | `GET /probation/records` · `GET/PATCH /probation/records/:id` · `POST /probation/records/:id/evaluations` · `POST /probation/records/:id/decision` · `GET /probation/dashboard?month=` · `GET /probation/export` · `POST /probation/sync` |
| Training | `GET/POST /training/sessions` · `GET/PATCH/DELETE /training/sessions/:id` · `POST /training/sessions/:id/participants` · `PATCH/DELETE …/participants/:pid` · `GET /training/employee-summary` · `GET /training/dashboard?month=` · `GET /training/export` |
| Separation | `GET/POST /separations` · `GET/PATCH /separations/:id` · `POST /separations/:id/accept\|reject\|complete\|withdraw` · `POST /separations/resign` · `GET /separations/mine\|analytics\|export` · `POST /separations/complete-due` |
| Review notes | `GET/PUT /reviews/:module/:month` |
| Health | `GET /health/live` · `GET /health/ready` |

Errors share one shape: `{ statusCode, code, message, path, timestamp, requestId }`. Useful codes: `PASSWORD_CHANGE_REQUIRED`, `ACCOUNT_LOCKED` (423), `WEAK_PASSWORD`, `DESIGNATION_IN_USE`, `DUPLICATE`.

### Employee import

`GET /employees/import/template` gives an Excel template. Columns: `firstName`, `lastName`, `workEmail`, `personalEmail`, `phone`, `gender`, `dateOfBirth`, `nid`, `tin`, `employmentType`, `joiningDate`, `departmentCode`, `designationName`, `gradeCode`, `workLocation`, `managerEmployeeNo`. Headers are matched loosely (`First Name`, `first_name`). Import is **all-or-nothing**: any invalid row returns a row-by-row report and nothing is saved. Use `?dryRun=true` to validate first.

---

## Phase 2: the HR trackers

Each module reproduces one of the HR team's Excel sheets: the same fields, the same wording, and an **Export to Excel** button that writes the data back out in the same column order. KPI targets live in **Organisation & KPIs → KPI targets** and can be changed without a release.

### Business concerns and units

The sheets track several companies (STBL, Unisoft, 1000Fix) and their units. Add them under *Organisation*. When an employee is created with a business, the ID becomes `<CODE>-<running number>` (`STBL-001`, `STBL-002`, `UNI-001`), counted separately per business and safe under concurrent creates. Employees without a business keep the group sequence (`EMP-000001`). An ID never changes afterwards, even if the employee later moves business.

### How each KPI is calculated

These definitions turn the sheets' labels into formulas. **Please have HR confirm them**; any of them can be changed in code in one place (`*.util.ts`).

| Module | KPI | Definition |
|---|---|---|
| Recruitment | Requisitions received | Requisition date falls in the month |
| | Positions closed | Joining date falls in the month and status is Joined or Closed |
| | Avg time to fill (target < 30 days) | Average of requisition date → joining date for those closed positions |
| | Offer acceptance (target > 80%) | Accepted ÷ (accepted + rejected) for offers dated in the month |
| | Open critical positions (target 0) | Critical requisitions still open at month end (or today) |
| | Delayed positions (target 0) | Open positions older than 30 days at month end |
| | Aging | Open positions grouped 0–15, 16–30, 31–45, 45+ days |
| Probation | Due for confirmation | Probation **end date** falls in the month. An extended probation counts as *due and extended* in its original month, and again in its new end month |
| | Confirmation rate (target > 85%) | Confirmed ÷ due |
| | Evaluation pending | Manager form missing within 15 days of the end date |
| | Delayed evaluation (target 0) | Probation has ended and the form is still missing |
| | Risk flags | Extension rate > 20% of due; any delayed evaluation; resignation or termination > 10% of people on probation; any missing form |
| Training | Avg hours per employee | Hours of attended sessions year to date ÷ employees trained (HR's formula). Status compares with the target prorated to the month (24 h × month ÷ 12) |
| | Mandatory completion | Present ÷ enrolled across completed mandatory sessions in the month |
| | Coverage | Employees trained year to date ÷ active employees. Department bands: ≥ 90% Good, ≥ 60% Need Improvement, below Critical |
| | Feedback score (target > 80%) | Average participant feedback in the month |
| | Knowledge gain | Average post − pre score. ≥ 15 Good, ≥ 5 Moderate, below Low |
| Separation | Attrition | Exits year to date ÷ average of headcount on 1 January and at month end |
| | Length of service | Exact years and months from joining to last working day |

Dates are plain calendar dates throughout (no timezone drift). A probation of *N* months starting on 10 Jan ends on 9 Jul, matching the HR sheet.

### Workflows worth knowing

- **Probation.** Every employee created (or moved) with type *Probation* gets a tracker row automatically; `POST /probation/sync` backfills older ones. The reporting manager submits an eight-area evaluation (1–5 each, with comments and a recommendation). HR then **confirms** (the employee becomes permanent and the change is written to their history), **extends** (new end date, a reason, and a fresh evaluation is required), or **terminates** (creates an involuntary separation). Deciding without an evaluation needs a written reason, which is recorded.
- **Resignation.** Employees can resign from *My resignation*; HR accepts (employee goes on notice), rejects, or the employee withdraws. A resignation during probation closes the probation episode as *Resigned During Probation* and reverses if the resignation is withdrawn or rejected. Every night at 00:10 (Asia/Dhaka) accepted separations whose last working day has passed are completed: the employee becomes *Separated* and their login is switched off. A person who still heads a department is not completed until a new head is assigned. The same action is available on demand.
- **Training.** A session only counts towards hours and KPIs once it is *Completed*. Enrol people individually or by department; absent attendees earn no hours; an evaluation (Excellent / Good / Need Improvement) is suggested from the pre/post scores and can be overridden.
- **Month-end review notes.** Observations, challenges, attention areas and corrective actions are saved per module and month under each dashboard.

### Access

| Role | Recruitment | Probation | Training | Separation |
|---|---|---|---|---|
| HR Manager / Super Admin | everything | everything | everything | everything |
| HR Executive | read, write, export | read, evaluate, write, export | read, write, export | read, write, export |
| Department Head / Line Manager | none | their own team: see, evaluate | their own team: see | none |
| Employee | none | none | own hours only | submit and track own resignation |

Team and department visibility reuses the phase 1 data-scope rules.

### Upgrading an existing phase 1 installation

```bash
node dist/database/run-migrations.js   # adds the phase 2 tables, constraints and backfills probation rows
node dist/database/seeds/run-seed.js   # adds the new permissions and grants them to the default roles
```

The seed only grants *newly introduced* permissions to the default roles, so any permission an administrator removed earlier is not silently restored.

### Things to confirm with HR

1. The KPI definitions above, especially "due for confirmation", the training coverage bands and the prorated hours status.
2. The sample sheets show *length of service* rounded (e.g. "2 Years 5 Months" for 10 Jan 2024 to 4 Jun 2026, which is 2 years 4 months). The system calculates it exactly.
3. Grades such as `M2` and `E1` used in the separation sheet must be created under *Designations & grades* before they can appear on records.
4. Whether a requisition with several vacancies should be split into one row per hire. Today each row is one requisition, as in the sheet, with a vacancy quantity.

---

## Production checklist

1. **Secrets**: generate all three secrets separately (see `backend/.env.example`). Rotating `FIELD_ENCRYPTION_KEY` requires re-encrypting existing rows; keep it in a secret manager and back it up. Losing it makes NID and bank numbers unrecoverable.
2. **TLS**: serve only over HTTPS; set `COOKIE_SECURE=true`, enable HSTS at the proxy.
3. **Database**: use managed PostgreSQL 14+ with backups and point-in-time recovery, `DB_SSL=true`, and a dedicated least-privilege user. The migration user needs DDL rights; the runtime user needs only DML. Revoke `UPDATE/DELETE/TRUNCATE` on `audit_logs` from the runtime role for defence in depth (the trigger already blocks it).
4. **Proxy**: set `TRUST_PROXY` to the number of proxies so audit logs and rate limits record real client IPs.
5. **First admin**: run the seed once, sign in, change the password, then create named accounts. Consider deactivating the seed admin.
6. **Migrations**: run `node dist/database/run-migrations.js` as a release step before starting new API containers. Migrations are forward-only in production; `synchronize` is permanently off.
7. **Scaling**: the API is stateless; run several replicas behind the proxy. The in-memory rate limiter is per replica; use a shared store (Redis) if you need global limits.
8. **Monitoring**: scrape `/api/health/ready`; ship JSON logs; alert on `auth.account.locked` and `auth.refresh.reuse` audit actions.

### Known limitations of this release

- No two-factor authentication yet (`ADM-USR-02` lists it as optional).
- Employee photo is a URL field only; there is no upload or storage service yet.
- Audit retention and archiving policy is not automated.
- `npm audit` reports moderate findings in transitive dependencies of `exceljs` (`glob`, `minimatch`, `uuid`). They are not reachable with user-controlled input here; CI fails only on high severity. Track and update when `exceljs` releases a fix.
- Screen-level permissions are enforced per API endpoint; the UI hides what a role cannot use, but the API is the source of truth.

---

## Roadmap

Each phase adds tables through new migrations and reuses auth, scope, audit and the settings built so far.

1. **Phase 3: Remaining organisation processes**: onboarding checklist, promotion and transfer, document management and retention, exit clearance and final settlement hand-off, generic approval workflow (`A.5`, `A.8`, `A.9`, `D.3`).
2. **Phase 4: Attendance and leave**: shifts, attendance capture and correction, late/overtime, leave types, balances, approvals, holidays (`B.1–B.8`).
3. **Phase 5: Payroll engine**: salary structures, monthly run, overtime, allowances, conveyance, deductions, loans, PF, tax, payslips, bank files, accounts journals (`C.1–C.13`).
4. **Phase 6: Governance and analytics**: policies, notices, notifications, cross-module dashboards (`D.4–D.6`).

Payroll rules (PF rates, tax slabs, overtime multipliers, conveyance limits) must be confirmed by HR and legal before Phase 5 and will be stored as configuration, not code.
