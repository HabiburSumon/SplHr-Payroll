import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type {
  AttendanceCorrectionRow,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceSummaryRow,
  EmployeeRow,
  HolidayRow,
  OvertimeRequestRow,
  OvertimeRuleRow,
  Page,
  ShiftAssignmentRow,
  ShiftRow,
  ShiftSwapRow,
} from '../../api/types';
import { ExportButton, MonthPicker } from '../../components/kpi';
import { Alert, Badge, ConfirmDialog, Empty, Field, Loading, Modal, Pagination } from '../../components/ui';
import { formatDate, fullName, label, thisMonth } from '../../lib/format';
import { useDepartments, useEmployeeOptions } from '../../lib/hooks';
import {
  AttendanceModal,
  BiometricImportModal,
  BulkAssignShiftModal,
  HolidayModal,
  OvertimeRuleModal,
  ShiftModal,
} from './OperationsModals';
import {
  APPROVAL_TONE,
  ATT_STATUS_TONE,
  ATT_STATUSES,
  currentYear,
  invalidateLeaveSuite,
  ReviewDecisionModal,
  todayIso,
} from './shared';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type AttendanceView = 'my' | 'logs' | 'approvals' | 'schedule';

export default function AttendanceTab({
  hasEmployee,
  isManagerOrHr,
  canWriteAtt,
  canApproveAtt,
}: {
  hasEmployee: boolean;
  isManagerOrHr: boolean;
  canWriteAtt: boolean;
  canApproveAtt: boolean;
}) {
  const qc = useQueryClient();
  const [view, setView] = useState<AttendanceView>(hasEmployee ? 'my' : 'logs');
  const [month, setMonth] = useState(thisMonth());
  const [date, setDate] = useState('');
  const [statusFilter, setStatusFilter] = useState<AttendanceStatus | ''>('');
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [showSummary, setShowSummary] = useState(false);
  const [page, setPage] = useState(1);
  const [holYear, setHolYear] = useState(currentYear());
  const [location, setLocation] = useState('');
  const [gpsCoords, setGpsCoords] = useState<{ latitude: number; longitude: number; accuracy?: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'ready' | 'error'>('idle');
  const [gpsError, setGpsError] = useState<string | null>(null);

  // Modals
  const [corrModal, setCorrModal] = useState(false);
  const [otModal, setOtModal] = useState(false);
  const [swapModal, setSwapModal] = useState(false);
  const [attModal, setAttModal] = useState<{ open: boolean; record?: AttendanceRecord } | null>(null);
  const [deleteAtt, setDeleteAtt] = useState<AttendanceRecord | null>(null);
  const [bioOpen, setBioOpen] = useState(false);
  const [shiftModal, setShiftModal] = useState<{ open: boolean; shift?: ShiftRow } | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [holModal, setHolModal] = useState<{ open: boolean; hol?: HolidayRow } | null>(null);
  const [deleteHol, setDeleteHol] = useState<HolidayRow | null>(null);
  const [otrModal, setOtrModal] = useState<{ open: boolean; rule?: OvertimeRuleRow } | null>(null);
  const [review, setReview] = useState<{ title: string; summary: string; endpoint: string } | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const recalcMut = useMutation({
    mutationFn: async () =>
      (await api.post<{ total: number; recalculated: number }>('/leave-attendance/attendance/recalculate')).data,
    onSuccess: (res) => {
      invalidateLeaveSuite(qc);
      setSyncMsg(`Recalculated ${res.recalculated} of ${res.total} attendance record(s) against current rules.`);
    },
  });

  const employeesQ = useEmployeeOptions(isManagerOrHr || swapModal || assignOpen);
  const deptsQ = useDepartments(assignOpen);

  // Personal attendance data
  const myAttQ = useQuery({
    queryKey: ['attendance', 'my', month],
    enabled: hasEmployee && view === 'my',
    queryFn: async () =>
      (await api.get<Page<AttendanceRecord>>('/leave-attendance/my/attendance', { params: { month, limit: 40 } })).data,
  });

  const correctionsQ = useQuery({
    queryKey: ['attendance', 'corrections'],
    enabled: (hasEmployee && view === 'my') || view === 'approvals',
    queryFn: async () => (await api.get<AttendanceCorrectionRow[]>('/leave-attendance/corrections')).data,
  });

  const otQ = useQuery({
    queryKey: ['attendance', 'overtime-requests', month],
    enabled: (hasEmployee && view === 'my') || view === 'approvals',
    queryFn: async () =>
      (await api.get<OvertimeRequestRow[]>('/leave-attendance/overtime-requests', {
        params: view === 'my' ? { month } : undefined,
      })).data,
  });

  const swapsQ = useQuery({
    queryKey: ['attendance', 'shift-swaps'],
    enabled: (hasEmployee && view === 'my') || view === 'approvals',
    queryFn: async () => (await api.get<ShiftSwapRow[]>('/leave-attendance/shift-swaps')).data,
  });

  // Org/team register
  const orgAttQ = useQuery({
    queryKey: ['attendance', 'list', month, date, statusFilter, employeeFilter, page],
    enabled: isManagerOrHr && view === 'logs' && !showSummary,
    queryFn: async () =>
      (await api.get<Page<AttendanceRecord>>('/leave-attendance/attendance', {
        params: {
          page,
          limit: 20,
          month: date ? undefined : month,
          date: date || undefined,
          status: statusFilter || undefined,
          employeeId: employeeFilter || undefined,
        },
      })).data,
  });

  const summaryQ = useQuery({
    queryKey: ['attendance', 'summary', month, page],
    enabled: isManagerOrHr && view === 'logs' && showSummary,
    queryFn: async () =>
      (await api.get<Page<AttendanceSummaryRow>>('/leave-attendance/attendance/summary', {
        params: { month, page, limit: 25 },
      })).data,
  });

  const shiftsQ = useQuery({
    queryKey: ['attendance', 'shifts'],
    enabled: view === 'schedule' || swapModal || assignOpen,
    queryFn: async () => (await api.get<ShiftRow[]>('/leave-attendance/shifts')).data,
  });

  const assignQ = useQuery({
    queryKey: ['attendance', 'shift-assignments'],
    enabled: isManagerOrHr && view === 'schedule',
    queryFn: async () => (await api.get<ShiftAssignmentRow[]>('/leave-attendance/shift-assignments')).data,
  });

  const holidaysQ = useQuery({
    queryKey: ['attendance', 'holidays', holYear],
    enabled: isManagerOrHr && view === 'schedule',
    queryFn: async () => (await api.get<HolidayRow[]>('/leave-attendance/holidays', { params: { year: holYear } })).data,
  });

  const otrQ = useQuery({
    queryKey: ['attendance', 'overtime-rules'],
    enabled: isManagerOrHr && view === 'schedule',
    queryFn: async () => (await api.get<OvertimeRuleRow[]>('/leave-attendance/overtime-rules')).data,
  });

  const checkIn = useMutation({
    mutationFn: async () => {
      if (!gpsCoords) {
        throw new Error('GPS location is required to check in. Please capture your GPS location first.');
      }
      return (
        await api.post<AttendanceRecord>('/leave-attendance/my/check-in', {
          latitude: gpsCoords.latitude,
          longitude: gpsCoords.longitude,
          accuracy: gpsCoords.accuracy,
          location: location.trim() || undefined,
        })
      ).data;
    },
    onSuccess: () => invalidateLeaveSuite(qc),
  });

  const checkOut = useMutation({
    mutationFn: async () => {
      if (!gpsCoords) {
        throw new Error('GPS location is required to check out. Please capture your GPS location first.');
      }
      return (
        await api.post<AttendanceRecord>('/leave-attendance/my/check-out', {
          latitude: gpsCoords.latitude,
          longitude: gpsCoords.longitude,
          accuracy: gpsCoords.accuracy,
          location: location.trim() || undefined,
        })
      ).data;
    },
    onSuccess: () => invalidateLeaveSuite(qc),
  });

  const delAttMut = useMutation({
    mutationFn: async (id: string) => api.delete(`/leave-attendance/attendance/${id}`),
    onSuccess: () => {
      setDeleteAtt(null);
      invalidateLeaveSuite(qc);
    },
  });

  const delHolMut = useMutation({
    mutationFn: async (id: string) => api.delete(`/leave-attendance/holidays/${id}`),
    onSuccess: () => {
      setDeleteHol(null);
      invalidateLeaveSuite(qc);
    },
  });

  function shortAddress(raw: string | null | undefined, maxLen = 36): string {
    if (!raw) return '';
    const withoutCoords = raw.replace(/\s*\(-?\d+\.\d+,\s*-?\d+\.\d+\)\s*$/, '').trim();
    if (!withoutCoords || /^GPS\b/i.test(withoutCoords)) return raw.trim().slice(0, maxLen);
    const noiseRe = /^(bangladesh|\d{4,6}|.*\b(division|district|metropolitan|zila|upazila)\b.*)$/i;
    const parts = withoutCoords
      .split(',')
      .map((p) => p.replace(/…$/, '').trim())
      .filter((p) => p.length > 0 && !noiseRe.test(p));
    const unique: string[] = [];
    for (const p of parts) {
      if (!unique.some((u) => u.toLowerCase() === p.toLowerCase())) unique.push(p);
      if (unique.length >= 3) break;
    }
    const short = unique.length ? unique.join(', ') : withoutCoords;
    return short.length > maxLen ? `${short.slice(0, maxLen - 1).trimEnd()}…` : short;
  }

  async function resolveClientAddress(lat: number, lng: number): Promise<string> {
    const coordStr = `(${lat.toFixed(5)}, ${lng.toFixed(5)})`;
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&zoom=18&addressdetails=1`,
        { headers: { 'Accept-Language': 'en' } },
      );
      if (res.ok) {
        const json = (await res.json()) as {
          display_name?: string;
          address?: {
            road?: string;
            neighbourhood?: string;
            quarter?: string;
            suburb?: string;
            city_district?: string;
            city?: string;
            town?: string;
            village?: string;
          };
        };
        const a = json?.address;
        const structured = a
          ? [a.road, a.neighbourhood ?? a.quarter ?? a.suburb, a.city ?? a.town ?? a.village ?? a.city_district]
              .filter(Boolean)
              .join(', ')
          : '';
        const picked = shortAddress(structured || json?.display_name, 70);
        if (picked) return `${picked} ${coordStr}`;
      }
    } catch {
      // Fallback to raw GPS coordinates if reverse geocoding is unreachable
    }
    return `GPS ${coordStr}`;
  }

  function captureGps() {
    setGpsError(null);
    if (!navigator.geolocation) {
      setGpsStatus('error');
      setGpsCoords(null);
      setGpsError('GPS geolocation is not supported by this browser. Use a GPS-enabled browser to check in/out.');
      return;
    }
    setGpsStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy),
        };
        setGpsCoords(coords);
        setGpsStatus('ready');
        setLocation(`GPS (${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)})`);
        void resolveClientAddress(coords.latitude, coords.longitude).then((addr) => setLocation(addr));
      },
      (err) => {
        setGpsCoords(null);
        setGpsStatus('error');
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'GPS permission denied. Please allow location access in your browser settings to check in or check out.'
            : err.code === err.POSITION_UNAVAILABLE
              ? 'GPS position unavailable. Please turn on device location services and try again.'
              : 'GPS request timed out. Move to a clearer area or click GPS again.',
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  }

  // Auto-request GPS on opening the check-in view so users see their verified address right away
  useEffect(() => {
    if (view === 'my' && hasEmployee && gpsStatus === 'idle') {
      captureGps();
    }
  }, [view, hasEmployee]);

  function renderLocationWithMap(loc: string | null | undefined) {
    if (!loc) return '—';
    const match = /\((-?\d+\.\d+),\s*(-?\d+\.\d+)\)/.exec(loc);
    const labelText = shortAddress(loc, 34);
    if (!match) return <span title={loc}>{labelText}</span>;
    const href = `https://maps.google.com/?q=${match[1]},${match[2]}`;
    return (
      <span title={loc} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, maxWidth: '100%' }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 210 }}>
          {labelText}
        </span>
        <a href={href} target="_blank" rel="noreferrer" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
          Map
        </a>
      </span>
    );
  }

  const today = todayIso();
  const todayAtt = (myAttQ.data?.data ?? []).find((a) => a.date === today);

  return (
    <div className="grid" style={{ gap: 18 }}>
      {isManagerOrHr && (
        <div className="la-subnav">
          {hasEmployee && (
            <button type="button" className={`btn sm ${view === 'my' ? 'primary' : ''}`} onClick={() => setView('my')}>
              My Check-In &amp; Logs
            </button>
          )}
          <button
            type="button"
            className={`btn sm ${view === 'logs' ? 'primary' : ''}`}
            onClick={() => {
              setView('logs');
              setPage(1);
            }}
          >
            Team Attendance Logs
          </button>
          {canApproveAtt && (
            <button type="button" className={`btn sm ${view === 'approvals' ? 'primary' : ''}`} onClick={() => setView('approvals')}>
              Corrections &amp; OT Approvals
            </button>
          )}
          <button type="button" className={`btn sm ${view === 'schedule' ? 'primary' : ''}`} onClick={() => setView('schedule')}>
            Shifts, Holidays &amp; Rules
          </button>
        </div>
      )}

      {/* 1. PERSONAL CHECK-IN & ATTENDANCE LOGS */}
      {view === 'my' && hasEmployee && (
        <>
          <section className="card card-pad">
            <div className="la-checkin-bar">
              <div>
                <div className="actions" style={{ gap: 8, marginBottom: 4 }}>
                  <h2 style={{ margin: 0 }}>Today’s Web Check-In ({formatDate(today)})</h2>
                  <Badge tone="teal">Weekend: Fri &amp; Sat</Badge>
                  {gpsStatus === 'ready' && gpsCoords ? (
                    <Badge tone="green">GPS Verified</Badge>
                  ) : gpsStatus === 'locating' ? (
                    <Badge tone="amber">Locating GPS…</Badge>
                  ) : (
                    <Badge tone="red">GPS Required</Badge>
                  )}
                </div>
                <div className="muted small">
                  {todayAtt ? (
                    <>
                      Status: <Badge tone={ATT_STATUS_TONE[todayAtt.status]}>{label(todayAtt.status)}</Badge>
                      {' · '}In: <strong className="mono">{todayAtt.checkIn ?? '—'}</strong>
                      {' · '}Out: <strong className="mono">{todayAtt.checkOut ?? '—'}</strong>
                      {todayAtt.workHours > 0 && (
                        <>
                          {' · '}Hours: <strong className="mono">{todayAtt.workHours}h</strong>
                        </>
                      )}
                      {todayAtt.overtimeHours > 0 && (
                        <>
                          {' · '}OT: <strong className="mono">{todayAtt.overtimeHours}h</strong>
                        </>
                      )}
                      {todayAtt.lateMinutes > 0 && (
                        <span style={{ color: 'var(--amber)' }}> · Late {todayAtt.lateMinutes}m</span>
                      )}
                      {todayAtt.checkInIp && <span className="muted"> · IP {todayAtt.checkInIp}</span>}
                    </>
                  ) : (
                    'You have not checked in yet today.'
                  )}
                </div>
              </div>

              <div className="la-checkin-actions">
                <input
                  type="text"
                  value={location}
                  readOnly
                  placeholder="Click Get GPS to verify your location…"
                  aria-label="Verified GPS location"
                  style={{ minWidth: 250 }}
                />
                <button
                  type="button"
                  className={`btn sm ${gpsCoords ? '' : 'primary'}`}
                  disabled={gpsStatus === 'locating'}
                  onClick={captureGps}
                  title="Capture current GPS location and address"
                >
                  {gpsStatus === 'locating' ? 'Locating…' : gpsCoords ? 'Refresh GPS' : 'Get GPS'}
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={checkIn.isPending || !!todayAtt?.checkIn || !gpsCoords}
                  title={!gpsCoords ? 'GPS location is required before checking in' : undefined}
                  onClick={() => checkIn.mutate()}
                >
                  {checkIn.isPending ? 'Checking in…' : todayAtt?.checkIn ? `Checked In (${todayAtt.checkIn})` : 'Web Check-In'}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={checkOut.isPending || !todayAtt?.checkIn || !!todayAtt?.checkOut || !gpsCoords}
                  title={!gpsCoords ? 'GPS location is required before checking out' : undefined}
                  onClick={() => checkOut.mutate()}
                >
                  {checkOut.isPending ? 'Checking out…' : todayAtt?.checkOut ? `Checked Out (${todayAtt.checkOut})` : 'Web Check-Out'}
                </button>
              </div>
            </div>
            {gpsError && (
              <div style={{ marginTop: 10 }}>
                <Alert>{gpsError}</Alert>
              </div>
            )}
            {(checkIn.isError || checkOut.isError) && (
              <div style={{ marginTop: 10 }}>
                <Alert>{errorMessage(checkIn.error ?? checkOut.error)}</Alert>
              </div>
            )}
          </section>

          <section className="card card-pad">
            <div className="emp-section-head">
              <div>
                <h2>My Attendance Logs</h2>
                <div className="muted small">Check-in/out history, working hours, overtime, and correction requests</div>
              </div>
              <div className="actions">
                <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Attendance month" />
                <ExportButton
                  path="/leave-attendance/reports/export"
                  params={{ report: 'daily', month, format: 'xlsx' }}
                  filename={`my-attendance-${month}.xlsx`}
                  label="Export Excel"
                />
                <ExportButton
                  path="/leave-attendance/reports/export"
                  params={{ report: 'daily', month, format: 'pdf' }}
                  filename={`my-attendance-${month}.pdf`}
                  label="Export PDF"
                />
                <button type="button" className="btn sm primary" onClick={() => setCorrModal(true)}>
                  + Request Correction
                </button>
                <button type="button" className="btn sm" onClick={() => setOtModal(true)}>
                  + Overtime
                </button>
                <button type="button" className="btn sm" onClick={() => setSwapModal(true)}>
                  + Shift Swap
                </button>
              </div>
            </div>

            {myAttQ.isLoading ? (
              <Loading />
            ) : myAttQ.isError ? (
              <Alert>{errorMessage(myAttQ.error)}</Alert>
            ) : !myAttQ.data?.data.length ? (
              <Empty>No attendance records for {month}.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Status</th>
                      <th>Source</th>
                      <th>Check In</th>
                      <th>Check Out</th>
                      <th className="right">Hours</th>
                      <th className="right">OT</th>
                      <th className="right">Late / Early</th>
                      <th>Location / Exemption</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myAttQ.data.data.map((a) => (
                      <tr key={a.id}>
                        <td className="mono">{formatDate(a.date)}</td>
                        <td>
                          <Badge tone={ATT_STATUS_TONE[a.status]}>{label(a.status)}</Badge>
                        </td>
                        <td className="small">{label(a.source)}</td>
                        <td className="mono">{a.checkIn ?? '—'}</td>
                        <td className="mono">{a.checkOut ?? '—'}</td>
                        <td className="right mono">{a.workHours}h</td>
                        <td className="right mono">{a.overtimeHours}h</td>
                        <td className="right mono small">
                          {a.lateMinutes || a.earlyLeaveMinutes ? `${a.lateMinutes}m / ${a.earlyLeaveMinutes}m` : '—'}
                        </td>
                        <td className="small" style={{ maxWidth: 280 }}>
                          {a.isExempt && <div style={{ marginBottom: 2 }}><Badge tone="teal">Exempt: {a.exemptionReason ?? 'Approved'}</Badge></div>}
                          {a.checkInLocation && <div><strong>In:</strong> {renderLocationWithMap(a.checkInLocation)}</div>}
                          {a.checkOutLocation && <div><strong>Out:</strong> {renderLocationWithMap(a.checkOutLocation)}</div>}
                          {!a.checkInLocation && !a.checkOutLocation && !a.isExempt && (a.remarks ?? '—')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!!correctionsQ.data?.length && (
              <div style={{ marginTop: 20 }}>
                <h3>My Corrections &amp; Exemptions</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Kind</th>
                        <th>Requested</th>
                        <th>Status</th>
                        <th>Reason</th>
                        <th>Review Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {correctionsQ.data.map((c) => (
                        <tr key={c.id}>
                          <td className="mono">{formatDate(c.date)}</td>
                          <td>{label(c.kind)}</td>
                          <td className="small mono">
                            {label(c.requestedStatus)} ({c.requestedCheckIn ?? '—'}–{c.requestedCheckOut ?? '—'})
                          </td>
                          <td>
                            <Badge tone={APPROVAL_TONE[c.status]}>{label(c.status)}</Badge>
                          </td>
                          <td className="small">{c.reason}</td>
                          <td className="small">{c.reviewNote ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {!!otQ.data?.length && (
              <div style={{ marginTop: 20 }}>
                <h3>My Overtime Requests ({month})</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th className="right">Hours</th>
                        <th>Day Type</th>
                        <th className="right">Rate</th>
                        <th>Status</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {otQ.data.map((o) => (
                        <tr key={o.id}>
                          <td className="mono">{formatDate(o.date)}</td>
                          <td className="right mono">{o.hours}h</td>
                          <td>{label(o.dayType)}</td>
                          <td className="right mono">{o.rateMultiplier}x</td>
                          <td>
                            <Badge tone={APPROVAL_TONE[o.status]}>{label(o.status)}</Badge>
                          </td>
                          <td className="small">{o.reason ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {!!swapsQ.data?.length && (
              <div style={{ marginTop: 20 }}>
                <h3>My Shift Swap Requests</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date(s)</th>
                        <th>Requested Shift</th>
                        <th>Swap With</th>
                        <th>Status</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {swapsQ.data.map((s) => (
                        <tr key={s.id}>
                          <td className="mono">
                            {formatDate(s.swapDate)}
                            {s.endDate && s.endDate !== s.swapDate ? ` – ${formatDate(s.endDate)}` : ''}
                          </td>
                          <td>{s.requestedShiftName}</td>
                          <td>{s.targetEmployeeName ?? 'Temporary Change'}</td>
                          <td>
                            <Badge tone={APPROVAL_TONE[s.status]}>{label(s.status)}</Badge>
                          </td>
                          <td className="small">{s.reason ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {/* 2. TEAM / ADMIN ATTENDANCE LOGS & PAYROLL SUMMARY */}
      {view === 'logs' && isManagerOrHr && (
        <section className="card card-pad">
          <div className="emp-section-head">
            <div>
              <h2>{showSummary ? 'Monthly Payroll & Late Summary' : 'Team Attendance Logs'}</h2>
              <div className="muted small">Weekly weekend: Friday &amp; Saturday</div>
            </div>
            <div className="actions">
              <button type="button" className={`btn sm ${!showSummary ? 'primary' : ''}`} onClick={() => setShowSummary(false)}>
                Daily Logs
              </button>
              <button type="button" className={`btn sm ${showSummary ? 'primary' : ''}`} onClick={() => setShowSummary(true)}>
                Monthly Summary
              </button>
            </div>
          </div>

          <div className="toolbar">
            <MonthPicker
              value={month}
              onChange={(m) => {
                setMonth(m);
                setDate('');
                setPage(1);
              }}
            />
            {!showSummary && (
              <>
                <input
                  type="date"
                  value={date}
                  aria-label="Filter single date"
                  title="Filter single date"
                  onChange={(e) => {
                    setDate(e.target.value);
                    setPage(1);
                  }}
                />
                <select
                  aria-label="Filter status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as AttendanceStatus | '');
                    setPage(1);
                  }}
                >
                  <option value="">All statuses</option>
                  {ATT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {label(s)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter employee"
                  value={employeeFilter}
                  onChange={(e) => {
                    setEmployeeFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All employees</option>
                  {(employeesQ.data ?? []).map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {fullName(emp)} ({emp.employeeNo})
                    </option>
                  ))}
                </select>
                {canWriteAtt && (
                  <>
                    <button type="button" className="btn primary" onClick={() => setAttModal({ open: true })}>
                      + Manual Entry
                    </button>
                    <button type="button" className="btn" onClick={() => setBioOpen(true)}>
                      Biometric / RFID Import
                    </button>
                  </>
                )}
              </>
            )}
          </div>

          {!showSummary ? (
            attQReady(orgAttQ) ?? (
              <>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Employee</th>
                        <th>Status</th>
                        <th>Source</th>
                        <th>In / Out</th>
                        <th className="right">Work</th>
                        <th className="right">OT</th>
                        <th className="right">Late / Early</th>
                        <th>Location / Remarks</th>
                        {canWriteAtt && <th />}
                      </tr>
                    </thead>
                    <tbody>
                      {orgAttQ.data!.data.map((a) => (
                        <tr key={a.id}>
                          <td className="mono">{formatDate(a.date)}</td>
                          <td>
                            {a.employeeName} <div className="muted small mono">{a.employeeNo}</div>
                          </td>
                          <td>
                            <Badge tone={ATT_STATUS_TONE[a.status]}>{label(a.status)}</Badge>
                          </td>
                          <td className="small">{label(a.source)}</td>
                          <td className="mono small">
                            {a.checkIn ?? '—'} – {a.checkOut ?? '—'}
                          </td>
                          <td className="right mono">{a.workHours}h</td>
                          <td className="right mono">{a.overtimeHours}h</td>
                          <td className="right mono small">
                            {a.lateMinutes || a.earlyLeaveMinutes ? `${a.lateMinutes}m / ${a.earlyLeaveMinutes}m` : '—'}
                          </td>
                          <td className="small" style={{ maxWidth: 280 }}>
                            {a.isExempt && <div style={{ marginBottom: 2 }}><Badge tone="teal">Exempt</Badge></div>}
                            {a.checkInLocation && <div><strong>In:</strong> {renderLocationWithMap(a.checkInLocation)}</div>}
                            {a.checkOutLocation && <div><strong>Out:</strong> {renderLocationWithMap(a.checkOutLocation)}</div>}
                            {!a.checkInLocation && !a.checkOutLocation && (a.remarks ?? (a.checkInIp ? `IP ${a.checkInIp}` : '—'))}
                          </td>
                          {canWriteAtt && (
                            <td className="right actions">
                              <button type="button" className="btn sm" onClick={() => setAttModal({ open: true, record: a })}>
                                Edit
                              </button>
                              <button type="button" className="btn sm danger" onClick={() => setDeleteAtt(a)}>
                                Delete
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={orgAttQ.data!.meta.page}
                  totalPages={orgAttQ.data!.meta.totalPages}
                  total={orgAttQ.data!.meta.total}
                  limit={orgAttQ.data!.meta.limit}
                  onPage={setPage}
                />
              </>
            )
          ) : summaryQ.isLoading ? (
            <Loading />
          ) : summaryQ.isError ? (
            <Alert>{errorMessage(summaryQ.error)}</Alert>
          ) : !summaryQ.data?.data.length ? (
            <Empty>No summary rows for {month}.</Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Department</th>
                      <th className="right">Present</th>
                      <th className="right">Late</th>
                      <th className="right">Absent</th>
                      <th className="right">On Leave</th>
                      <th className="right">Work Hrs</th>
                      <th className="right">Payable OT</th>
                      <th className="right">Late Deduction</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaryQ.data.data.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {r.name} <div className="muted small mono">{r.employeeNo}</div>
                        </td>
                        <td>{r.department ?? '—'}</td>
                        <td className="right mono">{r.present}</td>
                        <td className="right mono">{r.late}</td>
                        <td className="right mono">{r.absent}</td>
                        <td className="right mono">{r.onLeave}</td>
                        <td className="right mono">{r.totalWorkHours}h</td>
                        <td className="right mono">
                          {r.approvedOtHours}h ({r.weightedOtHours}h)
                        </td>
                        <td className="right small">
                          {r.lateDeductionDays > 0 ? (
                            <Badge tone="red">
                              {r.lateDeductionDays}d ({r.lateDeductionType})
                            </Badge>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={summaryQ.data.meta.page}
                totalPages={summaryQ.data.meta.totalPages}
                total={summaryQ.data.meta.total}
                limit={summaryQ.data.meta.limit}
                onPage={setPage}
              />
            </>
          )}
        </section>
      )}

      {/* 3. ATTENDANCE APPROVALS (Corrections, Overtime, Shift Swaps) */}
      {view === 'approvals' && isManagerOrHr && (
        <div className="grid" style={{ gap: 18 }}>
          <section className="card card-pad">
            <h2 style={{ marginTop: 0 }}>Attendance Corrections &amp; Exemptions</h2>
            {correctionsQ.isLoading ? (
              <Loading />
            ) : !correctionsQ.data?.length ? (
              <Empty>No attendance correction requests found.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Date</th>
                      <th>Kind</th>
                      <th>Requested</th>
                      <th>Status</th>
                      <th>Reason</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {correctionsQ.data.map((c) => (
                      <tr key={c.id}>
                        <td>
                          {c.employeeName} <div className="muted small mono">{c.employeeNo}</div>
                        </td>
                        <td className="mono">{formatDate(c.date)}</td>
                        <td>{label(c.kind)}</td>
                        <td className="small mono">
                          {label(c.requestedStatus)} ({c.requestedCheckIn ?? '—'}–{c.requestedCheckOut ?? '—'})
                        </td>
                        <td>
                          <Badge tone={APPROVAL_TONE[c.status]}>{label(c.status)}</Badge>
                        </td>
                        <td className="small">{c.reason}</td>
                        <td className="right">
                          {canApproveAtt && c.status === 'pending' && (
                            <button
                              type="button"
                              className="btn sm primary"
                              onClick={() =>
                                setReview({
                                  title: 'Review Attendance Correction',
                                  summary: `${c.employeeName} · ${formatDate(c.date)} (${label(c.kind)})`,
                                  endpoint: `/leave-attendance/corrections/${c.id}/decision`,
                                })
                              }
                            >
                              Review
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card card-pad">
            <h2 style={{ marginTop: 0 }}>Overtime &amp; Shift Swap Approvals</h2>
            <div className="grid grid-2" style={{ gap: 18 }}>
              <div>
                <h3>Overtime Requests</h3>
                {!otQ.data?.length ? (
                  <Empty>No overtime requests found.</Empty>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Employee</th>
                          <th>Date</th>
                          <th className="right">Hrs</th>
                          <th>Status</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {otQ.data.map((o) => (
                          <tr key={o.id}>
                            <td>{o.employeeName}</td>
                            <td className="mono">{formatDate(o.date)}</td>
                            <td className="right mono">
                              {o.hours}h ({o.rateMultiplier}x)
                            </td>
                            <td>
                              <Badge tone={APPROVAL_TONE[o.status]}>{label(o.status)}</Badge>
                            </td>
                            <td className="right">
                              {canApproveAtt && o.status === 'pending' && (
                                <button
                                  type="button"
                                  className="btn sm primary"
                                  onClick={() =>
                                    setReview({
                                      title: 'Review Overtime Request',
                                      summary: `${o.employeeName} · ${formatDate(o.date)} · ${o.hours}h`,
                                      endpoint: `/leave-attendance/overtime-requests/${o.id}/decision`,
                                    })
                                  }
                                >
                                  Review
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <h3>Shift Swaps</h3>
                {!swapsQ.data?.length ? (
                  <Empty>No shift swap requests found.</Empty>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Employee</th>
                          <th>Shift</th>
                          <th>Dates</th>
                          <th>Status</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {swapsQ.data.map((s) => (
                          <tr key={s.id}>
                            <td>{s.employeeName}</td>
                            <td>{s.requestedShiftName}</td>
                            <td className="mono">{formatDate(s.swapDate)}</td>
                            <td>
                              <Badge tone={APPROVAL_TONE[s.status]}>{label(s.status)}</Badge>
                            </td>
                            <td className="right">
                              {canApproveAtt && s.status === 'pending' && (
                                <button
                                  type="button"
                                  className="btn sm primary"
                                  onClick={() =>
                                    setReview({
                                      title: 'Review Shift Swap',
                                      summary: `${s.employeeName} -> ${s.requestedShiftName} (${formatDate(s.swapDate)})`,
                                      endpoint: `/leave-attendance/shift-swaps/${s.id}/decision`,
                                    })
                                  }
                                >
                                  Review
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* 4. SHIFTS, HOLIDAYS & OVERTIME/LATE RULES */}
      {view === 'schedule' && isManagerOrHr && (
        <div className="grid" style={{ gap: 18 }}>
          {syncMsg && <Alert kind="success">{syncMsg}</Alert>}
          {recalcMut.isError && <Alert>{errorMessage(recalcMut.error)}</Alert>}
          <section className="card card-pad">
            <div className="emp-section-head">
              <div>
                <h2>Shifts &amp; Weekly Off Days</h2>
                <div className="muted small">Default weekly weekend is Friday &amp; Saturday. Updating shift times automatically recalculates attendance statuses.</div>
              </div>
              {canWriteAtt && (
                <div className="actions">
                  <button type="button" className="btn sm" disabled={recalcMut.isPending} onClick={() => recalcMut.mutate()}>
                    {recalcMut.isPending ? 'Recalculating…' : 'Recalculate Statuses'}
                  </button>
                  <button type="button" className="btn sm primary" onClick={() => setShiftModal({ open: true })}>
                    + New Shift
                  </button>
                  <button type="button" className="btn sm" onClick={() => setAssignOpen(true)}>
                    Bulk Assign Shift
                  </button>
                </div>
              )}
            </div>

            {shiftsQ.isLoading ? (
              <Loading />
            ) : !shiftsQ.data?.length ? (
              <Empty>No shifts configured.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Name</th>
                      <th>Timing</th>
                      <th className="right">Grace / Break</th>
                      <th>Weekly Weekend</th>
                      <th>Flags</th>
                      {canWriteAtt && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {shiftsQ.data.map((s) => (
                      <tr key={s.id}>
                        <td className="mono">{s.code}</td>
                        <td>{s.name}</td>
                        <td className="mono">
                          {s.startTime} – {s.endTime}
                        </td>
                        <td className="right mono small">
                          {s.graceMinutes}m / {s.breakMinutes}m
                        </td>
                        <td className="small">{s.weeklyOffDays.map((d) => DAY_NAMES[d] ?? d).join(', ') || 'Fri, Sat'}</td>
                        <td className="actions">
                          {s.isNightShift && <Badge tone="teal">Night</Badge>}
                          {s.isRotating && <Badge tone="amber">Rotating</Badge>}
                          <Badge tone={s.isActive ? 'green' : undefined}>{s.isActive ? 'Active' : 'Inactive'}</Badge>
                        </td>
                        {canWriteAtt && (
                          <td className="right">
                            <button type="button" className="btn sm" onClick={() => setShiftModal({ open: true, shift: s })}>
                              Edit
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!!assignQ.data?.length && (
              <div style={{ marginTop: 18 }}>
                <h3>Recent Shift Assignments</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Shift</th>
                        <th>Effective From</th>
                        <th>Effective To</th>
                        <th>Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {assignQ.data.map((sa) => (
                        <tr key={sa.id}>
                          <td>
                            {sa.employeeName} <span className="muted small mono">({sa.employeeNo})</span>
                          </td>
                          <td>{sa.shiftName}</td>
                          <td className="mono">{formatDate(sa.effectiveFrom)}</td>
                          <td className="mono">{sa.effectiveTo ? formatDate(sa.effectiveTo) : 'Ongoing'}</td>
                          <td className="small">{sa.remarks ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          <section className="card card-pad">
            <div className="emp-section-head">
              <h2>Holiday Calendar ({holYear})</h2>
              <div className="actions">
                <select aria-label="Holiday year" value={holYear} onChange={(e) => setHolYear(Number(e.target.value))}>
                  {[holYear - 1, holYear, holYear + 1].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                {canWriteAtt && (
                  <button type="button" className="btn sm primary" onClick={() => setHolModal({ open: true })}>
                    + Add Holiday
                  </button>
                )}
              </div>
            </div>

            {holidaysQ.isLoading ? (
              <Loading />
            ) : !holidaysQ.data?.length ? (
              <Empty>No holidays configured for {holYear}.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Location</th>
                      <th>Working Holiday</th>
                      {canWriteAtt && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {holidaysQ.data.map((h) => (
                      <tr key={h.id}>
                        <td className="mono">{formatDate(h.date)}</td>
                        <td>{h.name}</td>
                        <td>{label(h.type)}</td>
                        <td>{h.location ?? 'All Locations'}</td>
                        <td>
                          <Badge tone={h.isWorkingHoliday ? 'amber' : 'teal'}>{h.isWorkingHoliday ? 'Working' : 'Off'}</Badge>
                        </td>
                        {canWriteAtt && (
                          <td className="right actions">
                            <button type="button" className="btn sm" onClick={() => setHolModal({ open: true, hol: h })}>
                              Edit
                            </button>
                            <button type="button" className="btn sm danger" onClick={() => setDeleteHol(h)}>
                              Delete
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card card-pad">
            <div className="emp-section-head">
              <h2>Overtime &amp; Late Deduction Rules</h2>
              {canWriteAtt && (
                <button type="button" className="btn sm primary" onClick={() => setOtrModal({ open: true })}>
                  + Add Overtime/Late Rule
                </button>
              )}
            </div>
            {!otrQ.data?.length ? (
              <Empty>No overtime rules configured.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Policy</th>
                      <th>Category</th>
                      <th className="right">Rates (WD / WE / HOL)</th>
                      <th className="right">Caps (D / W / M hrs)</th>
                      <th>N-Late Deduction</th>
                      {canWriteAtt && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {otrQ.data.map((r) => (
                      <tr key={r.id}>
                        <td>{r.name}</td>
                        <td>{r.employmentType ? label(r.employmentType) : 'All'}</td>
                        <td className="right mono small">
                          {r.weekdayRate}x / {r.weekendRate}x / {r.holidayRate}x
                        </td>
                        <td className="right mono small">
                          {r.dailyLimitHours} / {r.weeklyLimitHours} / {r.monthlyLimitHours}
                        </td>
                        <td className="small">
                          {r.lateDeductionType === 'none'
                            ? 'None'
                            : `${r.lateThresholdCount} lates = ${r.lateDeductionDays}d ${r.lateDeductionType}`}
                        </td>
                        {canWriteAtt && (
                          <td className="right">
                            <button type="button" className="btn sm" onClick={() => setOtrModal({ open: true, rule: r })}>
                              Edit
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Self-service & Admin Modals */}
      {corrModal && <CorrectionRequestModal onClose={() => setCorrModal(false)} />}
      {otModal && <OvertimeRequestModal onClose={() => setOtModal(false)} />}
      {swapModal && (
        <ShiftSwapModal shifts={shiftsQ.data ?? []} employees={employeesQ.data ?? []} onClose={() => setSwapModal(false)} />
      )}
      {attModal?.open && (
        <AttendanceModal record={attModal.record} employees={employeesQ.data ?? []} onClose={() => setAttModal(null)} />
      )}
      {deleteAtt && (
        <ConfirmDialog
          title="Delete Attendance Record"
          message={`Delete attendance for ${deleteAtt.employeeName} on ${formatDate(deleteAtt.date)}?`}
          confirmLabel="Delete"
          danger
          busy={delAttMut.isPending}
          error={delAttMut.isError ? errorMessage(delAttMut.error) : null}
          onConfirm={() => delAttMut.mutate(deleteAtt.id)}
          onClose={() => setDeleteAtt(null)}
        />
      )}
      {bioOpen && <BiometricImportModal onClose={() => setBioOpen(false)} />}
      {shiftModal?.open && (
        <ShiftModal
          shift={shiftModal.shift}
          onSaved={(count) =>
            setSyncMsg(
              count !== undefined
                ? `Shift saved. Automatically recalculated ${count} attendance record(s).`
                : 'Shift saved.',
            )
          }
          onClose={() => setShiftModal(null)}
        />
      )}
      {assignOpen && (
        <BulkAssignShiftModal
          shifts={shiftsQ.data ?? []}
          departments={deptsQ.data ?? []}
          employees={employeesQ.data ?? []}
          onSaved={(res) =>
            setSyncMsg(
              `Assigned shift to ${res.assigned} employee(s)${res.recalculated !== undefined ? ` and recalculated ${res.recalculated} attendance record(s).` : '.'}`,
            )
          }
          onClose={() => setAssignOpen(false)}
        />
      )}
      {holModal?.open && <HolidayModal holiday={holModal.hol} onClose={() => setHolModal(null)} />}
      {deleteHol && (
        <ConfirmDialog
          title="Delete Holiday"
          message={`Delete holiday "${deleteHol.name}" (${formatDate(deleteHol.date)})?`}
          confirmLabel="Delete"
          danger
          busy={delHolMut.isPending}
          error={delHolMut.isError ? errorMessage(delHolMut.error) : null}
          onConfirm={() => delHolMut.mutate(deleteHol.id)}
          onClose={() => setDeleteHol(null)}
        />
      )}
      {otrModal?.open && (
        <OvertimeRuleModal
          rule={otrModal.rule}
          onSaved={(count) =>
            setSyncMsg(
              count !== undefined
                ? `Overtime/late policy saved. Recalculated ${count} attendance record(s).`
                : 'Overtime/late policy saved.',
            )
          }
          onClose={() => setOtrModal(null)}
        />
      )}
      {review && (
        <ReviewDecisionModal
          title={review.title}
          summary={review.summary}
          endpoint={review.endpoint}
          decisionField="reviewNote"
          onClose={() => setReview(null)}
        />
      )}
    </div>
  );
}

function attQReady(q: { isLoading: boolean; isError: boolean; error: unknown; data?: Page<AttendanceRecord> }) {
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Alert>{errorMessage(q.error)}</Alert>;
  if (!q.data?.data.length) return <Empty>No attendance records match the filter.</Empty>;
  return null;
}

function CorrectionRequestModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(todayIso());
  const [kind, setKind] = useState<'correction' | 'official_duty' | 'permission'>('correction');
  const [requestedStatus, setRequestedStatus] = useState<AttendanceStatus>('present');
  const [requestedCheckIn, setRequestedCheckIn] = useState('09:00');
  const [requestedCheckOut, setRequestedCheckOut] = useState('18:00');
  const [reason, setReason] = useState('');

  const mut = useMutation({
    mutationFn: async () =>
      api.post('/leave-attendance/corrections', {
        date,
        kind,
        requestedStatus,
        requestedCheckIn: requestedCheckIn || undefined,
        requestedCheckOut: requestedCheckOut || undefined,
        reason,
      }),
    onSuccess: () => {
      invalidateLeaveSuite(qc);
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mut.mutate();
  }

  return (
    <Modal
      title="Request Attendance Correction / Exemption"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={mut.isPending}>
            Cancel
          </button>
          <button type="submit" form="corr-form" className="btn primary" disabled={mut.isPending}>
            {mut.isPending ? 'Submitting…' : 'Submit Request'}
          </button>
        </>
      }
    >
      <form id="corr-form" className="form-grid" onSubmit={onSubmit}>
        <Field label="Date" htmlFor="corr-date">
          <input id="corr-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label="Request Type" htmlFor="corr-kind">
          <select id="corr-kind" value={kind} onChange={(e) => setKind(e.target.value as 'correction' | 'official_duty' | 'permission')}>
            <option value="correction">Missed Punch / Time Correction</option>
            <option value="official_duty">Official Duty Exemption</option>
            <option value="permission">Late / Early Permission Exemption</option>
          </select>
        </Field>
        <Field label="Requested Status" htmlFor="corr-st" full>
          <select id="corr-st" value={requestedStatus} onChange={(e) => setRequestedStatus(e.target.value as AttendanceStatus)}>
            <option value="present">Present</option>
            <option value="half_day">Half Day</option>
          </select>
        </Field>
        <Field label="Check-In (HH:mm)" htmlFor="corr-in">
          <input id="corr-in" type="time" value={requestedCheckIn} onChange={(e) => setRequestedCheckIn(e.target.value)} />
        </Field>
        <Field label="Check-Out (HH:mm)" htmlFor="corr-out">
          <input id="corr-out" type="time" value={requestedCheckOut} onChange={(e) => setRequestedCheckOut(e.target.value)} />
        </Field>
        <Field label="Reason" htmlFor="corr-reason" full>
          <textarea
            id="corr-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            maxLength={500}
            placeholder="Explain client visit, biometric failure, or permission reason…"
          />
        </Field>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}

function OvertimeRequestModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(todayIso());
  const [hours, setHours] = useState('2');
  const [reason, setReason] = useState('');

  const mut = useMutation({
    mutationFn: async () =>
      api.post('/leave-attendance/overtime-requests', {
        date,
        hours: Number(hours),
        reason: reason.trim() || undefined,
      }),
    onSuccess: () => {
      invalidateLeaveSuite(qc);
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mut.mutate();
  }

  return (
    <Modal
      title="Submit Overtime Request"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={mut.isPending}>
            Cancel
          </button>
          <button type="submit" form="ot-form" className="btn primary" disabled={mut.isPending}>
            {mut.isPending ? 'Submitting…' : 'Submit Overtime'}
          </button>
        </>
      }
    >
      <form id="ot-form" className="form-grid" onSubmit={onSubmit}>
        <Field label="Date" htmlFor="ot-date">
          <input id="ot-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label="Hours" htmlFor="ot-hrs">
          <input id="ot-hrs" type="number" min="0.5" max="16" step="0.5" value={hours} onChange={(e) => setHours(e.target.value)} required />
        </Field>
        <Field label="Reason / Task" htmlFor="ot-reason" full>
          <textarea id="ot-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </Field>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}

function ShiftSwapModal({ shifts, employees, onClose }: { shifts: ShiftRow[]; employees: EmployeeRow[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [requestedShiftId, setRequestedShiftId] = useState(shifts[0]?.id ?? '');
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [swapDate, setSwapDate] = useState(todayIso());
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');

  const mut = useMutation({
    mutationFn: async () =>
      api.post('/leave-attendance/shift-swaps', {
        requestedShiftId,
        targetEmployeeId: targetEmployeeId || undefined,
        swapDate,
        endDate: endDate || undefined,
        reason: reason.trim() || undefined,
      }),
    onSuccess: () => {
      invalidateLeaveSuite(qc);
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mut.mutate();
  }

  return (
    <Modal
      title="Request Shift Swap / Temporary Change"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={mut.isPending}>
            Cancel
          </button>
          <button type="submit" form="swap-form" className="btn primary" disabled={mut.isPending || !requestedShiftId}>
            {mut.isPending ? 'Submitting…' : 'Submit Request'}
          </button>
        </>
      }
    >
      <form id="swap-form" className="form-grid" onSubmit={onSubmit}>
        <Field label="Requested Shift" htmlFor="sw-shift" full>
          <select id="sw-shift" value={requestedShiftId} onChange={(e) => setRequestedShiftId(e.target.value)} required>
            <option value="">Select shift…</option>
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.startTime} – {s.endTime})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Swap With Colleague (Optional)" htmlFor="sw-emp" full>
          <select id="sw-emp" value={targetEmployeeId} onChange={(e) => setTargetEmployeeId(e.target.value)}>
            <option value="">None — temporary shift change only</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {fullName(e)} ({e.employeeNo})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Start Date" htmlFor="sw-from">
          <input id="sw-from" type="date" value={swapDate} onChange={(e) => setSwapDate(e.target.value)} required />
        </Field>
        <Field label="End Date (Optional)" htmlFor="sw-to">
          <input id="sw-to" type="date" value={endDate} min={swapDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        <Field label="Reason" htmlFor="sw-reason" full>
          <textarea id="sw-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={400} />
        </Field>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}
