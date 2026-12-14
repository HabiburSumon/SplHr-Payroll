import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Page, SeparationAnalytics, SeparationRow } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, ConfirmDialog, Empty, Loading, Modal, PageHeader, Pagination } from '../components/ui';
import { Bars, ExportButton, MonthPicker, ReviewNotes, Tabs } from '../components/kpi';
import { formatDate, fullName, label, thisMonth } from '../lib/format';
import { useDebounced, useEmployeeOptions } from '../lib/hooks';

const REASONS = ['better_opportunity', 'personal_reason', 'higher_studies', 'relocation', 'health', 'salary_concern', 'career_growth', 'manager_or_culture', 'performance', 'misconduct', 'contract_end', 'retirement', 'other'];
const TONE: Record<string, 'green' | 'amber' | 'red' | 'teal' | undefined> = { submitted: 'amber', accepted: 'teal', completed: 'green', withdrawn: undefined, rejected: 'red' };
const today = () => new Date().toISOString().slice(0, 10);

export default function Separations() {
  const { can } = useAuth();
  const hr = can('separation:read');
  const mine = can('separation:submit');
  type T = 'records' | 'analytics' | 'mine';
  const [tab, setTab] = useState<T>(hr ? 'records' : 'mine');
  const tabs: { id: T; label: string }[] = [...(hr ? [{ id: 'records' as T, label: 'Records' }, { id: 'analytics' as T, label: 'Analytics' }] : []), ...(mine ? [{ id: 'mine' as T, label: 'My resignation' }] : [])];
  return (
    <>
      <PageHeader title={hr ? 'Resignation & separation' : 'My resignation'} sub={hr ? 'Resignation and separation record, with attrition analytics.' : 'Submit or follow your resignation.'}>
        {can('separation:export') && tab === 'records' && <ExportButton path="/separations/export" params={{}} filename="resignation-separation-record.xlsx" />}
      </PageHeader>
      {tabs.length > 1 && <Tabs tabs={tabs} value={tab} onChange={setTab} />}
      {tab === 'records' && hr ? <Records /> : tab === 'analytics' && hr ? <Analytics /> : <Mine />}
    </>
  );
}

