import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type {
  DataScope,
  DepartmentNode,
  EmployeeRow,
  LeaveRequest,
  Page,
} from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { Badge, Loading } from "../components/ui";
import { bdt, initials, label, monthLabel, timeAgo } from "../lib/format";
import EmployeeDashboard from "./EmployeeDashboard";

interface DepartmentSalaryRow {
  department: string;
  amount: number;
  disbursed: number;
  pending: number;
  employeeCount: number;
}

interface DashboardPayrollOverview {
  monthlyCommittedNet: number;
  monthlyCommittedGross: number;
  payrollTotal?: number;
  latestRunMonth?: string | null;
  pendingRuns: number;
  latestRun: { month: string; totalNet: number; status: string } | null;
  departmentSalaries?: DepartmentSalaryRow[];
}

interface AuditLogRow {
  id: string;
  actorEmail: string | null;
  action: string;
  entity: string | null;
  createdAt: string;
}

function compactBdt(amount: number): string {
  const n = Number(amount || 0);
  if (!Number.isFinite(n) || n === 0) return "৳0";
  if (Math.abs(n) >= 10_000_000) return `৳${(n / 10_000_000).toFixed(2)}Cr`;
  if (Math.abs(n) >= 100_000) return `৳${(n / 100_000).toFixed(1)}L`;
  if (Math.abs(n) >= 1_000) return `৳${(n / 1_000).toFixed(1)}K`;
  return `৳${Math.round(n).toLocaleString("en-US")}`;
}

