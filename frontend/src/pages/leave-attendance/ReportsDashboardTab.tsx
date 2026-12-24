import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { LeaveDashboard, ReportResult } from '../../api/types';
import { ExportButton, KpiTable, MonthPicker } from '../../components/kpi';
import { Alert, Badge, Empty, Field, Loading } from '../../components/ui';
import { fullName, thisMonth } from '../../lib/format';
import { useDepartments, useDesignations, useEmployeeOptions } from '../../lib/hooks';
import { todayIso } from './shared';

type ReportKind =
  | 'daily'
  | 'monthly'
  | 'late_early'
  | 'absent'
  | 'leave_balance'
  | 'leave_history'
  | 'overtime'
  | 'shift_roster';

type PeriodMode = 'daily' | 'monthly' | 'range';

const REPORT_OPTIONS: { id: ReportKind; label: string; group: 'attendance' | 'leave' }[] = [
  { id: 'daily', label: 'Daily / Log Attendance Report', group: 'attendance' },
  { id: 'monthly', label: 'Attendance & Payroll Summary', group: 'attendance' },
  { id: 'late_early', label: 'Late & Early Departure Report', group: 'attendance' },
  { id: 'absent', label: 'Absenteeism Report', group: 'attendance' },
  { id: 'leave_balance', label: 'Leave Balance Report', group: 'leave' },
  { id: 'leave_history', label: 'Leave Application History', group: 'leave' },
  { id: 'overtime', label: 'Overtime Report', group: 'attendance' },
  { id: 'shift_roster', label: 'Shift Roster Report', group: 'attendance' },
];

