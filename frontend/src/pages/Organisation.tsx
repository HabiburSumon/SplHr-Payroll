import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Business } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, Empty, Loading, Modal, PageHeader } from '../components/ui';
import { Tabs } from '../components/kpi';

export default function Organisation() {
  const [tab, setTab] = useState<'biz' | 'kpi'>('biz');
  return (
    <>
      <PageHeader title="Organisation" sub="Business concerns in the group, their units, and the KPI targets used by every tracker." />
      <Tabs tabs={[{ id: 'biz', label: 'Businesses & units' }, { id: 'kpi', label: 'KPI targets' }]} value={tab} onChange={setTab} />
      {tab === 'biz' ? <Businesses /> : <Targets />}
    </>
  );
}

function Businesses() {
  const { can } = useAuth();
  const write = can('org:write');
  const q = useQuery({ queryKey: ['businesses', 'all'], queryFn: async () => (await api.get<Business[]>('/businesses', { params: { includeInactive: true } })).data });
  const [modal, setModal] = useState<{ kind: 'biz'; b?: Business } | { kind: 'unit'; b: Business; u?: Business['units'][number] } | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Alert>{errorMessage(q.error)}</Alert>;
  return (
    <>
      <div className="actions" style={{ justifyContent: 'flex-end', marginBottom: 14 }}>
        {write && <button className="btn primary" onClick={() => setModal({ kind: 'biz' })}>Add business</button>}
      </div>
      {q.data!.length === 0 ? <div className="card"><Empty>No businesses yet. Add the companies of your group (for example STBL, Unisoft, 1000Fix).</Empty></div> : (
        <div className="grid">
          {q.data!.map((b) => (
            <section key={b.id} className="card card-pad" style={b.isActive ? undefined : { opacity: 0.65 }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <h2>{b.name} <span className="muted mono">{b.code}</span> {!b.isActive && <Badge>Inactive</Badge>}</h2>
                  <div className="muted small">{b.headcount} people · employee IDs look like {b.code}-001</div>
                </div>
                {write && (
                  <div className="actions">
                    <button className="btn sm" onClick={() => setModal({ kind: 'unit', b })}>Add unit</button>
                    <button className="btn sm" onClick={() => setModal({ kind: 'biz', b })}>Edit</button>
                  </div>
                )}
              </div>
              <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {b.units.length === 0 && <span className="muted small">No units</span>}
                {b.units.map((u) => (
                  <button key={u.id} className="btn sm" disabled={!write} onClick={() => setModal({ kind: 'unit', b, u })} style={u.isActive ? undefined : { opacity: 0.6 }}>
                    {u.name}{!u.isActive ? ' (inactive)' : ''}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {modal?.kind === 'biz' && <BusinessModal b={modal.b} onClose={() => setModal(null)} />}
      {modal?.kind === 'unit' && <UnitModal b={modal.b} u={modal.u} onClose={() => setModal(null)} />}
    </>
  );
}

function BusinessModal({ b, onClose }: { b?: Business; onClose: () => void }) {
  const qc = useQueryClient();
  const [code, setCode] = useState(b?.code ?? '');
  const [name, setName] = useState(b?.name ?? '');
  const [active, setActive] = useState(b?.isActive ?? true);
  const save = useMutation({
    mutationFn: async () => (b ? api.patch(`/businesses/${b.id}`, { name, isActive: active }) : api.post('/businesses', { code, name })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['businesses'] }); onClose(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  return (
    <Modal title={b ? `Edit ${b.name}` : 'Add business'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="biz-form" type="submit" disabled={save.isPending || !name || (!b && !code)}>Save</button></>}>
      <form id="biz-form" className="form-grid" onSubmit={submit}>
        <div className="field"><label htmlFor="bcode">Code *</label><input id="bcode" value={code} disabled={!!b} maxLength={10} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="STBL" /><span className="hint">2–10 letters or digits. Becomes the employee ID prefix and cannot change later.</span></div>
        <div className="field"><label htmlFor="bname">Name *</label><input id="bname" value={name} onChange={(e) => setName(e.target.value)} /></div>
        {b && <label className="check full"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active</label>}
      </form>
      {save.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(save.error)}</Alert></div>}
    </Modal>
  );
}

function UnitModal({ b, u, onClose }: { b: Business; u?: Business['units'][number]; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(u?.name ?? '');
  const [active, setActive] = useState(u?.isActive ?? true);
  const save = useMutation({
    mutationFn: async () => (u ? api.patch(`/units/${u.id}`, { name, isActive: active }) : api.post(`/businesses/${b.id}/units`, { name })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['businesses'] }); onClose(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  return (
    <Modal title={u ? `Edit unit of ${b.name}` : `Add unit to ${b.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="unit-form" type="submit" disabled={save.isPending || name.length < 2}>Save</button></>}>
      <form id="unit-form" className="grid" onSubmit={submit}>
        <div className="field"><label htmlFor="uname">Unit name *</label><input id="uname" value={name} onChange={(e) => setName(e.target.value)} /></div>
        {u && <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active</label>}
      </form>
      {save.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(save.error)}</Alert></div>}
    </Modal>
  );
}

const GROUPS: { title: string; keys: [string, string, string][] }[] = [
  { title: 'Recruitment', keys: [
    ['recruitment.timeToFillDays', 'Average time to fill, target (days or fewer)', 'days'],
    ['recruitment.offerAcceptancePct', 'Offer acceptance rate, target (or more)', '%'],
    ['recruitment.criticalOpenTarget', 'Open critical positions, target', ''],
    ['recruitment.delayedDays', 'A position is delayed after', 'days'],
  ] },
  { title: 'Probation', keys: [
    ['probation.defaultMonths', 'Default probation period', 'months'],
    ['probation.confirmationRatePct', 'Confirmation rate, target (or more)', '%'],
    ['probation.evaluationLeadDays', 'Evaluation is “pending” this long before probation ends', 'days'],
    ['probation.extensionRiskPct', 'Extension rate that raises a risk flag (above)', '%'],
    ['probation.resignRiskPct', 'Resignation rate that raises a risk flag (above)', '%'],
    ['probation.terminationRiskPct', 'Termination rate that raises a risk flag (above)', '%'],
  ] },
  { title: 'Training', keys: [
    ['training.annualHoursTarget', 'Training hours per employee per year', 'hours'],
    ['training.mandatoryCompletionPct', 'Mandatory training completion, target', '%'],
    ['training.coverageTargetPct', 'Employee coverage, target', '%'],
    ['training.coverageGoodPct', 'Department coverage rated “Good” from', '%'],
    ['training.coverageWarnPct', 'Department coverage rated “Need Improvement” from', '%'],
    ['training.feedbackTargetPct', 'Feedback score, target (or more)', '%'],
    ['training.gainGood', 'Knowledge gain rated “Good” from', 'points'],
    ['training.gainModerate', 'Knowledge gain rated “Moderate” from', 'points'],
  ] },
  { title: 'Separation', keys: [['separation.noticeDays', 'Default notice period for a resignation', 'days']] },
];

function Targets() {
  const { can } = useAuth();
  const write = can('org:write');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['kpi-settings'], queryFn: async () => (await api.get<Record<string, number>>('/settings/kpi')).data });
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => { if (q.data) setDraft(Object.fromEntries(Object.entries(q.data).map(([k, v]) => [k, String(v)]))); }, [q.data]);
  const save = useMutation({
    mutationFn: async () => {
      const values = Object.fromEntries(Object.entries(draft).filter(([k, v]) => q.data && String(q.data[k]) !== v).map(([k, v]) => [k, Number(v)]));
      return api.patch('/settings/kpi', { values });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kpi-settings'] }),
  });
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Alert>{errorMessage(q.error)}</Alert>;
  const dirty = Object.entries(draft).some(([k, v]) => String(q.data![k]) !== v);
  const invalid = Object.values(draft).some((v) => v === '' || Number.isNaN(Number(v)) || Number(v) < 0);
  return (
    <div className="grid">
      <Alert kind="info">These targets drive the green / amber / red status on every KPI dashboard. They come from the HR team’s sheets; change them here when policy changes.</Alert>
      {GROUPS.map((g) => (
        <section key={g.title} className="card card-pad">
          <h2 style={{ marginBottom: 14 }}>{g.title}</h2>
          <div className="form-grid">
            {g.keys.map(([k, text, unit]) => (
              <div className="field" key={k}>
                <label htmlFor={k}>{text}</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input id={k} type="number" min={0} step="any" value={draft[k] ?? ''} disabled={!write} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} />
                  <span className="muted small">{unit}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      {write && (
        <div className="actions">
          <button className="btn primary" disabled={!dirty || invalid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save targets'}</button>
          {save.isError && <span className="err">{errorMessage(save.error)}</span>}
        </div>
      )}
    </div>
  );
}
