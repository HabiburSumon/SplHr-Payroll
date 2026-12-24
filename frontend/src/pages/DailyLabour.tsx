import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChangeEvent, FormEvent, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Page } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { download, MonthPicker } from '../components/kpi';
import { Alert, Badge, ConfirmDialog, Empty, Field, Loading, Modal, PageHeader, Pagination } from '../components/ui';
import { formatDate } from '../lib/format';
import { useDebounced } from '../lib/hooks';

interface DepartmentOption {
  id: string;
  name: string;
}

interface DailyLabourItem {
  id: string;
  labourType: string;
  count: number;
  unit: string;
  amount: number;
  sortOrder: number;
}

interface DailyLabourReport {
  id: string;
  departmentId: string | null;
  projectName: string;
  locationAddress: string | null;
  reportDate: string;
  note: string | null;
  totalLabour: number;
  totalAmount: number;
  imageUrls: string[];
  submittedByUserId: string | null;
  submittedByName: string;
  employeeId: string | null;
  items: DailyLabourItem[];
  createdAt: string;
  updatedAt: string;
}

interface DailyLabourPage extends Page<DailyLabourReport> {
  summary: {
    totalReports: number;
    totalLabour: number;
    projectsCount: number;
  };
}

const COMMON_LABOUR_TYPES = [
  'Daily Market Helper',
  'Raj Mason',
  'Head Mason',
  'Rod Binder',
  'Carpenter',
  'Shutter Carpenter',
  'Electrician',
  'Plumber',
  'Tiles Mason',
  'Painter',
  'Welder',
  'Piling Labour',
  'Guard / Watchman',
  'Cleaner',
];

const pad2 = (n: number) => String(n).padStart(2, '0');
const todayIso = () => new Date().toISOString().slice(0, 10);

