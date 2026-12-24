import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Tabs } from '../components/kpi';
import { PageHeader } from '../components/ui';
import LeaveTab from './leave-attendance/LeaveTab';
import ReportsDashboardTab from './leave-attendance/ReportsDashboardTab';

type TabId = 'leave' | 'reports';

export default function Leave() {
  const { user, can } = useAuth();
  const hasEmployee = !!user?.employeeId;

  const isAdmin =
    !!user?.roles?.some((r) => /^(super\s*admin|admin)$/i.test(r.trim())) || can('role:write');
  const canReadLeave = can('leave:read') || can('leave:approve') || isAdmin;
  const canWriteLeave = can('leave:write');
  const canApproveLeave = can('leave:approve') || isAdmin;
  const canExportLeave = can('leave:export') || hasEmployee;
  const isOwnScope = user?.scope === 'own' && !can('leave:export') && !canApproveLeave;
  const isManagerOrHr = user?.scope !== 'own' || canApproveLeave || canWriteLeave || isAdmin;

  const tabs: { id: TabId; label: string }[] = [
    { id: 'leave', label: 'Leave' },
    { id: 'reports', label: 'Reports' },
  ];

  const [searchParams] = useSearchParams();
  const paramTab = searchParams.get('tab') as TabId | null;
  const defaultTab: TabId = paramTab === 'reports' ? 'reports' : 'leave';
  const [tab, setTab] = useState<TabId>(defaultTab);

  useEffect(() => {
    if (paramTab === 'reports' || paramTab === 'leave') setTab(paramTab);
  }, [paramTab]);

  const activeTab = tabs.some((t) => t.id === tab) ? tab : 'leave';

  return (
    <div className="grid" style={{ gap: 18 }}>
      <PageHeader
        title="Leave"
        sub="Yearly leave balances, applications, approvals, team calendar, policies, and leave reports (Fri & Sat weekend)"
      />

      <Tabs tabs={tabs} value={activeTab} onChange={setTab} />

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
          scope="leave"
          canReadAtt={canReadLeave || hasEmployee}
          canExportAtt={canExportLeave}
          canReadLeave={canReadLeave}
          isOwnScope={isOwnScope}
          ownEmployeeId={user?.employeeId ?? null}
        />
      )}
    </div>
  );
}
