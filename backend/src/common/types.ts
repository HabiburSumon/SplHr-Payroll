import { DataScope } from './enums';

/** The authenticated principal attached to every request (req.user). */
export interface AuthUser {
  id: string;
  email: string;
  employeeId: string | null;
  photoUrl: string | null;
  roles: string[];
  permissions: string[];
  scope: DataScope;
  mustChangePassword: boolean;
}

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}