export default function DailyLabour() {
  const { user, can } = useAuth();
  const qc = useQueryClient();
  const canWrite = can('labour:write');
  const isOrgUser = user?.scope !== 'own';

  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [exportMonth, setExportMonth] = useState(todayIso().slice(0, 7));
  const [exportDepartmentId, setExportDepartmentId] = useState('');
  const [exporting, setExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [modal, setModal] = useState<{ open: boolean; initial?: DailyLabourReport } | null>(null);
  const [deleting, setDeleting] = useState<DailyLabourReport | null>(null);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const debouncedSearch = useDebounced(search, 300);

  const departmentsQ = useQuery({
    queryKey: ['daily-labour', 'departments'],
    queryFn: async () => (await api.get<DepartmentOption[]>('/daily-labour/departments')).data,
  });

  const listQ = useQuery({
    queryKey: ['daily-labour', 'list', { search: debouncedSearch, departmentId, fromDate, toDate, page }],
    queryFn: async () =>
      (
        await api.get<DailyLabourPage>('/daily-labour', {
          params: {
            page,
            limit: 12,
            search: debouncedSearch || undefined,
            departmentId: departmentId || undefined,
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
          },
        })
      ).data,
  });

  const delMut = useMutation({
    mutationFn: async (id: string) => api.delete(`/daily-labour/${id}`),
    onSuccess: () => {
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: ['daily-labour'] });
    },
  });

  const summary = listQ.data?.summary ?? { totalReports: 0, totalLabour: 0, projectsCount: 0 };
  const hasFilters = !!(search || departmentId || fromDate || toDate);

  async function exportSummary(format: 'xlsx' | 'pdf') {
    setExportError(null);
    setExporting(format);
    try {
      const selectedDepartment = departmentsQ.data?.find((dept) => dept.id === exportDepartmentId);
      await download(
        '/daily-labour/export',
        { month: exportMonth, departmentId: exportDepartmentId || undefined, format },
        `daily-labour-summary-${exportMonth}${selectedDepartment ? `-${selectedDepartment.name.replace(/[^a-zA-Z0-9-]+/g, '-')}` : ''}.${format}`,
      );
    } catch (err) {
      setExportError(errorMessage(err, 'Could not generate the monthly daily labour summary.'));
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="grid" style={{ gap: 18 }}>
      <PageHeader
        title="Daily Labour Status"
        sub="Everyday site-wise labour requirements, work notes & attached site photos"
      >
        {canWrite && (
          <button type="button" className="btn primary" onClick={() => setModal({ open: true })}>
            + Add Labour Status
          </button>
        )}
      </PageHeader>

      {/* Summary KPIs */}
      <div className="grid cols-3" style={{ gap: 14 }}>
        <div className="card card-pad">
          <div className="muted small">Total Reports</div>
          <div className="mono" style={{ fontSize: '1.6rem', fontWeight: 700, marginTop: 4 }}>
            {listQ.isLoading ? '…' : summary.totalReports}
          </div>
        </div>
        <div className="card card-pad">
          <div className="muted small">Total Labour Needed</div>
          <div className="mono" style={{ fontSize: '1.6rem', fontWeight: 700, marginTop: 4, color: 'var(--accent)' }}>
            {listQ.isLoading ? '…' : `${pad2(summary.totalLabour)} Person.`}
          </div>
        </div>
        <div className="card card-pad">
          <div className="muted small">Departments Reported</div>
          <div className="mono" style={{ fontSize: '1.6rem', fontWeight: 700, marginTop: 4 }}>
            {listQ.isLoading ? '…' : summary.projectsCount}
          </div>
        </div>
      </div>

      {/* Filters */}
      <section className="card card-pad">
        <div className="toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
          <input
            type="search"
            aria-label="Search daily labour status"
            placeholder="Search project, plot/block, labour type, note…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            style={{ minWidth: 240, flex: 1 }}
          />
          <select
            aria-label="Filter by department"
            value={departmentId}
            onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }}
          >
            <option value="">All departments</option>
            {(departmentsQ.data ?? []).map((dept) => (
              <option key={dept.id} value={dept.id}>{dept.name}</option>
            ))}
          </select>
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
          />
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => { setToDate(e.target.value); setPage(1); }}
          />
          {hasFilters && (
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                setSearch('');
                setDepartmentId('');
                setFromDate('');
                setToDate('');
                setPage(1);
              }}
            >
              Clear
            </button>
          )}
        </div>
      </section>

      <section className="card card-pad">
        <div className="toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
          <strong>Month-end summary export</strong>
          <MonthPicker value={exportMonth} onChange={setExportMonth} />
          <select
            aria-label="Export department"
            value={exportDepartmentId}
            onChange={(e) => setExportDepartmentId(e.target.value)}
          >
            <option value="">All departments</option>
            {(departmentsQ.data ?? []).map((dept) => (
              <option key={dept.id} value={dept.id}>{dept.name}</option>
            ))}
          </select>
          <button type="button" className="btn" disabled={exporting !== null} onClick={() => void exportSummary('xlsx')}>
            {exporting === 'xlsx' ? 'Preparing…' : 'Export Excel'}
          </button>
          <button type="button" className="btn" disabled={exporting !== null} onClick={() => void exportSummary('pdf')}>
            {exporting === 'pdf' ? 'Preparing…' : 'Export PDF'}
          </button>
        </div>
        {exportError && <div style={{ marginTop: 10 }}><Alert>{exportError}</Alert></div>}
      </section>

      {/* Report List */}
      {listQ.isLoading ? (
        <Loading />
      ) : listQ.isError ? (
        <Alert>{errorMessage(listQ.error)}</Alert>
      ) : !listQ.data?.data.length ? (
        <div className="card card-pad">
          <Empty>No daily labour status reports found yet. Click “+ Add Labour Status” to record today’s requirement.</Empty>
        </div>
      ) : (
        <>
          <div className="grid" style={{ gap: 14 }}>
            {listQ.data.data.map((r) => {
              const canEditRow = canWrite && (isOrgUser || r.submittedByUserId === user?.id);
              return (
                <article key={r.id} className="card card-pad" style={{ display: 'grid', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                    <div>
                      <div className="actions" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <h2 style={{ margin: 0, fontSize: '1.1rem' }}>{r.projectName}</h2>
                        <Badge tone="teal">{formatDate(r.reportDate)}</Badge>
                        <Badge tone="green">{pad2(r.totalLabour)} Person. Total</Badge>
                        <Badge tone="amber">BDT {Number(r.totalAmount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Badge>
                      </div>
                      {r.locationAddress && (
                        <div className="muted small" style={{ marginTop: 4 }}>
                          {r.locationAddress}
                        </div>
                      )}
                      <div className="muted small" style={{ marginTop: 2 }}>
                        Submitted by <strong>{r.submittedByName}</strong>
                      </div>
                    </div>
                    {canEditRow && (
                      <div className="actions">
                        <button type="button" className="btn sm" onClick={() => setModal({ open: true, initial: r })}>
                          Edit
                        </button>
                        <button type="button" className="btn sm danger" onClick={() => setDeleting(r)}>
                          Delete
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Labour Breakdown */}
                  <div className="table-wrap" style={{ border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Labour Category / Trade</th>
                          <th className="right" style={{ width: 140 }}>Quantity</th>
                          <th className="right" style={{ width: 160 }}>Amount (BDT)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.items.map((it) => (
                          <tr key={it.id}>
                            <td><strong>{it.labourType}</strong></td>
                            <td className="right mono">
                              <strong>{pad2(it.count)}</strong> {it.unit}
                            </td>
                            <td className="right mono">{Number(it.amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Work Purpose Note */}
                  {r.note && (
                    <div
                      style={{
                        background: 'var(--surface-2)',
                        borderLeft: '3px solid var(--accent)',
                        padding: '8px 12px',
                        borderRadius: 6,
                        fontSize: '0.9rem',
                      }}
                    >
                      <strong>Note:</strong> {r.note}
                    </div>
                  )}

                  {/* Attached Site Images */}
                  {r.imageUrls.length > 0 && (
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      {r.imageUrls.map((url, idx) => (
                        <button
                          key={url}
                          type="button"
                          onClick={() => setPreviewImg(url)}
                          aria-label={`View site photo ${idx + 1}`}
                          style={{
                            border: '1px solid var(--border)',
                            borderRadius: 8,
                            padding: 0,
                            overflow: 'hidden',
                            width: 108,
                            height: 82,
                            cursor: 'pointer',
                            background: 'var(--surface-2)',
                          }}
                        >
                          <img
                            src={url}
                            alt={`${r.projectName} site photo ${idx + 1}`}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          <Pagination
            page={listQ.data.meta.page}
            totalPages={listQ.data.meta.totalPages}
            total={listQ.data.meta.total}
            limit={listQ.data.meta.limit}
            onPage={setPage}
          />
        </>
      )}

      {modal?.open && (
        <DailyLabourModal
          initial={modal.initial}
          departments={departmentsQ.data ?? []}
          onClose={() => setModal(null)}
        />
      )}

      {deleting && (
        <ConfirmDialog
          danger
          title="Delete Daily Labour Status"
          confirmLabel="Delete"
          busy={delMut.isPending}
          error={delMut.isError ? errorMessage(delMut.error) : null}
          message={`Delete labour status report for ${deleting.projectName} on ${formatDate(deleting.reportDate)} (${pad2(deleting.totalLabour)} Person.)?`}
          onConfirm={() => delMut.mutate(deleting.id)}
          onClose={() => setDeleting(null)}
        />
      )}

      {previewImg && (
        <Modal
          title="Site Photo"
          wide
          onClose={() => setPreviewImg(null)}
          footer={
            <>
              <a href={previewImg} target="_blank" rel="noreferrer" className="btn">
                Open Original
              </a>
              <button type="button" className="btn primary" onClick={() => setPreviewImg(null)}>
                Close
              </button>
            </>
          }
        >
          <div style={{ textAlign: 'center' }}>
            <img
              src={previewImg}
              alt="Site attachment preview"
              style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 8 }}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}

interface DraftItem {
  key: string;
  labourType: string;
  count: string;
  unit: string;
  amount: string;
}

function newDraftItem(labourType = ''): DraftItem {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    labourType,
    count: '1',
    unit: 'Nos.',
    amount: '0',
  };
}

function DailyLabourModal({
  initial,
  departments,
  onClose,
}: {
  initial?: DailyLabourReport;
  departments: DepartmentOption[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [departmentId, setDepartmentId] = useState(() => {
    if (initial?.departmentId) return initial.departmentId;
    return departments.find((dept) => dept.name === initial?.projectName)?.id ?? '';
  });
  const [locationAddress, setLocationAddress] = useState(initial?.locationAddress ?? '');
  const [reportDate, setReportDate] = useState(initial?.reportDate ?? todayIso());
  const [note, setNote] = useState(initial?.note ?? '');
  const [items, setItems] = useState<DraftItem[]>(() =>
    initial?.items?.length
      ? initial.items.map((it, idx) => ({
          key: it.id || String(idx),
          labourType: it.labourType,
          count: String(it.count),
          unit: it.unit || 'Nos.',
          amount: String(it.amount ?? 0),
        }))
      : [newDraftItem('Daily Market Helper'), newDraftItem('Raj Mason')],
  );
  const [imageUrls, setImageUrls] = useState<string[]>(initial?.imageUrls ?? []);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const totalCount = items.reduce((s, it) => s + Math.max(0, Math.floor(Number(it.count) || 0)), 0);
  const totalAmount = items.reduce((s, it) => s + Math.max(0, Number(it.amount) || 0), 0);
  const selectedDepartment = departments.find((dept) => dept.id === departmentId);

  async function onFilesSelected(ev: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(ev.target.files ?? []);
    ev.target.value = '';
    if (!files.length) return;
    if (imageUrls.length + files.length > 10) {
      setUploadErr('You can attach up to 10 images per report.');
      return;
    }
    setUploadErr(null);
    setUploading(true);
    try {
      const added: string[] = [];
      for (const file of files) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          throw new Error(`"${file.name}" must be JPG, PNG, or WebP.`);
        }
        if (file.size > 5 * 1024 * 1024) {
          throw new Error(`"${file.name}" must be 5 MB or smaller.`);
        }
        const fd = new FormData();
        fd.append('file', file);
        const { data } = await api.post<{ imageUrl: string }>('/daily-labour/attachments', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        added.push(data.imageUrl);
      }
      setImageUrls((prev) => [...prev, ...added]);
    } catch (err) {
      setUploadErr(errorMessage(err, 'Could not upload image.'));
    } finally {
      setUploading(false);
    }
  }

  const saveMut = useMutation({
    mutationFn: async () => {
      const cleanedItems = items
        .map((it) => ({
          labourType: it.labourType.trim(),
          count: Math.max(1, Math.floor(Number(it.count) || 0)),
          unit: (it.unit || 'Nos.').trim(),
          amount: Math.round(Math.max(0, Number(it.amount) || 0) * 100) / 100,
        }))
        .filter((it) => it.labourType.length > 0);
      if (!cleanedItems.length) {
        throw new Error('Add at least one labour requirement row.');
      }
      const payload = {
        departmentId,
        projectName: selectedDepartment?.name ?? '',
        locationAddress: locationAddress.trim() || undefined,
        reportDate,
        note: note.trim() || undefined,
        items: cleanedItems,
        imageUrls,
      };
      if (initial) {
        await api.patch(`/daily-labour/${initial.id}`, payload);
      } else {
        await api.post('/daily-labour', payload);
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['daily-labour'] });
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    saveMut.mutate();
  }

  return (
    <Modal
      title={initial ? 'Edit Daily Labour Status' : 'Add Daily Labour Status'}
      wide
      onClose={onClose}
      footer={
        <>
          <div style={{ marginRight: 'auto', fontWeight: 700 }} className="mono">
            Total: {pad2(totalCount)} Person. · BDT {totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <button type="button" className="btn" onClick={onClose} disabled={saveMut.isPending}>
            Cancel
          </button>
          <button
            type="submit"
            form="daily-labour-form"
            className="btn primary"
            disabled={saveMut.isPending || uploading || !departmentId || !reportDate}
          >
            {saveMut.isPending ? 'Saving…' : initial ? 'Update Report' : 'Save Labour Status'}
          </button>
        </>
      }
    >
      <form id="daily-labour-form" className="grid" style={{ gap: 16 }} onSubmit={onSubmit}>
        <div className="form-grid">
          <Field label="Department *" htmlFor="dl-dept">
            <select id="dl-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} required>
              <option value="">Select department</option>
              {departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}
            </select>
          </Field>
          <Field label="Date *" htmlFor="dl-date">
            <input
              id="dl-date"
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              required
            />
          </Field>
          <Field label="Project Location / Plot & Block" htmlFor="dl-loc" full>
            <input
              id="dl-loc"
              value={locationAddress}
              onChange={(e) => setLocationAddress(e.target.value)}
              placeholder="Enter Project Location / Plot & Block"
            />
          </Field>
        </div>

        {/* Dynamic Labour Rows */}
        <div className="grid" style={{ gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong className="small">Labour Requirements ({items.length})</strong>
            <button
              type="button"
              className="btn sm"
              onClick={() => setItems((prev) => [...prev, newDraftItem('')])}
            >
              + Add Labour Row
            </button>
          </div>

          <datalist id="dl-labour-types">
            {COMMON_LABOUR_TYPES.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>

          {items.map((row, idx) => (
            <div
              key={row.key}
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(180px, 1fr) 90px 80px 140px auto',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <input
                list="dl-labour-types"
                aria-label={`Labour type ${idx + 1}`}
                placeholder="e.g. Daily Market Helper, Raj Mason"
                value={row.labourType}
                onChange={(e) =>
                  setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, labourType: e.target.value } : r)))
                }
                required
              />
              <input
                type="number"
                min="1"
                step="1"
                aria-label={`Count ${idx + 1}`}
                value={row.count}
                onChange={(e) =>
                  setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, count: e.target.value } : r)))
                }
                required
              />
              <input
                aria-label={`Unit ${idx + 1}`}
                value={row.unit}
                onChange={(e) =>
                  setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r)))
                }
              />
              <input
                type="number"
                min="0"
                step="0.01"
                aria-label={`Amount in BDT for ${row.labourType || `row ${idx + 1}`}`}
                value={row.amount}
                onChange={(e) =>
                  setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)))
                }
                required
              />
              <button
                type="button"
                className="btn sm danger"
                disabled={items.length === 1}
                onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
              >
                ×
              </button>
            </div>
          ))}
        </div>

        <Field label="Note / Work Purpose" htmlFor="dl-note" full>
          <textarea
            id="dl-note"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Enter any additional notes or details about the work being performed."
          />
        </Field>

        <Field
          label="Attach Site Image(s)"
          htmlFor="dl-imgs"
          hint="JPG, PNG, or WebP up to 5 MB each (max 10 photos)."
          error={uploadErr ?? undefined}
          full
        >
          <input
            id="dl-imgs"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(e) => void onFilesSelected(e)}
            disabled={uploading || imageUrls.length >= 10}
          />
          {uploading && <span className="hint">Uploading photo(s)…</span>}
          {imageUrls.length > 0 && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
              {imageUrls.map((url, idx) => (
                <div key={url} style={{ position: 'relative', width: 92, height: 70 }}>
                  <img
                    src={url}
                    alt={`Uploaded site photo ${idx + 1}`}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border)' }}
                  />
                  <button
                    type="button"
                    aria-label={`Remove photo ${idx + 1}`}
                    onClick={() => setImageUrls((prev) => prev.filter((u) => u !== url))}
                    style={{
                      position: 'absolute',
                      top: -6,
                      right: -6,
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      border: 'none',
                      background: '#dc2626',
                      color: '#fff',
                      fontSize: 12,
                      lineHeight: '20px',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </Field>

        {saveMut.isError && <Alert>{errorMessage(saveMut.error)}</Alert>}
      </form>
    </Modal>
  );
}
