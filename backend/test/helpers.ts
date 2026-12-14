import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Response } from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { seed } from '../src/database/seeds/seed';
import { buildDataSourceOptions } from '../src/database/typeorm.config';

export const ADMIN = 'admin@test.local';
export const ADMIN_PW = 'Adm1n!Passw0rd#9';
export const TEMP_PW = 'Temp!Passw0rd#1';
export const FINAL_PW = 'Final!Passw0rd#1';
export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

export interface Ctx {
  app: INestApplication;
  ds: DataSource;
  http: ReturnType<typeof request>;
  admin: string;
  roleId: Record<string, string>;
  tokens: Record<string, string>;
  login(email: string, password: string): Promise<Response>;
  createUser(key: string, role: string, employeeId?: string): Promise<string>;
  close(): Promise<void>;
}

/** Fresh schema + real migrations + seed + the whole Nest app, exactly as in production. */
export async function bootstrap(): Promise<Ctx> {
  const ds = new DataSource(buildDataSourceOptions(process.env));
  await ds.initialize();
  await ds.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await ds.runMigrations({ transaction: 'each' });
  await seed(ds, { adminEmail: ADMIN, adminPassword: ADMIN_PW });
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication();
  configureApp(app, app.get(ConfigService));
  await app.init();
  const http = request(app.getHttpServer());

  const login = (email: string, password: string) => http.post('/api/auth/login').send({ email, password });
  const first = await login(ADMIN, ADMIN_PW);
  const changed = await http.post('/api/auth/change-password').set(bearer(first.body.accessToken)).send({ currentPassword: ADMIN_PW, newPassword: FINAL_PW });
  const admin = changed.body.accessToken as string;
  const roles = await http.get('/api/roles').set(bearer(admin));
  const roleId: Record<string, string> = {};
  for (const r of roles.body) roleId[r.name] = r.id;
  const tokens: Record<string, string> = {};

  async function createUser(key: string, role: string, employeeId?: string) {
    const email = `${key}@test.local`;
    const c = await http.post('/api/users').set(bearer(admin)).send({ email, roleIds: [roleId[role]], employeeId, password: TEMP_PW });
    if (c.status !== 201) throw new Error(`createUser ${key}: ${c.status} ${JSON.stringify(c.body)}`);
    const l = await login(email, TEMP_PW);
    const p = await http.post('/api/auth/change-password').set(bearer(l.body.accessToken)).send({ currentPassword: TEMP_PW, newPassword: FINAL_PW });
    tokens[key] = p.body.accessToken;
    return tokens[key];
  }
  return { app, ds, http, admin, roleId, tokens, login, createUser, close: async () => { await app.close(); await ds.destroy(); } };
}