function addDaysIso(baseIso: string, delta: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export default function ReportsDashboardTab({
  scope = 'all',
  canReadAtt,
  canExportAtt,
  canReadLeave,
  isOwnScope = false,
  ownEmployeeId = null,
}: {
  scope?: 'all' | 'attendance' | 'leave';
  canReadAtt: boolean;
  canExportAtt: boolean;
  canReadLeave: boolean;
  isOwnScope?: boolean;
  ownEmployeeId?: string | null;
}) {
  const today = todayIso();
  const visibleReports =
    scope === 'all' ? REPORT_OPTIONS : REPORT_OPTIONS.filter((r) => r.group === scope);
  const defaultReport: ReportKind = scope === 'leave' ? 'leave_balance' : 'daily';
  const [showKpis, setShowKpis] = useState(false);
  const [report, setReport] = useState<ReportKind>(defaultReport);
  const [periodMode, setPeriodMode] = useState<PeriodMode>('monthly');
  const [month, setMonth] = useState(thisMonth());
  const [date, setDate] = useState(today);
  const [fromDate, setFromDate] = useState(`${thisMonth()}-01`);
  const [toDate, setToDate] = useState(today);
  const [departmentId, setDepartmentId] = useState('');
  const [designationId, setDesignationId] = useState('');
  const [employeeId, setEmployeeId] = useState('');

  const showOrgPickers = !isOwnScope;
  const deptsQ = useDepartments(showOrgPickers);
  const desigsQ = useDesignations(departmentId || undefined, showOrgPickers);
  const empsQ = useEmployeeOptions(showOrgPickers);

  const filterParams = {
    report,
    month: periodMode === 'monthly' ? month : undefined,
    date: periodMode === 'daily' ? date : undefined,
    fromDate: periodMode === 'range' ? fromDate : undefined,
    toDate: periodMode === 'range' ? toDate : undefined,
    departmentId: showOrgPickers && departmentId ? departmentId : undefined,
    designationId: showOrgPickers && designationId ? designationId : undefined,
    employeeId: showOrgPickers ? employeeId || undefined : ownEmployeeId || undefined,
  };

  const reportQ = useQuery({
    queryKey: ['attendance', 'reports', filterParams],
    enabled: canReadAtt,
    queryFn: async () => (await api.get<ReportResult>('/leave-attendance/reports', { params: filterParams })).data,
  });

  const dashQ = useQuery({
    queryKey: ['leave', 'dashboard', month],
    enabled: canReadLeave && showKpis && showOrgPickers,
    queryFn: async () => (await api.get<LeaveDashboard>('/leave-attendance/dashboard', { params: { month } })).data,
  });

  const selectedEmp = employeeId ? (empsQ.data ?? []).find((e) => e.id === employeeId) : null;
  const periodSuffix =
    periodMode === 'daily' ? date : periodMode === 'range' ? `${fromDate}_to_${toDate}` : month;
  const filePrefix = selectedEmp ? `${selectedEmp.employeeNo}-` : isOwnScope ? 'my-' : 'all-employees-';

  function onReportChange(next: ReportKind) {
    setReport(next);
    if (next === 'monthly' && periodMode === 'daily') {
      setPeriodMode('monthly');
    }
  }

  function applyQuickPreset(preset: 'today' | 'yesterday' | 'last7' | 'month') {
    if (preset === 'today') {
      setPeriodMode('daily');
      setDate(today);
    } else if (preset === 'yesterday') {
      setPeriodMode('daily');
      setDate(addDaysIso(today, -1));
    } else if (preset === 'last7') {
      setPeriodMode('range');
      setFromDate(addDaysIso(today, -6));
      setToDate(today);
    } else {
      setPeriodMode('monthly');
      setMonth(thisMonth());
    }
  }

  return (
    <div className="grid" style={{ gap: 18 }}>
      <div className="card card-pad">
        <div className="emp-section-head">
          <div>
            <h2>Attendance &amp; Leave Reports</h2>
            <div className="muted small">Export daily, monthly, or custom date-range reports to Excel or PDF</div>
          </div>
          <div className="actions">
            {isOwnScope ? (
              <Badge tone="teal">Personal Report (Own Attendance &amp; Leave)</Badge>
            ) : selectedEmp ? (
              <Badge tone="teal">
                Individual: {fullName(selectedEmp)} ({selectedEmp.employeeNo})
              </Badge>
            ) : (
              <Badge tone="green">All Employees in Scope</Badge>
            )}
            {canReadLeave && showOrgPickers && (
              <button type="button" className="btn sm" onClick={() => setShowKpis((v) => !v)}>
                {showKpis ? 'Hide Analytics' : 'Show Leave Analytics'}
              </button>
            )}
          </div>
        </div>

        {canReadAtt && (
          <div className="grid" style={{ gap: 16 }}>
            <div className="la-report-filters">
              <Field label="Report Type" htmlFor="rep-type">
                <select id="rep-type" value={report} onChange={(e) => onReportChange(e.target.value as ReportKind)}>
                  {visibleReports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Date Selection Mode" htmlFor="rep-mode">
                <select id="rep-mode" value={periodMode} onChange={(e) => setPeriodMode(e.target.value as PeriodMode)}>
                  <option value="daily">Daily (Exact Single Date)</option>
                  <option value="monthly">Monthly (Full Month)</option>
                  <option value="range">Custom Date Range (From – To)</option>
                </select>
              </Field>

              {periodMode === 'daily' && (
                <Field
                  label="Select Exact Date (YYYY-MM-DD)"
                  htmlFor="rep-date"
                  hint={`Daily snapshot date, e.g. ${today}`}
                >
                  <input
                    id="rep-date"
                    type="date"
                    value={date}
                    placeholder="YYYY-MM-DD"
                    onChange={(e) => setDate(e.target.value)}
                  />
                </Field>
              )}

              {periodMode === 'monthly' && (
                <Field label="Select Month & Year" htmlFor="rep-month" hint={`Reporting month (${month})`}>
                  <div id="rep-month">
                    <MonthPicker value={month} onChange={setMonth} />
                  </div>
                </Field>
              )}

              {periodMode === 'range' && (
                <>
                  <Field
                    label="From Date (Start: YYYY-MM-DD)"
                    htmlFor="rep-from"
                    hint={`Range start date, e.g. ${thisMonth()}-01`}
                  >
                    <input
                      id="rep-from"
                      type="date"
                      value={fromDate}
                      placeholder="YYYY-MM-DD"
                      max={toDate || undefined}
                      onChange={(e) => setFromDate(e.target.value)}
                    />
                  </Field>
                  <Field
                    label="To Date (End: YYYY-MM-DD)"
                    htmlFor="rep-to"
                    hint={`Range end date, e.g. ${today}`}
                  >
                    <input
                      id="rep-to"
                      type="date"
                      value={toDate}
                      placeholder="YYYY-MM-DD"
                      min={fromDate || undefined}
                      onChange={(e) => setToDate(e.target.value)}
                    />
                  </Field>
                </>
              )}

              {showOrgPickers && (
                <>
                  <Field label="Department" htmlFor="rep-dept">
                    <select
                      id="rep-dept"
                      value={departmentId}
                      onChange={(e) => {
                        setDepartmentId(e.target.value);
                        setDesignationId('');
                      }}
                    >
                      <option value="">All departments</option>
                      {(deptsQ.data ?? []).map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field label="Designation" htmlFor="rep-desig">
                    <select id="rep-desig" value={designationId} onChange={(e) => setDesignationId(e.target.value)}>
                      <option value="">All designations</option>
                      {(desigsQ.data ?? []).map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field label="Employee (All or Individual)" htmlFor="rep-emp">
                    <select id="rep-emp" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                      <option value="">All employees (Combined)</option>
                      {(empsQ.data ?? []).map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {fullName(emp)} ({emp.employeeNo})
                        </option>
                      ))}
                    </select>
                  </Field>
                </>
              )}
            </div>

            <div className="la-report-bar">
              {canExportAtt && (
                <div className="actions">
                  <ExportButton
                    path="/leave-attendance/reports/export"
                    params={{ ...filterParams, format: 'xlsx' }}
                    filename={`${filePrefix}${report}-${periodSuffix}.xlsx`}
                    label="Export Excel"
                  />
                  <ExportButton
                    path="/leave-attendance/reports/export"
                    params={{ ...filterParams, format: 'pdf' }}
                    filename={`${filePrefix}${report}-${periodSuffix}.pdf`}
                    label="Export PDF"
                  />
                </div>
              )}

              <div className="la-subnav">
                <span className="muted small">Quick date:</span>
                <button type="button" className="btn sm" onClick={() => applyQuickPreset('today')}>
                  Today ({today})
                </button>
                <button type="button" className="btn sm" onClick={() => applyQuickPreset('yesterday')}>
                  Yesterday
                </button>
                <button type="button" className="btn sm" onClick={() => applyQuickPreset('last7')}>
                  Last 7 Days
                </button>
                <button type="button" className="btn sm" onClick={() => applyQuickPreset('month')}>
                  This Month ({thisMonth()})
                </button>
              </div>
            </div>

            {reportQ.isLoading ? (
              <Loading />
            ) : reportQ.isError ? (
              <Alert>{errorMessage(reportQ.error)}</Alert>
            ) : !reportQ.data?.rows.length ? (
              <Empty>No records found for this date/filter selection.</Empty>
            ) : (
              <div>
                <div className="muted small" style={{ marginBottom: 8 }}>
                  <strong>{reportQ.data.title}</strong> · {reportQ.data.rows.length} row(s)
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {reportQ.data.headers.map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {reportQ.data.rows.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <td key={ci} className={typeof cell === 'number' ? 'mono' : ''}>
                              {cell === null || cell === undefined || cell === '' ? '—' : String(cell)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {showKpis && canReadLeave && showOrgPickers && (
          <div className="grid" style={{ gap: 18, marginTop: 20 }}>
            <div className="toolbar">
              <Field label="Analytics Month" htmlFor="dash-month">
                <div id="dash-month">
                  <MonthPicker value={month} onChange={setMonth} />
                </div>
              </Field>
            </div>
            {dashQ.isLoading ? (
              <Loading />
            ) : dashQ.isError ? (
              <Alert>{errorMessage(dashQ.error)}</Alert>
            ) : dashQ.data ? (
              <>
                <KpiTable kpis={dashQ.data.kpis} />

                <div className="grid grid-2" style={{ gap: 18 }}>
                  <div className="card card-pad">
                    <h3 style={{ marginTop: 0 }}>Leave Utilization by Type</h3>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Type</th>
                            <th className="right">Requests</th>
                            <th className="right">Approved</th>
                            <th className="right">Pending</th>
                            <th className="right">Days Taken</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dashQ.data.leaveTypes.map((lt) => (
                            <tr key={lt.type}>
                              <td>{lt.label}</td>
                              <td className="right mono">{lt.requests}</td>
                              <td className="right mono">{lt.approved}</td>
                              <td className="right mono">{lt.pending}</td>
                              <td className="right mono">{lt.daysTaken}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="card card-pad">
                    <h3 style={{ marginTop: 0 }}>Department Leave Summary</h3>
                    {!dashQ.data.departmentSummary.length ? (
                      <Empty>No department data.</Empty>
                    ) : (
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Department</th>
                              <th className="right">Employees</th>
                              <th className="right">Pending</th>
                              <th className="right">Days Taken</th>
                            </tr>
                          </thead>
                          <tbody>
                            {dashQ.data.departmentSummary.map((d) => (
                              <tr key={d.department}>
                                <td>{d.department}</td>
                                <td className="right mono">{d.employees}</td>
                                <td className="right mono">
                                  {d.pendingRequests > 0 ? <Badge tone="amber">{d.pendingRequests}</Badge> : 0}
                                </td>
                                <td className="right mono">{d.totalDays}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
