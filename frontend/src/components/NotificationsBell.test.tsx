import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../api/client';
import NotificationsBell from './NotificationsBell';

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: { id: 'u-1', email: 'hana@smart.example', employeeId: 'emp-1', roles: ['Employee'], permissions: [], scope: 'own', mustChangePassword: false },
    can: () => false,
  }),
}));

function renderBell() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <NotificationsBell />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('NotificationsBell', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows unread indicator badge, opens notifications list, and marks items read', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/notifications/unread-count') {
        return { data: { count: 2, byCategory: { employee: 1, training: 1 } } } as never;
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
                message: 'Your employee profile was updated by hr@smart.example.',
                link: '/employees/emp-1',
                actorUserId: 'u-hr',
                actorEmail: 'hr@smart.example',
                entity: 'employee',
                entityId: 'emp-1',
                isRead: false,
                readAt: null,
                createdAt: new Date().toISOString(),
              },
              {
                id: 'n-2',
                userId: 'u-1',
                category: 'training',
                action: 'training.enrolled',
                title: 'Enrolled in training',
                message: 'You were enrolled in Workplace Safety.',
                link: '/training',
                actorUserId: 'u-hr',
                actorEmail: 'hr@smart.example',
                entity: 'training',
                entityId: 's-1',
                isRead: false,
                readAt: null,
                createdAt: new Date().toISOString(),
              },
            ],
            meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
            unreadCount: 2,
            byCategory: { employee: 1, training: 1 },
          },
        } as never;
      }
      throw new Error(`Unexpected GET ${url}`);
    });
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ data: {} } as never);
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ data: { updated: 2 } } as never);

    renderBell();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Notifications (2 unread)' })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole('button', { name: 'Notifications (2 unread)' }));

    await waitFor(() => {
      expect(screen.getByText('Profile updated')).toBeInTheDocument();
    });
    expect(screen.getByText('Enrolled in training')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Mark "Profile updated" as read' }));
    expect(patchSpy).toHaveBeenCalledWith('/notifications/n-1/read');

    await userEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    expect(postSpy).toHaveBeenCalledWith('/notifications/read-all');
    expect(getSpy).toHaveBeenCalled();
  });

  it('hides unread badge when count is zero', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { count: 0, byCategory: {} } } as never);
    renderBell();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    });
    expect(document.querySelector('.notif-badge')).toBeNull();
  });
});
