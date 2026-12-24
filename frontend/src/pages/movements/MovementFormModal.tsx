import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { EmployeeRow, MovementContextResponse, MovementLogRow } from '../../api/types';
import { Alert, Badge, Field, Modal } from '../../components/ui';
import { fullName } from '../../lib/format';

interface DraftEntry {
  key: string;
  entryDate: string;
  fromLocation: string;
  toLocation: string;
  purpose: string;
  transportModes: string[];
  officeVehicleUsed: boolean;
  isFixedConveyance: boolean;
  showDeviation: boolean;
  deviationNote: string;
  amount: string;
  attachmentUrl: string;
  uploading?: boolean;
  uploadError?: string | null;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function newDraftEntry(date: string): DraftEntry {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    entryDate: date,
    fromLocation: 'H/O',
    toLocation: '',
    purpose: '',
    transportModes: [],
    officeVehicleUsed: false,
    isFixedConveyance: false,
    showDeviation: false,
    deviationNote: '',
    amount: '0',
    attachmentUrl: '',
  };
}

export default function MovementFormModal({
  initial,
  isOrgUser,
  employees,
  ownEmployeeId,
  onClose,
}: {
  initial?: MovementLogRow;
  isOrgUser: boolean;
  employees: EmployeeRow[];
  ownEmployeeId: string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [employeeId, setEmployeeId] = useState(initial?.employeeId ?? ownEmployeeId ?? '');
  const [logDate, setLogDate] = useState(initial?.logDate ?? todayIso());
  const [projectName, setProjectName] = useState(initial?.projectName ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [entries, setEntries] = useState<DraftEntry[]>(() =>
    initial?.entries.length
      ? initial.entries.map((e, i) => ({
          key: e.id || String(i),
          entryDate: e.entryDate,
          fromLocation: e.fromLocation,
          toLocation: e.toLocation,
          purpose: e.purpose,
          transportModes: e.transportModes,
          officeVehicleUsed: e.officeVehicleUsed,
          isFixedConveyance: !!e.isFixedConveyance,
          showDeviation: !!e.deviationNote,
          deviationNote: e.deviationNote ?? '',
          amount: String(e.amount),
          attachmentUrl: e.attachmentUrl ?? '',
        }))
      : [newDraftEntry(todayIso())],
  );

  const ctxQ = useQuery({
    queryKey: ['movements', 'context', employeeId],
    enabled: !!(employeeId || ownEmployeeId),
    queryFn: async () =>
      (await api.get<MovementContextResponse>('/movements/context', {
        params: { employeeId: employeeId || undefined },
      })).data,
  });

  useEffect(() => {
    if (!initial && ctxQ.data?.employee?.projectName && !projectName) {
      setProjectName(ctxQ.data.employee.projectName);
    }
  }, [ctxQ.data, initial, projectName]);

  const allowedModes = ctxQ.data?.policy.allowedModes ?? ['Bus', 'Rickshaw', 'Autorickshaw'];
  const deviationModes = (ctxQ.data?.extraDeviationModes ?? ['Bike', 'Ride-share']).filter(
    (m) => !allowedModes.some((a) => a.toLowerCase() === m.toLowerCase()),
  );

  const totalAmount = entries.reduce(
    (sum, r) => sum + (r.officeVehicleUsed || r.isFixedConveyance ? 0 : Math.max(0, Number(r.amount) || 0)),
    0,
  );
  const hasFixed = entries.some((r) => r.isFixedConveyance);
  const allFixed = entries.length > 0 && entries.every((r) => r.isFixedConveyance);

  const saveMut = useMutation({
    mutationFn: async () => {
      const payload = {
        employeeId: isOrgUser && employeeId ? employeeId : undefined,
        logDate,
        projectName: (projectName || ctxQ.data?.employee?.projectName || 'Head Office').trim(),
        notes: notes.trim() || undefined,
        entries: entries.map((r) => ({
          entryDate: r.entryDate,
          fromLocation: r.fromLocation.trim(),
          toLocation: r.toLocation.trim(),
          purpose: r.purpose.trim(),
          transportModes: r.officeVehicleUsed ? [] : r.transportModes,
          officeVehicleUsed: r.officeVehicleUsed,
          isFixedConveyance: !r.officeVehicleUsed && r.isFixedConveyance,
          deviationNote: r.deviationNote.trim() || undefined,
          amount: r.officeVehicleUsed || r.isFixedConveyance ? 0 : Math.max(0, Number(r.amount) || 0),
          attachmentUrl: r.attachmentUrl || undefined,
        })),
      };
      if (initial) {
        await api.patch(`/movements/${initial.id}`, payload);
      } else {
        await api.post('/movements', payload);
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['movements'] });
      onClose();
    },
  });

  function updateRow(idx: number, patch: Partial<DraftEntry>) {
    setEntries((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  }

  function toggleMode(idx: number, mode: string) {
    setEntries((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const exists = item.transportModes.includes(mode);
        return {
          ...item,
          transportModes: exists ? item.transportModes.filter((m) => m !== mode) : [...item.transportModes, mode],
        };
      }),
    );
  }

  async function uploadDoc(idx: number, file: File | null) {
    if (!file) return;
    updateRow(idx, { uploading: true, uploadError: null });
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { data } = await api.post<{ attachmentUrl: string }>('/movements/attachments', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      updateRow(idx, { attachmentUrl: data.attachmentUrl, uploading: false });
    } catch (err) {
      updateRow(idx, { uploading: false, uploadError: errorMessage(err) });
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    saveMut.mutate();
  }

  return (
    <Modal
      title={initial ? 'Edit Movement & Conveyance Log' : 'Log Employee Movement & Conveyance'}
      wide
      onClose={onClose}
      footer={
        <>
          <div style={{ marginRight: 'auto', fontWeight: 700 }} className="mono">
            Total Conveyance: {allFixed && totalAmount === 0 ? 'Fixed' : `BDT ${totalAmount.toFixed(2)}${hasFixed ? ' + Fixed' : ''}`}
          </div>
          <button type="button" className="btn" onClick={onClose} disabled={saveMut.isPending}>
            Cancel
          </button>
          <button
            type="submit"
            form="movement-log-form"
            className="btn primary"
            disabled={saveMut.isPending || entries.some((e) => e.uploading) || (!employeeId && !ownEmployeeId)}
          >
            {saveMut.isPending ? 'Saving…' : initial ? 'Update Log' : 'Save Movement Log'}
          </button>
        </>
      }
    >
      <form id="movement-log-form" className="grid" style={{ gap: 16 }} onSubmit={onSubmit}>
        {/* Auto-filled Employee Details & Policy Banner */}
        <div className="mov-autofill-box">
          <div className="form-grid">
            {isOrgUser && !initial && (
              <Field label="Employee" htmlFor="mov-emp" full>
                <select
                  id="mov-emp"
                  value={employeeId}
                  onChange={(e) => {
                    setEmployeeId(e.target.value);
                    setProjectName('');
                  }}
                  required
                >
                  <option value="">Select employee…</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {fullName(emp)} ({emp.employeeNo})
                    </option>
                  ))}
                </select>
              </Field>
            )}

            <Field label="Trip / Submission Date" htmlFor="mov-date">
              <input id="mov-date" type="date" value={logDate} onChange={(e) => setLogDate(e.target.value)} required />
            </Field>

            <Field label="Project Name" htmlFor="mov-proj" hint="Auto-filled from department; edit if visiting another project">
              <input
                id="mov-proj"
                list="mov-proj-list"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Head Office"
                required
              />
              <datalist id="mov-proj-list">
                {(ctxQ.data?.projects ?? ['Head Office']).map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </Field>
          </div>

          {ctxQ.data?.employee && (
            <div className="mov-emp-strip">
              <span>
                <strong>Name:</strong> {ctxQ.data.employee.name} ({ctxQ.data.employee.employeeNo})
              </span>
              <span>
                <strong>Designation:</strong> {ctxQ.data.employee.designation}
              </span>
              <span>
                <strong>Department:</strong> {ctxQ.data.employee.department}
              </span>
              <span>
                <strong>Policy ({ctxQ.data.policy.tierName}):</strong>{' '}
                <Badge tone="teal">{allowedModes.join(', ')}</Badge>
              </span>
            </div>
          )}
        </div>

        {/* Multi-row Movement Entries */}
        <div className="grid" style={{ gap: 12 }}>
          <div className="emp-section-head" style={{ marginBottom: 0 }}>
            <strong>Movement Rows ({entries.length})</strong>
            <button
              type="button"
              className="btn sm"
              onClick={() => setEntries((prev) => [...prev, newDraftEntry(logDate)])}
            >
              + Add Movement Row
            </button>
          </div>

          {entries.map((row, idx) => (
            <div key={row.key} className="mov-entry-card">
              <div className="emp-section-head" style={{ marginBottom: 8 }}>
                <strong className="small">Movement #{idx + 1}</strong>
                <div className="actions">
                  <label className="check-inline">
                    <input
                      type="checkbox"
                      checked={row.isFixedConveyance}
                      onChange={(e) =>
                        updateRow(idx, {
                          isFixedConveyance: e.target.checked,
                          officeVehicleUsed: e.target.checked ? false : row.officeVehicleUsed,
                          amount: e.target.checked ? '0' : row.amount,
                        })
                      }
                    />
                    <span>Fixed conveyance</span>
                  </label>
                  <label className="check-inline">
                    <input
                      type="checkbox"
                      checked={row.officeVehicleUsed}
                      onChange={(e) =>
                        updateRow(idx, {
                          officeVehicleUsed: e.target.checked,
                          isFixedConveyance: e.target.checked ? false : row.isFixedConveyance,
                          amount: e.target.checked ? '0' : row.amount,
                        })
                      }
                    />
                    <span>Office Vehicle Used (Amount = 0)</span>
                  </label>
                  {entries.length > 1 && (
                    <button
                      type="button"
                      className="btn sm danger"
                      onClick={() => setEntries((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div className="form-grid">
                <Field label="Date" htmlFor={`me-dt-${idx}`}>
                  <input
                    id={`me-dt-${idx}`}
                    type="date"
                    value={row.entryDate}
                    onChange={(e) => updateRow(idx, { entryDate: e.target.value })}
                    required
                  />
                </Field>
                <Field label="Amount (BDT)" htmlFor={`me-amt-${idx}`}>
                  {row.isFixedConveyance ? (
                    <input
                      id={`me-amt-${idx}`}
                      type="text"
                      value="Fixed"
                      readOnly
                      disabled
                      aria-label="Fixed conveyance"
                      style={{ fontWeight: 600 }}
                    />
                  ) : (
                    <input
                      id={`me-amt-${idx}`}
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={row.officeVehicleUsed}
                      value={row.officeVehicleUsed ? '0' : row.amount}
                      onChange={(e) => updateRow(idx, { amount: e.target.value })}
                      required
                    />
                  )}
                </Field>
                <Field label="From" htmlFor={`me-from-${idx}`}>
                  <input
                    id={`me-from-${idx}`}
                    value={row.fromLocation}
                    onChange={(e) => updateRow(idx, { fromLocation: e.target.value })}
                    placeholder="e.g. H/O"
                    required
                  />
                </Field>
                <Field label="To" htmlFor={`me-to-${idx}`}>
                  <input
                    id={`me-to-${idx}`}
                    value={row.toLocation}
                    onChange={(e) => updateRow(idx, { toLocation: e.target.value })}
                    placeholder="Enter destination location"
                    required
                  />
                </Field>
                <Field label="Purpose (Reason for official visit)" htmlFor={`me-purp-${idx}`} full>
                  <input
                    id={`me-purp-${idx}`}
                    value={row.purpose}
                    onChange={(e) => updateRow(idx, { purpose: e.target.value })}
                    placeholder="Client meeting, site inspection, bank deposit…"
                    required
                  />
                </Field>

                {!row.officeVehicleUsed && (
                  <Field
                    label={`Transport Mode (${row.transportModes.join(' + ') || 'Select one or combine multiple'})`}
                    htmlFor={`me-modes-${idx}`}
                    full
                  >
                    <div className="la-subnav" id={`me-modes-${idx}`}>
                      {allowedModes.map((mode) => {
                        const selected = row.transportModes.includes(mode);
                        return (
                          <button
                            key={mode}
                            type="button"
                            className={`btn sm ${selected ? 'primary' : ''}`}
                            aria-pressed={selected}
                            onClick={() => toggleMode(idx, mode)}
                          >
                            {selected ? `✓ ${mode}` : mode}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        className={`btn sm ${row.showDeviation ? 'primary' : ''}`}
                        onClick={() => updateRow(idx, { showDeviation: !row.showDeviation })}
                      >
                        {row.showDeviation ? 'Hide Deviation / Emergency' : '+ Deviation / Emergency'}
                      </button>
                    </div>
                  </Field>
                )}

                {!row.officeVehicleUsed && row.showDeviation && (
                  <>
                    <Field label="Deviation Transport Mode (With Management Permission)" htmlFor={`me-devm-${idx}`}>
                      <div className="la-subnav" id={`me-devm-${idx}`}>
                        {deviationModes.map((mode) => {
                          const selected = row.transportModes.includes(mode);
                          return (
                            <button
                              key={mode}
                              type="button"
                              className={`btn sm ${selected ? 'primary' : ''}`}
                              onClick={() => toggleMode(idx, mode)}
                            >
                              {selected ? `✓ ${mode}` : mode}
                            </button>
                          );
                        })}
                      </div>
                    </Field>
                    <Field label="Deviation / Emergency Note (Optional)" htmlFor={`me-devn-${idx}`}>
                      <input
                        id={`me-devn-${idx}`}
                        value={row.deviationNote}
                        onChange={(e) => updateRow(idx, { deviationNote: e.target.value })}
                        placeholder="e.g. Ride-share used due to emergency with manager permission"
                      />
                    </Field>
                  </>
                )}

                <Field label="Supporting Document (Optional receipt / paper)" htmlFor={`me-doc-${idx}`} full>
                  <input
                    id={`me-doc-${idx}`}
                    type="file"
                    accept=".pdf,image/png,image/jpeg,image/webp"
                    onChange={(e) => void uploadDoc(idx, e.target.files?.[0] ?? null)}
                  />
                  {row.uploading && <span className="hint">Uploading…</span>}
                  {row.uploadError && <span className="err">{row.uploadError}</span>}
                  {row.attachmentUrl && (
                    <span className="hint">
                      Attached:{' '}
                      <a href={row.attachmentUrl} target="_blank" rel="noreferrer">
                        View receipt
                      </a>
                    </span>
                  )}
                </Field>
              </div>
            </div>
          ))}
        </div>

        <Field label="General Trip Notes (Optional)" htmlFor="mov-notes">
          <textarea
            id="mov-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={500}
            placeholder="Optional remarks for accounts / payroll…"
          />
        </Field>

        {saveMut.isError && <Alert>{errorMessage(saveMut.error)}</Alert>}
      </form>
    </Modal>
  );
}
