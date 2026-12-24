import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, test, vi } from 'vitest';
import { LetterheadPreview } from '../export/letterhead/LetterheadPreview';
import { SMART_PROPERTIES_PAD } from '../export/letterhead/smartPropertiesPad';
import ReportsTab from './payroll/ReportsTab';

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'u1',
      email: 'admin@example.com',
      employeeId: null,
      roles: ['Super Admin'],
      permissions: ['payroll:read', 'payroll:write', 'payroll:approve', 'payroll:export', 'org:read'],
      scope: 'all',
      mustChangePassword: false,
    },
    can: () => true,
  }),
}));

vi.mock('../lib/hooks', () => ({
  useBusinesses: () => ({ data: [{ id: 'b1', code: 'SPL', name: 'Smart Properties Limited', isActive: true, headcount: 14, units: [] }] }),
  useDepartments: () => ({ data: [{ id: 'd1', code: 'HO', name: 'Head Office', parentId: null, headEmployeeId: null, costCenter: null, isActive: true }] }),
  useDebounced: (v: string) => v,
  useEmployeeOptions: () => ({ data: [] }),
  useGrades: () => ({ data: [] }),
}));

describe('Smart Properties Letterhead & Payroll UI', () => {
  test('renders official SPL letterhead header and 2-line footer, and hides them in plain mode', () => {
    const { rerender } = render(
      <LetterheadPreview plain={false}>
        <div>Payslip body</div>
      </LetterheadPreview>,
    );
    expect(screen.getByText(SMART_PROPERTIES_PAD.companyName)).toBeInTheDocument();
    expect(screen.getByText(SMART_PROPERTIES_PAD.tagline)).toBeInTheDocument();
    expect(screen.getByText(SMART_PROPERTIES_PAD.footerLine1)).toBeInTheDocument();
    expect(screen.getByText(SMART_PROPERTIES_PAD.footerLine2)).toBeInTheDocument();

    rerender(
      <LetterheadPreview plain>
        <div>Payslip body</div>
      </LetterheadPreview>,
    );
    expect(screen.queryByText(SMART_PROPERTIES_PAD.footerLine1)).not.toBeInTheDocument();
  });

  test('ReportsTab toggles letterhead mode and shows all export formats', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ReportsTab />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export DOCX' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Styled Excel (.xlsx)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Raw Excel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Raw CSV' })).toBeInTheDocument();

    const toggle = screen.getByRole('checkbox');
    expect(toggle).toBeChecked();
    expect(screen.getByText(SMART_PROPERTIES_PAD.footerLine1)).toBeInTheDocument();

    await userEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(screen.queryByText(SMART_PROPERTIES_PAD.footerLine1)).not.toBeInTheDocument();
  });
});
