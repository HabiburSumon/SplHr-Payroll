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

  it('renders separate Attendance and Leave navigation links and no Audit Log link in Layout', () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { count: 0, byCategory: {} } } as never);
    renderWithAuth(HR_USER, <Layout />);
    expect(screen.queryByText(/Audit log/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Leave & Attendance')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Attendance' })).toHaveAttribute('href', '/attendance');
    expect(screen.getByRole('link', { name: 'Leave' })).toHaveAttribute('href', '/leave');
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

    const origGeo = navigator.geolocation;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (success: PositionCallback) =>
          success({
            coords: { latitude: 23.7985, longitude: 90.3765, accuracy: 12 },
          } as GeolocationPosition),
      },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ display_name: 'Mirpur, Dhaka' }),
    } as Response);

    try {
      renderWithAuth(EMPLOYEE_USER, <LeaveAttendance />);

      // Only 3 top-level tabs: Attendance, Leave, Reports
      const tabs = screen.getAllByRole('tab');
      expect(tabs.map((t) => t.textContent)).toEqual(['Attendance', 'Leave', 'Reports']);

      // Default tab is Attendance: check-in & logs, no leave balances mixed in
      expect(await screen.findByText(/Weekend: Fri & Sat/i)).toBeInTheDocument();
      expect(screen.queryByText(/My Leave Balances/i)).not.toBeInTheDocument();
      expect(await screen.findByText('GPS Verified')).toBeInTheDocument();

      await waitFor(() =>
        expect(screen.getByLabelText('Verified GPS location')).toHaveValue('Mirpur, Dhaka (23.79850, 90.37650)'),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Web Check-In' }));

      await waitFor(() =>
        expect(postSpy).toHaveBeenCalledWith('/leave-attendance/my/check-in', {
          latitude: 23.7985,
          longitude: 90.3765,
          accuracy: 12,
          location: 'Mirpur, Dhaka (23.79850, 90.37650)',
        }),
      );
    } finally {
      fetchSpy.mockRestore();
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: origGeo });
    }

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
          type: 'casual',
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

  it('supports dual-stage HR/Manager -> Admin leave approval with day modification', async () => {
    const leaveReq = {
      id: 'lr-1',
      employeeId: 'emp-1',
      employeeNo: 'SPL-001',
      employeeName: 'Rahim Uddin',
      department: 'Head Office',
      type: 'casual',
      typeLabel: 'Casual Leave',
      fromDate: '2026-12-27',
      toDate: '2026-12-29',
      days: 3,
      requestedDays: 3,
      isHalfDay: false,
      halfDayPeriod: null,
      attachmentUrl: null,
      status: 'pending',
      approvalLevel: 0,
      requiredLevels: 2,
      l1ApprovedBy: null,
      l1ApprovedByName: null,
      l2ApprovedBy: null,
      l2ApprovedByName: null,
      reason: 'Family function',
      approvedBy: null,
      approvedAt: null,
      rejectionReason: null,
      createdAt: '2026-12-24T06:00:00Z',
      updatedAt: '2026-12-24T06:00:00Z',
    };

    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/leave-attendance/leave-requests') {
        return { data: { data: [leaveReq], meta: { page: 1, limit: 15, total: 1, totalPages: 1 } } } as never;
      }
      if (url === '/leave-attendance/leave-requests/delegated') return { data: [] } as never;
      if (url === '/leave-attendance/team-calendar') {
        return { data: { month: '2026-12', from: '2026-12-01', to: '2026-12-31', leaves: [], holidays: [] } } as never;
      }
      if (url === '/leave-attendance/delegations') return { data: [] } as never;
      if (url === '/leave-attendance/leave-types') return { data: [] } as never;
      if (url === '/departments') return { data: [] } as never;
      return { data: [] } as never;
    });
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ data: { ...leaveReq, days: 2, l1ApprovedBy: 'u-hr' } } as never);

    renderWithAuth(
      {
        id: 'u-hr',
        email: 'hr@smart.example',
        employeeId: null,
        photoUrl: null,
        roles: ['HR Executive'],
        permissions: ['leave:read', 'leave:write', 'leave:approve'],
        scope: 'all',
        mustChangePassword: false,
      },
      <LeaveAttendance />,
    );

    expect(await screen.findByText('Awaiting 1st Approval (1/2)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve (1/2)' }));
    expect(await screen.findByText('Stage 1: 1st Approval (1/2)')).toBeInTheDocument();

    const daysInput = screen.getByLabelText(/Approved Days/i);
    fireEvent.change(daysInput, { target: { value: '2' } });
    expect(screen.getByText(/Modified approval:/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('dialog').querySelector('button.primary')!);
    await waitFor(() =>
      expect(patchSpy).toHaveBeenCalledWith(
        '/leave-attendance/leave-requests/lr-1/decision',
        expect.objectContaining({ status: 'approved', approvedDays: 2 }),
      ),
    );
  });

  it('allows custom GM/AGM role with leave:approve to complete Stage 2 final approval', async () => {
    const stage1Done = {
      id: 'lr-2',
      employeeId: 'emp-1',
      employeeNo: 'SPL-001',
      employeeName: 'Rahim Uddin',
      department: 'Head Office',
      type: 'casual',
      typeLabel: 'Casual Leave',
      fromDate: '2026-12-27',
      toDate: '2026-12-29',
      days: 2,
      requestedDays: 3,
      isHalfDay: false,
      halfDayPeriod: null,
      attachmentUrl: null,
      status: 'pending',
      approvalLevel: 1,
      requiredLevels: 2,
      l1ApprovedBy: 'u-hr',
      l1ApprovedByName: 'Nadia Islam (HR Executive)',
      l1ApprovedDays: 2,
      l1Note: 'Approved 2 days',
      l2ApprovedBy: null,
      l2ApprovedByName: null,
      reason: 'Personal',
      approvedBy: null,
      approvedAt: null,
      rejectionReason: null,
      createdAt: '2026-12-24T06:00:00Z',
      updatedAt: '2026-12-24T06:00:00Z',
    };

    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/leave-attendance/leave-requests') {
        return { data: { data: [stage1Done], meta: { page: 1, limit: 15, total: 1, totalPages: 1 } } } as never;
      }
      if (url === '/leave-attendance/leave-requests/delegated') return { data: [] } as never;
      if (url === '/leave-attendance/team-calendar') {
        return { data: { month: '2026-12', from: '2026-12-01', to: '2026-12-31', leaves: [], holidays: [] } } as never;
      }
      if (url === '/leave-attendance/delegations') return { data: [] } as never;
      if (url === '/leave-attendance/leave-types') return { data: [] } as never;
      if (url === '/departments') return { data: [] } as never;
      if (url === '/employees') return { data: { data: [] } } as never;
      return { data: [] } as never;
    });
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ data: { ...stage1Done, status: 'approved', l2ApprovedBy: 'u-gm' } } as never);

    renderWithAuth(
      {
        id: 'u-gm',
        email: 'gm@smart.example',
        employeeId: null,
        photoUrl: null,
        roles: ['GM'],
        permissions: ['leave:approve'],
        scope: 'all',
        mustChangePassword: false,
      },
      <LeaveAttendance />,
    );

    expect(await screen.findByText('Awaiting 2nd Approval (2/2)')).toBeInTheDocument();
    expect(screen.getByText('Nadia Islam (HR Executive)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Final Approve (2/2)' }));
    expect(await screen.findByText('Stage 2: Final Approval (2/2)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Final Approval (2/2)' }));
    await waitFor(() =>
      expect(patchSpy).toHaveBeenCalledWith(
        '/leave-attendance/leave-requests/lr-2/decision',
        expect.objectContaining({ status: 'approved', approvedDays: 2 }),
      ),
    );
  });
});
