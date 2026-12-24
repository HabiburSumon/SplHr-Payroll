import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Tabs } from '../components/kpi';
import { PageHeader } from '../components/ui';
import PayComponentsTab from './payroll/PayComponentsTab';
import PayrollOverviewTab from './payroll/PayrollOverviewTab';
import PayslipsTab from './payroll/PayslipsTab';
import ReportsTab from './payroll/ReportsTab';
import SalaryStructuresTab from './payroll/SalaryStructuresTab';

export type PayrollSection = 'runs' | 'structures' | 'components' | 'payslips' | 'reports';

const SECTION_PATH: Record<PayrollSection, string> = {
  runs: '/payroll',
  structures: '/payroll/structures',
  components: '/payroll/components',
  payslips: '/payroll/payslips',
  reports: '/payroll/reports',
};

export default function Payroll({ section }: { section: PayrollSection }) {
  const { user, can } = useAuth();
  const nav = useNavigate();

  const isOwnOnly = user?.scope === 'own';
  const tabs: { id: PayrollSection; label: string }[] = isOwnOnly
    ? [{ id: 'payslips', label: 'My Payslips' }]
    : [
        { id: 'runs', label: 'Overview / Pay Runs' },
        { id: 'structures', label: 'Salary Structures' },
        { id: 'components', label: 'Pay Components' },
        { id: 'payslips', label: 'Payslips' },
        ...(can('payroll:export') ? [{ id: 'reports' as const, label: 'Reports & Exports' }] : []),
      ];

  const activeSection: PayrollSection = isOwnOnly ? 'payslips' : tabs.some((t) => t.id === section) ? section : 'runs';

  return (
    <div className="grid" style={{ gap: 18 }}>
      <PageHeader
        title={isOwnOnly ? 'My Payslips' : 'Payroll'}
        sub={
          isOwnOnly
            ? 'View, print, and download your monthly salary payslips.'
            : 'Manage salary structures, pay components, monthly pay runs, payslips, and official Smart Properties Limited exports.'
        }
      />

      {tabs.length > 1 && (
        <Tabs
          tabs={tabs}
          value={activeSection}
          onChange={(next) => nav(SECTION_PATH[next])}
        />
      )}

      {activeSection === 'runs' && <PayrollOverviewTab />}
      {activeSection === 'structures' && <SalaryStructuresTab />}
      {activeSection === 'components' && <PayComponentsTab />}
      {activeSection === 'payslips' && <PayslipsTab isOwnOnly={isOwnOnly} />}
      {activeSection === 'reports' && <ReportsTab />}
    </div>
  );
}
