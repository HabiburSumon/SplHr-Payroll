import { useQuery } from '@tanstack/react-query';
import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type {
  DepartmentNode,
  EmployeeDetail,
  HoursRow,
  LeaveBalance,
  LeaveRequest,
  Page,
  SeparationRow,
  TrainingSession,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { LightBadge } from '../components/kpi';
import { Alert, Badge, Empty, Loading } from '../components/ui';
import { daysUntil, formatDate, fullName, initials, label, monthLabel, tenureLabel, thisMonth, timeAgo } from '../lib/format';
import {
  CATEGORY_LABELS,
  CATEGORY_TONE,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  useUnreadNotifications,
} from '../lib/notifications';
import { OrgOverview } from './Dashboard';

const EMP_STATUS_TONE = { active: 'green', on_notice: 'amber', separated: 'red', inactive: undefined } as const;
const SESSION_TONE = { completed: 'green', planned: 'teal', cancelled: undefined } as const;
const SEP_TONE: Record<string, 'green' | 'amber' | 'red' | 'teal' | undefined> = {
  submitted: 'amber',
  accepted: 'teal',
  completed: 'green',
  withdrawn: undefined,
  rejected: 'red',
};

const LEAVE_TONE: Record<string, 'green' | 'amber' | 'red' | undefined> = {
  approved: 'green',
  pending: 'amber',
  rejected: 'red',
  cancelled: undefined,
};

function roundDays(n: number): number {
  return Math.round(n * 10) / 10;
}

function greetingForHour(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function findDepartment(nodes: DepartmentNode[], id: string | null | undefined): DepartmentNode | null {
  if (!id) return null;
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findDepartment(node.children, id);
    if (found) return found;
  }
  return null;
}

export default function EmployeeDashboard() {
  const { user, can } = useAuth();
  const employeeId = user?.employeeId ?? null;
  const month = thisMonth();

  const canReadEmployee = can('employee:read') && !!employeeId;
  const canReadTraining = can('training:read');
  const canReadLeave = (can('leave:read') || can('attendance:read')) && !!employeeId;
  const canSubmitSeparation = can('separation:submit');
  const canReadDepartment = can('department:read');
  const isOwnScope = user?.scope === 'own';
  const currentYear = new Date().getFullYear();

  const empQuery = useQuery({
    queryKey: ['employee', employeeId],
    enabled: canReadEmployee,
    queryFn: async () => (await api.get<EmployeeDetail>(`/employees/${employeeId}`)).data,
  });

  const emp = empQuery.data;

  const hoursQuery = useQuery({
    queryKey: ['dash', 'employee-training-summary', month, employeeId, emp?.employeeNo ?? null],
    enabled: canReadTraining && (isOwnScope || (!!employeeId && !!emp?.employeeNo)),
    queryFn: async () =>
      (await api.get<Page<HoursRow> & { target: number; expected: number }>('/training/employee-summary', {
        params: {
          month,
          search: isOwnScope ? undefined : emp?.employeeNo,
          limit: isOwnScope ? 1 : 20,
        },
      })).data,
  });

  const sessionsQuery = useQuery({
    queryKey: ['dash', 'employee-training-sessions'],
    enabled: canReadTraining,
    queryFn: async () =>
      (await api.get<Page<TrainingSession>>('/training/sessions', { params: { page: 1, limit: 5 } })).data,
  });

  const separationsQuery = useQuery({
    queryKey: ['separations', 'mine'],
    enabled: canSubmitSeparation,
    queryFn: async () => (await api.get<SeparationRow[]>('/separations/mine')).data,
  });

  const deptTreeQuery = useQuery({
    queryKey: ['departments', 'tree', false],
    enabled: canReadDepartment,
    queryFn: async () => (await api.get<DepartmentNode[]>('/departments/tree')).data,
  });

  const leaveBalancesQuery = useQuery({
    queryKey: ['leave', 'my-balances', currentYear, employeeId],
    enabled: !!employeeId,
    queryFn: async () =>
      (await api.get<LeaveBalance[]>('/leave-attendance/my/leave-balances', { params: { year: currentYear } })).data,
  });

  const leaveRequestsQuery = useQuery({
    queryKey: ['leave', 'my-requests', 'dash', employeeId],
    enabled: !!employeeId,
    queryFn: async () =>
      (await api.get<Page<LeaveRequest>>('/leave-attendance/my/leave-requests', { params: { limit: 5 } })).data,
  });

  const unreadSummary = useUnreadNotifications();
  const unreadFeed = useNotifications({ unreadOnly: true, limit: 4 });
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();

  const byCategory = unreadSummary.data?.byCategory ?? {};
  const unreadTotal = unreadSummary.data?.count ?? 0;
  const unreadItems = unreadFeed.data?.data ?? [];

  const hoursRow =
    (employeeId ? hoursQuery.data?.data.find((r) => r.id === employeeId) : undefined) ??
    (isOwnScope ? hoursQuery.data?.data[0] ?? null : null);
  const targetHours = hoursRow?.targetHours ?? hoursQuery.data?.target ?? null;
  const expectedHours = hoursQuery.data?.expected ?? null;
  const trainingPct = hoursRow && targetHours ? Math.min(100, Math.round((hoursRow.ytdHours / targetHours) * 100)) : 0;
  const expectedPct = expectedHours && targetHours ? Math.min(100, Math.round((expectedHours / targetHours) * 100)) : null;

  const openSeparation = separationsQuery.data?.find((r) => r.status === 'submitted' || r.status === 'accepted') ?? null;
  const myDepartment = deptTreeQuery.data && emp?.departmentId ? findDepartment(deptTreeQuery.data, emp.departmentId) : null;

  const displayName = emp ? fullName(emp) : user?.email ?? 'Team member';
  const greeting = `${greetingForHour(new Date().getHours())}${emp ? `, ${emp.firstName}` : ''}`;
  const probationDays = emp?.employmentType === 'probation' ? daysUntil(emp.probationEndDate) : null;

  const rawBalances = leaveBalancesQuery.data ?? [];
  const leaveBalances = rawBalances.filter((b) => b.entitled > 0 || b.carriedForward > 0 || b.taken > 0);
  const displayBalances = leaveBalances.length ? leaveBalances : rawBalances;
  const totalAssignedLeave = roundDays(displayBalances.reduce((s, b) => s + Number(b.entitled) + Number(b.carriedForward), 0));
  const totalTakenLeave = roundDays(displayBalances.reduce((s, b) => s + Number(b.taken), 0));
  const totalRemainingLeave = roundDays(displayBalances.reduce((s, b) => s + Number(b.balance), 0));
  const recentLeaves = leaveRequestsQuery.data?.data ?? [];
  const pendingLeaveCount = recentLeaves.filter((r) => r.status === 'pending').length;
  const leaveUnreadCount = (byCategory.leave ?? 0) + (byCategory.attendance ?? 0);

  return (
    <div className="emp-dash">
      {/* Hero Banner */}
      <section className="emp-hero" aria-label="Employee overview">
        <div className="emp-hero-main">
          <div className="emp-avatar" aria-hidden="true">
            {emp?.photoUrl ? <img src={emp.photoUrl} alt="" /> : initials(emp?.firstName ?? user?.email ?? 'U', emp?.lastName)}
          </div>
          <div className="emp-hero-copy">
            <div className="emp-hero-eyebrow">{greeting}</div>
            <h1>{displayName}</h1>
            <div className="emp-hero-sub">
              {emp ? (
                <>
                  <span>{emp.designation?.name ?? 'Employee'}</span>
                  {emp.department?.name && <span> · {emp.department.name}</span>}
                  {emp.business?.name && <span> · {emp.business.name}</span>}
                </>
              ) : (
                <span>{user?.email}</span>
              )}
            </div>
            <div className="emp-meta-pills">
              {emp && <span className="emp-pill mono">{emp.employeeNo}</span>}
              {user?.roles.map((r) => (
                <span key={r} className="emp-pill">{r}</span>
              ))}
              {emp && <Badge tone={EMP_STATUS_TONE[emp.status]}>{label(emp.status)}</Badge>}
              {emp && <span className="emp-pill">{label(emp.employmentType)}</span>}
              {emp?.workLocation && <span className="emp-pill">{emp.workLocation}</span>}
            </div>
          </div>
        </div>
        <div className="emp-hero-actions">
          {canReadEmployee && (
            <Link className="btn emp-hero-primary" to={`/employees/${employeeId}`}>
              View my profile
            </Link>
          )}
          {canReadLeave && (
            <Link className="btn emp-hero-btn" to="/leave-attendance">
              Leave &amp; attendance
            </Link>
          )}
          {canReadTraining && (
            <Link className="btn emp-hero-btn" to="/training">
              Training tracker
            </Link>
          )}
          {canSubmitSeparation && (
            <Link className="btn emp-hero-btn" to="/separations">
              {openSeparation ? 'Resignation status' : 'My resignation'}
            </Link>
          )}
        </div>
      </section>

      {/* Unlinked account notice */}
      {!employeeId && (
        <Alert kind="info">
          Your login ({user?.email}) is not linked to an employee profile yet. Contact HR to connect your employee record.
        </Alert>
      )}

      {empQuery.isError && <Alert>{errorMessage(empQuery.error, 'Could not load your employee profile.')}</Alert>}

      {/* Active resignation notice */}
      {openSeparation && (
        <section className="card card-pad emp-resign-banner" aria-label="Active resignation notice">
          <div className="emp-section-head" style={{ marginBottom: 8 }}>
            <div className="actions">
              <h2 style={{ margin: 0 }}>Active resignation request</h2>
              <Badge tone={SEP_TONE[openSeparation.status]}>{label(openSeparation.status)}</Badge>
            </div>
            <Link className="btn sm" to="/separations">
              Manage resignation
            </Link>
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            Submitted {formatDate(openSeparation.resignationDate)} · Last working day{' '}
            <strong>{formatDate(openSeparation.lastWorkingDate)}</strong> · Reason: {label(openSeparation.reasonForLeaving)}.{' '}
            {openSeparation.status === 'submitted'
              ? 'Pending HR review. You can withdraw this request before it is finalized.'
              : 'Accepted by HR. Your access remains active until your last working day.'}
          </p>
        </section>
      )}

      {/* Unread notifications from HR / Admin / System actions */}
      {unreadTotal > 0 && unreadItems.length > 0 && (
        <section className="card card-pad emp-notif-card" aria-label="Unread notifications">
          <div className="emp-section-head" style={{ marginBottom: 10 }}>
            <div className="actions">
              <span className="notif-dot" aria-hidden="true" />
              <h2>Recent updates for you</h2>
              <Badge tone="amber">{unreadTotal} unread</Badge>
            </div>
            <button
              type="button"
              className="btn sm"
              disabled={markAllRead.isPending}
              onClick={() => markAllRead.mutate()}
            >
              {markAllRead.isPending ? 'Clearing…' : 'Mark all read'}
            </button>
          </div>
          <div className="emp-notif-list">
            {unreadItems.map((n) => (
              <div key={n.id} className="emp-notif-row">
                <div className="emp-notif-info">
                  <div className="actions" style={{ gap: 6 }}>
                    <strong>{n.title}</strong>
                    <Badge tone={CATEGORY_TONE[n.category]}>{CATEGORY_LABELS[n.category]}</Badge>
                    <span className="muted small">{timeAgo(n.createdAt)}</span>
                  </div>
                  <div className="muted small">{n.message}</div>
                </div>
                <div className="actions">
                  {n.link && (
                    <Link
                      className="btn sm"
                      to={n.link}
                      onClick={() => markRead.mutate(n.id)}
                    >
                      View
                    </Link>
                  )}
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={markRead.isPending}
                    onClick={() => markRead.mutate(n.id)}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Top 4 Snapshot Cards */}
      <div className="grid cols-4">
        <SnapshotCard
          label="Employment status"
          value={emp ? label(emp.status) : '—'}
          badge={emp ? <Badge tone={EMP_STATUS_TONE[emp.status]}>{label(emp.employmentType)}</Badge> : undefined}
          sub={
            probationDays !== null
              ? probationDays >= 0
                ? `Probation ends in ${probationDays} day${probationDays === 1 ? '' : 's'}`
                : `Probation review overdue by ${-probationDays} day${-probationDays === 1 ? '' : 's'}`
              : emp?.unit?.name ?? emp?.workLocation ?? 'Standard schedule'
          }
          loading={canReadEmployee && empQuery.isLoading}
        />

        <SnapshotCard
          label="Length of service"
          value={emp ? tenureLabel(emp.joiningDate) : '—'}
          sub={emp ? `Joined ${formatDate(emp.joiningDate)}` : 'Profile not linked'}
          mono
          loading={canReadEmployee && empQuery.isLoading}
        />

        <SnapshotCard
          label="Reporting & grade"
          value={emp?.manager ? fullName(emp.manager) : emp?.department?.name ?? '—'}
          sub={
            emp?.manager
              ? [emp.department?.name, emp.grade ? `${emp.grade.name} (${emp.grade.code})` : null].filter(Boolean).join(' · ') || 'Direct manager'
              : emp?.grade
                ? `${emp.grade.name} (${emp.grade.code})`
                : 'No reporting manager assigned'
          }
          compactValue
          loading={canReadEmployee && empQuery.isLoading}
        />

        <SnapshotCard
          label="Training hours (YTD)"
          value={
            hoursRow && targetHours
              ? `${hoursRow.ytdHours} / ${targetHours} hrs`
              : canReadTraining
                ? '—'
                : 'Unavailable'
          }
          badge={hoursRow ? <LightBadge light={hoursRow.light}>{hoursRow.status}</LightBadge> : undefined}
          sub={
            hoursRow
              ? `Expected by ${monthLabel(month)}: ${expectedHours ?? 0} hrs`
              : canReadTraining
                ? 'No training target data yet'
                : 'Training module not enabled'
          }
          mono
          loading={canReadTraining && hoursQuery.isLoading}
        />
      </div>

      {/* Yearly Assigned & Taken Leave Overview */}
      {employeeId && (
        <section className="card card-pad" aria-label="My yearly leave">
          <div className="emp-section-head">
            <div>
              <h2>My yearly leave ({currentYear})</h2>
              <div className="muted small">Annual leave assigned, carried forward, taken, and available balance</div>
            </div>
            {canReadLeave && (
              <Link className="btn sm primary" to="/leave-attendance">
                Apply / manage leave
              </Link>
            )}
          </div>

          {leaveBalancesQuery.isLoading ? (
            <Loading />
          ) : leaveBalancesQuery.isError ? (
            <Alert>{errorMessage(leaveBalancesQuery.error, 'Could not load leave balances.')}</Alert>
          ) : !displayBalances.length ? (
            <Empty>No yearly leave balances have been assigned for {currentYear} yet.</Empty>
          ) : (
            <>
              <div className="emp-leave-summary">
                <div className="emp-leave-kpi">
                  <span className="muted small">Yearly assigned</span>
                  <div className="mono emp-metric-lg">{totalAssignedLeave} days</div>
                </div>
                <div className="emp-leave-kpi">
                  <span className="muted small">Leave taken</span>
                  <div className="mono emp-metric-lg">{totalTakenLeave} days</div>
                </div>
                <div className="emp-leave-kpi">
                  <span className="muted small">Remaining balance</span>
                  <div className="mono emp-metric-lg" style={{ color: 'var(--primary)' }}>
                    {totalRemainingLeave} days
                  </div>
                </div>
                <div className="emp-leave-kpi">
                  <span className="muted small">Pending requests</span>
                  <div className="mono emp-metric-lg">
                    {pendingLeaveCount > 0 ? <Badge tone="amber">{pendingLeaveCount} pending</Badge> : '0'}
                  </div>
                </div>
              </div>

              <div className="emp-leave-grid">
                {displayBalances.map((b) => {
                  const assigned = roundDays(Number(b.entitled) + Number(b.carriedForward));
                  const taken = roundDays(Number(b.taken));
                  const remaining = roundDays(Number(b.balance));
                  const pct = assigned > 0 ? Math.min(100, Math.round((taken / assigned) * 100)) : taken > 0 ? 100 : 0;
                  const fillTone = remaining < 0 || pct >= 95 ? 'red' : pct >= 70 ? 'yellow' : 'green';
                  return (
                    <div key={b.id} className="emp-leave-card">
                      <div className="emp-leave-card-top">
                        <strong>{b.typeLabel}</strong>
                        <Badge tone={remaining > 0 ? 'green' : remaining === 0 ? 'amber' : 'red'}>
                          {remaining} left
                        </Badge>
                      </div>
                      <div className="emp-leave-card-stats muted small">
                        <span>
                          Assigned <strong className="mono">{assigned}d</strong>
                          {Number(b.carriedForward) > 0 && (
                            <span className="mono"> ({b.entitled}+{b.carriedForward} CF)</span>
                          )}
                        </span>
                        <span>
                          Taken <strong className="mono">{taken}d</strong>
                        </span>
                      </div>
                      <div
                        className="emp-progress-track"
                        role="progressbar"
                        aria-label={`${b.typeLabel} usage`}
                        aria-valuenow={taken}
                        aria-valuemin={0}
                        aria-valuemax={Math.max(assigned, taken, 1)}
                      >
                        <div className={`emp-progress-fill ${fillTone}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              {recentLeaves.length > 0 && (
                <div className="emp-leave-recent">
                  <span className="muted small">Recent requests:</span>
                  {recentLeaves.slice(0, 3).map((lr) => (
                    <span key={lr.id} className="emp-leave-recent-pill small">
                      <span>{lr.typeLabel}</span>
                      <span className="mono muted">
                        {formatDate(lr.fromDate)} ({lr.days}d)
                      </span>
                      <Badge tone={LEAVE_TONE[lr.status]}>{label(lr.status)}</Badge>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Main 2-column grid */}
      <div className="emp-dash-grid">
        {/* Left column: Training + Employment milestones */}
        <div className="grid">
          {canReadTraining && (
            <section className="card card-pad" aria-label="My training">
              <div className="emp-section-head">
                <div>
                  <h2>My training &amp; development</h2>
                  <div className="muted small">Year-to-date hours and assigned sessions</div>
                </div>
                <Link className="btn sm" to="/training">
                  Open training
                </Link>
              </div>

              {hoursQuery.isLoading ? (
                <Loading />
              ) : hoursQuery.isError ? (
                <Alert>{errorMessage(hoursQuery.error)}</Alert>
              ) : hoursRow ? (
                <div className="emp-training-meter">
                  <div className="emp-training-numbers">
                    <div>
                      <span className="muted small">Completed YTD</span>
                      <div className="mono emp-metric-lg">{hoursRow.ytdHours} hrs</div>
                    </div>
                    <div>
                      <span className="muted small">This month</span>
                      <div className="mono emp-metric-lg">{hoursRow.monthHours} hrs</div>
                    </div>
                    <div>
                      <span className="muted small">Remaining gap</span>
                      <div className="mono emp-metric-lg">{hoursRow.gap} hrs</div>
                    </div>
                    <div>
                      <span className="muted small">Annual target</span>
                      <div className="mono emp-metric-lg">{hoursRow.targetHours} hrs</div>
                    </div>
                  </div>
                  <div className="emp-progress-wrap">
                    <div
                      className="emp-progress-track"
                      role="progressbar"
                      aria-label="Year-to-date training progress"
                      aria-valuenow={hoursRow.ytdHours}
                      aria-valuemin={0}
                      aria-valuemax={hoursRow.targetHours}
                    >
                      <div
                        className={`emp-progress-fill ${hoursRow.light}`}
                        style={{ width: `${trainingPct}%` }}
                      />
                      {expectedPct !== null && expectedPct > 0 && expectedPct < 100 && (
                        <span
                          className="emp-progress-expected"
                          style={{ left: `${expectedPct}%` }}
                          title={`Expected by ${monthLabel(month)}: ${expectedHours} hrs`}
                        />
                      )}
                    </div>
                    <div className="emp-progress-caption small muted">
                      <span>{trainingPct}% of annual target</span>
                      {expectedHours !== null && <span>Expected by {monthLabel(month)}: {expectedHours} hrs</span>}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="muted small" style={{ marginTop: 0 }}>
                  Training hour tracking begins once your employee record is active.
                </p>
              )}

              <div className="emp-divider" />

              <div className="emp-section-head" style={{ marginBottom: 10 }}>
                <h3>Assigned &amp; recent sessions</h3>
                {sessionsQuery.data && sessionsQuery.data.meta.total > 0 && (
                  <span className="muted small mono">{sessionsQuery.data.meta.total} total</span>
                )}
              </div>

              {sessionsQuery.isLoading ? (
                <Loading />
              ) : sessionsQuery.isError ? (
                <Alert>{errorMessage(sessionsQuery.error)}</Alert>
              ) : !sessionsQuery.data?.data.length ? (
                <Empty>You are not enrolled in any training sessions yet.</Empty>
              ) : (
                <div className="emp-session-list">
                  {sessionsQuery.data.data.map((s) => (
                    <div key={s.id} className="emp-session-item">
                      <div className="emp-session-main">
                        <div className="emp-session-title">
                          <strong>{s.topic}</strong>
                          <Badge tone={SESSION_TONE[s.status]}>{label(s.status)}</Badge>
                        </div>
                        <div className="muted small">
                          <span className="mono">{s.sessionNo}</span> · {label(s.category)} · {s.trainer} · {label(s.nature)}
                        </div>
                      </div>
                      <div className="emp-session-meta">
                        <div className="mono">{formatDate(s.trainingDate)}</div>
                        <div className="muted small mono">{s.durationHours} hrs</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {emp && (
            <section className="card card-pad" aria-label="Employment details">
              <div className="emp-section-head">
                <div>
                  <h2>Employment &amp; role details</h2>
                  <div className="muted small">Official record on file with HR</div>
                </div>
                <Link className="btn sm" to={`/employees/${emp.id}`}>
                  Full record
                </Link>
              </div>
              <dl className="dl">
                <DetailRow k="Employee ID"><span className="mono">{emp.employeeNo}</span></DetailRow>
                <DetailRow k="Joining date">{formatDate(emp.joiningDate)}</DetailRow>
                <DetailRow k="Confirmation date">{formatDate(emp.confirmationDate)}</DetailRow>
                {emp.probationEndDate && <DetailRow k="Probation ends">{formatDate(emp.probationEndDate)}</DetailRow>}
                <DetailRow k="Department">{emp.department?.name}</DetailRow>
                <DetailRow k="Designation">{emp.designation?.name}</DetailRow>
                <DetailRow k="Grade">{emp.grade ? `${emp.grade.name} (${emp.grade.code})` : ''}</DetailRow>
                <DetailRow k="Business & unit">
                  {[emp.business ? `${emp.business.name ?? ''} (${emp.business.code})`.trim() : '', emp.unit?.name].filter(Boolean).join(' · ')}
                </DetailRow>
                <DetailRow k="Reports to">
                  {emp.manager ? `${fullName(emp.manager)} (${emp.manager.employeeNo})` : ''}
                </DetailRow>
                <DetailRow k="Background on file">
                  {`${emp.education.length} education · ${emp.experience.length} experience`}
                </DetailRow>
              </dl>
            </section>
          )}
        </div>

        {/* Right column: Profile summary, My Department, Self-service shortcuts */}
        <div className="grid">
          {emp && (
            <section className="card card-pad" aria-label="Contact and personal summary">
              <div className="emp-section-head">
                <div>
                  <h2>Contact &amp; account info</h2>
                  <div className="muted small">Personal, emergency and payout summary</div>
                </div>
                <Link className="btn sm" to={`/employees/${emp.id}`}>
                  Details
                </Link>
              </div>
              <dl className="dl">
                <DetailRow k="Work email">{emp.workEmail}</DetailRow>
                <DetailRow k="Personal email">{emp.personalEmail}</DetailRow>
                <DetailRow k="Phone">{emp.phone}</DetailRow>
                <DetailRow k="Blood group">{emp.bloodGroup}</DetailRow>
                <DetailRow k="Present address">{emp.presentAddress}</DetailRow>
                <DetailRow k="Emergency contact">
                  {[emp.emergencyContactName, emp.emergencyContactRelation && `(${emp.emergencyContactRelation})`, emp.emergencyContactPhone]
                    .filter(Boolean)
                    .join(' ')}
                </DetailRow>
                <DetailRow k="Bank payout">
                  {emp.bankName
                    ? [emp.bankName, emp.bankAccountNumber ? `(${emp.bankAccountNumber})` : null].filter(Boolean).join(' ')
                    : ''}
                </DetailRow>
              </dl>
              {!emp.sensitiveVisible && (
                <p className="muted small" style={{ marginBottom: 0, marginTop: 12 }}>
                  Sensitive ID and bank account numbers are masked for privacy.
                </p>
              )}
            </section>
          )}

          {canReadDepartment && (
            <section className="card card-pad" aria-label="My department">
              <div className="emp-section-head">
                <div>
                  <h2>{myDepartment ? 'My department' : 'Organisation directory'}</h2>
                  <div className="muted small">
                    {myDepartment ? `${myDepartment.name} (${myDepartment.code})` : 'Departments across the organisation'}
                  </div>
                </div>
                <Link className="btn sm" to="/departments">
                  Org chart
                </Link>
              </div>
              {deptTreeQuery.isLoading ? (
                <Loading />
              ) : deptTreeQuery.isError ? (
                <Alert>{errorMessage(deptTreeQuery.error)}</Alert>
              ) : myDepartment ? (
                <dl className="dl">
                  <DetailRow k="Department">{myDepartment.name}</DetailRow>
                  <DetailRow k="Code"><span className="mono">{myDepartment.code}</span></DetailRow>
                  <DetailRow k="Department head">
                    {myDepartment.head ? `${myDepartment.head.name} (${myDepartment.head.employeeNo})` : 'Not assigned'}
                  </DetailRow>
                  <DetailRow k="Team headcount">
                    <span className="mono">{myDepartment.headcount}</span> {myDepartment.headcount === 1 ? 'person' : 'people'}
                  </DetailRow>
                  {myDepartment.costCenter && <DetailRow k="Cost center"><span className="mono">{myDepartment.costCenter}</span></DetailRow>}
                </dl>
              ) : (
                <p className="muted small" style={{ margin: 0 }}>
                  View all departments, reporting heads and grades in the directory.
                </p>
              )}
            </section>
          )}

          <section className="card card-pad" aria-label="Self-service shortcuts">
            <h2 style={{ marginBottom: 12 }}>Self-service &amp; directory</h2>
            <div className="emp-shortcut-list">
              {canReadEmployee && (
                <ShortcutLink
                  to={`/employees/${employeeId}`}
                  title="My profile & background"
                  sub="Personal info, education, work history & bank details"
                  badge={
                    byCategory.employee ? (
                      <Badge tone="amber">{byCategory.employee} new</Badge>
                    ) : undefined
                  }
                />
              )}
              {canReadLeave && (
                <ShortcutLink
                  to="/leave-attendance"
                  title="Leave & attendance"
                  sub="Check-in, leave requests, balances & shift schedule"
                  badge={
                    leaveUnreadCount > 0 ? (
                      <Badge tone="amber">{leaveUnreadCount} new</Badge>
                    ) : pendingLeaveCount > 0 ? (
                      <Badge tone="amber">{pendingLeaveCount} pending</Badge>
                    ) : undefined
                  }
                />
              )}
              {can('movement:read') && (
                <ShortcutLink
                  to="/movements"
                  title="Movement & conveyance"
                  sub="Log official visits, transport modes & export PDF bills"
                />
              )}
              {canReadTraining && (
                <ShortcutLink
                  to="/training"
                  title="Training & hours"
                  sub="Check annual target progress and enrolled sessions"
                  badge={
                    byCategory.training ? (
                      <Badge tone="amber">{byCategory.training} new</Badge>
                    ) : undefined
                  }
                />
              )}
              {can('probation:read') && (
                <ShortcutLink
                  to="/probation"
                  title="Probation tracker"
                  sub="Review probation assessments and confirmations"
                  badge={
                    byCategory.probation ? (
                      <Badge tone="amber">{byCategory.probation} new</Badge>
                    ) : undefined
                  }
                />
              )}
              {can('recruitment:read') && (
                <ShortcutLink
                  to="/recruitment"
                  title="Recruitment"
                  sub="Track open requisitions and hiring KPIs"
                  badge={
                    byCategory.recruitment ? (
                      <Badge tone="amber">{byCategory.recruitment} new</Badge>
                    ) : undefined
                  }
                />
              )}
              {canReadDepartment && (
                <ShortcutLink
                  to="/departments"
                  title="Departments"
                  sub="Browse teams, department heads and org structure"
                  badge={
                    byCategory.department ? (
                      <Badge tone="amber">{byCategory.department} new</Badge>
                    ) : undefined
                  }
                />
              )}
              {can('designation:read') && (
                <ShortcutLink
                  to="/designations"
                  title="Designations & grades"
                  sub="View company job titles and grade levels"
                />
              )}
              {can('org:read') && (
                <ShortcutLink
                  to="/organisation"
                  title="Organisation & KPIs"
                  sub="Business units and company HR targets"
                />
              )}
              {(canSubmitSeparation || can('separation:read')) && (
                <ShortcutLink
                  to="/separations"
                  title={can('separation:read') ? 'Resignation & separation' : 'My resignation'}
                  sub={
                    can('separation:read')
                      ? 'Review separation records and attrition analytics'
                      : openSeparation
                        ? `Current status: ${label(openSeparation.status)}`
                        : 'Submit or review resignation requests'
                  }
                  badge={
                    byCategory.separation ? (
                      <Badge tone="amber">{byCategory.separation} update{byCategory.separation === 1 ? '' : 's'}</Badge>
                    ) : openSeparation ? (
                      <Badge tone={SEP_TONE[openSeparation.status]}>{label(openSeparation.status)}</Badge>
                    ) : undefined
                  }
                />
              )}
            </div>
          </section>
        </div>
      </div>

      {!isOwnScope && user && <OrgOverview scope={user.scope} showHeading />}
    </div>
  );
}

function SnapshotCard({
  label: title,
  value,
  sub,
  badge,
  mono,
  compactValue,
  loading,
}: {
  label: string;
  value: string;
  sub: string;
  badge?: ReactNode;
  mono?: boolean;
  compactValue?: boolean;
  loading?: boolean;
}) {
  return (
    <div className="card stat emp-stat-card">
      <div className="emp-stat-top">
        <span className="l">{title}</span>
        {badge}
      </div>
      <div className={`n ${mono ? 'mono' : ''} ${compactValue ? 'emp-stat-compact' : ''}`}>
        {loading ? '…' : value}
      </div>
      <div className="muted small emp-stat-sub">{sub}</div>
    </div>
  );
}

function DetailRow({ k, children }: { k: string; children: ReactNode }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>{children || '—'}</dd>
    </>
  );
}

function ShortcutLink({ to, title, sub, badge }: { to: string; title: string; sub: string; badge?: ReactNode }) {
  return (
    <Link to={to} className="emp-shortcut">
      <div className="emp-shortcut-copy">
        <div className="emp-shortcut-title">
          <strong>{title}</strong>
          {badge}
        </div>
        <div className="muted small">{sub}</div>
      </div>
      <span className="emp-shortcut-arrow" aria-hidden="true">→</span>
    </Link>
  );
}
