import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../api/client';
import Login from '../pages/Login';
import Layout from './Layout';

const mockAuth = vi.fn();
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => mockAuth(),
}));

describe('Company logo branding', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses /images/spl_image.jpg in Layout sidebar and topbar', () => {
    mockAuth.mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'u-1',
        email: 'hana@smart.example',
        employeeId: 'emp-1',
        roles: ['Employee'],
        permissions: ['employee:read'],
        scope: 'own',
        mustChangePassword: false,
      },
      can: (p: string) => p === 'employee:read',
      login: vi.fn(),
      logout: vi.fn(),
    });
    vi.spyOn(api, 'get').mockResolvedValue({ data: { count: 0, byCategory: {} } } as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Layout />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const imgs = container.querySelectorAll('img');
    expect(imgs.length).toBe(2);
    imgs.forEach((img) => {
      expect(img).toHaveAttribute('src', '/images/spl_image.jpg');
    });
    expect(screen.getByText('Smart Properties Limited')).toBeInTheDocument();
  });

  it('uses /images/spl_image.jpg on Login page', () => {
    mockAuth.mockReturnValue({
      status: 'anonymous',
      user: null,
      login: vi.fn(),
    });
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );
    const logo = screen.getByRole('img', { name: 'Smart Properties Limited' });
    expect(logo).toHaveAttribute('src', '/images/spl_image.jpg');
  });
});
