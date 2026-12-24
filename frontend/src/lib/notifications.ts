import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import type { NotificationCategory, NotificationsPage, UnreadNotificationSummary } from '../api/types';
import { useAuth } from '../auth/AuthContext';

export const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  employee: 'Profile',
  training: 'Training',
  probation: 'Probation',
  separation: 'Separation',
  account: 'Account',
  department: 'Department',
  recruitment: 'Recruitment',
  leave: 'Leave',
  attendance: 'Attendance',
  payroll: 'Payroll',
};

export const CATEGORY_TONE: Record<NotificationCategory, 'green' | 'amber' | 'red' | 'teal' | undefined> = {
  employee: 'teal',
  training: 'teal',
  probation: 'amber',
  separation: 'amber',
  account: 'red',
  department: 'green',
  recruitment: 'teal',
  leave: 'amber',
  attendance: 'teal',
  payroll: 'green',
};

export function useUnreadNotifications() {
  const { status } = useAuth();
  return useQuery({
    queryKey: ['notifications', 'unread-count'],
    enabled: status === 'authenticated',
    queryFn: async () => (await api.get<UnreadNotificationSummary>('/notifications/unread-count')).data,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    staleTime: 5_000,
  });
}

export function useNotifications(opts: { unreadOnly?: boolean; limit?: number; enabled?: boolean } = {}) {
  const { status } = useAuth();
  const { unreadOnly = false, limit = 15, enabled = true } = opts;
  return useQuery({
    queryKey: ['notifications', 'list', { unreadOnly, limit }],
    enabled: status === 'authenticated' && enabled,
    queryFn: async () =>
      (
        await api.get<NotificationsPage>('/notifications', {
          params: { unreadOnly: unreadOnly || undefined, limit, page: 1 },
        })
      ).data,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    staleTime: 5_000,
  });
}

export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.patch(`/notifications/${id}/read`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}

export function useMarkAllNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post('/notifications/read-all')).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
