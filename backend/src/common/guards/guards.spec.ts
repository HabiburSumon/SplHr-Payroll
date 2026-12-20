import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataScope } from '../enums';
import { widestScope } from '../../modules/rbac/rbac.service';
import { AuthUser } from '../types';
import { PasswordChangeGuard, PermissionsGuard } from './guards';
import { ALLOW_PASSWORD_CHANGE_PENDING, IS_PUBLIC, PERMISSIONS_KEY } from '../decorators';

const user = (over: Partial<AuthUser> = {}): AuthUser => ({
  id: 'u1', email: 'a@b.com', employeeId: null, photoUrl: null, roles: [], permissions: [], scope: DataScope.OWN, mustChangePassword: false, ...over,
});

function ctx(u: AuthUser | undefined, meta: Record<string, unknown>) {
  const reflector = { getAllAndOverride: (key: string) => meta[key] } as unknown as Reflector;
  const context = { getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => ({ user: u }) }) } as unknown as ExecutionContext;
  return { reflector, context };
}

describe('PermissionsGuard', () => {
  it('allows routes with no permission requirement', () => {
    const { reflector, context } = ctx(user(), {});
    expect(new PermissionsGuard(reflector).canActivate(context)).toBe(true);
  });
  it('requires every listed permission', () => {
    const meta = { [PERMISSIONS_KEY]: ['employee:read', 'employee:update'] };
    const ok = ctx(user({ permissions: ['employee:read', 'employee:update'] }), meta);
    expect(new PermissionsGuard(ok.reflector).canActivate(ok.context)).toBe(true);
    const bad = ctx(user({ permissions: ['employee:read'] }), meta);
    expect(() => new PermissionsGuard(bad.reflector).canActivate(bad.context)).toThrow(ForbiddenException);
  });
});

describe('PasswordChangeGuard', () => {
  it('blocks users who must change their password', () => {
    const { reflector, context } = ctx(user({ mustChangePassword: true }), {});
    expect(() => new PasswordChangeGuard(reflector).canActivate(context)).toThrow(ForbiddenException);
  });
  it('lets them reach routes that allow it, and public routes', () => {
    const a = ctx(user({ mustChangePassword: true }), { [ALLOW_PASSWORD_CHANGE_PENDING]: true });
    expect(new PasswordChangeGuard(a.reflector).canActivate(a.context)).toBe(true);
    const p = ctx(undefined, { [IS_PUBLIC]: true });
    expect(new PasswordChangeGuard(p.reflector).canActivate(p.context)).toBe(true);
  });
});

describe('widestScope', () => {
  it('picks the broadest scope among roles', () => {
    expect(widestScope([DataScope.OWN, DataScope.TEAM])).toBe(DataScope.TEAM);
    expect(widestScope([DataScope.DEPARTMENT, DataScope.OWN, DataScope.ALL])).toBe(DataScope.ALL);
    expect(widestScope([])).toBe(DataScope.OWN);
  });
});
