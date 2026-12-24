import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type {
  DelegationRow,
  HolidayRow,
  LeaveBalance,
  LeaveRequest,
  LeaveStatus,
  LeaveTypeConfig,
  Page,
} from '../../api/types';
import { Alert, Badge, ConfirmDialog, Empty, Field, Loading, Modal, Pagination } from '../../components/ui';
import { formatDate, fullName, label, thisMonth } from '../../lib/format';
import { useDepartments, useEmployeeOptions } from '../../lib/hooks';
import { LeaveTypeConfigModal, ProvisionBalancesModal } from './OperationsModals';
import {
  currentYear,
  invalidateLeaveSuite,
  LeaveApprovalStatusCell,
  LeaveRequestModal,
  LeaveReviewModal,
  todayIso,
} from './shared';

interface TeamCalendarResponse {
  month: string;
  from: string;
  to: string;
  leaves: LeaveRequest[];
  holidays: HolidayRow[];
}

interface DelegateCandidate {
  id: string;
  email: string;
  employeeId: string | null;
}

type LeaveView = 'my' | 'approvals' | 'policies';

export default function LeaveTab({
  hasEmployee,
  isManagerOrHr,
  canApproveLeave,
  canWriteLeave,
  isAdmin = false,
  currentUserId = '',
}: {
  hasEmployee: boolean;
  isManagerOrHr: boolean;
  canApproveLeave: boolean;
  canWriteLeave: boolean;
  isAdmin?: boolean;
  currentUserId?: string;
}) {
  const qc = useQueryClient();
  const [view, setView] = useState<LeaveView>(hasEmployee ? 'my' : 'approvals');
  const [year, setYear] = useState(currentYear());
  const [statusFilter, setStatusFilter] = useState<LeaveStatus | ''>('pending');
  const [page, setPage] = useState(1);
  const [calMonth, setCalMonth] = useState(thisMonth());
  const [calDept, setCalDept] = useState('');
  const [balEmpId, setBalEmpId] = useState('');
  const [balYear, setBalYear] = useState(currentYear());

  // Modals
  const [applyModal, setApplyModal] = useState<{ mode: 'self' | 'admin' | 'edit'; req?: LeaveRequest } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<LeaveRequest | null>(null);
  const [delegModalOpen, setDelegModalOpen] = useState(false);
  const [reviewReq, setReviewReq] = useState<{ req: LeaveRequest; isDelegated?: boolean } | null>(null);
  const [ltcModal, setLtcModal] = useState<{ open: boolean; cfg?: LeaveTypeConfig } | null>(null);
  const [provOpen, setProvOpen] = useState(false);

  const employeesQ = useEmployeeOptions(isManagerOrHr);
  const deptsQ = useDepartments(view === 'approvals');

  const typesQ = useQuery({
    queryKey: ['leave', 'types'],
    queryFn: async () => (await api.get<LeaveTypeConfig[]>('/leave-attendance/leave-types')).data,
  });

  // My Leave Balances & Requests
  const myBalancesQ = useQuery({
    queryKey: ['leave', 'my-balances', year],
    enabled: hasEmployee && view === 'my',
    queryFn: async () => (await api.get<LeaveBalance[]>('/leave-attendance/my/leave-balances', { params: { year } })).data,
  });

  const myRequestsQ = useQuery({
    queryKey: ['leave', 'my-requests'],
    enabled: hasEmployee && view === 'my',
    queryFn: async () => (await api.get<Page<LeaveRequest>>('/leave-attendance/my/leave-requests', { params: { limit: 30 } })).data,
  });

  // Approvals & Calendar
  const orgLeavesQ = useQuery({
    queryKey: ['leave', 'requests', statusFilter, page],
    enabled: isManagerOrHr && view === 'approvals',
    queryFn: async () =>
      (await api.get<Page<LeaveRequest>>('/leave-attendance/leave-requests', {
        params: { page, limit: 15, status: statusFilter || undefined },
      })).data,
  });

  const delegatedQ = useQuery({
    queryKey: ['leave', 'delegated'],
    enabled: isManagerOrHr && view === 'approvals',
    queryFn: async () => (await api.get<LeaveRequest[]>('/leave-attendance/leave-requests/delegated')).data,
  });

  const calendarQ = useQuery({
    queryKey: ['leave', 'team-calendar', calMonth, calDept],
    enabled: isManagerOrHr && view === 'approvals',
    queryFn: async () =>
      (await api.get<TeamCalendarResponse>('/leave-attendance/team-calendar', {
        params: { month: calMonth, departmentId: calDept || undefined },
      })).data,
  });

  const delegationsQ = useQuery({
    queryKey: ['leave', 'delegations'],
    enabled: canApproveLeave && view === 'approvals',
    queryFn: async () => (await api.get<DelegationRow[]>('/leave-attendance/delegations')).data,
  });

  const empBalQ = useQuery({
    queryKey: ['leave', 'emp-balances', balEmpId, balYear],
    enabled: view === 'policies' && !!balEmpId,
    queryFn: async () =>
      (await api.get<LeaveBalance[]>(`/leave-attendance/leave-balances/${balEmpId}`, { params: { year: balYear } })).data,
  });

  const cancelLeave = useMutation({
    mutationFn: async (id: string) => api.patch(`/leave-attendance/leave-requests/${id}/cancel`),
    onSuccess: () => {
      setCancelTarget(null);
      invalidateLeaveSuite(qc);
    },
  });

  const revokeDelegation = useMutation({
    mutationFn: async (id: string) => api.delete(`/leave-attendance/delegations/${id}`),
    onSuccess: () => invalidateLeaveSuite(qc),
  });

  return (
    <div className="grid" style={{ gap: 18 }}>
      {isManagerOrHr && (
        <div className="la-subnav">
          {hasEmployee && (
            <button type="button" className={`btn sm ${view === 'my' ? 'primary' : ''}`} onClick={() => setView('my')}>
              My Leave Balances &amp; Requests
            </button>
          )}
          <button
            type="button"
            className={`btn sm ${view === 'approvals' ? 'primary' : ''}`}
            onClick={() => setView('approvals')}
          >
            Approvals &amp; Team Calendar
          </button>
          {canWriteLeave && (
            <button
              type="button"
              className={`btn sm ${view === 'policies' ? 'primary' : ''}`}
              onClick={() => setView('policies')}
            >
              Leave Policies &amp; Employee Balances
            </button>
          )}
        </div>
      )}

      {/* 1. PERSONAL LEAVE BALANCES & REQUESTS */}
      {view === 'my' && hasEmployee && (
        <>
          <section className="card card-pad">
            <div className="emp-section-head">
              <div>
                <h2>My Leave Balances ({year})</h2>
                <div className="muted small">Yearly assigned entitlement, carried forward, taken, and remaining balance (Fri &amp; Sat excluded)</div>
              </div>
              <div className="actions">
                <select aria-label="Balance year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
                  {[year - 1, year, year + 1].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn primary" onClick={() => setApplyModal({ mode: 'self' })}>
                  + Apply Leave
                </button>
              </div>
            </div>

            {myBalancesQ.isLoading ? (
              <Loading />
            ) : myBalancesQ.isError ? (
              <Alert>{errorMessage(myBalancesQ.error)}</Alert>
            ) : !myBalancesQ.data?.length ? (
              <Empty>No leave balances provisioned for {year} yet.</Empty>
            ) : (
              <div className="la-balance-grid">
                {myBalancesQ.data.map((b) => (
                  <div key={b.id} className="la-balance-card">
                    <div className="la-balance-title">{b.typeLabel}</div>
                    <div className="la-balance-num mono">{b.balance}</div>
                    <div className="muted small">
                      Assigned {b.entitled} · CF {b.carriedForward} · Taken {b.taken}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card card-pad">
            <div className="emp-section-head">
              <div>
                <h2>My Leave Requests</h2>
                <div className="muted small">Track multi-level approval stage, attachments, or cancel existing requests</div>
              </div>
            </div>

            {myRequestsQ.isLoading ? (
              <Loading />
            ) : myRequestsQ.isError ? (
              <Alert>{errorMessage(myRequestsQ.error)}</Alert>
            ) : !myRequestsQ.data?.data.length ? (
              <Empty>No leave requests submitted yet.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Dates</th>
                      <th className="right">Days</th>
                      <th>Approval Status</th>
                      <th>Attachment</th>
                      <th>Reason / Note</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {myRequestsQ.data.data.map((r) => {
                      const reqDays = r.requestedDays ?? r.days;
                      const modified = Number(r.days) !== Number(reqDays);
                      return (
                      <tr key={r.id}>
                        <td>
                          {r.typeLabel}
                          {r.isHalfDay && <div className="muted small">{label(r.halfDayPeriod)}</div>}
                        </td>
                        <td className="mono">
                          {formatDate(r.approvedFromDate ?? r.fromDate)} – {formatDate(r.approvedToDate ?? r.toDate)}
                          {(r.approvedFromDate && r.approvedFromDate !== r.fromDate) || (r.approvedToDate && r.approvedToDate !== r.toDate) ? (
                            <div className="muted small">Req: {formatDate(r.fromDate)} – {formatDate(r.toDate)}</div>
                          ) : null}
                        </td>
                        <td className="right mono">
                          <strong>{r.days}</strong>
                          {modified && <div className="muted small">of {reqDays} req.</div>}
                        </td>
                        <td>
                          <LeaveApprovalStatusCell r={r} />
                        </td>
                        <td>
                          {r.attachmentUrl ? (
                            <a href={r.attachmentUrl} target="_blank" rel="noreferrer">
                              View
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="small">
                          {r.reason ?? '—'}
                          {r.l1Note && <div className="muted">1st Note: {r.l1Note}</div>}
                          {r.l2Note && <div className="muted">2nd Note: {r.l2Note}</div>}
                          {r.rejectionReason && <div className="err">Rejected: {r.rejectionReason}</div>}
                        </td>
                        <td className="right actions">
                          {r.status === 'pending' && !r.l1ApprovedBy && (
                            <button type="button" className="btn sm" onClick={() => setApplyModal({ mode: 'edit', req: r })}>
                              Edit
                            </button>
                          )}
                          {(r.status === 'pending' || r.status === 'approved') && (
                            <button type="button" className="btn sm danger" onClick={() => setCancelTarget(r)}>
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    );})}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* 2. APPROVALS, DELEGATIONS & TEAM CALENDAR (with Friday & Saturday Weekend) */}
      {view === 'approvals' && isManagerOrHr && (
        <div className="grid" style={{ gap: 18 }}>
          {!!delegatedQ.data?.length && (
            <section className="card card-pad" style={{ background: 'var(--surface-2)' }}>
              <h2 style={{ marginTop: 0 }}>Delegated Leave Approvals</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Type</th>
                      <th>Dates</th>
                      <th className="right">Days</th>
                      <th>Stage</th>
                      <th>Reason</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {delegatedQ.data.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {r.employeeName} <span className="muted small mono">({r.employeeNo})</span>
                        </td>
                        <td>{r.typeLabel}</td>
                        <td className="mono">
                          {formatDate(r.fromDate)} – {formatDate(r.toDate)}
                        </td>
                        <td className="right mono">{r.days}</td>
                        <td className="mono small">
                          L{r.approvalLevel + 1}/{r.requiredLevels}
                        </td>
                        <td className="small">{r.reason ?? '—'}</td>
                        <td className="right">
                          <button
                            type="button"
                            className="btn sm primary"
                            onClick={() => setReviewReq({ req: r, isDelegated: true })}
                          >
                            Review (1/2)
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="card card-pad">
            <div className="emp-section-head">
              <h2>Leave Approvals</h2>
              <div className="actions">
                <select
                  aria-label="Filter leave status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as LeaveStatus | '');
                    setPage(1);
                  }}
                >
                  <option value="">All statuses</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                {canWriteLeave && (
                  <button type="button" className="btn sm primary" onClick={() => setApplyModal({ mode: 'admin' })}>
                    + Add Leave for Employee
                  </button>
                )}
              </div>
            </div>

            {orgLeavesQ.isLoading ? (
              <Loading />
            ) : orgLeavesQ.isError ? (
              <Alert>{errorMessage(orgLeavesQ.error)}</Alert>
            ) : !orgLeavesQ.data?.data.length ? (
              <Empty>No leave requests match this filter.</Empty>
            ) : (
              <>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Department</th>
                        <th>Type</th>
                        <th>Dates</th>
                        <th className="right">Days</th>
                        <th>Approval Status</th>
                        <th>Reason / Note</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {orgLeavesQ.data.data.map((r) => {
                        const reqDays = r.requestedDays ?? r.days;
                        const modified = Number(r.days) !== Number(reqDays);
                        const isStage2 = r.status === 'pending' && !!r.l1ApprovedBy;
                        const canActStage1 = !isStage2 && r.status === 'pending' && (canApproveLeave || isAdmin);
                        const canActStage2 = isStage2 && r.status === 'pending' && (canApproveLeave || isAdmin) && r.l1ApprovedBy !== currentUserId;
                        return (
                        <tr key={r.id}>
                          <td>
                            {r.employeeName} <div className="muted small mono">{r.employeeNo}</div>
                          </td>
                          <td>{r.department ?? '—'}</td>
                          <td>{r.typeLabel}</td>
                          <td className="mono">
                            {formatDate(r.approvedFromDate ?? r.fromDate)} – {formatDate(r.approvedToDate ?? r.toDate)}
                            {(r.approvedFromDate && r.approvedFromDate !== r.fromDate) || (r.approvedToDate && r.approvedToDate !== r.toDate) ? (
                              <div className="muted small">Req: {formatDate(r.fromDate)} – {formatDate(r.toDate)}</div>
                            ) : null}
                          </td>
                          <td className="right mono">
                            <strong>{r.days}</strong>
                            {modified && <div className="muted small">of {reqDays} req.</div>}
                          </td>
                          <td>
                            <LeaveApprovalStatusCell r={r} />
                          </td>
                          <td className="small">
                            {r.reason ?? '—'}
                            {r.l1Note && <div className="muted">HR/Mgr: {r.l1Note}</div>}
                            {r.l2Note && <div className="muted">Admin: {r.l2Note}</div>}
                            {r.rejectionReason && <div className="err">Rejected: {r.rejectionReason}</div>}
                          </td>
                          <td className="right actions">
                            {canActStage1 && (
                              <button
                                type="button"
                                className="btn sm primary"
                                onClick={() => setReviewReq({ req: r })}
                              >
                                Approve (1/2)
                              </button>
                            )}
                            {canActStage2 && (
                              <button
                                type="button"
                                className="btn sm primary"
                                onClick={() => setReviewReq({ req: r })}
                              >
                                Final Approve (2/2)
                              </button>
                            )}
                            {isStage2 && !canActStage2 && (
                              <span className="muted small">
                                {r.l1ApprovedBy === currentUserId ? 'Waiting 2nd approver' : 'Awaiting 2nd approval'}
                              </span>
                            )}
                            {canWriteLeave && (r.status === 'pending' || r.status === 'approved') && (
                              <button type="button" className="btn sm danger" onClick={() => setCancelTarget(r)}>
                                Cancel
                              </button>
                            )}
                          </td>
                        </tr>
                      );})}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={orgLeavesQ.data.meta.page}
                  totalPages={orgLeavesQ.data.meta.totalPages}
                  total={orgLeavesQ.data.meta.total}
                  limit={orgLeavesQ.data.meta.limit}
                  onPage={setPage}
                />
              </>
            )}
          </section>

          <section className="card card-pad">
            <div className="emp-section-head">
              <div>
                <h2>Team Leave Calendar</h2>
                <div className="muted small">Weekly weekend: Friday &amp; Saturday</div>
              </div>
              <div className="actions">
                <input type="month" value={calMonth} onChange={(e) => setCalMonth(e.target.value)} aria-label="Calendar month" />
                <select value={calDept} onChange={(e) => setCalDept(e.target.value)} aria-label="Filter department">
                  <option value="">All departments</option>
                  {(deptsQ.data ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {calendarQ.isLoading ? (
              <Loading />
            ) : calendarQ.isError ? (
              <Alert>{errorMessage(calendarQ.error)}</Alert>
            ) : calendarQ.data ? (
              <TeamCalendarGrid data={calendarQ.data} />
            ) : null}
          </section>

          {canApproveLeave && (
            <section className="card card-pad">
              <div className="emp-section-head">
                <h2>Approval Delegations</h2>
                <button type="button" className="btn sm primary" onClick={() => setDelegModalOpen(true)}>
                  + Delegate Approval
                </button>
              </div>
              {!delegationsQ.data?.length ? (
                <Empty>No active or past approval delegations.</Empty>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Delegator</th>
                        <th>Delegate</th>
                        <th>Period</th>
                        <th>Status</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {delegationsQ.data.map((d) => (
                        <tr key={d.id}>
                          <td>{d.delegatorEmail}</td>
                          <td>{d.delegateEmail}</td>
                          <td className="mono">
                            {formatDate(d.fromDate)} – {formatDate(d.toDate)}
                          </td>
                          <td>
                            <Badge tone={d.isActive ? 'green' : undefined}>{d.isActive ? 'Active' : 'Inactive'}</Badge>
                          </td>
                          <td className="right">
                            {d.isActive && (
                              <button
                                type="button"
                                className="btn sm danger"
                                disabled={revokeDelegation.isPending}
                                onClick={() => revokeDelegation.mutate(d.id)}
                              >
                                Deactivate
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* 3. LEAVE TYPE POLICIES & EMPLOYEE BALANCE SYNC LOOKUP */}
      {view === 'policies' && canWriteLeave && (
        <div className="grid" style={{ gap: 18 }}>
          <section className="card card-pad">
            <div className="emp-section-head">
              <div>
                <h2>Leave Type Policies</h2>
                <div className="muted small">Updating any leave policy automatically updates eligible employees’ yearly balances</div>
              </div>
              <div className="actions">
                <button type="button" className="btn sm" onClick={() => setProvOpen(true)}>
                  Provision Year Balances
                </button>
                <button type="button" className="btn sm primary" onClick={() => setLtcModal({ open: true })}>
                  + Add Leave Policy
                </button>
              </div>
            </div>
            {typesQ.isLoading ? (
              <Loading />
            ) : !typesQ.data?.length ? (
              <Empty>No leave type configurations found.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Type</th>
                      <th className="right">Days/Yr</th>
                      <th>Accrual</th>
                      <th className="right">CF / Encash</th>
                      <th>Eligibility</th>
                      <th>Flags</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {typesQ.data.map((c) => (
                      <tr key={c.id}>
                        <td>
                          {c.name}
                          {c.employeeGroup && <div className="muted small">Group: {c.employeeGroup}</div>}
                        </td>
                        <td>{label(c.type)}</td>
                        <td className="right mono">{c.yearlyEntitlement}</td>
                        <td className="small">{label(c.accrualMethod)}</td>
                        <td className="right mono small">
                          {c.carryForwardLimit} / {c.encashable ? c.encashmentLimit : 'No'}
                        </td>
                        <td className="small">
                          {label(c.eligibleGender)} · {c.minServiceMonths}m service
                        </td>
                        <td className="actions">
                          <Badge tone={c.isPaid ? 'green' : undefined}>{c.isPaid ? 'Paid' : 'Unpaid'}</Badge>
                          {c.requiresAttachment && <Badge tone="amber">Attachment</Badge>}
                        </td>
                        <td className="right">
                          <button type="button" className="btn sm" onClick={() => setLtcModal({ open: true, cfg: c })}>
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card card-pad">
            <div className="emp-section-head">
              <div>
                <h2>Employee Leave Balances ({balYear})</h2>
                <div className="muted small">Inspect yearly assigned, carried forward, taken, and remaining leave per employee</div>
              </div>
              <div className="actions">
                <select aria-label="Employee balance lookup" value={balEmpId} onChange={(e) => setBalEmpId(e.target.value)}>
                  <option value="">Select employee…</option>
                  {(employeesQ.data ?? []).map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {fullName(emp)} ({emp.employeeNo})
                    </option>
                  ))}
                </select>
                <select aria-label="Balance lookup year" value={balYear} onChange={(e) => setBalYear(Number(e.target.value))}>
                  {[balYear - 1, balYear, balYear + 1].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {!balEmpId ? (
              <Empty>Select an employee above to view their synced yearly leave balances.</Empty>
            ) : empBalQ.isLoading ? (
              <Loading />
            ) : empBalQ.isError ? (
              <Alert>{errorMessage(empBalQ.error)}</Alert>
            ) : !empBalQ.data?.length ? (
              <Empty>No balances recorded for this employee in {balYear}.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Leave Type</th>
                      <th className="right">Assigned</th>
                      <th className="right">Carried Fwd</th>
                      <th className="right">Taken</th>
                      <th className="right">Remaining</th>
                    </tr>
                  </thead>
                  <tbody>
                    {empBalQ.data.map((b) => (
                      <tr key={b.id}>
                        <td>{b.typeLabel}</td>
                        <td className="right mono">{b.entitled}</td>
                        <td className="right mono">{b.carriedForward}</td>
                        <td className="right mono">{b.taken}</td>
                        <td className="right mono">
                          <Badge tone={b.balance > 0 ? 'green' : b.balance === 0 ? 'amber' : 'red'}>{b.balance}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Modals */}
      {applyModal && (
        <LeaveRequestModal
          mode={applyModal.mode}
          initial={applyModal.req}
          balances={myBalancesQ.data}
          typeConfigs={typesQ.data}
          employees={employeesQ.data ?? []}
          onClose={() => setApplyModal(null)}
        />
      )}

      {cancelTarget && (
        <ConfirmDialog
          title="Cancel Leave Request"
          message={`Cancel leave for ${cancelTarget.employeeName} (${formatDate(cancelTarget.fromDate)} – ${formatDate(cancelTarget.toDate)})? Approved leave days will be reversed automatically.`}
          confirmLabel="Cancel Leave"
          danger
          busy={cancelLeave.isPending}
          error={cancelLeave.isError ? errorMessage(cancelLeave.error) : null}
          onConfirm={() => cancelLeave.mutate(cancelTarget.id)}
          onClose={() => setCancelTarget(null)}
        />
      )}

      {reviewReq && (
        <LeaveReviewModal
          request={reviewReq.req}
          isDelegated={reviewReq.isDelegated}
          onClose={() => setReviewReq(null)}
        />
      )}

      {delegModalOpen && <CreateDelegationModal onClose={() => setDelegModalOpen(false)} />}
      {ltcModal?.open && <LeaveTypeConfigModal cfg={ltcModal.cfg} onClose={() => setLtcModal(null)} />}
      {provOpen && <ProvisionBalancesModal onClose={() => setProvOpen(false)} />}
    </div>
  );
}

/** Sun–Sat week grid highlighting Friday & Saturday as the weekly weekend. */
function TeamCalendarGrid({ data }: { data: TeamCalendarResponse }) {
  const firstDay = new Date(`${data.from}T00:00:00Z`);
  const lastDay = new Date(`${data.to}T00:00:00Z`);
  const totalDays = lastDay.getUTCDate();
  const sundayStartOffset = firstDay.getUTCDay();

  const cells: (number | null)[] = [
    ...Array.from({ length: sundayStartOffset }, () => null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const holidayMap = new Map<string, HolidayRow>();
  for (const h of data.holidays) holidayMap.set(h.date, h);

  return (
    <div className="la-cal-grid">
      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri (Wknd)', 'Sat (Wknd)'].map((d, i) => (
        <div key={d} className={`la-cal-head ${i === 5 || i === 6 ? 'weekend' : ''}`}>
          {d}
        </div>
      ))}
      {cells.map((day, idx) => {
        if (!day) return <div key={`empty-${idx}`} className="la-cal-cell empty" />;
        const dateStr = `${data.month}-${String(day).padStart(2, '0')}`;
        const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
        const isWeekend = dow === 5 || dow === 6;
        const hol = holidayMap.get(dateStr);
        const dayLeaves = data.leaves.filter((l) => l.fromDate <= dateStr && l.toDate >= dateStr);
        return (
          <div key={dateStr} className={`la-cal-cell ${hol ? 'holiday' : isWeekend ? 'weekend' : ''}`}>
            <div className="la-cal-day mono">{day}</div>
            {isWeekend && !hol && <div className="la-cal-tag wknd">Weekend</div>}
            {hol && <div className="la-cal-tag hol">{hol.name}</div>}
            {dayLeaves.slice(0, 4).map((l) => (
              <div key={l.id} className={`la-cal-tag ${l.status}`} title={`${l.employeeName} (${l.typeLabel})`}>
                {l.employeeName.split(' ')[0]} · {l.type}
              </div>
            ))}
            {dayLeaves.length > 4 && <div className="muted small">+{dayLeaves.length - 4} more</div>}
          </div>
        );
      })}
    </div>
  );
}

function CreateDelegationModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const candidatesQ = useQuery({
    queryKey: ['leave', 'delegate-candidates'],
    queryFn: async () => (await api.get<DelegateCandidate[]>('/leave-attendance/delegate-candidates')).data,
  });
  const [delegateUserId, setDelegateUserId] = useState('');
  const [fromDate, setFromDate] = useState(todayIso());
  const [toDate, setToDate] = useState(todayIso());

  const mut = useMutation({
    mutationFn: async () => api.post('/leave-attendance/delegations', { delegateUserId, fromDate, toDate }),
    onSuccess: () => {
      invalidateLeaveSuite(qc);
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mut.mutate();
  }

  return (
    <Modal
      title="Delegate Leave Approval Authority"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={mut.isPending}>
            Cancel
          </button>
          <button type="submit" form="deleg-form" className="btn primary" disabled={mut.isPending || !delegateUserId}>
            {mut.isPending ? 'Saving…' : 'Assign Delegate'}
          </button>
        </>
      }
    >
      <form id="deleg-form" className="form-grid" onSubmit={onSubmit}>
        <Field label="Delegate User" htmlFor="del-user" full>
          <select id="del-user" value={delegateUserId} onChange={(e) => setDelegateUserId(e.target.value)} required>
            <option value="">Select colleague…</option>
            {(candidatesQ.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.email}
              </option>
            ))}
          </select>
        </Field>
        <Field label="From Date" htmlFor="del-from">
          <input id="del-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} required />
        </Field>
        <Field label="To Date" htmlFor="del-to">
          <input id="del-to" type="date" value={toDate} min={fromDate} onChange={(e) => setToDate(e.target.value)} required />
        </Field>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}
