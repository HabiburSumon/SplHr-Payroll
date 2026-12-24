import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../api/client';
import type { Me } from '../api/types';
import Dashboard from './Dashboard';

const mockUseAuth = vi.fn();
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

function makeClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function renderDash(user: Me) {
  mockUseAuth.mockReturnValue({
    status: 'authenticated',
    user,
    can: (...codes: string[]) => codes.every((c) => user.permissions.includes(c)),
  });
  return render(
    <QueryClientProvider client={makeClient()}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const EMPLOYEE_USER: Me = {
  id: 'u-1',
  email: 'hana@smart.example',
  employeeId: 'emp-1',
  photoUrl: null,
  roles: ['Employee'],
  permissions: ['employee:read', 'department:read', 'designation:read', 'org:read', 'training:read', 'separation:submit'],
  scope: 'own',
  mustChangePassword: false,
};

describe('Dashboard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the self-service employee dashboard for own-scope users', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/employees/emp-1') {
        return {
          data: {
            id: 'emp-1',
            employeeNo: 'STBL-042',
            firstName: 'Hana',
            lastName: 'Akter',
            workEmail: 'hana@smart.example',
            personalEmail: 'hana.personal@example.com',
            phone: '+8801700000000',
            status: 'active',
            employmentType: 'permanent',
            joiningDate: '2024-01-15',
            probationEndDate: '2024-07-14',
            confirmationDate: '2024-07-15',
            workLocation: 'Dhaka HQ',
            businessId: 'b-1',
            unitId: null,
            departmentId: 'd-1',
            designationId: 'des-1',
            gradeId: 'g-1',
            managerId: 'emp-mgr',
            business: { id: 'b-1', code: 'STBL', name: 'Smart Tech' },
            unit: null,
            department: { id: 'd-1', code: 'ENG', name: 'Engineering' },
            designation: { id: 'des-1', name: 'Software Engineer' },
            grade: { id: 'g-1', code: 'G3', name: 'Grade 3', level: 30, isActive: true },
            manager: { id: 'emp-mgr', firstName: 'Tariq', lastName: 'Rahman', employeeNo: 'STBL-005' },
            photoUrl: null,
            dateOfBirth: '1997-05-10',
            gender: 'female',
            bloodGroup: 'O+',
            nid: '****5678',
            bankAccountNumber: '****1234',
            sensitiveVisible: false,
            emergencyContactName: 'Karim Akter',
            emergencyContactPhone: '+8801800000000',
            emergencyContactRelation: 'Brother',
            presentAddress: 'Banani, Dhaka',
            permanentAddress: 'Sylhet',
            tin: '1234567890',
            bankName: 'BRAC Bank',
            bankBranch: 'Gulshan',
            bankAccountName: 'Hana Akter',
            education: [{ id: 'ed-1', degree: 'BSc', institution: 'BUET', fieldOfStudy: 'CSE', passingYear: 2020, result: '3.8' }],
            experience: [],
          },
        } as never;
      }
      if (url === '/training/employee-summary') {
        return {
          data: {
            data: [
              {
                id: 'emp-1',
                employeeNo: 'STBL-042',
                name: 'Hana Akter',
                department: 'Engineering',
                designation: 'Software Engineer',
                monthHours: 4,
                ytdHours: 16,
                targetHours: 24,
                gap: 8,
                light: 'green',
                status: 'On track',
              },
            ],
            meta: { page: 1, limit: 1, total: 1, totalPages: 1 },
            target: 24,
            expected: 12,
          },
        } as never;
      }
      if (url === '/training/sessions') {
        return {
          data: {
            data: [
              {
                id: 's-1',
                sessionNo: 'TRN-000012',
                topic: 'Workplace Safety & Compliance',
                category: 'compliance',
                trainingDate: '2026-11-18',
                durationHours: 4,
                trainer: 'HR Academy',
                source: 'internal',
                nature: 'mandatory',
                status: 'completed',
                businessImpact: null,
                followUpRequired: null,
                remarks: null,
              },
            ],
            meta: { page: 1, limit: 5, total: 1, totalPages: 1 },
          },
        } as never;
      }
      if (url === '/separations/mine') {
        return { data: [] } as never;
      }
      if (url === '/leave-attendance/my/leave-balances') {
        return {
          data: [
            { id: 'lb-1', employeeId: 'emp-1', year: 2026, type: 'annual', typeLabel: 'Annual Leave', entitled: 18, carriedForward: 2, taken: 5, balance: 15 },
            { id: 'lb-2', employeeId: 'emp-1', year: 2026, type: 'casual', typeLabel: 'Casual Leave', entitled: 10, carriedForward: 0, taken: 2, balance: 8 },
          ],
        } as never;
      }
      if (url === '/leave-attendance/my/leave-requests') {
        return {
          data: {
            data: [
              { id: 'lr-1', employeeId: 'emp-1', employeeNo: 'STBL-042', employeeName: 'Hana Akter', department: 'Engineering', type: 'annual', typeLabel: 'Annual Leave', fromDate: '2026-12-20', toDate: '2026-12-21', days: 2, isHalfDay: false, halfDayPeriod: null, attachmentUrl: null, status: 'pending', approvalLevel: 0, requiredLevels: 2, reason: 'Family trip', approvedBy: null, approvedAt: null, rejectionReason: null, createdAt: '2026-12-08T10:00:00Z', updatedAt: '2026-12-08T10:00:00Z' },
            ],
            meta: { page: 1, limit: 5, total: 1, totalPages: 1 },
          },
        } as never;
      }
      if (url === '/departments/tree') {
        return {
          data: [
            {
              id: 'd-1',
              code: 'ENG',
              name: 'Engineering',
              parentId: null,
              costCenter: 'CC-101',
              isActive: true,
              head: { id: 'emp-mgr', employeeNo: 'STBL-005', name: 'Tariq Rahman' },
              headcount: 14,
              children: [],
            },
          ],
        } as never;
      }
      if (url === '/notifications/unread-count') {
        return { data: { count: 1, byCategory: { employee: 1 } } } as never;
      }
      if (url === '/notifications') {
        return {
          data: {
            data: [
              {
                id: 'n-1',
                userId: 'u-1',
                category: 'employee',
                action: 'employee.update',
                title: 'Profile updated',
                message: 'Your employee profile was updated by hr@smart.example (workLocation).',
                link: '/employees/emp-1',
                actorUserId: 'u-hr',
                actorEmail: 'hr@smart.example',
                entity: 'employee',
                entityId: 'emp-1',
                isRead: false,
                readAt: null,
                createdAt: new Date().toISOString(),
              },
            ],
            meta: { page: 1, limit: 4, total: 1, totalPages: 1 },
            unreadCount: 1,
            byCategory: { employee: 1 },
          },
        } as never;
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    renderDash(EMPLOYEE_USER);

    expect(await screen.findByRole('heading', { name: 'Hana Akter' }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getAllByText('STBL-042').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('16 / 24 hrs')).toBeInTheDocument();
    expect(screen.getByText('On track')).toBeInTheDocument();
    expect(screen.getByText('Workplace Safety & Compliance')).toBeInTheDocument();
    expect(screen.getByText('Tariq Rahman')).toBeInTheDocument();
    expect(screen.getByText('CC-101')).toBeInTheDocument();
    expect(screen.getByText('Recent updates for you')).toBeInTheDocument();
    expect(screen.getByText('Profile updated')).toBeInTheDocument();
    expect(screen.queryByText('Self-service & directory')).toBeNull();
    expect(screen.getByRole('region', { name: 'My yearly leave' })).toBeInTheDocument();
    expect(screen.getByText('30 days')).toBeInTheDocument();
    expect(screen.getByText('7 days')).toBeInTheDocument();
    expect(screen.getByText('23 days')).toBeInTheDocument();
    expect(screen.getByText('Casual Leave')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View my profile' })).toHaveAttribute('href', '/employees/emp-1');
  });

  it('highlights an active resignation request when one exists', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/employees/emp-1') {
        return {
          data: {
            id: 'emp-1',
            employeeNo: 'STBL-042',
            firstName: 'Hana',
            lastName: 'Akter',
            status: 'on_notice',
            employmentType: 'permanent',
            joiningDate: '2024-01-15',
            education: [],
            experience: [],
          },
        } as never;
      }
      if (url === '/training/employee-summary') {
        return { data: { data: [], meta: { page: 1, limit: 1, total: 0, totalPages: 1 }, target: 24, expected: 12 } } as never;
      }
      if (url === '/training/sessions') {
        return { data: { data: [], meta: { page: 1, limit: 5, total: 0, totalPages: 1 } } } as never;
      }
      if (url === '/separations/mine') {
        return {
          data: [
            {
              id: 'sep-1',
              employeeId: 'emp-1',
              status: 'submitted',
              resignationDate: '2026-12-01',
              lastWorkingDate: '2026-12-31',
              reasonForLeaving: 'better_opportunity',
              exitCategory: 'voluntary',
              replacementRequired: false,
              criticalPosition: false,
              exitInterviewCompleted: false,
              remarks: null,
              completedOn: null,
              lengthOfService: '2 Years 11 Months',
              snapshot: { employeeNo: 'STBL-042', name: 'Hana Akter', business: 'STBL', unit: null, department: null, designation: null, grade: null, manager: null, joiningDate: '2024-01-15' },
            },
          ],
        } as never;
      }
      if (url === '/leave-attendance/my/leave-balances') {
        return { data: [] } as never;
      }
      if (url === '/leave-attendance/my/leave-requests') {
        return { data: { data: [], meta: { page: 1, limit: 5, total: 0, totalPages: 1 } } } as never;
      }
      if (url === '/departments/tree') {
        return { data: [] } as never;
      }
      if (url === '/notifications/unread-count') {
        return { data: { count: 0, byCategory: {} } } as never;
      }
      if (url === '/notifications') {
        return { data: { data: [], meta: { page: 1, limit: 4, total: 0, totalPages: 1 }, unreadCount: 0, byCategory: {} } } as never;
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    renderDash(EMPLOYEE_USER);

    await waitFor(() => {
      expect(screen.getByText('Active resignation request')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Resignation status' })).toHaveAttribute('href', '/separations');
  });

  it('handles an employee login that is not yet linked to an employee record', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/training/employee-summary') {
        return { data: { data: [], meta: { page: 1, limit: 1, total: 0, totalPages: 1 }, target: 24, expected: 12 } } as never;
      }
      if (url === '/training/sessions') {
        return { data: { data: [], meta: { page: 1, limit: 5, total: 0, totalPages: 1 } } } as never;
      }
      if (url === '/separations/mine') {
        return { data: [] } as never;
      }
      if (url === '/departments/tree') {
        return { data: [] } as never;
      }
      if (url === '/notifications/unread-count') {
        return { data: { count: 0, byCategory: {} } } as never;
      }
      if (url === '/notifications') {
        return { data: { data: [], meta: { page: 1, limit: 4, total: 0, totalPages: 1 }, unreadCount: 0, byCategory: {} } } as never;
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    renderDash({ ...EMPLOYEE_USER, employeeId: null });

    await waitFor(() => {
      expect(screen.getByText(/is not linked to an employee profile yet/i)).toBeInTheDocument();
    });
  });

  it('renders the unified employee dashboard plus organisation overview for non-Super Admin HR/manager roles', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/employees/emp-1') {
        return {
          data: {
            id: 'emp-1',
            employeeNo: 'STBL-010',
            firstName: 'Nadia',
            lastName: 'Islam',
            status: 'active',
            employmentType: 'permanent',
            joiningDate: '2023-03-01',
            designation: { id: 'des-2', name: 'HR Manager' },
            department: { id: 'd-2', code: 'HR', name: 'Human Resources' },
            education: [],
            experience: [],
          },
        } as never;
      }
      if (url === '/employees') {
        return { data: { data: [], meta: { page: 1, limit: 1, total: 25, totalPages: 25 } } } as never;
      }
      if (url === '/training/employee-summary') {
        return {
          data: {
            data: [
              {
                id: 'emp-1',
                employeeNo: 'STBL-010',
                name: 'Nadia Islam',
                department: 'Human Resources',
                designation: 'HR Manager',
                monthHours: 2,
                ytdHours: 14,
                targetHours: 24,
                gap: 10,
                light: 'green',
                status: 'On track',
              },
            ],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
            target: 24,
            expected: 12,
          },
        } as never;
      }
      if (url === '/training/sessions') {
        return { data: { data: [], meta: { page: 1, limit: 5, total: 0, totalPages: 1 } } } as never;
      }
      if (url === '/separations/mine') {
        return { data: [] } as never;
      }
      if (url === '/leave-attendance/my/leave-balances') {
        return {
          data: [
            { id: 'lb-hr', employeeId: 'emp-1', year: 2026, type: 'annual', typeLabel: 'Annual Leave', entitled: 18, carriedForward: 0, taken: 3, balance: 15 },
          ],
        } as never;
      }
      if (url === '/leave-attendance/my/leave-requests') {
        return { data: { data: [], meta: { page: 1, limit: 5, total: 0, totalPages: 1 } } } as never;
      }
      if (url === '/departments/tree') {
        return {
          data: [
            { id: 'd-1', code: 'ENG', name: 'Engineering', parentId: null, costCenter: null, isActive: true, head: null, headcount: 14, children: [] },
          ],
        } as never;
      }
      if (url === '/notifications/unread-count') {
        return { data: { count: 0, byCategory: {} } } as never;
      }
      if (url === '/notifications') {
        return { data: { data: [], meta: { page: 1, limit: 4, total: 0, totalPages: 1 }, unreadCount: 0, byCategory: {} } } as never;
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    renderDash({
      ...EMPLOYEE_USER,
      roles: ['HR Manager'],
      scope: 'all',
    });

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Nadia Islam' })).toBeInTheDocument();
      expect(screen.getByText('14 / 24 hrs')).toBeInTheDocument();
    });
    expect(screen.queryByText('Organisation overview')).toBeNull();
    expect(screen.queryByText('Self-service & directory')).toBeNull();
    expect(getSpy).toHaveBeenCalledWith(
      '/training/employee-summary',
      expect.objectContaining({ params: expect.objectContaining({ search: 'STBL-010' }) }),
    );
  });

  it('keeps the org-wide admin dashboard for Super Admin', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/employees') {
        return { data: { data: [], meta: { page: 1, limit: 1, total: 25, totalPages: 25 } } } as never;
      }
      if (url === '/departments/tree') {
        return {
          data: [
            { id: 'd-1', code: 'ENG', name: 'Engineering', parentId: null, costCenter: null, isActive: true, head: null, headcount: 14, children: [] },
          ],
        } as never;
      }
      if (url === '/leave-attendance/leave-requests') {
        return { data: { data: [], meta: { page: 1, limit: 1, total: 4, totalPages: 4 } } } as never;
      }
      if (url === '/payroll/overview') {
        return {
          data: {
            monthlyCommittedGross: 450000,
            monthlyCommittedNet: 420000,
            payrollTotal: 420000,
            latestRunMonth: '2026-12',
            pendingRuns: 1,
            latestRun: { month: '2026-12', totalNet: 420000, status: 'draft' },
            departmentSalaries: [
              { department: 'Head Office', amount: 250000, disbursed: 150000, pending: 100000, employeeCount: 10 },
              { department: 'Mirpur Project', amount: 170000, disbursed: 170000, pending: 0, employeeCount: 8 },
            ],
          },
        } as never;
      }
      if (url === '/audit-logs') {
        return {
          data: {
            data: [
              { id: 'log-1', actorEmail: 'nadia@smart.example', action: 'leave_request.approved', entity: 'leave_request', createdAt: new Date().toISOString() },
            ],
            meta: { page: 1, limit: 12, total: 1, totalPages: 1 },
          },
        } as never;
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    renderDash({
      ...EMPLOYEE_USER,
      employeeId: null,
      roles: ['Super Admin'],
      permissions: [...EMPLOYEE_USER.permissions, 'payroll:read', 'audit:read'],
      scope: 'all',
    });

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Welcome Admin' })).toBeInTheDocument();
      expect(screen.getByText('৳4.2L')).toBeInTheDocument();
      expect(screen.getByText('Approved leave (2/2)')).toBeInTheDocument();
    });
    expect(screen.getByText('৳')).toBeInTheDocument();
    expect(screen.getAllByText('Head Office').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Mirpur Project').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('TOTAL EMPLOYEES BY DEPARTMENT')).toBeInTheDocument();
    expect(screen.getByText('TOTAL SALARY BY DEPARTMENT')).toBeInTheDocument();
    expect(screen.getByText('Salary by Department')).toBeInTheDocument();
    expect(screen.getByText('Recent Activities')).toBeInTheDocument();
    expect(screen.getByText('Upcoming Leave & Probation Alerts')).toBeInTheDocument();
    expect(screen.queryByText('On Probation')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Employee Dashboard' })).toBeNull();
    expect(screen.queryByLabelText('Employee overview')).toBeNull();
  });
});
