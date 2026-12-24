import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { Page, PayRun, PayrollOverview, PayrollSheetType, Payslip } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { download } from '../../components/kpi';
import { Alert, Badge, ConfirmDialog, Empty, Loading, Pagination } from '../../components/ui';
import { bdt, formatDate, label, monthLabel } from '../../lib/format';
import { useBusinesses, useDepartments } from '../../lib/hooks';
import {
  AdjustPayslipModal,
  FormulaEditModal,
  ImportAdjustmentsModal,
  PAY_STATUS_TONE,
  PayFlags,
  PayslipModal,
  RunPayrollModal,
  SHEET_TYPE_META,
  runSheetType,
} from './PayrollModals';

export default function PayrollOverviewTab() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const canWrite = can('payroll:write');
  const canApprove = can('payroll:approve');
  const canExport = can('payroll:export');

  const businesses = useBusinesses(can('org:read'));
  const departments = useDepartments();

  const [monthFilter, setMonthFilter] = useState('');
  const [businessId, setBusinessId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sheetTypeFilter, setSheetTypeFilter] = useState<'' | PayrollSheetType>('');
  const [page, setPage] = useState(1);

  const [createSheetType, setCreateSheetType] = useState<PayrollSheetType | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [runView, setRunView] = useState<'all' | 'beftn' | 'cash'>('all');
  const [viewingSlip, setViewingSlip] = useState<Payslip | null>(null);
  const [adjustingSlip, setAdjustingSlip] = useState<Payslip | null>(null);
  const [formulaSlip, setFormulaSlip] = useState<Payslip | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [deletingRun, setDeletingRun] = useState<PayRun | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const handleDownload = async (key: string, path: string, params: Record<string, unknown>, filename: string) => {
    setActionErr(null);
    setDownloadingKey(key);
    try {
      await download(path, params, filename);
    } catch (e) {
      let msg = errorMessage(e);
      const data = (e as { response?: { data?: unknown } })?.response?.data;
      if (data instanceof Blob) {
        try {
          const parsed = JSON.parse(await data.text()) as { message?: string | string[] };
          if (parsed?.message) msg = Array.isArray(parsed.message) ? parsed.message.join(', ') : parsed.message;
        } catch {
          // keep fallback error message
        }
      }
      setActionErr(msg);
    } finally {
      setDownloadingKey(null);
    }
  };

  const overviewQ = useQuery({
    queryKey: ['payroll', 'overview'],
    queryFn: async () => (await api.get<PayrollOverview>('/payroll/overview')).data,
  });

  const runsQ = useQuery({
    queryKey: ['payroll', 'runs', { monthFilter, businessId, departmentId, statusFilter, sheetTypeFilter, page }],
    queryFn: async () =>
      (
        await api.get<Page<PayRun>>('/payroll/pay-runs', {
          params: {
            month: monthFilter || undefined,
            businessId: businessId || undefined,
            departmentId: departmentId || undefined,
            status: statusFilter || undefined,
            sheetType: sheetTypeFilter || undefined,
            page,
            limit: 15,
          },
        })
      ).data,
    placeholderData: (p) => p,
  });

  const latestByTypeQ = useQuery({
    queryKey: ['payroll', 'runs', 'latest-by-type'],
    queryFn: async () =>
      (await api.get<Page<PayRun>>('/payroll/pay-runs', { params: { page: 1, limit: 30 } })).data,
  });

  const detailQ = useQuery({
    queryKey: ['payroll', 'run', selectedRunId],
    enabled: !!selectedRunId,
    queryFn: async () => (await api.get<PayRun>(`/payroll/pay-runs/${selectedRunId}`)).data,
  });

  const transitionMut = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: 'submit-review' | 'reopen' | 'approve' | 'mark-paid' | 'lock' }) => {
      setActionErr(null);
      return (await api.post<PayRun>(`/payroll/pay-runs/${id}/${action}`, {})).data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['payroll'] });
    },
    onError: (e) => setActionErr(errorMessage(e)),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => api.delete(`/payroll/pay-runs/${id}`),
    onSuccess: () => {
      setDeletingRun(null);
      setSelectedRunId(null);
      void qc.invalidateQueries({ queryKey: ['payroll'] });
    },
  });

  const ov = overviewQ.data;
  const allRecentRuns = latestByTypeQ.data?.data ?? runsQ.data?.data ?? [];
  const latestRun = allRecentRuns[0] ?? ov?.latestRun ?? null;
  const latestBeftnRun = allRecentRuns.find((r) => runSheetType(r) === 'beftn') ?? latestRun;
  const latestProjectRun = allRecentRuns.find((r) => runSheetType(r) === 'project_wise') ?? latestRun;
  const latestCashRun = allRecentRuns.find((r) => runSheetType(r) === 'cash') ?? latestRun;
  const effBank = (r: PayRun) => {
    const bank = Number(r.totalBank ?? 0);
    const cash = Number(r.totalCash ?? 0);
    const net = Number(r.totalNet ?? 0);
    return bank === 0 && cash === 0 && net > 0 ? net : bank;
  };
  const slipBank = (s: Payslip) => {
    const bank = Number(s.bankAmount ?? 0);
    const cash = Number(s.cashAmount ?? 0);
    const net = Number(s.netPay ?? 0);
    return bank === 0 && cash === 0 && net > 0 ? net : bank;
  };
  const slipCash = (s: Payslip) => Number(s.cashAmount ?? 0);
  const openRun = (id: string, view: 'all' | 'beftn' | 'cash' = 'all') => {
    setActionErr(null);
    setRunView(view);
    setSelectedRunId(id);
  };

  if (selectedRunId) {
    const run = detailQ.data;
    const allSlips = run?.payslips ?? [];
    const beftnSlips = allSlips.filter((s) => slipBank(s) > 0);
    const cashSlips = allSlips.filter((s) => slipCash(s) > 0);
    const visibleSlips = runView === 'beftn' ? beftnSlips : runView === 'cash' ? cashSlips : allSlips;
    return (
      <div className="grid" style={{ gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div className="actions">
            <button type="button" className="btn sm" onClick={() => { setSelectedRunId(null); setActionErr(null); }}>
              ← Back to Pay Runs
            </button>
            {run && (
              <>
                <h2 className="mono">{run.runNo}</h2>
                <Badge tone={SHEET_TYPE_META[runSheetType(run)].tone}>{SHEET_TYPE_META[runSheetType(run)].badge}</Badge>
                <Badge tone={PAY_STATUS_TONE[run.status]}>{label(run.status)}</Badge>
                <span className="muted">{monthLabel(run.month)}</span>
              </>
            )}
          </div>
          {run && (
            <div className="actions">
              {canWrite && (run.status === 'draft' || run.status === 'under_review') && (
                <button type="button" className="btn" onClick={() => setShowImport(true)}>
                  Import CSV Adjustments
                </button>
              )}
              {canExport && runSheetType(run) === 'project_wise' && (
                <>
                  <button
                    type="button"
                    className="btn"
                    disabled={downloadingKey === 'pw-xlsx'}
                    onClick={() => void handleDownload('pw-xlsx', `/payroll/pay-runs/${run.id}/export/project-wise`, { format: 'xlsx' }, `Project-Wise-Salary-${run.month}.xlsx`)}
                  >
                    {downloadingKey === 'pw-xlsx' ? 'Preparing…' : 'Project Wise (.xlsx)'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={downloadingKey === 'pw-pdf'}
                    onClick={() => void handleDownload('pw-pdf', `/payroll/pay-runs/${run.id}/export/project-wise`, { format: 'pdf', letterhead: true }, `Project-Wise-Salary-${run.month}.pdf`)}
                  >
                    {downloadingKey === 'pw-pdf' ? 'Preparing…' : 'Project Wise (PDF)'}
                  </button>
                </>
              )}
              {canExport && runSheetType(run) === 'beftn' && (
                <>
                  <button
                    type="button"
                    className="btn"
                    disabled={downloadingKey === 'beftn-xlsx'}
                    onClick={() => void handleDownload('beftn-xlsx', `/payroll/pay-runs/${run.id}/export/beftn`, { format: 'xlsx' }, `BEFTN-Salary-${run.month}.xlsx`)}
                  >
                    {downloadingKey === 'beftn-xlsx' ? 'Preparing…' : 'BEFTN (.xlsx)'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={downloadingKey === 'beftn-csv'}
                    onClick={() => void handleDownload('beftn-csv', `/payroll/pay-runs/${run.id}/export/beftn`, { format: 'csv' }, `BEFTN-Salary-${run.month}.csv`)}
                  >
                    {downloadingKey === 'beftn-csv' ? 'Preparing…' : 'BEFTN (.csv)'}
                  </button>
                </>
              )}
              {canExport && runSheetType(run) === 'cash' && (
                <>
                  <button
                    type="button"
                    className="btn"
                    disabled={downloadingKey === 'cash-xlsx'}
                    onClick={() => void handleDownload('cash-xlsx', `/payroll/pay-runs/${run.id}/export/cash`, { format: 'xlsx' }, `Cash-Salary-${run.month}.xlsx`)}
                  >
                    {downloadingKey === 'cash-xlsx' ? 'Preparing…' : 'Cash Sheet (.xlsx)'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={downloadingKey === 'cash-pdf'}
                    onClick={() => void handleDownload('cash-pdf', `/payroll/pay-runs/${run.id}/export/cash`, { format: 'pdf', letterhead: true }, `Cash-Salary-${run.month}.pdf`)}
                  >
                    {downloadingKey === 'cash-pdf' ? 'Preparing…' : 'Cash Sheet (PDF)'}
                  </button>
                </>
              )}
              {canWrite && run.status !== 'locked' && (
                <button type="button" className="btn danger" onClick={() => setDeletingRun(run)}>Delete Pay Run</button>
              )}
              {canWrite && run.status === 'draft' && (
                <button type="button" className="btn primary" disabled={transitionMut.isPending} onClick={() => transitionMut.mutate({ id: run.id, action: 'submit-review' })}>
                  Submit for Review
                </button>
              )}
              {canWrite && run.status === 'under_review' && (
                <button type="button" className="btn" disabled={transitionMut.isPending} onClick={() => transitionMut.mutate({ id: run.id, action: 'reopen' })}>
                  Return to Draft
                </button>
              )}
              {canApprove && run.status === 'under_review' && (
                <button type="button" className="btn primary" disabled={transitionMut.isPending} onClick={() => transitionMut.mutate({ id: run.id, action: 'approve' })}>
                  Approve Payroll
                </button>
              )}
              {canApprove && run.status === 'approved' && (
                <button type="button" className="btn primary" disabled={transitionMut.isPending} onClick={() => transitionMut.mutate({ id: run.id, action: 'mark-paid' })}>
                  Mark as Paid
                </button>
              )}
              {canApprove && run.status === 'paid' && (
                <button type="button" className="btn primary" disabled={transitionMut.isPending} onClick={() => transitionMut.mutate({ id: run.id, action: 'lock' })}>
                  Lock Pay Run
                </button>
              )}
            </div>
          )}
        </div>

        {actionErr && <Alert>{actionErr}</Alert>}

        {detailQ.isLoading ? (
          <Loading />
        ) : detailQ.isError || !run ? (
          <Alert>{errorMessage(detailQ.error)}</Alert>
        ) : (
          <>
            <div className="kpi-cards-grid">
              <div className="kpi-solid-card kpi-blue">
                <div>
                  <div className="kpi-solid-label">Employees</div>
                  <div className="kpi-solid-value mono">{run.employeeCount}</div>
                </div>
              </div>
              <div className="kpi-solid-card kpi-orange">
                <div>
                  <div className="kpi-solid-label">Total Gross</div>
                  <div className="kpi-solid-value mono" style={{ fontSize: '1.35rem' }}>{bdt(run.totalGross)}</div>
                </div>
              </div>
              <div className="kpi-solid-card kpi-red">
                <div>
                  <div className="kpi-solid-label">Total Deductions</div>
                  <div className="kpi-solid-value mono" style={{ fontSize: '1.35rem' }}>{bdt(run.totalDeductions)}</div>
                </div>
              </div>
              <div className="kpi-solid-card kpi-green">
                <div>
                  <div className="kpi-solid-label">Net Payable</div>
                  <div className="kpi-solid-value mono" style={{ fontSize: '1.35rem' }}>{bdt(run.totalNet)}</div>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="toolbar" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div className="actions" role="tablist" aria-label="Payroll view filter">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={runView === 'all'}
                    className={`btn sm${runView === 'all' ? ' primary' : ''}`}
                    onClick={() => setRunView('all')}
                  >
                    Project Wise / All ({allSlips.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={runView === 'beftn'}
                    className={`btn sm${runView === 'beftn' ? ' primary' : ''}`}
                    onClick={() => setRunView('beftn')}
                  >
                    BEFTN Salary ({beftnSlips.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={runView === 'cash'}
                    className={`btn sm${runView === 'cash' ? ' primary' : ''}`}
                    onClick={() => setRunView('cash')}
                  >
                    Cash Salary ({cashSlips.length})
                  </button>
                </div>
                <span className="muted small">
                  {runView === 'beftn'
                    ? `Total Bank Transfer: ${bdt(beftnSlips.reduce((a, s) => a + slipBank(s), 0))}`
                    : runView === 'cash'
                      ? `Total Cash: ${bdt(cashSlips.reduce((a, s) => a + slipCash(s), 0))} · Bank Portion: ${bdt(cashSlips.reduce((a, s) => a + slipBank(s), 0))}`
                      : `Total Net Payable: ${bdt(run.totalNet)}`}
                </span>
              </div>
              {visibleSlips.length === 0 ? (
                <Empty>
                  {runView === 'cash'
                    ? 'No employees have a cash payout split in this pay run.'
                    : runView === 'beftn'
                      ? 'No employees have a bank transfer amount in this pay run.'
                      : 'No active payslips found in this pay run.'}
                </Empty>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Employee</th>
                        <th>Dept / Designation</th>
                        <th className="right">Gross (BDT)</th>
                        <th className="right">Deductions</th>
                        <th className="right">{runView === 'beftn' ? 'Bank Amount' : runView === 'cash' ? 'Cash Amount' : 'Net Pay'}</th>
                        <th>Method / Status</th>
                        <th className="right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleSlips.map((s) => (
                        <tr key={s.id}>
                          <td className="mono">{s.snapshot?.employeeNo ?? '—'}</td>
                          <td>
                            <strong>{s.snapshot?.name ?? '—'}</strong>
                            <div className="muted small">{s.snapshot?.email ?? '—'}</div>
                            <PayFlags flags={s.flags} />
                          </td>
                          <td>
                            {s.snapshot?.department ?? '—'}
                            <div className="muted small">{s.snapshot?.designation ?? '—'}</div>
                          </td>
                          <td className="right mono">{bdt(s.grossEarnings)}</td>
                          <td className="right mono" style={{ color: 'var(--danger)' }}>{bdt(s.totalDeductions)}</td>
                          <td className="right mono">
                            <strong>
                              {runView === 'beftn' ? bdt(slipBank(s)) : runView === 'cash' ? bdt(slipCash(s)) : bdt(s.netPay)}
                            </strong>
                            {runView === 'cash' && (
                              <div className="muted small">
                                Bank {bdt(slipBank(s))} · Net {bdt(s.netPay)}
                              </div>
                            )}
                            {runView === 'all' && (slipCash(s) > 0 || slipBank(s) > 0) && (
                              <div className="muted small">
                                {slipBank(s) > 0 ? `Bank ${bdt(slipBank(s))}` : ''}
                                {slipBank(s) > 0 && slipCash(s) > 0 ? ' · ' : ''}
                                {slipCash(s) > 0 ? `Cash ${bdt(slipCash(s))}` : ''}
                              </div>
                            )}
                          </td>
                          <td>
                            <div>{s.paymentMethodLabel}</div>
                            <Badge tone={PAY_STATUS_TONE[s.payStatus]}>{s.payStatusLabel}</Badge>
                          </td>
                          <td className="right">
                            <span className="actions" style={{ justifyContent: 'flex-end' }}>
                              {canWrite && (run.status === 'draft' || run.status === 'under_review') && (
                                <>
                                  <button type="button" className="btn sm" onClick={() => setFormulaSlip(s)}>Salary / Calc</button>
                                  <button type="button" className="btn sm" onClick={() => setAdjustingSlip(s)}>Adjust</button>
                                </>
                              )}
                              <button type="button" className="btn sm primary" onClick={() => setViewingSlip(s)}>Payslip</button>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {viewingSlip && <PayslipModal slip={viewingSlip} onClose={() => setViewingSlip(null)} />}
        {adjustingSlip && <AdjustPayslipModal slip={adjustingSlip} onClose={() => setAdjustingSlip(null)} />}
        {formulaSlip && run && <FormulaEditModal slip={formulaSlip} monthDivisor={run.monthDivisor || 30} onClose={() => setFormulaSlip(null)} />}
        {showImport && run && <ImportAdjustmentsModal payRunId={run.id} runNo={run.runNo} onClose={() => setShowImport(false)} />}
        {deletingRun && (
          <ConfirmDialog
            title="Delete pay run"
            message={`Delete ${deletingRun.runNo} (${monthLabel(deletingRun.month)}) and all generated payslips in this batch? This cannot be undone.`}
            confirmLabel="Delete"
            danger
            busy={deleteMut.isPending}
            error={deleteMut.isError ? errorMessage(deleteMut.error) : null}
            onConfirm={() => deleteMut.mutate(deletingRun.id)}
            onClose={() => setDeletingRun(null)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="grid" style={{ gap: 18 }}>
      {actionErr && <Alert>{actionErr}</Alert>}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
        <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12, borderTop: '4px solid #1d4ed8' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div>
              <h3 style={{ margin: 0 }}>BEFTN Salary</h3>
              <div className="muted small">Bank Disbursement Sheet (10-Column BEFTN)</div>
            </div>
            <Badge tone="teal">Bank</Badge>
          </div>
          <div>
            <div className="muted small">Total Bank Transfer</div>
            <div className="mono" style={{ fontSize: '1.45rem', fontWeight: 700 }}>
              {latestBeftnRun ? bdt(effBank(latestBeftnRun)) : '—'}
            </div>
            <div className="muted small">
              {latestBeftnRun ? `${latestBeftnRun.runNo} · ${monthLabel(latestBeftnRun.month)}` : 'No BEFTN sheet yet'}
            </div>
          </div>
          <div className="actions" style={{ marginTop: 'auto', flexWrap: 'wrap' }}>
            {canWrite && (
              <button type="button" className="btn sm primary" onClick={() => setCreateSheetType('beftn')}>
                + Create BEFTN Sheet
              </button>
            )}
            <button
              type="button"
              className="btn sm"
              disabled={!latestBeftnRun}
              onClick={() => latestBeftnRun && openRun(latestBeftnRun.id, 'beftn')}
            >
              View List
            </button>
            {canExport && (
              <>
                <button
                  type="button"
                  className="btn sm"
                  disabled={!latestBeftnRun || downloadingKey === 'card-beftn-xlsx'}
                  onClick={() => latestBeftnRun && void handleDownload('card-beftn-xlsx', `/payroll/pay-runs/${latestBeftnRun.id}/export/beftn`, { format: 'xlsx' }, `BEFTN-Salary-${latestBeftnRun.month}.xlsx`)}
                >
                  {downloadingKey === 'card-beftn-xlsx' ? 'Preparing…' : 'Excel (.xlsx)'}
                </button>
                <button
                  type="button"
                  className="btn sm"
                  disabled={!latestBeftnRun || downloadingKey === 'card-beftn-csv'}
                  onClick={() => latestBeftnRun && void handleDownload('card-beftn-csv', `/payroll/pay-runs/${latestBeftnRun.id}/export/beftn`, { format: 'csv' }, `BEFTN-Salary-${latestBeftnRun.month}.csv`)}
                >
                  {downloadingKey === 'card-beftn-csv' ? 'Preparing…' : 'CSV'}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12, borderTop: '4px solid #047857' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div>
              <h3 style={{ margin: 0 }}>Project Wise Salary</h3>
              <div className="muted small">Summary &amp; Individual Project / Site Sheets</div>
            </div>
            <Badge tone="green">Projects</Badge>
          </div>
          <div>
            <div className="muted small">Total Net Payable</div>
            <div className="mono" style={{ fontSize: '1.45rem', fontWeight: 700 }}>
              {latestProjectRun ? bdt(latestProjectRun.totalNet) : '—'}
            </div>
            <div className="muted small">
              {latestProjectRun ? `${latestProjectRun.employeeCount} employee(s) · ${latestProjectRun.runNo} · ${monthLabel(latestProjectRun.month)}` : 'No project sheet yet'}
            </div>
          </div>
          <div className="actions" style={{ marginTop: 'auto', flexWrap: 'wrap' }}>
            {canWrite && (
              <button type="button" className="btn sm primary" onClick={() => setCreateSheetType('project_wise')}>
                + Create Project Sheet
              </button>
            )}
            <button
              type="button"
              className="btn sm"
              disabled={!latestProjectRun}
              onClick={() => latestProjectRun && openRun(latestProjectRun.id, 'all')}
            >
              View Sheet
            </button>
            {canExport && (
              <>
                <button
                  type="button"
                  className="btn sm"
                  disabled={!latestProjectRun || downloadingKey === 'card-pw-xlsx'}
                  onClick={() => latestProjectRun && void handleDownload('card-pw-xlsx', `/payroll/pay-runs/${latestProjectRun.id}/export/project-wise`, { format: 'xlsx' }, `Project-Wise-Salary-${latestProjectRun.month}.xlsx`)}
                >
                  {downloadingKey === 'card-pw-xlsx' ? 'Preparing…' : 'Excel (.xlsx)'}
                </button>
                <button
                  type="button"
                  className="btn sm"
                  disabled={!latestProjectRun || downloadingKey === 'card-pw-pdf'}
                  onClick={() => latestProjectRun && void handleDownload('card-pw-pdf', `/payroll/pay-runs/${latestProjectRun.id}/export/project-wise`, { format: 'pdf', letterhead: true }, `Project-Wise-Salary-${latestProjectRun.month}.pdf`)}
                >
                  {downloadingKey === 'card-pw-pdf' ? 'Preparing…' : 'PDF (Pad)'}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12, borderTop: '4px solid #d97706' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div>
              <h3 style={{ margin: 0 }}>Cash Salary</h3>
              <div className="muted small">Selected Employees (Bank + Cash Split)</div>
            </div>
            <Badge tone="amber">Cash</Badge>
          </div>
          <div>
            <div className="muted small">Total Cash Payout</div>
            <div className="mono" style={{ fontSize: '1.45rem', fontWeight: 700 }}>
              {latestCashRun ? bdt(latestCashRun.totalCash ?? 0) : '—'}
            </div>
            <div className="muted small">
              {latestCashRun ? `${latestCashRun.runNo} · ${monthLabel(latestCashRun.month)}` : 'No cash sheet yet'}
            </div>
          </div>
          <div className="actions" style={{ marginTop: 'auto', flexWrap: 'wrap' }}>
            {canWrite && (
              <button type="button" className="btn sm primary" onClick={() => setCreateSheetType('cash')}>
                + Create Cash Sheet
              </button>
            )}
            <button
              type="button"
              className="btn sm"
              disabled={!latestCashRun}
              onClick={() => latestCashRun && openRun(latestCashRun.id, 'cash')}
            >
              View List
            </button>
            {canExport && (
              <>
                <button
                  type="button"
                  className="btn sm"
                  disabled={!latestCashRun || downloadingKey === 'card-cash-xlsx'}
                  onClick={() => latestCashRun && void handleDownload('card-cash-xlsx', `/payroll/pay-runs/${latestCashRun.id}/export/cash`, { format: 'xlsx' }, `Cash-Salary-${latestCashRun.month}.xlsx`)}
                >
                  {downloadingKey === 'card-cash-xlsx' ? 'Preparing…' : 'Excel (.xlsx)'}
                </button>
                <button
                  type="button"
                  className="btn sm"
                  disabled={!latestCashRun || downloadingKey === 'card-cash-pdf'}
                  onClick={() => latestCashRun && void handleDownload('card-cash-pdf', `/payroll/pay-runs/${latestCashRun.id}/export/cash`, { format: 'pdf', letterhead: true }, `Cash-Salary-${latestCashRun.month}.pdf`)}
                >
                  {downloadingKey === 'card-cash-pdf' ? 'Preparing…' : 'PDF (Pad)'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {!latestRun && canWrite && (
        <div className="card" style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span className="muted">Choose BEFTN, Project Wise, or Cash above to create your first monthly salary sheet.</span>
          <button type="button" className="btn primary" onClick={() => setCreateSheetType('project_wise')}>Run Payroll</button>
        </div>
      )}

      <div className="kpi-cards-grid">
        <div className="kpi-solid-card kpi-blue">
          <div>
            <div className="kpi-solid-label">Assigned Structures</div>
            <div className="kpi-solid-value mono">{ov ? `${ov.assignedStructures}/${ov.activeEmployees}` : '—'}</div>
          </div>
        </div>
        <div className="kpi-solid-card kpi-green">
          <div>
            <div className="kpi-solid-label">Monthly Committed Net</div>
            <div className="kpi-solid-value mono" style={{ fontSize: '1.3rem' }}>{ov ? bdt(ov.monthlyCommittedNet) : '—'}</div>
          </div>
        </div>
        <div className="kpi-solid-card kpi-orange">
          <div>
            <div className="kpi-solid-label">Pending Pay Runs</div>
            <div className="kpi-solid-value mono">{ov ? ov.pendingRuns : '—'}</div>
          </div>
        </div>
        <div className="kpi-solid-card kpi-red">
          <div>
            <div className="kpi-solid-label">Active Components</div>
            <div className="kpi-solid-value mono">{ov ? ov.componentCount : '—'}</div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar" style={{ justifyContent: 'space-between' }}>
          <div className="actions">
            <input type="month" aria-label="Filter by month" value={monthFilter} onChange={(e) => { setMonthFilter(e.target.value); setPage(1); }} style={{ width: 'auto' }} />
            {businesses.data && businesses.data.length > 0 && (
              <select aria-label="Business" value={businessId} onChange={(e) => { setBusinessId(e.target.value); setPage(1); }}>
                <option value="">All businesses</option>
                {businesses.data.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            )}
            <select aria-label="Department" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }}>
              <option value="">All departments</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select aria-label="Sheet type" value={sheetTypeFilter} onChange={(e) => { setSheetTypeFilter(e.target.value as '' | PayrollSheetType); setPage(1); }}>
              <option value="">All sheet types</option>
              <option value="beftn">BEFTN Salary</option>
              <option value="project_wise">Project Wise Salary</option>
              <option value="cash">Cash Salary</option>
            </select>
            <select aria-label="Pay status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="">Any status</option>
              {['draft', 'under_review', 'approved', 'paid', 'locked'].map((s) => (
                <option key={s} value={s}>{label(s)}</option>
              ))}
            </select>
          </div>
          {canWrite && (
            <button type="button" className="btn primary" onClick={() => setCreateSheetType(sheetTypeFilter || 'project_wise')}>
              Run Payroll
            </button>
          )}
        </div>

        {runsQ.isLoading ? (
          <Loading />
        ) : runsQ.isError ? (
          <div style={{ padding: 16 }}><Alert>{errorMessage(runsQ.error)}</Alert></div>
        ) : runsQ.data!.data.length === 0 ? (
          <Empty>No pay runs yet. Click &ldquo;Run Payroll&rdquo; to generate your first monthly batch.</Empty>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Run #</th>
                    <th>Month</th>
                    <th>Scope</th>
                    <th className="right">Employees</th>
                    <th className="right">Total Gross</th>
                    <th className="right">Deductions</th>
                    <th className="right">Net Payable</th>
                    <th>Status</th>
                    <th>Payment Date</th>
                    {canWrite && <th className="right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {runsQ.data!.data.map((r) => {
                    const st = runSheetType(r);
                    const sm = SHEET_TYPE_META[st];
                    return (
                    <tr key={r.id} className="row-link" onClick={() => openRun(r.id, st === 'beftn' ? 'beftn' : st === 'cash' ? 'cash' : 'all')} style={{ cursor: 'pointer' }}>
                      <td className="mono">
                        <strong>{r.runNo}</strong>
                        <div style={{ marginTop: 3 }}><Badge tone={sm.tone}>{sm.badge}</Badge></div>
                      </td>
                      <td>{monthLabel(r.month)}</td>
                      <td>
                        {r.business?.code ?? 'All Businesses'}
                        <div className="muted small">{r.department?.name ?? 'All Departments'}</div>
                      </td>
                      <td className="right mono">{r.employeeCount}</td>
                      <td className="right mono">{bdt(r.totalGross)}</td>
                      <td className="right mono" style={{ color: 'var(--danger)' }}>{bdt(r.totalDeductions)}</td>
                      <td className="right mono"><strong>{bdt(r.totalNet)}</strong></td>
                      <td><Badge tone={PAY_STATUS_TONE[r.status]}>{label(r.status)}</Badge></td>
                      <td>{r.paymentDate ? formatDate(r.paymentDate) : '—'}</td>
                      {canWrite && (
                        <td className="right" onClick={(e) => e.stopPropagation()}>
                          {r.status !== 'locked' && (
                            <button type="button" className="btn sm danger" onClick={() => setDeletingRun(r)}>
                              Delete
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination {...runsQ.data!.meta} onPage={setPage} />
          </>
        )}
      </div>

      {createSheetType && (
        <RunPayrollModal
          defaultSheetType={createSheetType}
          onClose={() => setCreateSheetType(null)}
          onCreated={(run, st) => {
            setCreateSheetType(null);
            void qc.invalidateQueries({ queryKey: ['payroll'] });
            openRun(run.id, st === 'beftn' ? 'beftn' : st === 'cash' ? 'cash' : 'all');
          }}
        />
      )}
      {deletingRun && (
        <ConfirmDialog
          title="Delete pay run"
          message={`Delete ${deletingRun.runNo} (${monthLabel(deletingRun.month)}) and all generated payslips in this batch? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          busy={deleteMut.isPending}
          error={deleteMut.isError ? errorMessage(deleteMut.error) : null}
          onConfirm={() => deleteMut.mutate(deletingRun.id)}
          onClose={() => setDeletingRun(null)}
        />
      )}
    </div>
  );
}
