import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { api, errorCode, errorMessage } from '../api/client';
import type { Designation, Grade } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, ConfirmDialog, Empty, Loading, Modal, PageHeader } from '../components/ui';
import { useDepartments } from '../lib/hooks';

export default function Designations() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'designations' | 'grades'>('designations');
  const write = can('designation:write');
  return (
    <>
      <PageHeader title="Designations & grades" sub="Job titles and the seniority grades they map to." />
      <div role="tablist" className="tabs">
        <button role="tab" aria-selected={tab === 'designations'} onClick={() => setTab('designations')}>Designations</button>
        <button role="tab" aria-selected={tab === 'grades'} onClick={() => setTab('grades')}>Grades</button>
      </div>
      {tab === 'designations' ? <DesignationList write={write} /> : <GradeList write={write} />}
    </>
  );
}

function DesignationList({ write }: { write: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['designations', 'admin'], queryFn: async () => (await api.get<Designation[]>('/designations', { params: { includeInactive: true } })).data });
  const [editing, setEditing] = useState<Designation | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Designation | null>(null);
  const del = useMutation({
    mutationFn: async (d: Designation) => api.delete(`/designations/${d.id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['designations'] }); setDeleting(null); },
  });
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Alert>{errorMessage(q.error)}</Alert>;
  return (
    <>
      <div className="card">
        <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
          {write && <button className="btn primary" onClick={() => setEditing('new')}>Add designation</button>}
        </div>
        {q.data!.length === 0 ? <Empty>No designations yet.</Empty> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Department</th><th>Grade</th><th className="right">Employees</th><th>Status</th><th /></tr></thead>
              <tbody>
                {q.data!.map((d) => (
                  <tr key={d.id}>
                    <td><strong>{d.name}</strong></td>
                    <td>{d.department?.name ?? <span className="muted">Company-wide</span>}</td>
                    <td>{d.grade ? `${d.grade.name} (${d.grade.code})` : '—'}</td>
                    <td className="right mono">{d.employeeCount}</td>
                    <td>{d.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</td>
                    <td className="right">
                      {write && (
                        <span className="actions" style={{ justifyContent: 'flex-end' }}>
                          <button className="btn sm" onClick={() => setEditing(d)}>Edit</button>
                          <button className="btn sm danger" onClick={() => setDeleting(d)}>Delete</button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {editing && <DesignationModal d={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog
          danger title="Delete designation" confirmLabel="Delete" busy={del.isPending}
          message={deleting.employeeCount > 0 ? `${deleting.employeeCount} employee(s) hold “${deleting.name}”, so it cannot be deleted. Deactivate it instead.` : `Delete “${deleting.name}”?`}
          error={del.isError ? (errorCode(del.error) === 'DESIGNATION_IN_USE' ? null : errorMessage(del.error)) : null}
          onConfirm={() => del.mutate(deleting)} onClose={() => { setDeleting(null); del.reset(); }}
        />
      )}
    </>
  );
}

function DesignationModal({ d, onClose }: { d: Designation | null; onClose: () => void }) {
  const qc = useQueryClient();
  const depts = useDepartments();
  const grades = useQuery({ queryKey: ['grades'], queryFn: async () => (await api.get<Grade[]>('/grades')).data });
  const [name, setName] = useState(d?.name ?? '');
  const [departmentId, setDepartmentId] = useState(d?.departmentId ?? '');
  const [gradeId, setGradeId] = useState(d?.gradeId ?? '');
  const [isActive, setIsActive] = useState(d?.isActive ?? true);
  const save = useMutation({
    mutationFn: async () => {
      const body = { name, departmentId: departmentId || null, gradeId: gradeId || null };
      return d ? api.patch(`/designations/${d.id}`, { ...body, isActive }) : api.post('/designations', body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['designations'] }); onClose(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  return (
    <Modal title={d ? 'Edit designation' : 'Add designation'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="des-form" type="submit" disabled={save.isPending || name.length < 2}>Save</button></>}>
      <form id="des-form" className="form-grid" onSubmit={submit}>
        <div className="field full"><label htmlFor="dn">Name *</label><input id="dn" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="dd">Department</label>
          <select id="dd" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}><option value="">Company-wide</option>{depts.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div className="field"><label htmlFor="dg">Grade</label>
          <select id="dg" value={gradeId} onChange={(e) => setGradeId(e.target.value)}><option value="">None</option>{grades.data?.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.code})</option>)}</select></div>
        {d && <label className="check full"><input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active</label>}
      </form>
      {save.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(save.error)}</Alert></div>}
    </Modal>
  );
}

function GradeList({ write }: { write: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['grades', 'admin'], queryFn: async () => (await api.get<Grade[]>('/grades', { params: { includeInactive: true } })).data });
  const [editing, setEditing] = useState<Grade | 'new' | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Alert>{errorMessage(q.error)}</Alert>;
  return (
    <>
      <div className="card">
        <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
          {write && <button className="btn primary" onClick={() => setEditing('new')}>Add grade</button>}
        </div>
        <table>
          <thead><tr><th>Code</th><th>Name</th><th className="right">Level</th><th>Status</th><th /></tr></thead>
          <tbody>
            {q.data!.map((g) => (
              <tr key={g.id}>
                <td className="mono">{g.code}</td><td>{g.name}</td><td className="right mono">{g.level}</td>
                <td>{g.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</td>
                <td className="right">{write && <button className="btn sm" onClick={() => setEditing(g)}>Edit</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <GradeModal g={editing === 'new' ? null : editing} onClose={() => { setEditing(null); qc.invalidateQueries({ queryKey: ['grades'] }); }} />}
    </>
  );
}

function GradeModal({ g, onClose }: { g: Grade | null; onClose: () => void }) {
  const [code, setCode] = useState(g?.code ?? '');
  const [name, setName] = useState(g?.name ?? '');
  const [level, setLevel] = useState(String(g?.level ?? ''));
  const [isActive, setIsActive] = useState(g?.isActive ?? true);
  const save = useMutation({
    mutationFn: async () => (g ? api.patch(`/grades/${g.id}`, { name, level: Number(level), isActive }) : api.post('/grades', { code, name, level: Number(level) })),
    onSuccess: onClose,
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  return (
    <Modal title={g ? 'Edit grade' : 'Add grade'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="grade-form" type="submit" disabled={save.isPending || !name || !level || (!g && !code)}>Save</button></>}>
      <form id="grade-form" className="form-grid" onSubmit={submit}>
        <div className="field"><label htmlFor="gc">Code *</label><input id="gc" value={code} disabled={!!g} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="G6" /></div>
        <div className="field"><label htmlFor="gl">Level * (1–100)</label><input id="gl" type="number" min={1} max={100} value={level} onChange={(e) => setLevel(e.target.value)} /></div>
        <div className="field full"><label htmlFor="gn">Name *</label><input id="gn" value={name} onChange={(e) => setName(e.target.value)} /></div>
        {g && <label className="check full"><input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active</label>}
      </form>
      {save.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(save.error)}</Alert></div>}
    </Modal>
  );
}
