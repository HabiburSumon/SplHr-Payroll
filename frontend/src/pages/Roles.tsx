import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { DataScope, Permission, Role } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, ConfirmDialog, Loading, Modal, PageHeader } from '../components/ui';
import { label } from '../lib/format';

const SCOPES: DataScope[] = ['own', 'team', 'department', 'all'];

export default function Roles() {
  const { can } = useAuth();
  const write = can('role:write');
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ['roles'], queryFn: async () => (await api.get<Role[]>('/roles')).data });
  const perms = useQuery({ queryKey: ['permissions'], queryFn: async () => (await api.get<Permission[]>('/permissions')).data });
  const [editing, setEditing] = useState<Role | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Role | null>(null);
  const del = useMutation({
    mutationFn: async (r: Role) => api.delete(`/roles/${r.id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['roles'] }); setDeleting(null); },
  });

  if (roles.isLoading || perms.isLoading) return <Loading />;
  if (roles.isError) return <Alert>{errorMessage(roles.error)}</Alert>;

  return (
    <>
      <PageHeader title="Roles & permissions" sub="What each role can do, and whose records it can see.">
        {write && <button className="btn primary" onClick={() => setEditing('new')}>Add role</button>}
      </PageHeader>
      <div className="grid">
        {roles.data!.map((r) => (
          <section key={r.id} className="card card-pad">
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <h2>{r.name} {r.isSystem && <Badge tone="teal">System</Badge>}</h2>
                <div className="muted">{r.description}</div>
              </div>
              <div className="muted small">Sees: <strong>{label(r.dataScope)}</strong><br />{r.userCount} user(s) · {r.permissions.length} permissions</div>
              {write && (
                <div className="actions">
                  <button className="btn sm" onClick={() => setEditing(r)}>Edit</button>
                  {!r.isSystem && <button className="btn sm danger" onClick={() => setDeleting(r)}>Delete</button>}
                </div>
              )}
            </div>
            <div style={{ marginTop: 12, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {r.permissions.map((p) => <Badge key={p}>{p}</Badge>)}
            </div>
          </section>
        ))}
      </div>
      {editing && perms.data && <RoleModal role={editing === 'new' ? null : editing} perms={perms.data} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog danger title="Delete role" confirmLabel="Delete" busy={del.isPending} error={del.isError ? errorMessage(del.error) : null}
          message={`Delete the role “${deleting.name}”?`} onConfirm={() => del.mutate(deleting)} onClose={() => { setDeleting(null); del.reset(); }} />
      )}
    </>
  );
}

function RoleModal({ role, perms, onClose }: { role: Role | null; perms: Permission[]; onClose: () => void }) {
  const qc = useQueryClient();
  const locked = role?.name === 'Super Admin';
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [scope, setScope] = useState<DataScope>(role?.dataScope ?? 'own');
  const [selected, setSelected] = useState<Set<string>>(new Set(role?.permissions ?? []));
  const groups = useMemo(() => {
    const m = new Map<string, Permission[]>();
    perms.forEach((p) => m.set(p.module, [...(m.get(p.module) ?? []), p]));
    return [...m.entries()];
  }, [perms]);
  const toggle = (code: string) => setSelected((s) => { const n = new Set(s); if (n.has(code)) n.delete(code); else n.add(code); return n; });

  const save = useMutation({
    mutationFn: async () => {
      const body = { name, description, dataScope: scope, permissions: [...selected] };
      return role ? api.patch(`/roles/${role.id}`, locked ? { description } : body) : api.post('/roles', body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['roles'] }); onClose(); },
  });

  return (
    <Modal title={role ? `Edit ${role.name}` : 'Add role'} onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={save.isPending || name.length < 2 || selected.size === 0} onClick={() => save.mutate()}>Save</button></>}>
      {locked && <div style={{ marginBottom: 14 }}><Alert kind="info">Super Admin always has every permission and cannot be restricted. Only the description can change.</Alert></div>}
      <div className="form-grid" style={{ marginBottom: 18 }}>
        <div className="field"><label htmlFor="rn">Name *</label><input id="rn" value={name} disabled={!!role?.isSystem} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field">
          <label htmlFor="rs">Data scope</label>
          <select id="rs" value={scope} disabled={locked} onChange={(e) => setScope(e.target.value as DataScope)}>{SCOPES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
          <span className="hint">Which employees’ records this role can see and act on.</span>
        </div>
        <div className="field full"><label htmlFor="rd">Description</label><input id="rd" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
      </div>
      {groups.map(([module, list]) => (
        <div key={module} className="perm-group">
          <h4>{module}</h4>
          <div className="perm-grid">
            {list.map((p) => (
              <label key={p.code} className="check" title={p.description}>
                <input type="checkbox" disabled={locked} checked={selected.has(p.code)} onChange={() => toggle(p.code)} />
                <span>{p.description}<span className="muted small mono"> {p.code}</span></span>
              </label>
            ))}
          </div>
        </div>
      ))}
      {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
    </Modal>
  );
}
