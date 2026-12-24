import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Tabs } from '../components/kpi';
import { PageHeader } from '../components/ui';
import AttendanceTab from './leave-attendance/AttendanceTab';
import ReportsDashboardTab from './leave-attendance/ReportsDashboardTab';

type TabId = 'attendance' | 'reports';

export default function Attendance() {
  const { user, can } = useAuth();
  const hasEmployee = !!user?.employeeId;

  const canReadAtt = can('attendance:read');
  const canWriteAtt = can('attendance:write');
  const canApproveAtt = can('attendance:approve');
  const canExportAtt = can('attendance:export') || hasEmployee;
  const isOwnScope = user?.scope === 'own' && !can('attendance:export');
  const isManagerOrHr = user?.scope !== 'own' || canApproveAtt || canWriteAtt;

  const tabs: { id: TabId; label: string }[] = [
    { id: 'attendance', label: 'Attendance' },
    { id: 'reports', label: 'Reports' },
  ];

  const [searchParams] = useSearchParams();
  const paramTab = searchParams.get('tab') as TabId | null;
  const defaultTab: TabId = paramTab === 'reports' ? 'reports' : 'attendance';
  const [tab, setTab] = useState<TabId>(defaultTab);

  useEffect(() => {
    if (paramTab === 'reports' || paramTab === 'attendance') setTab(paramTab);
  }, [paramTab]);

  const activeTab = tabs.some((t) => t.id === tab) ? tab : 'attendance';

  return (
    <div className="grid" style={{ gap: 18 }}>
      <PageHeader
        title="Attendance"
        sub="Web check-ins, daily logs, shifts, holidays, overtime rules, and attendance reports"
      />

      <Tabs tabs={tabs} value={activeTab} onChange={setTab} />

      {activeTab === 'attendance' && (
        <AttendanceTab
          hasEmployee={hasEmployee}
          isManagerOrHr={isManagerOrHr}
          canWriteAtt={canWriteAtt}
          canApproveAtt={canApproveAtt}
        />
      )}

      {activeTab === 'reports' && (
        <ReportsDashboardTab
          scope="attendance"
          canReadAtt={canReadAtt || hasEmployee}
          canExportAtt={canExportAtt}
          canReadLeave={false}
          isOwnScope={isOwnScope}
          ownEmployeeId={user?.employeeId ?? null}
        />
      )}
    </div>
  );
}
