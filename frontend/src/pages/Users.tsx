import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Page, Role, UserRow } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, ConfirmDialog, Empty, Loading, Modal, PageHeader, Pagination } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { useDebounced } from '../lib/hooks';

export default function Users() {
  const { can, user: me } = useAuth();
  const qc = useQueryClient();
  const write = can('user:write');
  const canDelete = can('user:delete');
  const [text, setText] = useState('');
  const search = useDebounced(text);
  const [page, setPage] = useState(1);
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [resetting, setResetting] = useState<UserRow | null>(null);
  const [deleting, setDeleting] = useState<UserRow | null>(null);
  const [creating, setCreating] = useState(false);

  const q = useQuery({
    queryKey: ['users', search, page],
    queryFn: async () => (await api.get<Page<UserRow>>('/users', { params: { search: search || undefined, page, limit: 20 } })).data,
    placeholderData: (p) => p,
  });
  const unlock = useMutation({ mutationFn: async (u: UserRow) => api.post(`/users/${u.id}/unlock`), onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }) });
  const reset = useMutation({
    mutationFn: async (u: UserRow) => (await api.post<{ temporaryPassword: string }>(`/users/${u.id}/reset-password`)).data,
    onSuccess: (r, u) => { setResetting(null); setSecret({ email: u.email, password: r.temporaryPassword }); qc.invalidateQueries({ queryKey: ['users'] }); },
  });
  const del = useMutation({
    mutationFn: async (u: UserRow) => api.delete(`/users/${u.id}`),
    onSuccess: () => { setDeleting(null); qc.invalidateQueries({ queryKey: ['users'] }); },
  });
  const locked = (u: UserRow) => !!u.lockedUntil && new Date(u.lockedUntil) > new Date();

  return (
    <>
      <PageHeader title="Users" sub="Logins, their roles and account state.">
        {write && <button className="btn primary" onClick={() => setCreating(true)}>Add user</button>}
      </PageHeader>
      {unlock.isError && <Alert>{errorMessage(unlock.error)}</Alert>}
      <div className="card">
        <div className="toolbar"><input type="search" aria-label="Search users" placeholder="Search by email" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} /></div>
        {q.isLoading ? <Loading /> : q.isError ? <div style={{ padding: 16 }}><Alert>{errorMessage(q.error)}</Alert></div> : q.data!.data.length === 0 ? <Empty>No users found.</Empty> : (
          <>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Email</th><th>Roles</th><th>State</th><th>Last sign-in</th><th /></tr></thead>
                <tbody>
                  {q.data!.data.map((u) => (
                    <tr key={u.id}>
                      <td><strong>{u.email}</strong>{u.id === me?.id && <> <Badge tone="teal">You</Badge></>}</td>
                      <td>{u.roles.map((r) => r.name).join(', ')}</td>
                      <td>
                        {u.status === 'inactive' ? <Badge>Inactive</Badge> : locked(u) ? <Badge tone="red">Locked</Badge> : <Badge tone="green">Active</Badge>}
                        {u.mustChangePassword && <> <Badge tone="amber">Temp password</Badge></>}
                      </td>
                      <td className="small">{formatDateTime(u.lastLoginAt)}</td>
                      <td className="right">
                        {(write || canDelete) && (
                          <span className="actions" style={{ justifyContent: 'flex-end' }}>
                            {write && locked(u) && <button className="btn sm" onClick={() => unlock.mutate(u)}>Unlock</button>}
                            {write && <button className="btn sm" onClick={() => setResetting(u)}>Reset password</button>}
                            {write && <button className="btn sm" onClick={() => setEditing(u)}>Edit</button>}
                            {canDelete && u.id !== me?.id && (
                              <button className="btn sm danger" onClick={() => setDeleting(u)}>Delete</button>
                            )}
                          </span>
                        )}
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
      {creating && <CreateUser onClose={() => setCreating(false)} onCreated={(email, password) => { setCreating(false); if (password) setSecret({ email, password }); }} />}
      {editing && <EditUser u={editing} onClose={() => setEditing(null)} />}
      {resetting && (
        <ConfirmDialog title="Reset password" confirmLabel="Reset" busy={reset.isPending} error={reset.isError ? errorMessage(reset.error) : null}
          message={`Generate a new temporary password for ${resetting.email}? They will be signed out everywhere and must choose a new password at next sign-in.`}
          onConfirm={() => reset.mutate(resetting)} onClose={() => { setResetting(null); reset.reset(); }} />
      )}
      {deleting && (
        <ConfirmDialog title="Delete user" confirmLabel="Delete" danger busy={del.isPending} error={del.isError ? errorMessage(del.error) : null}
          message={`Permanently delete user account ${deleting.email}? Their active sessions will be revoked. This cannot be undone.`}
          onConfirm={() => del.mutate(deleting)} onClose={() => { setDeleting(null); del.reset(); }} />
      )}
      {secret && (
        <Modal title="Temporary password" onClose={() => setSecret(null)} footer={<button className="btn primary" onClick={() => setSecret(null)}>Done</button>}>
          <p style={{ marginTop: 0 }}>Share this with <strong>{secret.email}</strong> through a secure channel. It is shown only once.</p>
          <div className="secret">{secret.password}</div>
        </Modal>
      )}
    </>
  );
}

function RolePicker({ roles, value, onChange }: { roles: Role[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="grid" style={{ gap: 6 }}>
      {roles.map((r) => (
        <label key={r.id} className="check">
          <input type="checkbox" checked={value.includes(r.id)} onChange={(e) => onChange(e.target.checked ? [...value, r.id] : value.filter((x) => x !== r.id))} />
          <span>{r.name} <span className="muted small">— {r.description}</span></span>
        </label>
      ))}
    </div>
  );
}

function CreateUser({ onClose, onCreated }: { onClose: () => void; onCreated: (email: string, password?: string) => void }) {
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ['roles'], queryFn: async () => (await api.get<Role[]>('/roles')).data });
  const [email, setEmail] = useState('');
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const create = useMutation({
    mutationFn: async () => (await api.post<{ temporaryPassword?: string }>('/users', { email, roleIds })).data,
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['users'] }); onCreated(email, r.temporaryPassword); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); create.mutate(); };
  return (
    <Modal title="Add user" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="user-form" type="submit" disabled={create.isPending || !email || roleIds.length === 0}>Create</button></>}>
      <form id="user-form" className="grid" onSubmit={submit}>
        <div className="field"><label htmlFor="ue">Email *</label><input id="ue" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /><span className="hint">To link a login to an employee, use “Create login” on the employee’s page.</span></div>
        <div className="field"><label>Roles *</label>{roles.data && <RolePicker roles={roles.data} value={roleIds} onChange={setRoleIds} />}</div>
        {create.isError && <Alert>{errorMessage(create.error)}</Alert>}
      </form>
    </Modal>
  );
}

function EditUser({ u, onClose }: { u: UserRow; onClose: () => void }) {
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ['roles'], queryFn: async () => (await api.get<Role[]>('/roles')).data });
  const [roleIds, setRoleIds] = useState(u.roles.map((r) => r.id));
  const [active, setActive] = useState(u.status === 'active');
  const save = useMutation({
    mutationFn: async () => api.patch(`/users/${u.id}`, { roleIds, status: active ? 'active' : 'inactive' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['users'] }); onClose(); },
  });
  return (
    <Modal title={`Edit ${u.email}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={save.isPending || roleIds.length === 0} onClick={() => save.mutate()}>Save</button></>}>
      <div className="grid">
        <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Account active</label>
        <div className="field"><label>Roles</label>{roles.data && <RolePicker roles={roles.data} value={roleIds} onChange={setRoleIds} />}</div>
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
      </div>
    </Modal>
  );
}
