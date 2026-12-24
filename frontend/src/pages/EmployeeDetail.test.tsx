import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { api } from '../api/client';
import type { Me } from '../api/types';
import EmployeeDetail from './EmployeeDetail';

const mockUseAuth = vi.fn();
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

function renderDetail(user: Me, routeId = 'emp-1') {
  mockUseAuth.mockReturnValue({
    status: 'authenticated',
    user,
    can: (...codes: string[]) => codes.every((c) => user.permissions.includes(c)),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/employees/${routeId}`]}>
        <Routes>
          <Route path="/employees/:id" element={<EmployeeDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function makeEmployee(overrides: Record<string, unknown> = {}) {
  return {
    id: 'emp-1',
    employeeNo: 'STBL-042',
    firstName: 'Hana',
    lastName: 'Akter',
    workEmail: 'hana@smart.example',
    personalEmail: null,
    phone: '+8801700000000',
    status: 'active',
    employmentType: 'permanent',
    joiningDate: '2024-01-15',
    probationEndDate: null,
    confirmationDate: '2024-07-15',
    workLocation: 'Dhaka HQ',
    businessId: null,
    unitId: null,
    departmentId: null,
    designationId: null,
    gradeId: null,
    managerId: null,
    business: null,
    unit: null,
    department: { id: 'd-1', code: 'ENG', name: 'Engineering' },
    designation: { id: 'des-1', name: 'Software Engineer' },
    grade: null,
    manager: null,
    photoUrl: null,
    dateOfBirth: null,
    gender: 'female',
    bloodGroup: 'O+',
    nid: null,
    bankAccountNumber: null,
    sensitiveVisible: false,
    emergencyContactName: null,
    emergencyContactPhone: null,
    emergencyContactRelation: null,
    presentAddress: null,
    permanentAddress: null,
    tin: null,
    bankName: null,
    bankBranch: null,
    bankAccountName: null,
    education: [],
    experience: [],
    ...overrides,
  };
}

describe('EmployeeDetail profile photo', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('allows an employee user to upload and remove their own profile image', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: makeEmployee({ photoUrl: '/api/employees/emp-1/photo/abc.png' }) } as never);
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ data: { photoUrl: '/api/employees/emp-1/photo/new.png' } } as never);
    const delSpy = vi.spyOn(api, 'delete').mockResolvedValue({ data: undefined } as never);

    renderDetail({
      id: 'u-1',
      email: 'hana@smart.example',
      employeeId: 'emp-1',
      photoUrl: null,
      roles: ['Employee'],
      permissions: ['employee:read'],
      scope: 'own',
      mustChangePassword: false,
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Change photo' })).toBeInTheDocument();
    });

    const input = screen.getByLabelText('Upload profile photo') as HTMLInputElement;
    const png = new File(['png-bytes'], 'avatar.png', { type: 'image/png' });
    await userEvent.upload(input, png);

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/employees/emp-1/photo', expect.any(FormData));
    });

    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    await waitFor(() => {
      expect(delSpy).toHaveBeenCalledWith('/employees/emp-1/photo');
    });
  });

  it('allows admin/HR with employee:update to upload a photo for another employee', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: makeEmployee({ id: 'emp-99' }) } as never);
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ data: { photoUrl: '/api/employees/emp-99/photo/x.jpg' } } as never);

    renderDetail(
      {
        id: 'u-admin',
        email: 'admin@smart.example',
        employeeId: null,
        photoUrl: null,
        roles: ['Super Admin'],
        permissions: ['employee:read', 'employee:update'],
        scope: 'all',
        mustChangePassword: false,
      },
      'emp-99',
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Upload photo' })).toBeInTheDocument();
    });

    const input = screen.getByLabelText('Upload profile photo') as HTMLInputElement;
    const jpg = new File(['jpg-bytes'], 'photo.jpg', { type: 'image/jpeg' });
    await userEvent.upload(input, jpg);

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/employees/emp-99/photo', expect.any(FormData));
    });
  });

  it('hides photo upload controls when viewing someone else without employee:update', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: makeEmployee({ id: 'emp-99' }) } as never);

    renderDetail(
      {
        id: 'u-mgr',
        email: 'mgr@smart.example',
        employeeId: 'emp-mgr',
        photoUrl: null,
        roles: ['Line Manager'],
        permissions: ['employee:read'],
        scope: 'team',
        mustChangePassword: false,
      },
      'emp-99',
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Hana Akter' })).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Upload profile photo')).toBeNull();
    expect(screen.queryByRole('button', { name: /photo/i })).toBeNull();
  });

  it('rejects unsupported file formats client-side before calling the API', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: makeEmployee() } as never);
    const postSpy = vi.spyOn(api, 'post');

    renderDetail({
      id: 'u-1',
      email: 'hana@smart.example',
      employeeId: 'emp-1',
      photoUrl: null,
      roles: ['Employee'],
      permissions: ['employee:read'],
      scope: 'own',
      mustChangePassword: false,
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Upload photo' })).toBeInTheDocument();
    });

    const input = screen.getByLabelText('Upload profile photo') as HTMLInputElement;
    const bad = new File(['<svg/>'], 'bad.svg', { type: 'image/svg+xml' });
    fireEvent.change(input, { target: { files: [bad] } });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Please select a JPG, PNG, or WebP image.');
    });
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('displays religion, marital status, spouse name when married, and downloads CV PDF', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/employees/emp-1/cv') {
        return { data: new Blob(['%PDF-1.4'], { type: 'application/pdf' }) } as never;
      }
      return {
        data: makeEmployee({
          religion: 'Islam',
          maritalStatus: 'married',
          spouseName: 'Karim Rahman',
        }),
      } as never;
    });
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-cv');
    URL.revokeObjectURL = vi.fn();

    try {
      renderDetail({
        id: 'u-1',
        email: 'hana@smart.example',
        employeeId: 'emp-1',
        photoUrl: null,
        roles: ['Employee'],
        permissions: ['employee:read'],
        scope: 'own',
        mustChangePassword: false,
      });

      await waitFor(() => {
        expect(screen.getByText('Islam')).toBeInTheDocument();
        expect(screen.getByText('Married')).toBeInTheDocument();
        expect(screen.getByText('Karim Rahman')).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: 'Download profile (CV)' }));
      await waitFor(() => {
        expect(getSpy).toHaveBeenCalledWith('/employees/emp-1/cv', { responseType: 'blob', params: {} });
      });
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