function actorDisplayName(email: string | null | undefined): string {
  if (!email) return "System";
  const local = email.split("@")[0] ?? email;
  return local
    .replace(/[._-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

const ACTION_LABELS: Record<string, string> = {
  "employee.create": "Added new employee",
  "employee.update": "Updated employee profile",
  "employee.delete": "Removed employee",
  "employee.cv.export": "Downloaded employee CV",
  "leave_request.create": "Submitted leave request",
  "leave_request.l1_approved": "Approved leave (1/2)",
  "leave_request.approved": "Approved leave (2/2)",
  "leave_request.rejected": "Rejected leave request",
  "leave_request.cancel": "Cancelled leave request",
  "attendance.check_in": "Checked in",
  "attendance.check_out": "Checked out",
  "attendance.recalculate": "Recalculated attendance rules",
  "movement.create": "Logged movement & conveyance",
  "movement.update": "Updated movement log",
  "movement.delete": "Deleted movement log",
  "payroll.pay_run.create": "Created payroll batch",
  "payroll.pay_run.update": "Updated payroll batch",
  "payroll.pay_run.status": "Updated payroll status",
  "payroll.structure.upsert": "Updated salary structure",
  "department.create": "Created department",
  "department.update": "Updated department",
  "user.create": "Created user account",
  "user.delete": "Deleted user account",
  "role.update": "Updated role permissions",
  "auth.login": "Signed in",
};

function formatAuditAction(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  return action
    .replace(/[._-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function activityColor(action: string): string {
  if (action.startsWith("employee")) return "#0E8A3E";
  if (action.startsWith("leave")) return "#2B44D9";
  if (action.startsWith("payroll")) return "#5B2CE6";
  if (action.startsWith("movement")) return "#00A389";
  if (action.startsWith("attendance")) return "#FF8A00";
  return "#64748B";
}

function shortDeptLabel(name: string, max = 12): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

function flatten(nodes: DepartmentNode[]): DepartmentNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}

function donutSlicePath(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startDeg: number,
  endDeg: number,
): string {
  const span = Math.min(359.999, Math.max(0.01, endDeg - startDeg));
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x1 = cx + rOuter * Math.cos(toRad(startDeg));
  const y1 = cy + rOuter * Math.sin(toRad(startDeg));
  const x2 = cx + rOuter * Math.cos(toRad(startDeg + span));
  const y2 = cy + rOuter * Math.sin(toRad(startDeg + span));
  const x3 = cx + rInner * Math.cos(toRad(startDeg + span));
  const y3 = cy + rInner * Math.sin(toRad(startDeg + span));
  const x4 = cx + rInner * Math.cos(toRad(startDeg));
  const y4 = cy + rInner * Math.sin(toRad(startDeg));
  const largeArc = span > 180 ? 1 : 0;
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}

const CHART_PALETTE = [
  "#5B2CE6",
  "#F46A6A",
  "#F1B44C",
  "#34C38F",
  "#2B44D9",
  "#FF8A00",
];

export default function Dashboard() {
  const { user } = useAuth();
  const isSuperAdmin = !!user?.roles.includes("Super Admin");
  if (isSuperAdmin) {
    return <AdminDashboard />;
  }
  return <EmployeeDashboard />;
}

function AdminDashboard() {
  const { user, can } = useAuth();
  const [hoverSlice, setHoverSlice] = useState<number | null>(null);
  const [hoverBar, setHoverBar] = useState<number | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const canEmployees = can("employee:read");
  const canDepartments = can("department:read");
  const canPayroll = can("payroll:read");
  const canAudit = can("audit:read");

  const totalQ = useQuery({
    queryKey: ["dash", "total"],
    enabled: canEmployees,
    queryFn: async () =>
      (await api.get<Page<EmployeeRow>>("/employees", { params: { limit: 1 } }))
        .data.meta.total,
  });
  const probationQ = useQuery({
    queryKey: ["dash", "probation"],
    enabled: canEmployees,
    queryFn: async () =>
      (
        await api.get<Page<EmployeeRow>>("/employees", {
          params: { limit: 1, employmentType: "probation" },
        })
      ).data.meta.total,
  });
  const totalLeaveQ = useQuery({
    queryKey: ["dash", "total-leave"],
    enabled: canEmployees,
    queryFn: async () =>
      (
        await api.get<Page<LeaveRequest>>("/leave-attendance/leave-requests", {
          params: { limit: 1 },
        })
      ).data.meta.total,
  });

  const noticeQ = useQuery({
    queryKey: ["dash", "notice"],
    enabled: canEmployees,
    queryFn: async () =>
      (
        await api.get<Page<EmployeeRow>>("/employees", {
          params: { limit: 1, status: "on_notice" },
        })
      ).data.meta.total,
  });
  const treeQ = useQuery({
    queryKey: ["departments", "tree"],
    enabled: canDepartments,
    queryFn: async () =>
      (await api.get<DepartmentNode[]>("/departments/tree")).data,
  });
  const payrollQ = useQuery({
    queryKey: ["dash", "payroll-overview"],
    enabled: canPayroll,
    queryFn: async () =>
      (await api.get<DashboardPayrollOverview>("/payroll/overview")).data,
  });
  const auditQ = useQuery({
    queryKey: ["dash", "recent-activities"],
    enabled: canAudit,
    queryFn: async () =>
      (
        await api.get<Page<AuditLogRow>>("/audit-logs", {
          params: { page: 1, limit: 12 },
        })
      ).data,
  });

  const formattedDate = new Date().toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const flatDepts = treeQ.data ? flatten(treeQ.data) : [];
  const populatedDepts = flatDepts
    .filter((d) => d.headcount > 0)
    .sort((a, b) => b.headcount - a.headcount);
  const totalDeptHeadcount = populatedDepts.reduce(
    (s, d) => s + d.headcount,
    0,
  );

  const slicesSource =
    populatedDepts.length > 0
      ? populatedDepts.slice(0, 5).map((d, i) => ({
          name: d.name,
          value: d.headcount,
          pct: totalDeptHeadcount
            ? Math.round((d.headcount / totalDeptHeadcount) * 1000) / 10
            : 0,
          color: CHART_PALETTE[i % CHART_PALETTE.length],
        }))
      : [
          { name: "Property", value: 11, pct: 44.0, color: "#5B2CE6" },
          { name: "Head Office", value: 8, pct: 32.0, color: "#F46A6A" },
          { name: "Mirpur Project", value: 4, pct: 16.0, color: "#F1B44C" },
          { name: "Operations", value: 2, pct: 8.0, color: "#34C38F" },
        ];

  const empCount = totalQ.data ?? 0;
  const deptCount = flatDepts.length;
  const leaveCount = totalLeaveQ.data ?? 0;
  const payrollTotal = payrollQ.data?.payrollTotal ?? payrollQ.data?.monthlyCommittedNet ?? 0;
  const latestRunMonth = payrollQ.data?.latestRunMonth ?? payrollQ.data?.latestRun?.month ?? null;
  const deptSalaries = payrollQ.data?.departmentSalaries ?? [];
  const maxDeptSalary = Math.max(...deptSalaries.map((r) => Math.max(r.amount, r.disbursed, r.pending)), 0);
  const chartMaxRaw = Math.max(...deptSalaries.map((r) => Math.max(r.disbursed, r.pending)), 0);
  const chartCeiling = chartMaxRaw > 0 ? Math.ceil(chartMaxRaw / 50000) * 50000 : 100000;
  const chartTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(chartCeiling * f));

  const recentActivities = (auditQ.data?.data ?? [])
    .filter((a) => !["employee.sensitive.view", "auth.refresh"].includes(a.action))
    .slice(0, 5)
    .map((a) => {
      const name = actorDisplayName(a.actorEmail);
      return {
        id: a.id,
        name,
        action: formatAuditAction(a.action),
        time: timeAgo(a.createdAt),
        color: activityColor(a.action),
      };
    });
  const alertsList = [
    {
      id: "al-1",
      title: "Employees on probation review",
      sub: `${probationQ.data ?? 0} employee(s) currently under probation`,
      badge: `${probationQ.data ?? 0} active`,
      tone: "amber" as const,
      to: "/probation",
      actionLabel: "Open Probation",
    },
    {
      id: "al-2",
      title: "Notice period & separations",
      sub: `${noticeQ.data ?? 0} employee(s) on notice period`,
      badge: noticeQ.data ? "Action needed" : "Clear",
      tone: noticeQ.data ? ("red" as const) : ("green" as const),
      to: "/separations",
      actionLabel: "Review Separations",
    },
    {
      id: "al-3",
      title: "Pending leave & shift approvals",
      sub: "Multi-level team leave requests & attendance logs",
      badge: "Review queue",
      tone: "teal" as const,
      to: "/leave",
      actionLabel: "Open Leave",
    },
  ];

  // True annular-sector donut geometry calculations (non-overlapping hit targets)
  const totalPct = slicesSource.reduce((s, item) => s + item.pct, 0) || 100;
  let angleCursor = 0;
  const donutSegments = slicesSource.map((s) => {
    const startDeg = angleCursor;
    const sweepDeg = (s.pct / totalPct) * 360;
    const endDeg = startDeg + sweepDeg;
    angleCursor = endDeg;
    const midRad = (((startDeg + endDeg) / 2 - 90) * Math.PI) / 180;
    const labelX = 110 + 78 * Math.cos(midRad);
    const labelY = 110 + 78 * Math.sin(midRad);
    return {
      ...s,
      path: donutSlicePath(110, 110, 99, 57, startDeg, endDeg),
      labelX,
      labelY,
    };
  });

  return (
    <div className="admin-dash">
      {/* 1. Welcome Banner Card */}
      <section className="welcome-banner card" aria-label="Welcome banner">
        <div className="welcome-left">
          <div className="welcome-avatar" aria-hidden="true">
            <svg
              width="32"
              height="32"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#2F4CDD"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
          </div>
          <div>
            <h1 className="welcome-title">Welcome Admin</h1>
            <div className="muted small">
              Signed in as {user?.email ?? "Super Admin"} · Smart Properties HR
              &amp; Payroll
            </div>
          </div>
        </div>
        <div className="welcome-date mono">{formattedDate}</div>
      </section>

      {/* 2. Breadcrumb Row */}
      {/* <section className="card breadcrumb-card" aria-label="Dashboard breadcrumb">
        <span className="muted small">Home / Dashboard</span>
        <span className="role-toggle-btn active" style={{ padding: '7px 16px', fontSize: '0.86rem' }}>
          Admin Dashboard
        </span>
      </section> */}

      {/* 3. 4 Colorful KPI Metric Cards */}
      <section className="kpi-cards-grid" aria-label="Key metrics">
        <Link to="/employees" className="kpi-solid-card kpi-blue">
          <div>
            <div className="kpi-solid-label">Employees</div>
            <div className="kpi-solid-value mono">
              {totalQ.isLoading ? "…" : empCount}
            </div>
          </div>
          <div
            className="kpi-icon-box"
            style={{ color: "#2B44D9" }}
            aria-hidden="true"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 00-3-3.87" />
              <path d="M16 3.13a4 4 0 010 7.75" />
            </svg>
          </div>
        </Link>

        <Link to="/departments" className="kpi-solid-card kpi-orange">
          <div>
            <div className="kpi-solid-label">Departments</div>
            <div className="kpi-solid-value mono">
              {treeQ.isLoading ? "…" : deptCount}
            </div>
          </div>
          <div
            className="kpi-icon-box"
            style={{ color: "#FF8A00" }}
            aria-hidden="true"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h6" />
            </svg>
          </div>
        </Link>

        <Link
          to="/payroll"
          className="kpi-solid-card kpi-red"
          title={bdt(payrollTotal)}
        >
          <div>
            <div className="kpi-solid-label">
              Payroll{latestRunMonth ? ` (${monthLabel(latestRunMonth)})` : ""}
            </div>
            <div className="kpi-solid-value mono">
              {payrollQ.isLoading ? "…" : compactBdt(payrollTotal)}
            </div>
          </div>
          <div
            className="kpi-icon-box"
            style={{ color: "#E04343", fontSize: "1.65rem", fontWeight: 700, lineHeight: 1 }}
            aria-hidden="true"
          >
            ৳
          </div>
        </Link>

        <Link
          to="/leave?tab=reports"
          className="kpi-solid-card kpi-green"
        >
          <div>
            <div className="kpi-solid-label">Total Leave Application</div>
            <div className="kpi-solid-value mono">
              {totalLeaveQ.isLoading ? "…" : leaveCount}
            </div>
          </div>
          <div
            className="kpi-icon-box"
            style={{ color: "#0E8A3E" }}
            aria-hidden="true"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </div>
        </Link>
      </section>

      {/* 4. Data Visualization Row */}
      <section
        className="charts-grid"
        aria-label="Department and salary analytics"
      >
        {/* Left Card: TOTAL EMPLOYEES BY DEPARTMENT */}
        <div className="card card-pad chart-card">
          <div className="chart-card-head">
            <h2 className="chart-title">TOTAL EMPLOYEES BY DEPARTMENT</h2>
            <span
              className="chart-tooltip mono"
              style={{
                opacity:
                  hoverSlice !== null && donutSegments[hoverSlice] ? 1 : 0,
              }}
            >
              {hoverSlice !== null && donutSegments[hoverSlice]
                ? `${donutSegments[hoverSlice].name}: ${donutSegments[hoverSlice].value} (${donutSegments[hoverSlice].pct}%)`
                : "Hover a slice"}
            </span>
          </div>

          {treeQ.isLoading ? (
            <Loading />
          ) : (
            <div className="donut-wrap">
              <svg
                viewBox="0 0 220 220"
                className="donut-svg"
                role="img"
                aria-label="Employees by department donut chart"
                onMouseLeave={() => setHoverSlice(null)}
              >
                <circle
                  cx="110"
                  cy="110"
                  r={78}
                  fill="none"
                  stroke="#EEF2F6"
                  strokeWidth="42"
                />
                {donutSegments.map((seg, i) => {
                  const active = hoverSlice === i;
                  const dimmed = hoverSlice !== null && !active;
                  return (
                    <path
                      key={seg.name}
                      d={seg.path}
                      fill={seg.color}
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                      opacity={dimmed ? 0.55 : 1}
                      style={{
                        cursor: "pointer",
                        transition: "opacity 0.25s ease, filter 0.25s ease",
                        filter: active
                          ? "brightness(1.07) drop-shadow(0 3px 6px rgba(15, 23, 42, 0.18))"
                          : "none",
                      }}
                      onMouseEnter={() => setHoverSlice(i)}
                    />
                  );
                })}
                {donutSegments.map((seg) =>
                  seg.pct >= 6 ? (
                    <text
                      key={`${seg.name}-lbl`}
                      x={seg.labelX}
                      y={seg.labelY}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#FFFFFF"
                      fontSize="10"
                      fontWeight="700"
                      pointerEvents="none"
                    >
                      {seg.pct.toFixed(1)}%
                    </text>
                  ) : null,
                )}
                <text
                  x="110"
                  y="105"
                  textAnchor="middle"
                  fontSize="11"
                  fill="#64748B"
                  fontWeight="600"
                  pointerEvents="none"
                >
                  {hoverSlice !== null && donutSegments[hoverSlice]
                    ? donutSegments[hoverSlice].name
                    : "Total Staff"}
                </text>
                <text
                  x="110"
                  y="125"
                  textAnchor="middle"
                  fontSize="19"
                  fill="#1E293B"
                  fontWeight="700"
                  pointerEvents="none"
                >
                  {hoverSlice !== null && donutSegments[hoverSlice]
                    ? `${donutSegments[hoverSlice].value} (${donutSegments[hoverSlice].pct}%)`
                    : totalDeptHeadcount || empCount}
                </text>
              </svg>

              <div
                className="chart-legend"
                onMouseLeave={() => setHoverSlice(null)}
              >
                {donutSegments.map((seg, i) => (
                  <button
                    key={seg.name}
                    type="button"
                    className="chart-legend-item"
                    style={{
                      opacity:
                        hoverSlice === null || hoverSlice === i ? 1 : 0.6,
                    }}
                    onMouseEnter={() => setHoverSlice(i)}
                  >
                    <span
                      className="legend-dot"
                      style={{ background: seg.color }}
                    />
                    <span>{seg.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Card: TOTAL SALARY BY DEPARTMENT */}
        <div className="card card-pad chart-card">
          <div className="chart-card-head">
            <h2 className="chart-title">TOTAL SALARY BY DEPARTMENT</h2>
            <span
              className="chart-tooltip mono"
              style={{
                opacity: hoverBar !== null && deptSalaries[hoverBar] ? 1 : 0,
              }}
            >
              {hoverBar !== null && deptSalaries[hoverBar]
                ? `${deptSalaries[hoverBar].department}: ${bdt(deptSalaries[hoverBar].disbursed)} Disbursed · ${bdt(deptSalaries[hoverBar].pending)} Pending`
                : "Hover a department"}
            </span>
          </div>

          {payrollQ.isLoading ? (
            <Loading />
          ) : deptSalaries.length === 0 ? (
            <div className="muted small" style={{ padding: "48px 12px", textAlign: "center" }}>
              No salary or pay run data yet.
            </div>
          ) : (
            <div className="bar-chart-wrap">
              <svg
                viewBox="0 0 540 230"
                className="bar-svg"
                role="img"
                aria-label="Total salary by department bar chart"
                onMouseLeave={() => setHoverBar(null)}
              >
                {chartTicks.map((tick) => {
                  const y = 190 - (tick / chartCeiling) * 165;
                  return (
                    <g key={tick}>
                      <line
                        x1="56"
                        y1={y}
                        x2="525"
                        y2={y}
                        stroke="#E2E8F0"
                        strokeDasharray={tick === 0 ? undefined : "3 3"}
                      />
                      <text
                        x="48"
                        y={y + 4}
                        textAnchor="end"
                        fontSize="10"
                        fill="#64748B"
                      >
                        {tick === 0 ? "0" : compactBdt(tick)}
                      </text>
                    </g>
                  );
                })}
                {deptSalaries.map((item, idx) => {
                  const slotW = (525 - 64) / Math.max(deptSalaries.length, 1);
                  const barW = Math.min(18, Math.max(10, (slotW - 14) / 2));
                  const center = 64 + idx * slotW + slotW / 2;
                  const h1 = (item.disbursed / chartCeiling) * 165;
                  const h2 = (item.pending / chartCeiling) * 165;
                  return (
                    <g
                      key={item.department}
                      style={{ cursor: "pointer" }}
                      onMouseEnter={() => setHoverBar(idx)}
                    >
                      <rect
                        x={64 + idx * slotW}
                        y={18}
                        width={slotW}
                        height="196"
                        fill="transparent"
                      />
                      <rect
                        x={center - barW - 2}
                        y={190 - h1}
                        width={barW}
                        height={h1}
                        rx="3"
                        fill="#5B2CE6"
                        opacity={hoverBar === null || hoverBar === idx ? 1 : 0.55}
                        style={{ transition: "opacity 0.2s ease" }}
                      />
                      <rect
                        x={center + 2}
                        y={190 - h2}
                        width={barW}
                        height={h2}
                        rx="3"
                        fill="#F1B44C"
                        opacity={hoverBar === null || hoverBar === idx ? 1 : 0.55}
                        style={{ transition: "opacity 0.2s ease" }}
                      />
                      <text
                        x={center}
                        y="208"
                        textAnchor="middle"
                        fontSize="10"
                        fill="#64748B"
                      >
                        {shortDeptLabel(item.department, deptSalaries.length > 5 ? 9 : 13)}
                      </text>
                    </g>
                  );
                })}
              </svg>

              <div className="chart-legend">
                <span className="chart-legend-item">
                  <span
                    className="legend-dot"
                    style={{ background: "#5B2CE6" }}
                  />
                  <span>Disbursed / Paid</span>
                </span>
                <span className="chart-legend-item">
                  <span
                    className="legend-dot"
                    style={{ background: "#F1B44C" }}
                  />
                  <span>Pending / Committed</span>
                </span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 5. Bottom Activity Row (3-Column Grid) */}
      <section
        className="bottom-activity-grid"
        aria-label="Salary, recent activity and alerts"
      >
        {/* Card 1: Salary by Department */}
        <div className="card card-pad">
          <div className="emp-section-head">
            <h2 className="chart-title">Salary by Department</h2>
            <Link className="btn sm" to="/payroll">
              Payroll
            </Link>
          </div>
          {payrollQ.isLoading ? (
            <Loading />
          ) : deptSalaries.length === 0 ? (
            <div className="muted small" style={{ padding: "16px 0" }}>
              No department salary data yet.
            </div>
          ) : (
            <div className="unit-salary-list">
              {deptSalaries.slice(0, 6).map((row, idx) => (
                <div key={row.department} className="unit-salary-item">
                  <div className="unit-salary-top">
                    <span>{row.department}</span>
                    <strong className="mono" title={bdt(row.amount)}>
                      {compactBdt(row.amount)}
                    </strong>
                  </div>
                  <div className="unit-salary-track" aria-hidden="true">
                    <div
                      className="unit-salary-fill"
                      style={{
                        width: `${maxDeptSalary > 0 ? Math.max(4, Math.round((row.amount / maxDeptSalary) * 100)) : 0}%`,
                        background: CHART_PALETTE[idx % CHART_PALETTE.length],
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Card 2: Recent Activities */}
        <div className="card card-pad">
          <div className="emp-section-head">
            <h2 className="chart-title">Recent Activities</h2>
            <Link className="btn sm" to="/employees">
              View all
            </Link>
          </div>
          {auditQ.isLoading ? (
            <Loading />
          ) : recentActivities.length === 0 ? (
            <div className="muted small" style={{ padding: "16px 0" }}>
              No recent activity recorded yet.
            </div>
          ) : (
            <div className="activity-feed">
              {recentActivities.map((act) => (
                <div key={act.id} className="activity-row">
                  <span
                    className="activity-avatar mono"
                    style={{ background: act.color }}
                  >
                    {initials(act.name)}
                  </span>
                  <div className="activity-copy">
                    <div>
                      <strong>{act.name}</strong>{" "}
                      <span className="muted">{act.action}</span>
                    </div>
                    <div className="muted small">{act.time}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Card 3: Upcoming Leave & Probation Alerts */}
        <div className="card card-pad">
          <div className="emp-section-head">
            <h2 className="chart-title">
              Upcoming Leave &amp; Probation Alerts
            </h2>
          </div>
          <div className="alerts-list">
            {alertsList.map((al) => (
              <div key={al.id} className="alert-row">
                <div className="alert-copy">
                  <div className="actions" style={{ gap: 6 }}>
                    <strong>{al.title}</strong>
                    <Badge tone={al.tone}>{al.badge}</Badge>
                  </div>
                  <div className="muted small">{al.sub}</div>
                </div>
                <div className="alert-menu-wrap">
                  <button
                    type="button"
                    className="btn ghost sm"
                    aria-label={`Actions for ${al.title}`}
                    onClick={() =>
                      setOpenMenuId((cur) => (cur === al.id ? null : al.id))
                    }
                  >
                    ⋯
                  </button>
                  {openMenuId === al.id && (
                    <div className="alert-menu-pop">
                      <Link to={al.to} onClick={() => setOpenMenuId(null)}>
                        {al.actionLabel}
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

const SCOPE_HEADING: Record<DataScope, string> = {
  own: "Overview",
  team: "Team overview",
  department: "Department overview",
  all: "Organisation overview",
};

export function OrgOverview({
  scope,
  showHeading = false,
}: {
  scope: DataScope;
  showHeading?: boolean;
}) {
  const { can } = useAuth();
  const canEmployees = can("employee:read");
  const canDepartments = can("department:read");

  const total = useQuery({
    queryKey: ["dash", "total"],
    enabled: canEmployees,
    queryFn: async () =>
      (await api.get<Page<EmployeeRow>>("/employees", { params: { limit: 1 } }))
        .data.meta.total,
  });
  const probation = useQuery({
    queryKey: ["dash", "probation"],
    enabled: canEmployees,
    queryFn: async () =>
      (
        await api.get<Page<EmployeeRow>>("/employees", {
          params: { limit: 1, employmentType: "probation" },
        })
      ).data.meta.total,
  });
  const notice = useQuery({
    queryKey: ["dash", "notice"],
    enabled: canEmployees,
    queryFn: async () =>
      (
        await api.get<Page<EmployeeRow>>("/employees", {
          params: { limit: 1, status: "on_notice" },
        })
      ).data.meta.total,
  });
  const tree = useQuery({
    queryKey: ["departments", "tree"],
    enabled: canDepartments,
    queryFn: async () =>
      (await api.get<DepartmentNode[]>("/departments/tree")).data,
  });

  if (!canEmployees && !canDepartments) return null;

  const depts = tree.data
    ? flatten(tree.data)
        .filter((d) => d.headcount > 0)
        .sort((a, b) => b.headcount - a.headcount)
    : [];
  const max = Math.max(1, ...depts.map((d) => d.headcount));
  const peopleLabel =
    scope === "team"
      ? "Team members"
      : scope === "department"
        ? "Department employees"
        : "Employees";

  return (
    <section aria-label={SCOPE_HEADING[scope]}>
      {showHeading && (
        <div className="emp-section-head" style={{ marginBottom: 12 }}>
          <div>
            <h2>{SCOPE_HEADING[scope]}</h2>
            <div className="muted small">Visible scope: {label(scope)}</div>
          </div>
          {canEmployees && (
            <Link className="btn sm" to="/employees">
              View directory
            </Link>
          )}
        </div>
      )}
      {canEmployees && (
        <div className="grid cols-3" style={{ marginBottom: 20 }}>
          <Stat title={peopleLabel} value={total.data} to="/employees" />
          <Stat
            title="On probation"
            value={probation.data}
            to="/employees?employmentType=probation"
          />
          <Stat
            title="On notice period"
            value={notice.data}
            to="/employees?status=on_notice"
          />
        </div>
      )}
      {canDepartments && (
        <div className="card card-pad">
          <h2 style={{ marginBottom: 14 }}>Headcount by department</h2>
          {tree.isLoading ? (
            <Loading />
          ) : depts.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              No employees are assigned to departments yet.
            </p>
          ) : (
            <div className="grid" style={{ gap: 10 }}>
              {depts.map((d) => (
                <div
                  key={d.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "190px 1fr 40px",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <span>{d.name}</span>
                  <div
                    style={{
                      background: "var(--primary-soft)",
                      borderRadius: 6,
                      height: 14,
                    }}
                    aria-hidden="true"
                  >
                    <div
                      style={{
                        width: `${(d.headcount / max) * 100}%`,
                        background: "var(--primary)",
                        height: "100%",
                        borderRadius: 6,
                      }}
                    />
                  </div>
                  <span className="mono right">{d.headcount}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Stat({
  title,
  value,
  to,
}: {
  title: string;
  value: number | undefined;
  to: string;
}) {
  return (
    <Link
      to={to}
      className="card stat"
      style={{ color: "inherit", textDecoration: "none", display: "block" }}
    >
      <div className="n mono">{value ?? "–"}</div>
      <div className="l">{title}</div>
    </Link>
  );
}
