import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChangeEvent, useEffect, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { DocxCommitReport, DocxPreviewReport, EmploymentType } from '../../api/types';
import { Alert, Badge, Field } from '../../components/ui';
import { useDepartments } from '../../lib/hooks';

export function DocxImportPanel({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const departments = useDepartments();

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<DocxPreviewReport | null>(null);
  const [commitReport, setCommitReport] = useState<DocxCommitReport | null>(null);
  const [upsertPolicy, setUpsertPolicy] = useState<'skip' | 'update' | 'create'>('update');
  const [applyTypoSuggestions, setApplyTypoSuggestions] = useState(false);
  const [defaultEmploymentType, setDefaultEmploymentType] = useState<EmploymentType>('permanent');
  const [defaultJoiningDate, setDefaultJoiningDate] = useState(new Date().toISOString().slice(0, 10));
  const [projectMappings, setProjectMappings] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!preview) return;
    const init: Record<string, string> = {};
    for (const p of preview.projects) {
      init[p.sourceName] = p.matchedDepartmentId ?? '__create__';
    }
    setProjectMappings(init);
  }, [preview]);

  const previewMut = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      form.append('file', file!);
      return (await api.post<DocxPreviewReport>('/employees/import/docx/preview', form)).data;
    },
    onSuccess: (r) => {
      setPreview(r);
      setCommitReport(null);
    },
  });

  const commitMut = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      form.append('file', file!);
      form.append('upsertPolicy', upsertPolicy);
      form.append('projectMappings', JSON.stringify(projectMappings));
      form.append('applyTypoSuggestions', String(applyTypoSuggestions));
      form.append('defaultEmploymentType', defaultEmploymentType);
      form.append('defaultJoiningDate', defaultJoiningDate);
      return (await api.post<DocxCommitReport>('/employees/import/docx/commit', form)).data;
    },
    onSuccess: (r) => {
      setCommitReport(r);
      void qc.invalidateQueries({ queryKey: ['employees'] });
      void qc.invalidateQueries({ queryKey: ['departments'] });
      void qc.invalidateQueries({ queryKey: ['designations'] });
    },
  });

  async function downloadSampleDocx() {
    const res = await api.get('/employees/import/docx-template', { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Employee-List-Sample.docx';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="grid" style={{ gap: 14 }}>
      <p style={{ margin: 0 }}>
        Upload the Smart Properties Ltd. Word contact sheet (<code>.docx</code>) — banner rows are skipped,
        blank/merged <strong>Project Name</strong> cells carry down automatically, and continuation phone rows are merged into{' '}
        <code>secondaryPhone</code>.{' '}
        <button type="button" className="btn sm" onClick={downloadSampleDocx}>
          Download Sample .docx Template
        </button>
      </p>

      <div className="actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <input
          type="file"
          accept=".docx"
          aria-label="Word .docx file to import"
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            setFile(e.target.files?.[0] ?? null);
            setPreview(null);
            setCommitReport(null);
            previewMut.reset();
            commitMut.reset();
          }}
        />
        <button
          type="button"
          className="btn primary"
          disabled={!file || previewMut.isPending}
          onClick={() => previewMut.mutate()}
        >
          {previewMut.isPending ? 'Parsing .docx…' : 'Preview & Validate'}
        </button>
      </div>

      {previewMut.isError && <Alert>{errorMessage(previewMut.error)}</Alert>}
      {commitMut.isError && <Alert>{errorMessage(commitMut.error)}</Alert>}

      {commitReport && (
        <div className="grid" style={{ gap: 10 }}>
          <Alert kind="success">
            Import complete: <strong>{commitReport.imported}</strong> created,{' '}
            <strong>{commitReport.updated}</strong> updated,{' '}
            <strong>{commitReport.mergedContacts}</strong> secondary contact(s) merged,{' '}
            <strong>{commitReport.skipped}</strong> skipped
            {commitReport.createdDepartments.length > 0 &&
              ` · New departments created: ${commitReport.createdDepartments.join(', ')}`}
          </Alert>
          {commitReport.errors.length > 0 && (
            <div className="table-wrap" style={{ maxHeight: 200, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table>
                <thead>
                  <tr><th>Row</th><th>ID No.</th><th>Error</th></tr>
                </thead>
                <tbody>
                  {commitReport.errors.map((err, i) => (
                    <tr key={i}>
                      <td className="mono">{err.row}</td>
                      <td className="mono">{err.employeeNo}</td>
                      <td>{err.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn primary" onClick={onClose}>Done</button>
          </div>
        </div>
      )}

      {preview && !commitReport && (
        <>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Badge tone="teal">Parsed: {preview.summary.employeesCount} employee(s) ({preview.summary.totalRows} table rows)</Badge>
            <Badge tone="green">New: {preview.summary.newCount}</Badge>
            <Badge tone="teal">Update Existing: {preview.summary.updateCount}</Badge>
            <Badge tone="amber">Secondary Phone Merged: {preview.summary.secondaryMergedCount}</Badge>
            {(preview.summary.warningCount > 0 || preview.summary.invalidCount > 0) && (
              <Badge tone="red">
                Warnings: {preview.summary.warningCount} · Invalid: {preview.summary.invalidCount}
              </Badge>
            )}
          </div>

          <div className="form-grid">
            <Field htmlFor="docx-policy" label="Upsert policy (duplicate ID No.)">
              <select id="docx-policy" value={upsertPolicy} onChange={(e) => setUpsertPolicy(e.target.value as 'skip' | 'update' | 'create')}>
                <option value="update">Update existing by ID No.</option>
                <option value="skip">Skip duplicates</option>
                <option value="create">Create new (auto-generate ID)</option>
              </select>
            </Field>
            <Field htmlFor="docx-emp-type" label="Default employment type (new rows)">
              <select id="docx-emp-type" value={defaultEmploymentType} onChange={(e) => setDefaultEmploymentType(e.target.value as EmploymentType)}>
                <option value="permanent">Permanent</option>
                <option value="probation">Probation</option>
                <option value="contractual">Contractual</option>
                <option value="part_time">Part-time</option>
                <option value="intern">Intern</option>
              </select>
            </Field>
            <Field htmlFor="docx-join" label="Default joining date (new rows)">
              <input id="docx-join" type="date" value={defaultJoiningDate} onChange={(e) => setDefaultJoiningDate(e.target.value)} />
            </Field>
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
                <input
                  type="checkbox"
                  checked={applyTypoSuggestions}
                  onChange={(e) => setApplyTypoSuggestions(e.target.checked)}
                  style={{ width: 'auto' }}
                />
                Apply typo suggestions (e.g. Mymensing → Mymensingh)
              </label>
            </div>
          </div>

          {preview.projects.length > 0 && (
            <div>
              <h3 style={{ marginBottom: 8 }}>Project Name → Department Mapping</h3>
              <div className="table-wrap" style={{ maxHeight: 200, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                <table>
                  <thead>
                    <tr><th>Source Project Name</th><th className="right">Rows</th><th>Map to Department</th></tr>
                  </thead>
                  <tbody>
                    {preview.projects.map((p) => (
                      <tr key={p.sourceName}>
                        <td>
                          <strong>{p.sourceName}</strong>
                          {p.suggestedText && (
                            <div className="muted small">Suggestion: {p.suggestedText}</div>
                          )}
                        </td>
                        <td className="right mono">{p.rowCount}</td>
                        <td>
                          <select
                            aria-label={`Map ${p.sourceName}`}
                            value={projectMappings[p.sourceName] ?? ''}
                            onChange={(e) => setProjectMappings((prev) => ({ ...prev, [p.sourceName]: e.target.value }))}
                          >
                            <option value="__create__">Auto-create new department</option>
                            <option value="">Leave unassigned</option>
                            {(departments.data ?? []).map((d) => (
                              <option key={d.id} value={d.id}>{d.name}</option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div>
            <h3 style={{ marginBottom: 8 }}>Preview &amp; Validation Table</h3>
            <div className="table-wrap" style={{ maxHeight: 290, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table>
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Status</th>
                    <th>Project Name</th>
                    <th>ID No.</th>
                    <th>Employee</th>
                    <th>Designation</th>
                    <th>Contact / Secondary</th>
                    <th>Notes / Warnings</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="mono">{r.rowNumber}</td>
                      <td>
                        <div className="grid" style={{ gap: 4 }}>
                          {r.errors.length > 0 ? (
                            <Badge tone="red">Warning/Invalid</Badge>
                          ) : r.action === 'update' ? (
                            <Badge tone="teal">Update Existing</Badge>
                          ) : (
                            <Badge tone="green">New</Badge>
                          )}
                          {r.secondaryPhone && (
                            <Badge tone="amber">Secondary Phone Merged</Badge>
                          )}
                        </div>
                      </td>
                      <td>
                        {r.projectName}
                        {r.projectSuggestion && applyTypoSuggestions && (
                          <div className="muted small">→ {r.projectSuggestion}</div>
                        )}
                      </td>
                      <td className="mono">{r.employeeNo || <span className="muted">Auto</span>}</td>
                      <td>
                        <strong>{r.name || '—'}</strong>
                        {r.existingEmployeeName && (
                          <div className="muted small">Matches: {r.existingEmployeeName}</div>
                        )}
                      </td>
                      <td>
                        {r.designation || '—'}
                        {r.designationSuggestion && applyTypoSuggestions && (
                          <div className="muted small">→ {r.designationSuggestion}</div>
                        )}
                      </td>
                      <td className="mono small">
                        <div>{r.phone ?? r.phoneRaw ?? '—'}{r.phoneRaw && r.phone !== r.phoneRaw ? ` (raw: ${r.phoneRaw})` : ''}</div>
                        {r.secondaryPhone && (
                          <div className="muted">2nd: {r.secondaryPhone}</div>
                        )}
                      </td>
                      <td className="small">
                        {r.errors.map((e, i) => <div key={`e${i}`} style={{ color: 'var(--danger)' }}>{e}</div>)}
                        {r.warnings.map((w, i) => <div key={`w${i}`} style={{ color: 'var(--warn)' }}>{w}</div>)}
                        {r.remarks && <div className="muted">{r.remarks}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="btn primary"
              disabled={commitMut.isPending || preview.rows.length === 0}
              onClick={() => commitMut.mutate()}
            >
              {commitMut.isPending ? 'Importing…' : `Commit Import (${preview.summary.employeesCount} rows)`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
