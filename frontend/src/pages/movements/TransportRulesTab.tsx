import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { Designation, TransportModeRule } from '../../api/types';
import { Alert, Badge, ConfirmDialog, Empty, Field, Loading, Modal } from '../../components/ui';
import { useDesignations } from '../../lib/hooks';

export default function TransportRulesTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const [modal, setModal] = useState<{ open: boolean; rule?: TransportModeRule } | null>(null);
  const [deleting, setDeleting] = useState<TransportModeRule | null>(null);

  const rulesQ = useQuery({
    queryKey: ['movements', 'rules'],
    queryFn: async () => (await api.get<TransportModeRule[]>('/movements/rules')).data,
  });
  const desigsQ = useDesignations(undefined, canEdit);

  const delMut = useMutation({
    mutationFn: async (id: string) => api.delete(`/movements/rules/${id}`),
    onSuccess: () => {
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: ['movements'] });
    },
  });

  return (
    <section className="card card-pad">
      <div className="emp-section-head">
        <div>
          <h2>Designation-Based Transport Mode Rules</h2>
          <div className="muted small">
            Automatically sets allowed transport options per employee designation. Office Vehicle sets Amount = 0.
          </div>
        </div>
        {canEdit && (
          <button type="button" className="btn primary" onClick={() => setModal({ open: true })}>
            + Add Transport Rule
          </button>
        )}
      </div>

      {rulesQ.isLoading ? (
        <Loading />
      ) : rulesQ.isError ? (
        <Alert>{errorMessage(rulesQ.error)}</Alert>
      ) : !rulesQ.data?.length ? (
        <Empty>No transport policy rules configured yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="mov-rules-table">
            <thead>
              <tr>
                <th>Tier / Policy Name</th>
                <th>Designation Match</th>
                <th>Allowed Transport Modes</th>
                <th>Status</th>
                {canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {rulesQ.data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.tierName}</strong>
                  </td>
                  <td className="small">
                    {r.designation ? <Badge tone="teal">Exact: {r.designation.name}</Badge> : null}{' '}
                    {r.designationKeywords.join(', ') || '—'}
                  </td>
                  <td>
                    <div className="actions">
                      {r.allowedModes.map((m) => (
                        <Badge key={m} tone="green">
                          {m}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td>
                    <Badge tone={r.isActive ? 'green' : undefined}>{r.isActive ? 'Active' : 'Inactive'}</Badge>
                  </td>
                  {canEdit && (
                    <td className="right">
                      <div className="actions" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                        <button type="button" className="btn sm" onClick={() => setModal({ open: true, rule: r })}>
                          Edit
                        </button>
                        <button type="button" className="btn sm danger" onClick={() => setDeleting(r)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal?.open && (
        <RuleModal rule={modal.rule} designations={desigsQ.data ?? []} onClose={() => setModal(null)} />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete Transport Rule"
          message={`Delete "${deleting.tierName}"?`}
          confirmLabel="Delete"
          danger
          busy={delMut.isPending}
          error={delMut.isError ? errorMessage(delMut.error) : null}
          onConfirm={() => delMut.mutate(deleting.id)}
          onClose={() => setDeleting(null)}
        />
      )}
    </section>
  );
}

function RuleModal({
  rule,
  designations,
  onClose,
}: {
  rule?: TransportModeRule;
  designations: Designation[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [tierName, setTierName] = useState(rule?.tierName ?? '');
  const [keywordsText, setKeywordsText] = useState(rule?.designationKeywords.join(', ') ?? '');
  const [designationId, setDesignationId] = useState(rule?.designationId ?? '');
  const [modesText, setModesText] = useState(rule?.allowedModes.join(', ') ?? 'Bus, Rickshaw, Autorickshaw');
  const [priority, setPriority] = useState(String(rule?.priority ?? 40));
  const [isActive, setIsActive] = useState(rule?.isActive ?? true);

  const mut = useMutation({
    mutationFn: async () => {
      const payload = {
        tierName: tierName.trim(),
        designationKeywords: keywordsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        designationId: designationId || undefined,
        allowedModes: modesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        priority: Number(priority) || 100,
        isActive,
      };
      if (rule) await api.patch(`/movements/rules/${rule.id}`, payload);
      else await api.post('/movements/rules', payload);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['movements'] });
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mut.mutate();
  }

  return (
    <Modal
      title={rule ? 'Edit Transport Mode Rule' : 'Add Transport Mode Rule'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={mut.isPending}>
            Cancel
          </button>
          <button type="submit" form="tmr-form" className="btn primary" disabled={mut.isPending}>
            {mut.isPending ? 'Saving…' : 'Save Rule'}
          </button>
        </>
      }
    >
      <form id="tmr-form" className="form-grid" onSubmit={onSubmit}>
        <Field label="Tier / Policy Name" htmlFor="tmr-tier" full>
          <input id="tmr-tier" value={tierName} onChange={(e) => setTierName(e.target.value)} required placeholder="e.g. DGM to Sr. Manager" />
        </Field>
        <Field label="Allowed Transport Modes (comma-separated)" htmlFor="tmr-modes" full>
          <input id="tmr-modes" value={modesText} onChange={(e) => setModesText(e.target.value)} required placeholder="CNG, Rickshaw, Autorickshaw" />
        </Field>
        <Field label="Designation Keywords (comma-separated)" htmlFor="tmr-kw" full>
          <input id="tmr-kw" value={keywordsText} onChange={(e) => setKeywordsText(e.target.value)} placeholder="dgm, sr. manager, agm" />
        </Field>
        <Field label="Specific Designation Override (Optional)" htmlFor="tmr-desig">
          <select id="tmr-desig" value={designationId} onChange={(e) => setDesignationId(e.target.value)}>
            <option value="">Match by keywords</option>
            {designations.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Priority (lower matches first)" htmlFor="tmr-prio">
          <input id="tmr-prio" type="number" min={1} max={1000} value={priority} onChange={(e) => setPriority(e.target.value)} />
        </Field>
        <div className="full">
          <label className="check-inline">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Rule Active</span>
          </label>
        </div>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}
