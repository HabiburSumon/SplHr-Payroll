import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Tabs } from '../components/kpi';
import { PageHeader } from '../components/ui';
import AttendanceTab from './leave-attendance/AttendanceTab';
import LeaveTab from './leave-attendance/LeaveTab';
import ReportsDashboardTab from './leave-attendance/ReportsDashboardTab';

type TabId = 'attendance' | 'leave' | 'reports';

export default function LeaveAttendance() {
  const { user, can } = useAuth();
  const hasEmployee = !!user?.employeeId;

  const isAdmin =
    !!user?.roles?.some((r) => /^(super\s*admin|admin)$/i.test(r.trim())) || can('role:write');
  const canReadLeave = can('leave:read') || can('leave:approve') || isAdmin;
  const canWriteLeave = can('leave:write');
  const canApproveLeave = can('leave:approve') || isAdmin;
  const canReadAtt = can('attendance:read');
  const canWriteAtt = can('attendance:write');
  const canApproveAtt = can('attendance:approve');
  const canExportAtt = can('attendance:export') || can('leave:export') || hasEmployee;
  const isOwnScope = user?.scope === 'own' && !can('attendance:export') && !can('leave:export') && !canApproveLeave;
  const isManagerOrHr = user?.scope !== 'own' || canApproveLeave || canApproveAtt || canWriteAtt || canWriteLeave || isAdmin;

  const tabs: { id: TabId; label: string }[] = [
    ...(hasEmployee || canReadAtt || canWriteAtt || canApproveAtt ? [{ id: 'attendance' as const, label: 'Attendance' }] : []),
    ...(hasEmployee || canReadLeave || canWriteLeave || canApproveLeave ? [{ id: 'leave' as const, label: 'Leave' }] : []),
    ...(canReadAtt || canReadLeave || hasEmployee ? [{ id: 'reports' as const, label: 'Reports' }] : []),
  ];

  const [searchParams] = useSearchParams();
  const paramTab = searchParams.get('tab') as TabId | null;
  const defaultTab: TabId = paramTab && tabs.some((t) => t.id === paramTab) ? paramTab : tabs[0]?.id ?? 'attendance';
  const [tab, setTab] = useState<TabId>(defaultTab);
  useEffect(() => {
    if (paramTab && tabs.some((t) => t.id === paramTab)) setTab(paramTab);
  }, [paramTab]);
  const activeTab = tabs.some((t) => t.id === tab) ? tab : defaultTab;

  return (
    <div className="grid" style={{ gap: 18 }}>
      <PageHeader
        title="Leave & Attendance"
        sub="Separate attendance check-ins & logs, yearly leave management (Fri & Sat weekend), and reports"
      />

      {tabs.length > 1 && <Tabs tabs={tabs} value={activeTab} onChange={setTab} />}

      {activeTab === 'attendance' && (
        <AttendanceTab
          hasEmployee={hasEmployee}
          isManagerOrHr={isManagerOrHr}
          canWriteAtt={canWriteAtt}
          canApproveAtt={canApproveAtt}
        />
      )}

      {activeTab === 'leave' && (
        <LeaveTab
          hasEmployee={hasEmployee}
          isManagerOrHr={isManagerOrHr}
          canApproveLeave={canApproveLeave}
          canWriteLeave={canWriteLeave}
          isAdmin={isAdmin}
          currentUserId={user?.id ?? ''}
        />
      )}

      {activeTab === 'reports' && (
        <ReportsDashboardTab
          canReadAtt={canReadAtt || hasEmployee}
          canExportAtt={canExportAtt}
          canReadLeave={canReadLeave}
          isOwnScope={isOwnScope}
          ownEmployeeId={user?.employeeId ?? null}
        />
      )}
    </div>
  );
}
