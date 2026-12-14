import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Page, PaginationDto, toPage } from '../../common/dto/pagination.dto';
import { UserStatus } from '../../common/enums';
import { Employee } from '../employees/employee.entity';
import { User } from '../users/user.entity';
import { Notification, NotificationCategory } from './notification.entity';

export interface NotifyInput {
  category: NotificationCategory;
  action: string;
  title: string;
  message: string;
  link?: string | null;
  actor?: { id: string; email: string } | null;
  entity?: string | null;
  entityId?: string | null;
  includeActor?: boolean;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification) private readonly repo: Repository<Notification>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
  ) {}

  /** Inserts notifications for distinct active user IDs without interrupting business operations on failure. */
  async notifyUsers(userIds: string[], input: NotifyInput): Promise<void> {
    try {
      const actorId = input.actor?.id ?? null;
      const targets = [...new Set(userIds.filter(Boolean))].filter((id) => input.includeActor || id !== actorId);
      if (!targets.length) return;

      const active = await this.users.find({
        where: { id: In(targets), status: UserStatus.ACTIVE },
        select: { id: true },
      });
      if (!active.length) return;

      await this.repo.insert(
        active.map((u) => ({
          userId: u.id,
          category: input.category,
          action: input.action,
          title: input.title,
          message: input.message,
          link: input.link ?? null,
          actorUserId: actorId,
          actorEmail: input.actor?.email ?? null,
          entity: input.entity ?? null,
          entityId: input.entityId ?? null,
          isRead: false,
        })),
      );
    } catch (err) {
      this.logger.error(`NOTIFICATION WRITE FAILED for ${input.action}: ${(err as Error).message}`);
    }
  }

  /** Finds active login accounts linked to the given employee IDs and notifies them. */
  async notifyEmployees(employeeIds: (string | null | undefined)[], input: NotifyInput): Promise<void> {
    try {
      const ids = [...new Set(employeeIds.filter((x): x is string => !!x))];
      if (!ids.length) return;
      const matched = await this.users.find({
        where: { employeeId: In(ids), status: UserStatus.ACTIVE },
        select: { id: true },
      });
      if (!matched.length) return;
      await this.notifyUsers(
        matched.map((u) => u.id),
        input,
      );
    } catch (err) {
      this.logger.error(`NOTIFICATION EMP LOOKUP FAILED for ${input.action}: ${(err as Error).message}`);
    }
  }

  /** Notifies active users whose roles grant the given permission code. */
  async notifyWithPermission(permissionCode: string, input: NotifyInput): Promise<void> {
    try {
      const rows: { id: string }[] = await this.users.query(
        `SELECT DISTINCT u.id
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN role_permissions rp ON rp.role_id = ur.role_id
           JOIN permissions p ON p.id = rp.permission_id
          WHERE u.status = 'active' AND p.code = $1`,
        [permissionCode],
      );
      if (!rows.length) return;
      await this.notifyUsers(
        rows.map((r) => r.id),
        input,
      );
    } catch (err) {
      this.logger.error(`NOTIFICATION PERM LOOKUP FAILED for ${input.action}: ${(err as Error).message}`);
    }
  }

  /** Notifies all active users assigned to a given role. */
  async notifyByRole(roleId: string, input: NotifyInput): Promise<void> {
    try {
      const rows: { id: string }[] = await this.users.query(
        `SELECT DISTINCT u.id
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
          WHERE u.status = 'active' AND ur.role_id = $1`,
        [roleId],
      );
      if (!rows.length) return;
      await this.notifyUsers(
        rows.map((r) => r.id),
        input,
      );
    } catch (err) {
      this.logger.error(`NOTIFICATION ROLE LOOKUP FAILED for ${input.action}: ${(err as Error).message}`);
    }
  }

  /** Resolves an employee's display name and reporting managerId for notification messages. */
  async employeeSummary(employeeId: string): Promise<{ name: string; employeeNo: string; managerId: string | null } | null> {
    const emp = await this.employees.findOne({
      where: { id: employeeId },
      select: { id: true, firstName: true, lastName: true, employeeNo: true, managerId: true },
    });
    if (!emp) return null;
    return {
      name: `${emp.firstName} ${emp.lastName ?? ''}`.trim(),
      employeeNo: emp.employeeNo,
      managerId: emp.managerId,
    };
  }

  async unreadSummary(userId: string): Promise<{ count: number; byCategory: Record<string, number> }> {
    const rows: { category: string; n: string }[] = await this.repo
      .createQueryBuilder('n')
      .select('n.category', 'category')
      .addSelect('COUNT(*)', 'n')
      .where('n.userId = :userId AND n.isRead = false', { userId })
      .groupBy('n.category')
      .getRawMany();
    const byCategory: Record<string, number> = {};
    let count = 0;
    for (const r of rows) {
      const c = Number(r.n);
      byCategory[r.category] = c;
      count += c;
    }
    return { count, byCategory };
  }

  async listForUser(
    userId: string,
    q: PaginationDto & { unreadOnly?: boolean },
  ): Promise<Page<Notification> & { unreadCount: number; byCategory: Record<string, number> }> {
    const qb = this.repo
      .createQueryBuilder('n')
      .where('n.userId = :userId', { userId })
      .orderBy('n.createdAt', 'DESC')
      .addOrderBy('n.id', 'DESC');
    if (q.unreadOnly) qb.andWhere('n.isRead = false');
    const [[rows, total], summary] = await Promise.all([
      qb.skip((q.page - 1) * q.limit).take(q.limit).getManyAndCount(),
      this.unreadSummary(userId),
    ]);
    return { ...toPage(rows, total, q.page, q.limit), unreadCount: summary.count, byCategory: summary.byCategory };
  }

  async markRead(id: string, userId: string): Promise<Notification> {
    const existing = await this.repo.findOne({ where: { id, userId } });
    if (!existing) throw new NotFoundException('Notification not found');
    if (!existing.isRead) {
      existing.isRead = true;
      existing.readAt = new Date();
      await this.repo.save(existing);
    }
    return existing;
  }

  async markAllRead(userId: string): Promise<{ updated: number }> {
    const res = await this.repo.update({ userId, isRead: false }, { isRead: true, readAt: new Date() });
    return { updated: res.affected ?? 0 };
  }
}
