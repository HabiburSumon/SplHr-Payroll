import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../api/client';
import type {
  MovementContextResponse,
  MovementLogRow,
  MovementSummaryResponse,
  Page,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { ExportButton, MonthPicker, Tabs } from '../components/kpi';
import { Alert, Badge, ConfirmDialog, Empty, Loading, PageHeader, Pagination } from '../components/ui';
import { formatDate, fullName, thisMonth } from '../lib/format';
import { useDebounced, useDepartments, useEmployeeOptions } from '../lib/hooks';
import MovementFormModal from './movements/MovementFormModal';
import TransportRulesTab from './movements/TransportRulesTab';

type TabId = 'logs' | 'rules';

export default function Movements() {
  const { user, can } = useAuth();
  const qc = useQueryClient();

  const isOrgUser = user?.scope !== 'own';
  const canWrite = can('movement:write');
  const canExport = can('movement:export');
  const canEditPolicy = canWrite && isOrgUser;

  const [tab, setTab] = useState<TabId>('logs');
  const [month, setMonth] = useState(thisMonth());
  const [employeeId, setEmployeeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [projectName, setProjectName] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [formModal, setFormModal] = useState<{ open: boolean; log?: MovementLogRow } | null>(null);
  const [deleting, setDeleting] = useState<MovementLogRow | null>(null);

  const debouncedSearch = useDebounced(search, 300);
  const deptsQ = useDepartments(isOrgUser);
  const empsQ = useEmployeeOptions(isOrgUser);

  const ctxQ = useQuery({
    queryKey: ['movements', 'context', user?.employeeId ?? null],
    queryFn: async () => (await api.get<MovementContextResponse>('/movements/context')).data,
  });

  const filterParams = {
    month,
    employeeId: isOrgUser ? employeeId || undefined : undefined,
    departmentId: isOrgUser ? departmentId || undefined : undefined,
    projectName: projectName || undefined,
    search: debouncedSearch || undefined,
  };

  const summaryQ = useQuery({
    queryKey: ['movements', 'summary', filterParams],
    enabled: tab === 'logs',
    queryFn: async () => (await api.get<MovementSummaryResponse>('/movements/summary', { params: filterParams })).data,
  });

  const logsQ = useQuery({
    queryKey: ['movements', 'logs', filterParams, page],
    enabled: tab === 'logs',
    queryFn: async () =>
      (await api.get<Page<MovementLogRow>>('/movements', { params: { ...filterParams, page, limit: 15 } })).data,
  });

  const delMut = useMutation({
    mutationFn: async (id: string) => api.delete(`/movements/${id}`),
    onSuccess: () => {
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: ['movements'] });
    },
  });

  const billEmployeeId = isOrgUser ? employeeId || user?.employeeId || '' : user?.employeeId || '';

  return (
    <div className="grid" style={{ gap: 18 }}>
      <PageHeader
        title="Movement & Conveyance Tracker"
        sub="Direct movement logging with designation-based transport policies, office vehicle zero-cost toggle & payroll exports"
      >
        {canWrite && (
          <button type="button" className="btn primary" onClick={() => setFormModal({ open: true })}>
            + Add Movement
          </button>
        )}
      </PageHeader>

      {isOrgUser && (
        <Tabs
          tabs={[
            { id: 'logs' as const, label: 'Movement Logs & Conveyance' },
            { id: 'rules' as const, label: 'Transport Policy Rules' },
          ]}
          value={tab}
          onChange={setTab}
        />
      )}

      {tab === 'logs' && (
        <>
          {/* Filter Bar & Exports */}
          <section className="card card-pad">
            <div className="mov-filter-toolbar">
              <div className="mov-filter-row">
                <MonthPicker
                  value={month}
                  onChange={(m) => {
                    setMonth(m);
                    setPage(1);
                  }}
                />

                {isOrgUser && (
                  <>
                    <select
                      aria-label="Filter department"
                      value={departmentId}
                      onChange={(e) => {
                        setDepartmentId(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="">All departments</option>
                      {(deptsQ.data ?? []).map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Filter employee"
                      value={employeeId}
                      onChange={(e) => {
                        setEmployeeId(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="">All employees</option>
                      {(empsQ.data ?? []).map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {fullName(emp)} ({emp.employeeNo})
                        </option>
                      ))}
                    </select>
                  </>
                )}

                <select
                  aria-label="Filter project"
                  value={projectName}
                  onChange={(e) => {
                    setProjectName(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All projects</option>
                  {(ctxQ.data?.projects ?? ['Head Office']).map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>

                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search employee, location, purpose…"
                  aria-label="Search movement logs"
                />
              </div>

              {canExport && (
                <div className="mov-export-row">
                  <div className="small muted">
                    Monthly totals &amp; voucher exports for <strong>{month}</strong>
                  </div>
                  <div className="actions">
                    <ExportButton
                      path="/movements/export/payroll"
                      params={{ ...filterParams, format: 'xlsx' }}
                      filename={`conveyance-payroll-${month}.xlsx`}
                      label="Export Monthly Payroll Sheet (Excel)"
                    />
                    {billEmployeeId && (
                      <ExportButton
                        path="/movements/export/bill"
                        params={{ month, employeeId: billEmployeeId, projectName: projectName || undefined }}
                        filename={`conveyance-bill-${month}.pdf`}
                        label="Print / Export Conveyance Bill (PDF)"
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Employee-wise Monthly Conveyance Summary */}
          <section className="card card-pad">
            <div className="emp-section-head">
              <div>
                <h2>Monthly Conveyance Summary ({month})</h2>
                <div className="muted small">
                  Total movement days and conveyance amount per employee for monthly salary processing
                </div>
              </div>
              {summaryQ.data && (
                <Badge tone="green">
                  Grand Total: BDT {summaryQ.data.grandTotal.toFixed(2)}
                </Badge>
              )}
            </div>

            {summaryQ.isLoading ? (
              <Loading />
            ) : summaryQ.isError ? (
              <Alert>{errorMessage(summaryQ.error)}</Alert>
            ) : !summaryQ.data?.rows.length ? (
              <Empty>No movement entries recorded for {month}.</Empty>
            ) : (
              <div className="table-wrap">
                <table className="mov-summary-table">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th className="hide-sm">Designation &amp; Department</th>
                      <th className="hide-sm">Project(s)</th>
                      <th className="right">Movement Days</th>
                      <th className="right hide-md">Trips</th>
                      <th className="right hide-md">Office Vehicle</th>
                      <th className="right">Total Conveyance (BDT)</th>
                      {canExport && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {summaryQ.data.rows.map((r) => (
                      <tr key={r.employeeId}>
                        <td>
                          <strong>{r.employeeName}</strong>
                          <div className="muted small mono">{r.employeeNo}</div>
                        </td>
                        <td className="small hide-sm">
                          {r.designation}
                          <div className="muted">{r.department}</div>
                        </td>
                        <td className="small hide-sm">{r.projects}</td>
                        <td className="right mono">{r.movementDays}</td>
                        <td className="right mono hide-md">{r.tripCount}</td>
                        <td className="right mono hide-md">{r.officeVehicleTrips}</td>
                        <td className="right mono">
                          <strong>{r.totalConveyanceAmount.toFixed(2)}</strong>
                        </td>
                        {canExport && (
                          <td className="right">
                            <ExportButton
                              path="/movements/export/bill"
                              params={{ month, employeeId: r.employeeId, projectName: projectName || undefined }}
                              filename={`conveyance-bill-${r.employeeNo}-${month}.pdf`}
                              label="Bill PDF"
                            />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Detailed Movement Logs */}
          <section className="card card-pad">
            <div className="emp-section-head">
              <div>
                <h2>Detailed Movement Logs</h2>
                <div className="muted small">Direct submissions (no approval workflow required)</div>
              </div>
            </div>

            {logsQ.isLoading ? (
              <Loading />
            ) : logsQ.isError ? (
              <Alert>{errorMessage(logsQ.error)}</Alert>
            ) : !logsQ.data?.data.length ? (
              <Empty>No movement logs found for the selected filter.</Empty>
            ) : (
              <>
                <div className="grid" style={{ gap: 12 }}>
                  {logsQ.data.data.map((log) => (
                    <div key={log.id} className="mov-log-card">
                      <div className="mov-log-header">
                        <div>
                          <div className="actions" style={{ gap: 8, flexWrap: 'wrap' }}>
                            <strong>{log.employeeName}</strong>
                            <span className="muted small mono">({log.employeeNo})</span>
                            <Badge tone="teal">{log.projectName}</Badge>
                            {(() => {
                              const hasFixed = log.entries.some((e) => e.isFixedConveyance);
                              const allFixed = log.entries.length > 0 && log.entries.every((e) => e.isFixedConveyance);
                              if (allFixed && log.totalAmount === 0) {
                                return <Badge tone="teal">Fixed</Badge>;
                              }
                              return (
                                <Badge tone="green">
                                  BDT {log.totalAmount.toFixed(2)}{hasFixed ? ' + Fixed' : ''}
                                </Badge>
                              );
                            })()}
                          </div>
                          <div className="muted small">
                            {formatDate(log.logDate)} · {log.designation} · {log.department}
                          </div>
                        </div>
                        <div className="actions">
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                className="btn sm"
                                onClick={() => setFormModal({ open: true, log })}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn sm danger"
                                onClick={() => setDeleting(log)}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="table-wrap">
                        <table className="mov-entries-table">
                          <thead>
                            <tr>
                              <th className="hide-sm">Date</th>
                              <th>From → To</th>
                              <th className="hide-md">Purpose</th>
                              <th className="hide-sm">Transport Mode</th>
                              <th className="hide-md">Deviation / Doc</th>
                              <th className="right">Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {log.entries.map((e) => (
                              <tr key={e.id}>
                                <td className="mono small hide-sm mov-date-cell">{formatDate(e.entryDate)}</td>
                                <td>
                                  <strong>{e.fromLocation}</strong> → <strong>{e.toLocation}</strong>
                                </td>
                                <td className="small hide-md">{e.purpose}</td>
                                <td className="small hide-sm">
                                  {e.officeVehicleUsed ? (
                                    <Badge tone="amber">Office Vehicle (0)</Badge>
                                  ) : (
                                    e.transportModes.join(' + ')
                                  )}
                                </td>
                                <td className="small hide-md">
                                  {e.deviationNote && <div>{e.deviationNote}</div>}
                                  {e.attachmentUrl && (
                                    <a href={e.attachmentUrl} target="_blank" rel="noreferrer">
                                      Receipt
                                    </a>
                                  )}
                                  {!e.deviationNote && !e.attachmentUrl && '—'}
                                </td>
                                <td className="right mono">
                                  {e.isFixedConveyance ? <Badge tone="teal">Fixed</Badge> : e.amount.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
                <Pagination
                  page={logsQ.data.meta.page}
                  totalPages={logsQ.data.meta.totalPages}
                  total={logsQ.data.meta.total}
                  limit={logsQ.data.meta.limit}
                  onPage={setPage}
                />
              </>
            )}
          </section>
        </>
      )}

      {tab === 'rules' && isOrgUser && <TransportRulesTab canEdit={canEditPolicy} />}

      {formModal?.open && (
        <MovementFormModal
          key={formModal.log?.id ?? 'new'}
          initial={formModal.log}
          isOrgUser={isOrgUser}
          employees={empsQ.data ?? []}
          ownEmployeeId={user?.employeeId ?? null}
          onClose={() => setFormModal(null)}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete Movement Log"
          message={`Delete movement log for ${deleting.employeeName} on ${formatDate(deleting.logDate)} (BDT ${deleting.totalAmount.toFixed(2)})?`}
          confirmLabel="Delete"
          danger
          busy={delMut.isPending}
          error={delMut.isError ? errorMessage(delMut.error) : null}
          onConfirm={() => delMut.mutate(deleting.id)}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}