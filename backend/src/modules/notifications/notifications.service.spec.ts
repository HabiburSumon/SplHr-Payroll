import { NotFoundException } from '@nestjs/common';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  const makeSvc = () => {
    const repo = {
      insert: jest.fn().mockResolvedValue(undefined),
      findOne: jest.fn(),
      save: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 2 }),
      createQueryBuilder: jest.fn(),
    };
    const users = {
      find: jest.fn(),
      query: jest.fn(),
    };
    const employees = {
      findOne: jest.fn(),
    };
    return {
      svc: new NotificationsService(repo as never, users as never, employees as never),
      repo,
      users,
      employees,
    };
  };

  it('deduplicates recipients and excludes the acting user by default', async () => {
    const { svc, repo, users } = makeSvc();
    users.find.mockResolvedValue([{ id: 'u-2' }]);

    await svc.notifyUsers(['u-1', 'u-2', 'u-2'], {
      category: 'employee',
      action: 'employee.update',
      title: 'Profile updated',
      message: 'Updated',
      actor: { id: 'u-1', email: 'hr@example.com' },
    });

    expect(users.find).toHaveBeenCalledTimes(1);
    expect(repo.insert).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: 'u-2',
        category: 'employee',
        action: 'employee.update',
        isRead: false,
      }),
    ]);
  });

  it('aggregates unread counts by category', async () => {
    const { svc, repo } = makeSvc();
    const qb = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([
        { category: 'training', n: '2' },
        { category: 'separation', n: '1' },
      ]),
    };
    repo.createQueryBuilder.mockReturnValue(qb);

    await expect(svc.unreadSummary('u-1')).resolves.toEqual({
      count: 3,
      byCategory: { training: 2, separation: 1 },
    });
  });

  it('throws NotFoundException when marking a missing notification as read', async () => {
    const { svc, repo } = makeSvc();
    repo.findOne.mockResolvedValue(null);

    await expect(svc.markRead('n-1', 'u-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
