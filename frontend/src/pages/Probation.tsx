import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { api, errorCode, errorMessage } from '../api/client';
import type { Page, ProbationDashboard, ProbationRow } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, Empty, Loading, Modal, PageHeader, Pagination } from '../components/ui';
import { ExportButton, KpiTable, LightBadge, MonthPicker, ReviewNotes, Tabs } from '../components/kpi';
import { formatDate, formatDateTime, label, thisMonth } from '../lib/format';
import { useDebounced, useDepartments } from '../lib/hooks';

const AREAS: [string, string][] = [
  ['jobKnowledge', 'Job knowledge'], ['workQuality', 'Work quality'], ['communicationSkill', 'Communication skill'], ['attendanceDiscipline', 'Attendance & discipline'],
  ['teamwork', 'Teamwork'], ['learningAbility', 'Learning ability'], ['initiative', 'Initiative'], ['overallPerformance', 'Overall performance'],
];
const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'teal' | undefined> = {
  confirmed: 'green', under_probation: 'teal', evaluation_pending: 'amber', extended: 'amber', terminated: 'red', resigned: 'red',
};
const active = (r: ProbationRow) => r.status === 'under_probation' || r.status === 'extended';

export default function Probation() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'tracker' | 'dashboard'>('tracker');
  return (
    <>
      <PageHeader title="Probation" sub="Probation assessment, confirmation tracker and confirmation-rate KPIs.">
        {can('probation:export') && tab === 'tracker' && <ExportButton path="/probation/export" params={{}} filename="probation-tracker.xlsx" />}
      </PageHeader>
      <Tabs tabs={[{ id: 'tracker', label: 'Tracker' }, { id: 'dashboard', label: 'KPI dashboard' }]} value={tab} onChange={setTab} />
      {tab === 'tracker' ? <Tracker /> : <Dashboard />}
    </>
  );
}

