import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../api/client';
import type { Me } from '../api/types';
import Layout from '../components/Layout';
import LeaveAttendance from './LeaveAttendance';

const mockUseAuth = vi.fn();
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

function renderWithAuth(user: Me, ui: React.ReactElement) {
  mockUseAuth.mockReturnValue({
    status: 'authenticated',
    user,
    can: (...codes: string[]) => codes.every((c) => user.permissions.includes(c)),
    logout: vi.fn(),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const EMPLOYEE_USER: Me = {
  id: 'u-emp',
  email: 'hana@smart.example',
  employeeId: 'emp-1',
  photoUrl: null,
  roles: ['Employee'],
  permissions: ['employee:read', 'leave:read', 'attendance:read'],
  scope: 'own',
  mustChangePassword: false,
};

const HR_USER: Me = {
  id: 'u-hr',
  email: 'hr@smart.example',
  employeeId: 'emp-hr',
  photoUrl: null,
  roles: ['HR Manager'],
  permissions: [
    'employee:read',
    'leave:read',
    'leave:write',
    'leave:approve',
    'leave:export',
    'attendance:read',
    'attendance:write',
    'attendance:approve',
    'attendance:export',
    'department:read',
    'designation:read',
  ],
  scope: 'all',
  mustChangePassword: false,
};

describe('LeaveAttendance & Audit Removal', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not render Audit Log navigation link in Layout', () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { count: 0, byCategory: {} } } as never);
    renderWithAuth(HR_USER, <Layout />);
    expect(screen.queryByText(/Audit log/i)).not.toBeInTheDocument();
    expect(screen.getByText('Leave & Attendance')).toBeInTheDocument();
  });

  it('separates Attendance and Leave into distinct clean tabs for employees with Fri & Sat weekend', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/leave-attendance/my/attendance') {
        return { data: { data: [], meta: { page: 1, limit: 40, total: 0, totalPages: 0 } } } as never;
      }
      if (url === '/leave-attendance/my/leave-balances') {
        return {
          data: [
            {
              id: 'b-1',
              employeeId: 'emp-1',
              year: 2026,
              type: 'annual',
              typeLabel: 'Annual Leave',
              entitled: 18,
              carriedForward: 2,
              taken: 3,
              balance: 17,
            },
          ],
        } as never;
      }
      if (url === '/leave-attendance/my/leave-requests') {
        return { data: { data: [], meta: { page: 1, limit: 30, total: 0, totalPages: 0 } } } as never;
      }
      if (url === '/leave-attendance/leave-types') {
        return { data: [] } as never;
      }
      return { data: [] } as never;
    });

    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ data: { id: 'new-1' } } as never);

    renderWithAuth(EMPLOYEE_USER, <LeaveAttendance />);

    // Only 3 top-level tabs: Attendance, Leave, Reports
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Attendance', 'Leave', 'Reports']);

    // Default tab is Attendance: check-in & logs, no leave balances mixed in
    expect(await screen.findByText(/Weekend: Fri & Sat/i)).toBeInTheDocument();
    expect(screen.queryByText(/My Leave Balances/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Check-in location'), { target: { value: 'Dhaka HQ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Web Check-In' }));

    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/leave-attendance/my/check-in', { location: 'Dhaka HQ' }),
    );

    // Switch to Leave tab: leave balances & requests only
    fireEvent.click(screen.getByRole('tab', { name: 'Leave' }));

    expect(await screen.findByText('Annual Leave')).toBeInTheDocument();
    expect(screen.getByText('17')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Apply Leave' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Apply for half day/i));
    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));

    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith(
        '/leave-attendance/my/leave-requests',
        expect.objectContaining({
          type: 'annual',
          isHalfDay: true,
          halfDayPeriod: 'first_half',
        }),
      ),
    );
  });

  it('allows regular employees to select exact dates or ranges and export their attendance report', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/leave-attendance/reports') {
        return {
          data: {
            title: 'My Attendance',
            headers: ['Date', 'Status', 'Work Hrs'],
            widths: [12, 12, 10],
            rows: [['2026-12-09', 'present', 8]],
          },
        } as never;
      }
      if (url.startsWith('/leave-attendance/my/')) {
        return { data: { data: [], meta: { page: 1, limit: 40, total: 0, totalPages: 0 } } } as never;
      }
      return { data: [] } as never;
    });

    renderWithAuth(EMPLOYEE_USER, <LeaveAttendance />);

    fireEvent.click(await screen.findByRole('tab', { name: 'Reports' }));

    expect(await screen.findByText('Personal Report (Own Attendance & Leave)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export Excel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Date Selection Mode'), { target: { value: 'range' } });
    expect(screen.getByLabelText('From Date (Start: YYYY-MM-DD)')).toBeInTheDocument();
    expect(screen.getByLabelText('To Date (End: YYYY-MM-DD)')).toBeInTheDocument();

    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith(
        '/leave-attendance/reports',
        expect.objectContaining({ params: expect.objectContaining({ employeeId: 'emp-1' }) }),
      ),
    );
  });

  it('shows Attendance, Leave & Reports tabs for HR with Excel and PDF exports for all or single employee', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/leave-attendance/reports') {
        return {
          data: {
            title: 'Monthly Summary',
            headers: ['Emp No', 'Name', 'Present'],
            widths: [14, 24, 12],
            rows: [['STBL-001', 'Tariq Rahman', 22]],
          },
        } as never;
      }
      if (url === '/employees') {
        return { data: { data: [], meta: { page: 1, limit: 100, total: 0, totalPages: 0 } } } as never;
      }
      if (url.startsWith('/leave-attendance/my/') || url === '/leave-attendance/leave-requests') {
        return { data: { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } } } as never;
      }
      return { data: [] } as never;
    });

    renderWithAuth(HR_USER, <LeaveAttendance />);

    const reportsTab = await screen.findByRole('tab', { name: 'Reports' });
    fireEvent.click(reportsTab);

    expect(await screen.findByText('Monthly Summary')).toBeInTheDocument();
    expect(screen.getByText('Tariq Rahman')).toBeInTheDocument();
    expect(screen.getByLabelText('Employee (All or Individual)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export Excel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeInTheDocument();
  });
});
