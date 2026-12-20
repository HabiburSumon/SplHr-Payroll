import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../api/client';
import type { Me } from '../api/types';
import Movements from './Movements';

const mockUseAuth = vi.fn();
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

function renderMovements(user: Me) {
  mockUseAuth.mockReturnValue({
    status: 'authenticated',
    user,
    can: (...codes: string[]) => codes.every((c) => user.permissions.includes(c)),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Movements />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const EMPLOYEE_USER: Me = {
  id: 'u-emp',
  email: 'hana@smart.example',
  employeeId: 'emp-1',
  photoUrl: null,
  roles: ['Employee'],
  permissions: ['movement:read', 'movement:write', 'movement:export'],
  scope: 'own',
  mustChangePassword: false,
};

const HR_USER: Me = {
  id: 'u-hr',
  email: 'hr@smart.example',
  employeeId: 'emp-hr',
  photoUrl: null,
  roles: ['HR Manager'],
  permissions: ['movement:read', 'movement:write', 'movement:export', 'department:read', 'designation:read', 'employee:read'],
  scope: 'all',
  mustChangePassword: false,
};

describe('Movements & Conveyance Tracker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('auto-fills employee details, applies designation transport modes & office vehicle zero rule, and submits multi-row logs directly', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/movements/context') {
        return {
          data: {
            employee: {
              id: 'emp-1',
              employeeNo: 'STBL-042',
              name: 'Hana Akter',
              designationId: 'des-exec',
              designation: 'Executive',
              departmentId: 'd-1',
              department: 'Engineering',
              projectName: 'Engineering',
            },
            policy: {
              tierName: 'Sr. Executive to Executive / Sr. Engineer to Project Engineer / Asst. PE',
              allowedModes: ['Bus', 'Rickshaw', 'Autorickshaw'],
            },
            extraDeviationModes: ['Bike', 'Ride-share'],
            projects: ['Engineering', 'Head Office', 'Mirpur Project'],
          },
        } as never;
      }
      if (url === '/movements/summary') {
        return { data: { period: '2026-12', grandTotal: 0, rows: [] } } as never;
      }
      if (url === '/movements') {
        return { data: { data: [], meta: { page: 1, limit: 15, total: 0, totalPages: 0 } } } as never;
      }
      return { data: [] } as never;
    });

    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ data: { id: 'ml-1' } } as never);

    renderMovements(EMPLOYEE_USER);

    fireEvent.click(await screen.findByRole('button', { name: '+ Log Movement' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    // Auto-filled employee metadata + designation policy
    expect(await screen.findByText(/Hana Akter \(STBL-042\)/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('Engineering')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bus' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rickshaw' })).toBeInTheDocument();

    // Fill Row 1: H/O -> IUB, DOHS Mohakhali with Bus + Rickshaw = 140
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'IUB, DOHS Mohakhali' } });
    fireEvent.change(screen.getByLabelText('Purpose (Reason for official visit)'), { target: { value: 'Client handover' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bus' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rickshaw' }));
    fireEvent.change(screen.getByLabelText('Amount (BDT)'), { target: { value: '140' } });

    // Add Row 2 & toggle Office Vehicle Used (auto-forces Amount = 0)
    fireEvent.click(screen.getByRole('button', { name: '+ Add Movement Row' }));
    const checkboxes = screen.getAllByLabelText(/Office Vehicle Used/i);
    const toInputs = screen.getAllByLabelText('To');
    const purposeInputs = screen.getAllByLabelText('Purpose (Reason for official visit)');
    const amtInputs = screen.getAllByLabelText('Amount (BDT)');

    fireEvent.change(toInputs[1], { target: { value: 'Mirpur Site' } });
    fireEvent.change(purposeInputs[1], { target: { value: 'Site visit' } });
    fireEvent.change(amtInputs[1], { target: { value: '500' } });
    fireEvent.click(checkboxes[1]); // zeroes Row 2 amount to 0

    expect(screen.getByText('Total Conveyance: BDT 140.00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save Movement Log' }));

    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith(
        '/movements',
        expect.objectContaining({
          projectName: 'Engineering',
          entries: [
            expect.objectContaining({
              fromLocation: 'H/O',
              toLocation: 'IUB, DOHS Mohakhali',
              transportModes: ['Bus', 'Rickshaw'],
              officeVehicleUsed: false,
              amount: 140,
            }),
            expect.objectContaining({
              toLocation: 'Mirpur Site',
              officeVehicleUsed: true,
              amount: 0,
            }),
          ],
        }),
      ),
    );
  });

  it('allows admin to edit an existing Detailed Movement Log via PATCH without a per-log Print Bill button', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/movements/context') {
        return {
          data: {
            employee: {
              id: 'emp-1',
              employeeNo: 'STBL-042',
              name: 'Hana Akter',
              designationId: 'des-exec',
              designation: 'Executive',
              departmentId: 'd-1',
              department: 'Engineering',
              projectName: 'Engineering',
            },
            policy: { tierName: 'Standard', allowedModes: ['Bus', 'Rickshaw'] },
            extraDeviationModes: ['Bike'],
            projects: ['Engineering'],
          },
        } as never;
      }
      if (url === '/movements/summary') {
        return { data: { period: '2026-12', grandTotal: 140, rows: [] } } as never;
      }
      if (url === '/movements') {
        return {
          data: {
            data: [
              {
                id: 'ml-edit-1',
                employeeId: 'emp-1',
                employeeNo: 'STBL-042',
                employeeName: 'Hana Akter',
                designation: 'Executive',
                department: 'Engineering',
                logDate: '2026-12-14',
                projectName: 'Engineering',
                totalAmount: 140,
                notes: null,
                entries: [
                  {
                    id: 'me-1',
                    entryDate: '2026-12-14',
                    fromLocation: 'H/O',
                    toLocation: 'IUB',
                    purpose: 'Meeting',
                    transportModes: ['Bus'],
                    officeVehicleUsed: false,
                    deviationNote: null,
                    amount: 140,
                    attachmentUrl: null,
                    sortOrder: 0,
                  },
                ],
                createdAt: '2026-12-14T10:00:00Z',
                updatedAt: '2026-12-14T10:00:00Z',
              },
            ],
            meta: { page: 1, limit: 15, total: 1, totalPages: 1 },
          },
        } as never;
      }
      if (url === '/employees') {
        return { data: { data: [], meta: { page: 1, limit: 100, total: 0, totalPages: 0 } } } as never;
      }
      return { data: [] } as never;
    });

    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ data: { id: 'ml-edit-1' } } as never);
    const postSpy = vi.spyOn(api, 'post');

    renderMovements(HR_USER);

    expect(await screen.findByText('Hana Akter')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print Bill (PDF)' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Amount (BDT)'), { target: { value: '180' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update Log' }));

    await waitFor(() =>
      expect(patchSpy).toHaveBeenCalledWith(
        '/movements/ml-edit-1',
        expect.objectContaining({
          projectName: 'Engineering',
          entries: [expect.objectContaining({ amount: 180 })],
        }),
      ),
    );
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('shows HR Admin monthly conveyance summary, filters, payroll Excel export, and PDF bill export', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/movements/context') {
        return { data: { employee: null, policy: { tierName: 'All', allowedModes: [] }, extraDeviationModes: [], projects: ['Head Office'] } } as never;
      }
      if (url === '/movements/summary') {
        return {
          data: {
            period: '2026-12',
            grandTotal: 450,
            rows: [
              {
                employeeId: 'emp-1',
                employeeNo: 'STBL-042',
                employeeName: 'Hana Akter',
                designation: 'Executive',
                department: 'Engineering',
                projects: 'Head Office',
                movementDays: 3,
                tripCount: 4,
                officeVehicleTrips: 1,
                totalConveyanceAmount: 450,
              },
            ],
          },
        } as never;
      }
      if (url === '/movements') {
        return { data: { data: [], meta: { page: 1, limit: 15, total: 0, totalPages: 0 } } } as never;
      }
      if (url === '/employees') {
        return { data: { data: [], meta: { page: 1, limit: 100, total: 0, totalPages: 0 } } } as never;
      }
      if (url === '/movements/rules') {
        return {
          data: [
            {
              id: 'r1',
              tierName: 'Director to GM',
              designationKeywords: ['director', 'gm'],
              designationId: null,
              allowedModes: ['Taxicab', 'Autorickshaw', 'Rickshaw'],
              priority: 10,
              isActive: true,
            },
          ],
        } as never;
      }
      return { data: [] } as never;
    });

    renderMovements(HR_USER);

    expect(await screen.findByText('Hana Akter')).toBeInTheDocument();
    expect(screen.getByText('450.00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export Monthly Payroll Sheet (Excel)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print / Export Conveyance Bill (PDF)' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Transport Policy Rules' }));
    expect(await screen.findByText('Director to GM')).toBeInTheDocument();
    expect(screen.getByText('Taxicab')).toBeInTheDocument();
  });
});
