import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChangeEvent, FormEvent, ReactNode, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { EmployeeChange, EmployeeDetail as Detail, Role } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { download } from '../components/kpi';
import { Alert, Badge, ConfirmDialog, Empty, Loading, Modal, PageHeader } from '../components/ui';
import { FIELD_LABELS, formatDate, formatDateTime, fullName, initials, label } from '../lib/format';

type Tab = 'profile' | 'background' | 'history';

export default function EmployeeDetail() {
  const { id } = useParams();
  const { user, can } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('profile');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [cvBusy, setCvBusy] = useState(false);
  const [cvError, setCvError] = useState<string | null>(null);

  const q = useQuery({ queryKey: ['employee', id], queryFn: async () => (await api.get<Detail>(`/employees/${id}`)).data });
  const del = useMutation({
    mutationFn: async () => api.delete(`/employees/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employees'] });
      qc.invalidateQueries({ queryKey: ['departments'] });
      nav('/employees', { replace: true });
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.isError) return <Alert>{errorMessage(q.error, 'Employee not found or you do not have access.')}</Alert>;
  const e = q.data!;
  const canEditPhoto = (!!user?.employeeId && user.employeeId === e.id) || can('employee:update');

  async function handleDownloadCv() {
    setCvError(null);
    setCvBusy(true);
    try {
      const safeName = fullName(e).replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Employee';
      await download(`/employees/${e.id}/cv`, {}, `CV-${e.employeeNo}-${safeName}.pdf`);
    } catch (err) {
      setCvError(errorMessage(err, 'Could not download profile CV.'));
    } finally {
      setCvBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={fullName(e)} sub={`${e.employeeNo} · ${e.designation?.name ?? 'No designation'} · ${e.department?.name ?? 'No department'}`}>
        <Link className="btn" to={user?.scope === 'own' ? '/' : '/employees'}>Back</Link>
        <button type="button" className="btn" disabled={cvBusy} onClick={() => void handleDownloadCv()}>
          {cvBusy ? 'Preparing CV…' : 'Download profile (CV)'}
        </button>
        {can('user:write') && <button className="btn" onClick={() => setShowLogin(true)}>Create login</button>}
        {can('employee:update') && <Link className="btn primary" to={`/employees/${e.id}/edit`}>Edit</Link>}
        {can('employee:delete') && <button className="btn danger" onClick={() => setConfirmDelete(true)}>Delete</button>}
      </PageHeader>
      {cvError && <div style={{ marginBottom: 16 }}><Alert>{cvError}</Alert></div>}

      <ProfilePhotoBanner e={e} canEdit={canEditPhoto} />

      <div role="tablist" className="tabs">
        {(['profile', 'background', ...(can('employee:history') ? ['history'] : [])] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t === 'profile' ? 'Profile' : t === 'background' ? 'Education & experience' : 'Change history'}
          </button>
        ))}
      </div>

      {tab === 'profile' && <Profile e={e} />}
      {tab === 'background' && <Background e={e} canEdit={can('employee:update')} />}
      {tab === 'history' && <History id={e.id} />}

      {confirmDelete && (
        <ConfirmDialog
          danger
          title="Delete employee"
          confirmLabel="Delete"
          message={`Delete ${fullName(e)}? The record is kept for audit purposes but hidden from lists, and any login is deactivated.`}
          busy={del.isPending}
          error={del.isError ? errorMessage(del.error) : null}
          onConfirm={() => del.mutate()}
          onClose={() => setConfirmDelete(false)}
        />
      )}
      {showLogin && <CreateLogin employee={e} onClose={() => setShowLogin(false)} />}
    </>
  );
}

function ProfilePhotoBanner({ e, canEdit }: { e: Detail; canEdit: boolean }) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return (await api.post<{ photoUrl: string }>(`/employees/${e.id}/photo`, form)).data;
    },
    onSuccess: () => {
      setPhotoError(null);
      qc.invalidateQueries({ queryKey: ['employee', e.id] });
      qc.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => setPhotoError(errorMessage(err, 'Could not upload profile photo.')),
  });

  const remove = useMutation({
    mutationFn: async () => api.delete(`/employees/${e.id}/photo`),
    onSuccess: () => {
      setPhotoError(null);
      qc.invalidateQueries({ queryKey: ['employee', e.id] });
      qc.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => setPhotoError(errorMessage(err, 'Could not remove profile photo.')),
  });

  function onFileChange(ev: ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError('Please select a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError('Image must be 2 MB or smaller.');
      return;
    }
    setPhotoError(null);
    upload.mutate(file);
  }

  const busy = upload.isPending || remove.isPending;

  return (
    <section className="card card-pad profile-photo-card" aria-label="Profile photo">
      <div className="profile-photo-row">
        <div className="profile-avatar">
          {e.photoUrl ? (
            <img src={e.photoUrl} alt={fullName(e)} />
          ) : (
            <span aria-hidden="true">{initials(e.firstName, e.lastName)}</span>
          )}
        </div>
        <div className="profile-photo-info">
          <div className="actions" style={{ gap: 8 }}>
            <strong>{fullName(e)}</strong>
            <span className="muted mono small">{e.employeeNo}</span>
            <Badge tone={e.status === 'active' ? 'green' : e.status === 'on_notice' ? 'amber' : undefined}>
              {label(e.status)}
            </Badge>
          </div>
          <div className="muted small">
            {[e.designation?.name, e.department?.name, e.workEmail].filter(Boolean).join(' · ') || 'Employee profile'}
          </div>
          {canEdit && (
            <div className="muted small" style={{ marginTop: 4 }}>
              JPG, PNG, or WebP up to 2 MB.
            </div>
          )}
        </div>
        {canEdit && (
          <div className="actions">
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-label="Upload profile photo"
              onChange={onFileChange}
            />
            <button
              type="button"
              className="btn primary sm"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              {upload.isPending ? 'Uploading…' : e.photoUrl ? 'Change photo' : 'Upload photo'}
            </button>
            {e.photoUrl && (
              <button
                type="button"
                className="btn danger sm"
                disabled={busy}
                onClick={() => remove.mutate()}
              >
                {remove.isPending ? 'Removing…' : 'Remove photo'}
              </button>
            )}
          </div>
        )}
      </div>
      {photoError && (
        <div style={{ marginTop: 12 }}>
          <Alert>{photoError}</Alert>
        </div>
      )}
    </section>
  );
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>{children || '—'}</dd>
    </>
  );
}

function Profile({ e }: { e: Detail }) {
  return (
    <div className="grid cols-2">
      <section className="card card-pad">
        <h2 style={{ marginBottom: 14 }}>Employment</h2>
        <dl className="dl">
          <Row k="Status"><Badge tone={e.status === 'active' ? 'green' : e.status === 'on_notice' ? 'amber' : undefined}>{label(e.status)}</Badge></Row>
          <Row k="Type">{label(e.employmentType)}</Row>
          <Row k="Joined">{formatDate(e.joiningDate)}</Row>
          <Row k="Probation ends">{formatDate(e.probationEndDate)}</Row>
          <Row k="Confirmed">{formatDate(e.confirmationDate)}</Row>
          <Row k="Business">{e.business ? `${e.business.name ?? ''} (${e.business.code})`.trim() : ''}</Row>
          <Row k="Department">{e.department?.name}</Row>
          <Row k="Designation">{e.designation?.name}</Row>
          <Row k="Reports to">{e.manager ? <Link to={`/employees/${e.manager.id}`}>{fullName(e.manager)}</Link> : ''}</Row>
          <Row k="Work location">{e.workLocation}</Row>
        </dl>
      </section>
      <section className="card card-pad">
        <h2 style={{ marginBottom: 14 }}>Personal & contact</h2>
        <dl className="dl">
          <Row k="Date of birth">{formatDate(e.dateOfBirth)}</Row>
          <Row k="Gender">{label(e.gender)}</Row>
          <Row k="Blood group">{e.bloodGroup}</Row>
          <Row k="Religion">{e.religion}</Row>
          <Row k="Marital status">{label(e.maritalStatus)}</Row>
          {(e.maritalStatus === 'married' || e.spouseName) && <Row k="Spouse name">{e.spouseName}</Row>}
          <Row k="Work email">{e.workEmail}</Row>
          <Row k="Personal email">{e.personalEmail}</Row>
          <Row k="Phone">{e.phone}</Row>
          {e.secondaryPhone && <Row k="Secondary phone">{e.secondaryPhone}</Row>}
          <Row k="Present address">{e.presentAddress}</Row>
          <Row k="Permanent address">{e.permanentAddress}</Row>
          <Row k="Emergency contact">{[e.emergencyContactName, e.emergencyContactRelation && `(${e.emergencyContactRelation})`, e.emergencyContactPhone].filter(Boolean).join(' ')}</Row>
        </dl>
      </section>
      <section className="card card-pad">
        <h2 style={{ marginBottom: 14 }}>Identity & tax</h2>
        <dl className="dl">
          <Row k="NID"><span className="mono">{e.nid}</span></Row>
          <Row k="TIN"><span className="mono">{e.tin}</span></Row>
        </dl>
        {!e.sensitiveVisible && <p className="muted small" style={{ marginBottom: 0 }}>Sensitive numbers are masked for your role.</p>}
      </section>
      <section className="card card-pad">
        <h2 style={{ marginBottom: 14 }}>Bank &amp; Payroll Defaults</h2>
        <dl className="dl">
          <Row k="Bank">{e.bankName}</Row>
          <Row k="Branch">{e.bankBranch}</Row>
          <Row k="Account name">{e.bankAccountName}</Row>
          <Row k="Account number"><span className="mono">{e.bankAccountNumber}</span></Row>
          {e.routingBranchCode && <Row k="BEFTN routing code"><span className="mono">{e.routingBranchCode}</span></Row>}
          {e.projectLocation && <Row k="Project location">{e.projectLocation}</Row>}
          {Number(e.defaultSalary ?? 0) > 0 && <Row k="Default salary"><span className="mono">৳{Number(e.defaultSalary).toLocaleString('en-US')}</span></Row>}
          {Number(e.defaultCashAmount ?? 0) > 0 && <Row k="Default cash split"><span className="mono">৳{Number(e.defaultCashAmount).toLocaleString('en-US')}</span></Row>}
          {Number(e.defaultIncomeTax ?? 0) > 0 && <Row k="Default income tax"><span className="mono">৳{Number(e.defaultIncomeTax).toLocaleString('en-US')}</span></Row>}
          <Row k="PF enabled">{e.pfEnabled ? 'Yes (7%)' : 'No'}</Row>
        </dl>
      </section>
    </div>
  );
}

function Background({ e, canEdit }: { e: Detail; canEdit: boolean }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState<'education' | 'experience' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: async ({ kind, rowId }: { kind: string; rowId: string }) => api.delete(`/employees/${e.id}/${kind}/${rowId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['employee', e.id] }),
    onError: (x) => setError(errorMessage(x)),
  });
  return (
    <div className="grid" style={{ gap: 20 }}>
      {error && <Alert>{error}</Alert>}
      <section className="card">
        <div className="toolbar" style={{ justifyContent: 'space-between' }}>
          <h2>Education</h2>
          {canEdit && <button className="btn sm" onClick={() => setAdding('education')}>Add</button>}
        </div>
        {e.education.length === 0 ? <Empty>No education recorded.</Empty> : (
          <table>
            <thead><tr><th>Degree</th><th>Institution</th><th>Field</th><th>Year</th><th>Result</th><th /></tr></thead>
            <tbody>
              {e.education.map((r) => (
                <tr key={r.id}>
                  <td>{r.degree}</td><td>{r.institution}</td><td>{r.fieldOfStudy ?? '—'}</td><td className="mono">{r.passingYear ?? '—'}</td><td>{r.result ?? '—'}</td>
                  <td className="right">{canEdit && <button className="btn sm danger" onClick={() => remove.mutate({ kind: 'education', rowId: r.id })}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="card">
        <div className="toolbar" style={{ justifyContent: 'space-between' }}>
          <h2>Work experience</h2>
          {canEdit && <button className="btn sm" onClick={() => setAdding('experience')}>Add</button>}
        </div>
        {e.experience.length === 0 ? <Empty>No experience recorded.</Empty> : (
          <table>
            <thead><tr><th>Company</th><th>Title</th><th>From</th><th>To</th><th /></tr></thead>
            <tbody>
              {e.experience.map((r) => (
                <tr key={r.id}>
                  <td>{r.company}</td><td>{r.title}</td><td>{formatDate(r.fromDate)}</td><td>{formatDate(r.toDate)}</td>
                  <td className="right">{canEdit && <button className="btn sm danger" onClick={() => remove.mutate({ kind: 'experience', rowId: r.id })}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {adding && <AddBackground employeeId={e.id} kind={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}

function AddBackground({ employeeId, kind, onClose }: { employeeId: string; kind: 'education' | 'experience'; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState<Record<string, string>>({});
  const set = (k: string) => (ev: { target: { value: string } }) => setV((p) => ({ ...p, [k]: ev.target.value }));
  const save = useMutation({
    mutationFn: async () => {
      const body = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== ''));
      if (kind === 'education' && body.passingYear) (body as Record<string, unknown>).passingYear = Number(body.passingYear);
      return api.post(`/employees/${employeeId}/${kind}`, body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employee', employeeId] });
      onClose();
    },
  });
  const submit = (ev: FormEvent) => { ev.preventDefault(); save.mutate(); };
  return (
    <Modal title={kind === 'education' ? 'Add education' : 'Add experience'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="bg-form" type="submit" disabled={save.isPending}>Save</button></>}>
      <form id="bg-form" className="form-grid" onSubmit={submit}>
        {kind === 'education' ? (
          <>
            <div className="field"><label htmlFor="degree">Degree *</label><input id="degree" required value={v.degree ?? ''} onChange={set('degree')} /></div>
            <div className="field"><label htmlFor="inst">Institution *</label><input id="inst" required value={v.institution ?? ''} onChange={set('institution')} /></div>
            <div className="field"><label htmlFor="field">Field of study</label><input id="field" value={v.fieldOfStudy ?? ''} onChange={set('fieldOfStudy')} /></div>
            <div className="field"><label htmlFor="year">Passing year</label><input id="year" type="number" min={1950} max={2100} value={v.passingYear ?? ''} onChange={set('passingYear')} /></div>
            <div className="field"><label htmlFor="result">Result</label><input id="result" value={v.result ?? ''} onChange={set('result')} /></div>
          </>
        ) : (
          <>
            <div className="field"><label htmlFor="company">Company *</label><input id="company" required value={v.company ?? ''} onChange={set('company')} /></div>
            <div className="field"><label htmlFor="title">Title *</label><input id="title" required value={v.title ?? ''} onChange={set('title')} /></div>
            <div className="field"><label htmlFor="from">From</label><input id="from" type="date" value={v.fromDate ?? ''} onChange={set('fromDate')} /></div>
            <div className="field"><label htmlFor="to">To</label><input id="to" type="date" value={v.toDate ?? ''} onChange={set('toDate')} /></div>
            <div className="field full"><label htmlFor="notes">Notes</label><textarea id="notes" value={v.notes ?? ''} onChange={set('notes')} /></div>
          </>
        )}
      </form>
      {save.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(save.error)}</Alert></div>}
    </Modal>
  );
}

function History({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['employee', id, 'history'], queryFn: async () => (await api.get<EmployeeChange[]>(`/employees/${id}/history`)).data });
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Alert>{errorMessage(q.error)}</Alert>;
  if (!q.data!.length) return <div className="card"><Empty>No changes recorded yet.</Empty></div>;
  return (
    <div className="card table-wrap">
      <table>
        <thead><tr><th>When</th><th>Who</th><th>Field</th><th>Change</th></tr></thead>
        <tbody>
          {q.data!.map((c) => (
            <tr key={c.id}>
              <td className="small">{formatDateTime(c.changedAt)}</td>
              <td className="small">{c.changedByEmail ?? 'System'}</td>
              <td>{FIELD_LABELS[c.field] ?? c.field}</td>
              <td className="diff"><del>{c.oldValue ?? 'empty'}</del> → <ins>{c.newValue ?? 'empty'}</ins></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CreateLogin({ employee, onClose }: { employee: Detail; onClose: () => void }) {
  const roles = useQuery({ queryKey: ['roles'], queryFn: async () => (await api.get<Role[]>('/roles')).data });
  const [email, setEmail] = useState(employee.workEmail ?? '');
  const [roleId, setRoleId] = useState('');
  const create = useMutation({
    mutationFn: async () => (await api.post<{ temporaryPassword?: string }>('/users', { email, roleIds: [roleId], employeeId: employee.id })).data,
  });
  const submit = (ev: FormEvent) => { ev.preventDefault(); create.mutate(); };
  return (
    <Modal title={`Create login for ${fullName(employee)}`} onClose={onClose}
      footer={create.isSuccess ? <button className="btn primary" onClick={onClose}>Done</button> : <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="login-form" type="submit" disabled={create.isPending || !email || !roleId}>Create</button></>}>
      {create.isSuccess ? (
        <div className="grid">
          <Alert kind="success">Login created. Share this temporary password securely. It is shown only once and must be changed at first sign-in.</Alert>
          <div className="secret">{create.data.temporaryPassword}</div>
        </div>
      ) : (
        <form id="login-form" className="grid" onSubmit={submit}>
          <div className="field"><label htmlFor="lemail">Login email</label><input id="lemail" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="field">
            <label htmlFor="lrole">Role</label>
            <select id="lrole" required value={roleId} onChange={(e) => setRoleId(e.target.value)}>
              <option value="">Select a role</option>
              {roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          {create.isError && <Alert>{errorMessage(create.error)}</Alert>}
        </form>
      )}
    </Modal>
  );
}
