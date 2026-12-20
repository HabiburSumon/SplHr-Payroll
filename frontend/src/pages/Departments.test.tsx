import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../api/client';
import type { Me } from '../api/types';
import Departments from './Departments';

const mockUseAuth = vi.fn();
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

function renderDepts(user: Me) {
  mockUseAuth.mockReturnValue({
    status: 'authenticated',
    user,
    can: (...codes: string[]) => codes.every((c) => user.permissions.includes(c)),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Departments />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const SUPER_ADMIN: Me = {
  id: 'u-sa',
  email: 'admin@example.com',
  employeeId: null,
  photoUrl: null,
  roles: ['Super Admin'],
  permissions: ['department:read', 'department:write', 'employee:read'],
  scope: 'all',
  mustChangePassword: false,
};

describe('Departments page', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('allows Super Admin to view department-wise employees and force-delete a department', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/departments/tree') {
        return {
          data: [
            {
              id: 'd-eng',
              code: 'ENG',
              name: 'Engineering',
              parentId: null,
              costCenter: 'CC-100',
              isActive: true,
              head: { id: 'e-1', employeeNo: 'EMP-001', name: 'Tariq Rahman' },
              headcount: 1,
              children: [],
            },
          ],
        } as never;
      }
      if (url === '/departments/d-eng/employees') {
        return {
          data: [
            {
              id: 'e-2',
              employeeNo: 'EMP-002',
              firstName: 'Hana',
              lastName: 'Akter',
              workEmail: 'hana@example.com',
              phone: '+8801700000000',
              photoUrl: null,
              status: 'active',
              employmentType: 'permanent',
              joiningDate: '2024-01-15',
              designation: { id: 'des-1', name: 'Software Engineer' },
              grade: { id: 'g-1', code: 'G3', name: 'Grade 3' },
              manager: { id: 'e-1', employeeNo: 'EMP-001', firstName: 'Tariq', lastName: 'Rahman' },
            },
          ],
        } as never;
      }
      return { data: [] } as never;
    });

    const delSpy = vi.spyOn(api, 'delete').mockResolvedValue({ data: undefined } as never);

    renderDepts(SUPER_ADMIN);

    expect(await screen.findByText('Engineering')).toBeInTheDocument();

    // Expand department-wise employees
    fireEvent.click(screen.getByRole('button', { name: 'Employees (1)' }));
    expect(await screen.findByText('Hana Akter')).toBeInTheDocument();
    expect(screen.getByText('EMP-002')).toBeInTheDocument();
    expect(screen.getByText('Software Engineer')).toBeInTheDocument();

    // Delete department (with force option)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Unassign employees, detach designations/i));
    fireEvent.click(screen.getByRole('button', { name: 'Force Delete Department' }));

    await waitFor(() =>
      expect(delSpy).toHaveBeenCalledWith('/departments/d-eng', { params: { force: 'true' } }),
    );
  });
});
