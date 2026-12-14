import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { DepartmentEmployeeRow, DepartmentNode } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, Empty, Loading, Modal, PageHeader } from '../components/ui';
import { fullName, initials, label } from '../lib/format';
import { useEmployeeOptions } from '../lib/hooks';

type Editing = { mode: 'create'; parentId?: string } | { mode: 'edit'; node: DepartmentNode } | null;

const EMP_STATUS_TONE = { active: 'green', on_notice: 'amber', separated: 'red', inactive: undefined } as const;

export default function Departments() {
  const { can } = useAuth();
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<DepartmentNode | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const q = useQuery({
    queryKey: ['departments', 'tree', showInactive],
    queryFn: async () => (await api.get<DepartmentNode[]>('/departments/tree', { params: { includeInactive: showInactive } })).data,
  });

  const write = can('department:write');
  const allNodes = flat(q.data ?? []);
  const anyExpanded = allNodes.some(({ node }) => expandedIds[node.id]);

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function toggleExpandAll() {
    if (anyExpanded) {
      setExpandedIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const { node } of allNodes) next[node.id] = true;
      setExpandedIds(next);
    }
  }

  const render = (nodes: DepartmentNode[]) => (
    <ul>
      {nodes.map((n) => {
        const isOpen = !!expandedIds[n.id];
        return (
          <li key={n.id}>
            <div className="tree-node" style={n.isActive ? undefined : { opacity: 0.65 }}>
              <div className="grow">
                <span className="name">{n.name}</span> <span className="muted mono">{n.code}</span>
                {!n.isActive && (
                  <>
                    {' '}
                    <Badge>Inactive</Badge>
                  </>
                )}
                <div className="muted small">
                  {n.head ? `Head: ${n.head.name}` : 'No head assigned'}
                  {n.costCenter ? ` · Cost center ${n.costCenter}` : ''}
                </div>
              </div>
              <button
                type="button"
                className={`btn sm ${isOpen ? 'primary' : ''}`}
                aria-expanded={isOpen}
                onClick={() => toggleExpand(n.id)}
              >
                {isOpen ? 'Hide' : 'Employees'} ({n.headcount})
              </button>
              {write && (
                <>
                  <button type="button" className="btn sm" onClick={() => setEditing({ mode: 'create', parentId: n.id })}>
                    Add sub-department
                  </button>
                  <button type="button" className="btn sm" onClick={() => setEditing({ mode: 'edit', node: n })}>
                    Edit
                  </button>
                  <button type="button" className="btn sm danger" onClick={() => setDeleting(n)}>
                    Delete
                  </button>
                </>
              )}
            </div>
            {isOpen && <DepartmentEmployeesPanel dept={n} />}
            {n.children.length > 0 && render(n.children)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <PageHeader title="Departments" sub="Organisation structure, department-wise employees, heads and cost centers.">
        {allNodes.length > 0 && (
          <button type="button" className="btn" onClick={toggleExpandAll}>
            {anyExpanded ? 'Collapse all employees' : 'Expand all employees'}
          </button>
        )}
        <label className="check">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive
        </label>
        {write && (
          <button type="button" className="btn primary" onClick={() => setEditing({ mode: 'create' })}>
            Add department
          </button>
        )}
      </PageHeader>
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <Alert>{errorMessage(q.error)}</Alert>
      ) : q.data!.length === 0 ? (
        <div className="card">
          <Empty>No departments yet.</Empty>
        </div>
      ) : (
        <div className="tree">{render(q.data!)}</div>
      )}
      {editing && <DepartmentModal editing={editing} tree={q.data ?? []} onClose={() => setEditing(null)} />}
      {deleting && <DeleteDepartmentModal node={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}

function DepartmentEmployeesPanel({ dept }: { dept: DepartmentNode }) {
  const empQ = useQuery({
    queryKey: ['departments', dept.id, 'employees'],
    queryFn: async () => (await api.get<DepartmentEmployeeRow[]>(`/departments/${dept.id}/employees`)).data,
  });

  return (
    <div className="dept-emp-panel" aria-label={`Employees in ${dept.name}`}>
      <div className="dept-emp-head">
        <strong>Employees in {dept.name}</strong>
        {empQ.data && (
          <span className="muted small mono">
            {empQ.data.length} {empQ.data.length === 1 ? 'employee' : 'employees'}
          </span>
        )}
      </div>
      {empQ.isLoading ? (
        <Loading />
      ) : empQ.isError ? (
        <Alert>{errorMessage(empQ.error)}</Alert>
      ) : !empQ.data?.length ? (
        <div className="muted small">No employees assigned to this department.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Designation &amp; Grade</th>
                <th>Type</th>
                <th>Status</th>
                <th>Reports To</th>
                <th>Contact</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {empQ.data.map((e) => (
                <tr key={e.id}>
                  <td>
                    <div className="dept-emp-person">
                      <span className="dept-emp-avatar" aria-hidden="true">
                        {e.photoUrl ? <img src={e.photoUrl} alt="" /> : initials(e.firstName, e.lastName)}
                      </span>
                      <div>
                        <strong>{fullName(e)}</strong>
                        <div className="muted small mono">{e.employeeNo}</div>
                      </div>
                    </div>
                  </td>
                  <td className="small">
                    {e.designation?.name ?? '—'}
                    {e.grade && <div className="muted">{e.grade.name} ({e.grade.code})</div>}
                  </td>
                  <td className="small">{label(e.employmentType)}</td>
                  <td>
                    <Badge tone={EMP_STATUS_TONE[e.status]}>{label(e.status)}</Badge>
                  </td>
                  <td className="small">{e.manager ? `${fullName(e.manager)} (${e.manager.employeeNo})` : '—'}</td>
                  <td className="small">
                    {e.workEmail ?? '—'}
                    {e.phone && <div className="muted mono">{e.phone}</div>}
                  </td>
                  <td className="right">
                    <Link className="btn sm" to={`/employees/${e.id}`}>
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DeleteDepartmentModal({ node, onClose }: { node: DepartmentNode; onClose: () => void }) {
  const qc = useQueryClient();
  const hasLinks = node.headcount > 0 || node.children.length > 0;
  const [force, setForce] = useState(false);

  const del = useMutation({
    mutationFn: async () => api.delete(`/departments/${node.id}`, { params: force ? { force: 'true' } : undefined }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['departments'] });
      void qc.invalidateQueries({ queryKey: ['employees'] });
      onClose();
    },
  });

  return (
    <Modal
      title={`Delete ${node.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={del.isPending}>
            Cancel
          </button>
          <button type="button" className="btn solid-danger" onClick={() => del.mutate()} disabled={del.isPending}>
            {del.isPending ? 'Deleting…' : force ? 'Force Delete Department' : 'Delete Department'}
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>
        Are you sure you want to permanently delete <strong>{node.name}</strong> (<span className="mono">{node.code}</span>)?
      </p>
      {(hasLinks || del.isError) && (
        <div style={{ marginBottom: 12 }}>
          {hasLinks && (
            <div className="muted small" style={{ marginBottom: 8 }}>
              This department currently has {node.headcount} employee(s) and {node.children.length} sub-department(s).
            </div>
          )}
          <label className="check">
            <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
            <span>Unassign employees, detach designations, and move sub-departments before deleting</span>
          </label>
        </div>
      )}
      {del.isError && <Alert>{errorMessage(del.error)}</Alert>}
    </Modal>
  );
}

function flat(nodes: DepartmentNode[], depth = 0): { node: DepartmentNode; depth: number }[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...flat(n.children, depth + 1)]);
}
function descendantIds(n: DepartmentNode): string[] {
  return n.children.flatMap((c) => [c.id, ...descendantIds(c)]);
}

function DepartmentModal({ editing, tree, onClose }: { editing: NonNullable<Editing>; tree: DepartmentNode[]; onClose: () => void }) {
  const qc = useQueryClient();
  const node = editing.mode === 'edit' ? editing.node : null;
  const [code, setCode] = useState(node?.code ?? '');
  const [name, setName] = useState(node?.name ?? '');
  const [parentId, setParentId] = useState(node?.parentId ?? (editing.mode === 'create' ? (editing.parentId ?? '') : ''));
  const [headId, setHeadId] = useState(node?.head?.id ?? '');
  const [costCenter, setCostCenter] = useState(node?.costCenter ?? '');
  const [isActive, setIsActive] = useState(node?.isActive ?? true);
  const people = useEmployeeOptions();
  const blocked = new Set(node ? [node.id, ...descendantIds(node)] : []);

  const save = useMutation({
    mutationFn: async () => {
      if (node) {
        return api.patch(`/departments/${node.id}`, { name, parentId: parentId || null, headEmployeeId: headId || null, costCenter: costCenter || null, isActive });
      }
      return api.post('/departments', { code, name, parentId: parentId || undefined, headEmployeeId: headId || undefined, costCenter: costCenter || undefined });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['departments'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Modal
      title={node ? `Edit ${node.name}` : 'Add department'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="dept-form" className="btn primary" disabled={save.isPending || !name || (!node && !code)}>
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="dept-form" className="form-grid" onSubmit={submit}>
        <div className="field">
          <label htmlFor="dcode">Code *</label>
          <input id="dcode" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} disabled={!!node} placeholder="FIN" maxLength={30} />
          <span className="hint">Letters, digits, - or _. Cannot be changed later.</span>
        </div>
        <div className="field">
          <label htmlFor="dname">Name *</label>
          <input id="dname" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="dparent">Parent department</label>
          <select id="dparent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">None (top level)</option>
            {flat(tree)
              .filter(({ node: n }) => !blocked.has(n.id) && n.isActive)
              .map(({ node: n, depth }) => (
                <option key={n.id} value={n.id}>
                  {'— '.repeat(depth)}
                  {n.name}
                </option>
              ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="dcc">Cost center</label>
          <input id="dcc" value={costCenter} onChange={(e) => setCostCenter(e.target.value)} />
        </div>
        <div className="field full">
          <label htmlFor="dhead">Department head</label>
          <select id="dhead" value={headId} onChange={(e) => setHeadId(e.target.value)}>
            <option value="">None</option>
            {people.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {fullName(p)} ({p.employeeNo})
              </option>
            ))}
          </select>
        </div>
        {node && (
          <label className="check full">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active
          </label>
        )}
      </form>
      {save.isError && (
        <div style={{ marginTop: 12 }}>
          <Alert>{errorMessage(save.error)}</Alert>
        </div>
      )}
    </Modal>
  );
}