function Records() {
  const { can } = useAuth();
  const write = can('separation:write');
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const search = useDebounced(text);
  const [status, setStatus] = useState('');
  const [cat, setCat] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<SeparationRow | null>(null);
  const [act, setAct] = useState<{ kind: 'reject' | 'complete' | 'withdraw' | 'accept'; r: SeparationRow } | null>(null);
  const q = useQuery({
    queryKey: ['separations', search, status, cat, page],
    queryFn: async () => (await api.get<Page<SeparationRow>>('/separations', { params: { search: search || undefined, status: status || undefined, exitCategory: cat || undefined, page, limit: 20 } })).data,
    placeholderData: (p) => p,
  });
  const runDue = useMutation({ mutationFn: async () => (await api.post<{ completed: number; failed: { reason: string }[] }>('/separations/complete-due')).data, onSuccess: () => { qc.invalidateQueries({ queryKey: ['separations'] }); qc.invalidateQueries({ queryKey: ['employees'] }); } });
  return (
    <>
      <div className="card">
        <div className="toolbar">
          <input type="search" aria-label="Search" placeholder="Search name, ID, department" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} />
          <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Any status</option>{['submitted', 'accepted', 'completed', 'withdrawn', 'rejected'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
          <select aria-label="Category" value={cat} onChange={(e) => { setCat(e.target.value); setPage(1); }}><option value="">Any category</option><option value="voluntary">Voluntary</option><option value="involuntary">InVoluntary</option></select>
          <span style={{ flex: 1 }} />
          {write && <button className="btn" disabled={runDue.isPending} onClick={() => runDue.mutate()} title="Finishes every accepted separation whose last working day has passed. This also runs automatically every night.">Complete due separations</button>}
          {write && <button className="btn primary" onClick={() => setCreating(true)}>Record separation</button>}
        </div>
        {runDue.isSuccess && <div style={{ padding: '10px 16px' }}><Alert kind={runDue.data.failed.length ? 'error' : 'success'}>Completed {runDue.data.completed}{runDue.data.failed.length ? `; ${runDue.data.failed.length} could not be completed: ${runDue.data.failed.map((f) => f.reason).join('; ')}` : ''}.</Alert></div>}
        {q.isLoading ? <Loading /> : q.isError ? <div style={{ padding: 16 }}><Alert>{errorMessage(q.error)}</Alert></div> : q.data!.data.length === 0 ? <Empty>No separation records.</Empty> : (
          <>
            <div className="table-wrap"><table>
              <thead><tr><th>Employee</th><th>Department</th><th>Resigned</th><th>Last day</th><th>Service</th><th>Reason</th><th>Category</th><th>Flags</th><th>Status</th><th /></tr></thead>
              <tbody>{q.data!.data.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.snapshot.name}</strong> <span className="muted mono small">{r.snapshot.employeeNo}</span><div className="muted small">{[r.snapshot.designation, r.snapshot.grade, r.snapshot.business, r.snapshot.unit].filter(Boolean).join(' · ')}</div></td>
                  <td>{r.snapshot.department ?? '—'}<div className="muted small">{r.snapshot.manager ? `Mgr: ${r.snapshot.manager}` : ''}</div></td>
                  <td>{formatDate(r.resignationDate)}</td><td>{formatDate(r.lastWorkingDate)}</td><td>{r.lengthOfService}</td>
                  <td>{label(r.reasonForLeaving)}{r.remarks && <div className="muted small">{r.remarks}</div>}</td>
                  <td>{label(r.exitCategory)}</td>
                  <td className="small">{r.criticalPosition && <Badge tone="red">Critical</Badge>} {r.replacementRequired && <Badge tone="amber">Replace</Badge>} {r.exitInterviewCompleted && <Badge tone="green">Exit interview</Badge>}</td>
                  <td><Badge tone={TONE[r.status]}>{label(r.status)}</Badge></td>
                  <td className="right">{write && (
                    <span className="actions" style={{ justifyContent: 'flex-end' }}>
                      {r.status === 'submitted' && <><button className="btn sm primary" onClick={() => setAct({ kind: 'accept', r })}>Accept</button><button className="btn sm danger" onClick={() => setAct({ kind: 'reject', r })}>Reject</button></>}
                      {r.status === 'accepted' && r.lastWorkingDate <= today() && <button className="btn sm primary" onClick={() => setAct({ kind: 'complete', r })}>Complete</button>}
                      {(r.status === 'submitted' || r.status === 'accepted') && <button className="btn sm" onClick={() => setAct({ kind: 'withdraw', r })}>Withdraw</button>}
                      {r.status !== 'withdrawn' && r.status !== 'rejected' && <button className="btn sm" onClick={() => setEditing(r)}>Edit</button>}
                    </span>
                  )}</td>
                </tr>
              ))}</tbody>
            </table></div>
            <Pagination {...q.data!.meta} onPage={setPage} />
          </>
        )}
      </div>
      {creating && <SeparationModal onClose={() => setCreating(false)} />}
      {editing && <SeparationModal r={editing} onClose={() => setEditing(null)} />}
      {act && <ActionDialog act={act} onClose={() => setAct(null)} />}
    </>
  );
}

function ActionDialog({ act, onClose }: { act: { kind: 'reject' | 'complete' | 'withdraw' | 'accept'; r: SeparationRow }; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [last, setLast] = useState(act.r.lastWorkingDate);
  const run = useMutation({
    mutationFn: async () => api.post(`/separations/${act.r.id}/${act.kind}`, act.kind === 'reject' ? { reason } : act.kind === 'accept' ? { lastWorkingDate: last } : undefined),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['separations'] }); qc.invalidateQueries({ queryKey: ['employees'] }); qc.invalidateQueries({ queryKey: ['probation'] }); onClose(); },
  });
  const text = { accept: 'Accept resignation', reject: 'Reject resignation', complete: 'Complete separation', withdraw: 'Withdraw resignation' }[act.kind];
  const body = {
    accept: 'The employee goes on notice until the last working date.',
    reject: 'The employee stays in their job. Give a reason for the record.',
    complete: `${act.r.snapshot.name} will be marked separated and their login switched off.`,
    withdraw: 'The employee returns to active status.',
  }[act.kind];
  return (
    <ConfirmDialog title={text} confirmLabel={text.split(' ')[0]} danger={act.kind === 'complete' || act.kind === 'reject'} busy={run.isPending || (act.kind === 'reject' && reason.length < 3)}
      error={run.isError ? errorMessage(run.error) : null} onConfirm={() => run.mutate()} onClose={onClose}
      message={<>{body}{act.kind === 'reject' && <div className="field" style={{ marginTop: 12 }}><label htmlFor="rj">Reason *</label><input id="rj" value={reason} onChange={(e) => setReason(e.target.value)} /></div>}
        {act.kind === 'accept' && <div className="field" style={{ marginTop: 12 }}><label htmlFor="al">Last working date</label><input id="al" type="date" value={last} min={act.r.resignationDate} onChange={(e) => setLast(e.target.value)} /></div>}</>} />
  );
}