function Tracker() {
  const { can } = useAuth();
  const [text, setText] = useState('');
  const search = useDebounced(text);
  const [status, setStatus] = useState('');
  const [dept, setDept] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useState<string | null>(null);
  const [evalFor, setEvalFor] = useState<ProbationRow | null>(null);
  const [decideFor, setDecideFor] = useState<ProbationRow | null>(null);
  const departments = useDepartments(can('department:read'));
  const q = useQuery({
    queryKey: ['probation', search, status, dept, page],
    queryFn: async () => (await api.get<Page<ProbationRow>>('/probation/records', { params: { search: search || undefined, status: status || undefined, departmentId: dept || undefined, page, limit: 20 } })).data,
    placeholderData: (p) => p,
  });
  return (
    <>
      <div className="card">
        <div className="toolbar">
          <input type="search" aria-label="Search" placeholder="Search name or employee ID" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} />
          <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Any status</option>
            {['under_probation', 'evaluation_pending', 'confirmed', 'extended', 'terminated', 'resigned'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
          {departments.data && <select aria-label="Department" value={dept} onChange={(e) => { setDept(e.target.value); setPage(1); }}><option value="">All departments</option>{departments.data.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
        </div>
        {q.isLoading ? <Loading /> : q.isError ? <div style={{ padding: 16 }}><Alert>{errorMessage(q.error)}</Alert></div> : q.data!.data.length === 0 ? <Empty>No probation records.</Empty> : (
          <>
            <div className="table-wrap">
              <table>
                <thead><tr><th>ID</th><th>Employee</th><th>Manager</th><th>Joined</th><th>Probation ends</th><th>Evaluation</th><th>Status</th><th>Final decision</th><th /></tr></thead>
                <tbody>
                  {q.data!.data.map((r) => (
                    <tr key={r.id}>
                      <td className="mono">{r.employeeNo}</td>
                      <td><button className="btn ghost sm" style={{ padding: 0, fontWeight: 650 }} onClick={() => setView(r.id)}>{r.name}</button><div className="muted small">{[r.department, r.designation].filter(Boolean).join(' · ')}</div></td>
                      <td>{r.manager ?? '—'}</td>
                      <td>{formatDate(r.joiningDate)}<div className="muted small">{r.probationPeriod}</div></td>
                      <td>{formatDate(r.endDate)}{r.daysToEnd !== null && <div className={`small ${r.daysToEnd < 0 ? 'err' : 'muted'}`}>{r.daysToEnd < 0 ? `${-r.daysToEnd} days overdue` : `${r.daysToEnd} days left`}</div>}</td>
                      <td><Badge tone={r.evaluationReceived === 'Yes' ? 'green' : active(r) ? 'amber' : undefined}>{r.evaluationReceived}</Badge></td>
                      <td><Badge tone={STATUS_TONE[r.displayStatus]}>{r.confirmationStatus}</Badge>{r.extensionPeriod && <div className="muted small">+{r.extensionPeriod}</div>}</td>
                      <td>{r.finalDecisionLabel}</td>
                      <td className="right">
                        <span className="actions" style={{ justifyContent: 'flex-end' }}>
                          {active(r) && can('probation:evaluate') && <button className="btn sm" onClick={() => setEvalFor(r)}>Evaluate</button>}
                          {active(r) && can('probation:write') && <button className="btn sm primary" onClick={() => setDecideFor(r)}>Decide</button>}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination {...q.data!.meta} onPage={setPage} />
          </>
        )}
      </div>
      {view && <Detail id={view} onClose={() => setView(null)} />}
      {evalFor && <EvaluateModal r={evalFor} onClose={() => setEvalFor(null)} />}
      {decideFor && <DecideModal r={decideFor} onClose={() => setDecideFor(null)} />}
    </>
  );
}

function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['probation', 'detail', id], queryFn: async () => (await api.get<ProbationRow>(`/probation/records/${id}`)).data });
  return (
    <Modal title={q.data ? `${q.data.name} · ${q.data.employeeNo}` : 'Probation'} onClose={onClose} wide footer={<button className="btn" onClick={onClose}>Close</button>}>
      {q.isLoading ? <Loading /> : q.isError ? <Alert>{errorMessage(q.error)}</Alert> : (
        <div className="grid">
          <dl className="dl">
            <dt>Status</dt><dd><Badge tone={STATUS_TONE[q.data!.displayStatus]}>{q.data!.confirmationStatus}</Badge></dd>
            <dt>Period</dt><dd>{formatDate(q.data!.joiningDate)} to {formatDate(q.data!.endDate)} ({q.data!.probationPeriod}{q.data!.extensionPeriod ? `, extended ${q.data!.extensionPeriod}` : ''})</dd>
            <dt>Original end date</dt><dd>{formatDate(q.data!.originalEndDate)}</dd>
            <dt>Reporting manager</dt><dd>{q.data!.manager ?? '—'}</dd>
            <dt>Confirmation date</dt><dd>{formatDate(q.data!.confirmationDate)}</dd>
            <dt>Reason for extension</dt><dd>{q.data!.extensionReason ?? '—'}</dd>
            <dt>Remarks</dt><dd>{q.data!.remarks ?? '—'}</dd>
          </dl>
          <h3>Evaluations</h3>
          {!q.data!.evaluations?.length ? <p className="muted" style={{ margin: 0 }}>No evaluation received yet.</p> : q.data!.evaluations.map((e) => (
            <div key={e.id} className="card card-pad">
              <div className="muted small" style={{ marginBottom: 8 }}>{e.evaluatorEmail} · {formatDateTime(e.createdAt)} · recommends <strong>{label(e.recommendation === 'confirm' ? 'confirmed' : e.recommendation === 'extend' ? 'extended' : 'terminated')}</strong></div>
              <div className="perm-grid">
                {AREAS.map(([k, t]) => <div key={k}><strong>{e.ratings[k]?.rating ?? '–'}/5</strong> {t}{e.ratings[k]?.comment && <div className="muted small">{e.ratings[k].comment}</div>}</div>)}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function EvaluateModal({ r, onClose }: { r: ProbationRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [rating, setRating] = useState<Record<string, string>>({});
  const [comment, setComment] = useState<Record<string, string>>({});
  const [reco, setReco] = useState('');
  const save = useMutation({
    mutationFn: async () => api.post(`/probation/records/${r.id}/evaluations`, {
      ratings: Object.fromEntries(AREAS.map(([k]) => [k, { rating: Number(rating[k]), ...(comment[k] ? { comment: comment[k] } : {}) }])),
      recommendation: reco,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['probation'] }); onClose(); },
  });
  const ready = AREAS.every(([k]) => rating[k]) && reco;
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  return (
    <Modal title={`Probation evaluation: ${r.name}`} onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="eval-form" type="submit" disabled={!ready || save.isPending}>{save.isPending ? 'Submitting…' : 'Submit evaluation'}</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>Rate each area from 1 (poor) to 5 (outstanding). Probation ends {formatDate(r.endDate)}.</p>
      <form id="eval-form" onSubmit={submit} className="grid">
        {AREAS.map(([k, t]) => (
          <div key={k} style={{ display: 'grid', gridTemplateColumns: '200px 110px 1fr', gap: 12, alignItems: 'center' }}>
            <label htmlFor={`rt-${k}`}><strong>{t}</strong></label>
            <select id={`rt-${k}`} value={rating[k] ?? ''} onChange={(e) => setRating((p) => ({ ...p, [k]: e.target.value }))} required>
              <option value="">Rate</option>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}
            </select>
            <input aria-label={`${t} comment`} placeholder="Comment (optional)" value={comment[k] ?? ''} maxLength={1000} onChange={(e) => setComment((p) => ({ ...p, [k]: e.target.value }))} />
          </div>
        ))}
        <div className="field">
          <label htmlFor="reco">Recommendation *</label>
          <select id="reco" value={reco} onChange={(e) => setReco(e.target.value)} required>
            <option value="">Select</option><option value="confirm">Confirm employment</option><option value="extend">Extend probation</option><option value="terminate">Terminate employment</option>
          </select>
        </div>
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
      </form>
    </Modal>
  );
}

function DecideModal({ r, onClose }: { r: ProbationRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [decision, setDecision] = useState<'confirm' | 'extend' | 'terminate'>('confirm');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [months, setMonths] = useState('3');
  const [reason, setReason] = useState('');
  const [last, setLast] = useState('');
  const [override, setOverride] = useState('');
  const missingEval = r.evaluationReceived === 'Pending';
  const save = useMutation({
    mutationFn: async () => api.post(`/probation/records/${r.id}/decision`, {
      decision, date,
      ...(decision === 'extend' ? { extensionMonths: Number(months), reason } : {}),
      ...(decision === 'terminate' ? { reason: reason || undefined, lastWorkingDate: last || undefined } : {}),
      ...(override ? { overrideReason: override } : {}),
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['probation'] }); qc.invalidateQueries({ queryKey: ['employees'] }); onClose(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  const blocked = (decision === 'extend' && (!months || reason.length < 3)) || (missingEval && override.length < 5);
  return (
    <Modal title={`Probation decision: ${r.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className={`btn ${decision === 'terminate' ? 'solid-danger' : 'primary'}`} form="dec-form" type="submit" disabled={blocked || save.isPending}>{save.isPending ? 'Saving…' : decision === 'confirm' ? 'Confirm employee' : decision === 'extend' ? 'Extend probation' : 'Terminate'}</button></>}>
      <form id="dec-form" className="grid" onSubmit={submit}>
        {missingEval && <Alert kind="info">No manager evaluation is on file. Collect it first, or give a reason below to decide without it (this is recorded).</Alert>}
        <div className="field"><label htmlFor="dd">Decision</label>
          <select id="dd" value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)}><option value="confirm">Confirm as permanent</option><option value="extend">Extend probation</option><option value="terminate">Terminate employment</option></select></div>
        <div className="field"><label htmlFor="ddate">Effective date</label><input id="ddate" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        {decision === 'extend' && (
          <>
            <div className="field"><label htmlFor="dm">Extension (months) *</label><input id="dm" type="number" min={1} max={12} value={months} onChange={(e) => setMonths(e.target.value)} /></div>
            <div className="field"><label htmlFor="dr">Reason for extension *</label><input id="dr" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Performance improvement needed" /></div>
          </>
        )}
        {decision === 'terminate' && (
          <>
            <Alert>This records an involuntary separation and puts the employee on notice.</Alert>
            <div className="field"><label htmlFor="dl">Last working date</label><input id="dl" type="date" value={last} min={date} onChange={(e) => setLast(e.target.value)} /><span className="hint">Defaults to the effective date.</span></div>
            <div className="field"><label htmlFor="dtr">Reason</label><input id="dtr" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          </>
        )}
        {missingEval && <div className="field"><label htmlFor="ov">Reason for deciding without an evaluation *</label><input id="ov" value={override} onChange={(e) => setOverride(e.target.value)} /></div>}
        {save.isError && <Alert>{errorCode(save.error) === 'EVALUATION_REQUIRED' ? 'An evaluation is required. Add a reason to proceed without one.' : errorMessage(save.error)}</Alert>}
      </form>
    </Modal>
  );
}

function Dashboard() {
  const { can } = useAuth();
  const [month, setMonth] = useState(thisMonth());
  const q = useQuery({ queryKey: ['probation-dashboard', month], queryFn: async () => (await api.get<ProbationDashboard>('/probation/dashboard', { params: { month } })).data });
  return (
    <div className="grid">
      <div className="actions"><MonthPicker value={month} onChange={setMonth} /><span className="muted small">“Due” means probation ends in the month. Extension, exit and risk tables are year to date.</span></div>
      {q.isLoading ? <Loading /> : q.isError ? <Alert>{errorMessage(q.error)}</Alert> : (
        <>
          <KpiTable kpis={q.data!.kpis} />
          <section className="card card-pad">
            <h2 style={{ marginBottom: 14 }}>High-risk indicators</h2>
            <div className="grid cols-3">
              {q.data!.risks.map((r) => (
                <div key={r.indicator} className="card stat" style={r.triggered ? { borderColor: 'var(--danger)', background: 'var(--danger-soft)' } : undefined}>
                  <div style={{ fontWeight: 650 }}>{r.indicator}</div>
                  <div className="muted small">Signals: {r.meaning}</div>
                  <div style={{ marginTop: 8 }}><Badge tone={r.triggered ? 'red' : 'green'}>{r.triggered ? 'Triggered' : 'Clear'}</Badge> <span className="muted small">{r.threshold}</span></div>
                </div>
              ))}
            </div>
          </section>
          <section className="card card-pad">
            <h2 style={{ marginBottom: 14 }}>Evaluations pending (manager follow-up)</h2>
            {q.data!.pendingEvaluations.length === 0 ? <p className="muted" style={{ margin: 0 }}>No evaluations pending.</p> : (
              <div className="table-wrap"><table>
                <thead><tr><th>Employee</th><th>Department</th><th>Manager</th><th>Probation ends</th><th>State</th></tr></thead>
                <tbody>{q.data!.pendingEvaluations.map((p) => (
                  <tr key={p.id}><td><strong>{p.name}</strong> <span className="muted mono small">{p.employeeNo}</span></td><td>{p.department}</td><td>{p.manager}</td><td>{formatDate(p.endDate)}</td>
                    <td><Badge tone={p.state === 'overdue' ? 'red' : 'amber'}>{p.state === 'overdue' ? `${-p.daysToEnd} days overdue` : `${p.daysToEnd} days left`}</Badge></td></tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
          <section className="card card-pad">
            <h2 style={{ marginBottom: 14 }}>Department analysis</h2>
            {q.data!.departments.length === 0 ? <p className="muted" style={{ margin: 0 }}>No probation activity.</p> : (
              <div className="table-wrap"><table>
                <thead><tr><th>Department</th><th className="right">Under probation</th><th className="right">Due</th><th className="right">Confirmed</th><th className="right">Extended</th><th className="right">Pending</th><th className="right">Confirmation rate</th><th>Note</th></tr></thead>
                <tbody>{q.data!.departments.map((d) => (
                  <tr key={d.department}><td>{d.department}</td><td className="right mono">{d.underProbation}</td><td className="right mono">{d.due}</td><td className="right mono">{d.confirmed}</td><td className="right mono">{d.extended}</td><td className="right mono">{d.pending}</td>
                    <td className="right">{d.confirmationRatePct === null ? '—' : <LightBadge light={d.light}>{d.confirmationRatePct}%</LightBadge>}</td><td className="muted small">{d.note}</td></tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
          <div className="grid cols-2">
            <section className="card card-pad">
              <h2 style={{ marginBottom: 14 }}>Managers to follow up</h2>
              {q.data!.managers.length === 0 ? <p className="muted" style={{ margin: 0 }}>No delays by managers.</p> : (
                <table><thead><tr><th>Manager</th><th className="right">Overdue</th><th className="right">Pending</th><th className="right">Late forms</th></tr></thead>
                  <tbody>{q.data!.managers.map((m) => <tr key={m.manager}><td>{m.manager}</td><td className="right mono">{m.overdue}</td><td className="right mono">{m.pending}</td><td className="right mono">{m.lateSubmissions}</td></tr>)}</tbody></table>
              )}
              {q.data!.insights.managersDelayingRepeatedly.length > 0 && <p className="small err" style={{ marginBottom: 0 }}>Repeatedly late: {q.data!.insights.managersDelayingRepeatedly.join(', ')}</p>}
            </section>
            <section className="card card-pad">
              <h2 style={{ marginBottom: 14 }}>Insights</h2>
              <dl className="dl" style={{ gridTemplateColumns: '230px 1fr' }}>
                <dt>Most extensions</dt><dd>{q.data!.insights.maxExtensionsDepartment ? `${q.data!.insights.maxExtensionsDepartment.name} (${q.data!.insights.maxExtensionsDepartment.count})` : '—'}</dd>
                <dt>Evaluations on time</dt><dd>{q.data!.insights.evaluationsOnTimePct === null ? '—' : `${q.data!.insights.evaluationsOnTimePct}%`}</dd>
              </dl>
            </section>
          </div>
          <div className="grid cols-2">
            <section className="card card-pad">
              <h2 style={{ marginBottom: 14 }}>Extensions this year</h2>
              {q.data!.extensions.length === 0 ? <p className="muted" style={{ margin: 0 }}>None.</p> : q.data!.extensions.map((e) => (
                <div key={e.id + e.decidedOn} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}><strong>{e.name}</strong> <span className="muted small">{e.department} · +{e.months} months · {formatDate(e.decidedOn)}</span><div className="muted small">{e.reason}</div></div>
              ))}
            </section>
            <section className="card card-pad">
              <h2 style={{ marginBottom: 14 }}>Terminations and resignations this year</h2>
              {q.data!.exits.length === 0 ? <p className="muted" style={{ margin: 0 }}>None.</p> : q.data!.exits.map((e) => (
                <div key={e.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}><strong>{e.name}</strong> <span className="muted small">{e.department} · {formatDate(e.closedOn)}</span> <Badge tone="red">{label(e.outcome)}</Badge></div>
              ))}
            </section>
          </div>
          <ReviewNotes module="probation" month={month} canEdit={can('probation:write')} />
        </>
      )}
    </div>
  );
}