function SeparationModal({ r, onClose }: { r?: SeparationRow; onClose: () => void }) {
  const qc = useQueryClient();
  const people = useEmployeeOptions(!r);
  const [d, setD] = useState({
    employeeId: r?.employeeId ?? '', resignationDate: r?.resignationDate ?? today(), lastWorkingDate: r?.lastWorkingDate ?? today(), reasonForLeaving: r?.reasonForLeaving ?? 'better_opportunity',
    exitCategory: r?.exitCategory ?? 'voluntary', replacementRequired: r?.replacementRequired ?? false, criticalPosition: r?.criticalPosition ?? false,
    exitInterviewCompleted: r?.exitInterviewCompleted ?? false, remarks: r?.remarks ?? '', alreadyLeft: false,
  });
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((p) => ({ ...p, [k]: v }));
  const save = useMutation({
    mutationFn: async () => {
      const { alreadyLeft, employeeId, ...rest } = d;
      const body = { ...rest, remarks: rest.remarks || undefined };
      return r ? api.patch(`/separations/${r.id}`, body) : api.post('/separations', { ...body, employeeId, status: alreadyLeft ? 'completed' : 'accepted' });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['separations'] }); qc.invalidateQueries({ queryKey: ['employees'] }); qc.invalidateQueries({ queryKey: ['probation'] }); onClose(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  return (
    <Modal title={r ? `Edit separation: ${r.snapshot.name}` : 'Record separation'} onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="sep-form" type="submit" disabled={save.isPending || (!r && !d.employeeId)}>{save.isPending ? 'Saving…' : 'Save'}</button></>}>
      <form id="sep-form" className="form-grid" onSubmit={submit}>
        {!r && (
          <div className="field full"><label htmlFor="s-emp">Employee *</label>
            <select id="s-emp" value={d.employeeId} onChange={(e) => set('employeeId', e.target.value)} required><option value="">Select an employee</option>{people.data?.filter((p) => p.status !== 'separated').map((p) => <option key={p.id} value={p.id}>{fullName(p)} ({p.employeeNo})</option>)}</select></div>
        )}
        <div className="field"><label htmlFor="s-rd">Resignation date *</label><input id="s-rd" type="date" value={d.resignationDate} onChange={(e) => set('resignationDate', e.target.value)} /></div>
        <div className="field"><label htmlFor="s-lw">Last working date *</label><input id="s-lw" type="date" min={d.resignationDate} value={d.lastWorkingDate} onChange={(e) => set('lastWorkingDate', e.target.value)} /></div>
        <div className="field"><label htmlFor="s-rs">Reason for leaving *</label><select id="s-rs" value={d.reasonForLeaving} onChange={(e) => set('reasonForLeaving', e.target.value)}>{[...REASONS, ...(REASONS.includes(d.reasonForLeaving) ? [] : [d.reasonForLeaving])].map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></div>
        <div className="field"><label htmlFor="s-ct">Category of exit *</label><select id="s-ct" value={d.exitCategory} onChange={(e) => set('exitCategory', e.target.value as 'voluntary' | 'involuntary')}><option value="voluntary">Voluntary</option><option value="involuntary">InVoluntary</option></select></div>
        <label className="check"><input type="checkbox" checked={d.replacementRequired} onChange={(e) => set('replacementRequired', e.target.checked)} /> Replacement required</label>
        <label className="check"><input type="checkbox" checked={d.criticalPosition} onChange={(e) => set('criticalPosition', e.target.checked)} /> Critical position</label>
        <label className="check"><input type="checkbox" checked={d.exitInterviewCompleted} onChange={(e) => set('exitInterviewCompleted', e.target.checked)} /> Exit interview completed</label>
        {!r && <label className="check"><input type="checkbox" checked={d.alreadyLeft} onChange={(e) => set('alreadyLeft', e.target.checked)} /> Already left (record as completed)</label>}
        <div className="field full"><label htmlFor="s-rm">Remarks</label><textarea id="s-rm" value={d.remarks} onChange={(e) => set('remarks', e.target.value)} /></div>
      </form>
      {save.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(save.error)}</Alert></div>}
    </Modal>
  );
}

function Analytics() {
  const { can } = useAuth();
  const [month, setMonth] = useState(thisMonth());
  const q = useQuery({ queryKey: ['separation-analytics', month], queryFn: async () => (await api.get<SeparationAnalytics>('/separations/analytics', { params: { month } })).data });
  const stat = (n: string | number | null, l: string) => <div className="card stat"><div className="n mono">{n ?? '—'}</div><div className="l">{l}</div></div>;
  return (
    <div className="grid">
      <div className="actions"><MonthPicker value={month} onChange={setMonth} /><span className="muted small">Year-to-date figures run from 1 January to the end of the month.</span></div>
      {q.isLoading ? <Loading /> : q.isError ? <Alert>{errorMessage(q.error)}</Alert> : (
        <>
          <div className="grid cols-4">
            {stat(q.data!.month_summary.resignations, 'Resignations this month')}
            {stat(q.data!.month_summary.exits, 'People left this month')}
            {stat(q.data!.ytd.attritionRatePct === null ? null : `${q.data!.ytd.attritionRatePct}%`, `Attrition YTD (avg headcount ${q.data!.ytd.avgHeadcount})`)}
            {stat(q.data!.ytd.voluntaryPct === null ? null : `${q.data!.ytd.voluntaryPct}%`, 'Voluntary exits YTD')}
            {stat(q.data!.ytd.avgServiceMonths === null ? null : `${q.data!.ytd.avgServiceMonths} mo`, 'Average length of service')}
            {stat(q.data!.ytd.under12MonthsPct === null ? null : `${q.data!.ytd.under12MonthsPct}%`, 'Left within 12 months')}
            {stat(q.data!.ytd.criticalPositionExits, 'Critical-position exits YTD')}
            {stat(q.data!.ytd.exitInterviewPct === null ? null : `${q.data!.ytd.exitInterviewPct}%`, 'Exit interviews completed')}
          </div>
          <div className="grid cols-2">
            <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>Reasons for leaving (YTD)</h2>{q.data!.reasons.length === 0 ? <p className="muted" style={{ margin: 0 }}>No resignations recorded.</p> : <Bars rows={q.data!.reasons.map((r) => ({ name: label(r.reason), value: r.count }))} />}</section>
            <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>Monthly trend</h2><Bars rows={q.data!.trend.map((t) => ({ name: t.month, value: t.resignations }))} /><p className="muted small" style={{ marginBottom: 0 }}>Resignations per month.</p></section>
          </div>
          <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>By department (YTD)</h2>
            {q.data!.departments.length === 0 ? <p className="muted" style={{ margin: 0 }}>No data.</p> : (
              <div className="table-wrap"><table>
                <thead><tr><th>Department</th><th className="right">Resignations</th><th className="right">Voluntary</th><th className="right">InVoluntary</th><th className="right">Critical</th><th className="right">Avg service (months)</th></tr></thead>
                <tbody>{q.data!.departments.map((d) => <tr key={d.department}><td>{d.department}</td><td className="right mono">{d.resignations}</td><td className="right mono">{d.voluntary}</td><td className="right mono">{d.involuntary}</td><td className="right mono">{d.critical}</td><td className="right mono">{d.avgServiceMonths ?? '—'}</td></tr>)}</tbody>
              </table></div>
            )}
          </section>
          <ReviewNotes module="separation" month={month} canEdit={can('separation:write')} />
        </>
      )}
    </div>
  );
}

function Mine() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['separations', 'mine'], queryFn: async () => (await api.get<SeparationRow[]>('/separations/mine')).data });
  const [form, setForm] = useState(false);
  const [withdraw, setWithdraw] = useState<SeparationRow | null>(null);
  const wd = useMutation({ mutationFn: async (r: SeparationRow) => api.post(`/separations/${r.id}/withdraw`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['separations'] }); setWithdraw(null); } });
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Alert>{errorMessage(q.error)}</Alert>;
  const open = q.data!.find((r) => r.status === 'submitted' || r.status === 'accepted');
  return (
    <div className="grid">
      {open ? (
        <section className="card card-pad">
          <h2>Your resignation <Badge tone={TONE[open.status]}>{label(open.status)}</Badge></h2>
          <dl className="dl" style={{ marginTop: 14 }}>
            <dt>Submitted</dt><dd>{formatDate(open.resignationDate)}</dd><dt>Last working day</dt><dd>{formatDate(open.lastWorkingDate)}</dd><dt>Reason</dt><dd>{label(open.reasonForLeaving)}</dd>
            <dt>Next step</dt><dd>{open.status === 'submitted' ? 'HR will review and accept your resignation.' : 'Your resignation is accepted. Your access ends after your last working day.'}</dd>
          </dl>
          <div style={{ marginTop: 14 }}><button className="btn danger" onClick={() => setWithdraw(open)}>Withdraw resignation</button></div>
        </section>
      ) : (
        <section className="card card-pad">
          <h2>Resign from your position</h2>
          <p className="muted">Submitting a resignation tells HR you plan to leave. It only takes effect once HR accepts it, and you can withdraw it until then.</p>
          <button className="btn danger" onClick={() => setForm(true)}>Submit resignation</button>
        </section>
      )}
      {q.data!.filter((r) => r !== open).length > 0 && (
        <section className="card card-pad"><h2 style={{ marginBottom: 12 }}>Earlier requests</h2>
          {q.data!.filter((r) => r !== open).map((r) => <div key={r.id} style={{ padding: '6px 0' }}>{formatDate(r.resignationDate)} · {label(r.reasonForLeaving)} <Badge tone={TONE[r.status]}>{label(r.status)}</Badge></div>)}
        </section>
      )}
      {form && <ResignModal onClose={() => setForm(false)} />}
      {withdraw && <ConfirmDialog title="Withdraw resignation" confirmLabel="Withdraw" busy={wd.isPending} error={wd.isError ? errorMessage(wd.error) : null} message="You will stay in your job and this request will be closed." onConfirm={() => wd.mutate(withdraw)} onClose={() => setWithdraw(null)} />}
    </div>
  );
}

function ResignModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [last, setLast] = useState('');
  const [remarks, setRemarks] = useState('');
  const [sure, setSure] = useState(false);
  const save = useMutation({
    mutationFn: async () => api.post('/separations/resign', { reasonForLeaving: reason, ...(last ? { lastWorkingDate: last } : {}), ...(remarks ? { remarks } : {}) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['separations'] }); onClose(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  return (
    <Modal title="Submit resignation" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn solid-danger" form="resign-form" type="submit" disabled={!reason || !sure || save.isPending}>{save.isPending ? 'Submitting…' : 'Submit resignation'}</button></>}>
      <form id="resign-form" className="grid" onSubmit={submit}>
        <div className="field"><label htmlFor="rr">Reason for leaving *</label><select id="rr" value={reason} onChange={(e) => setReason(e.target.value)} required><option value="">Select</option>{REASONS.map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></div>
        <div className="field"><label htmlFor="rl">Proposed last working day</label><input id="rl" type="date" min={today()} value={last} onChange={(e) => setLast(e.target.value)} /><span className="hint">Leave empty to use the standard notice period.</span></div>
        <div className="field"><label htmlFor="rrm">Anything you would like HR to know</label><textarea id="rrm" value={remarks} maxLength={2000} onChange={(e) => setRemarks(e.target.value)} /></div>
        <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I understand this notifies HR that I intend to leave.</label>
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
      </form>
    </Modal>
  );
}
