import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import 'dotenv/config';

// Requires a migrated + seeded MySQL (see README). Uses a throwaway user and cleans up after itself.
process.env.NODE_ENV = 'test';
const USER = 'itest_employee';
const PASS = 'Passw0rdTest';

let app: Express;
let db: typeof import('../src/db/knex.js').db;

beforeAll(async () => {
  db = (await import('../src/db/knex.js')).db;
  app = (await import('../src/app.js')).createApp();
  const role = await db('roles').where({ code: 'employee' }).first();
  await db('users').where({ username: USER }).del();
  await db('users').insert({ username: USER, password_hash: await bcrypt.hash(PASS, 10), role_id: role.id });
});

afterAll(async () => {
  const u = await db('users').where({ username: USER }).first();
  if (u) await db('audit_logs').where({ user_id: u.id }).del();
  await db('users').where({ username: USER }).del();
  await db.destroy();
});

const login = (password = PASS) => request(app).post('/api/auth/login').send({ username: USER, password });

describe('auth (integration, real MySQL)', () => {
  it('health check reaches the DB', async () => {
    expect((await request(app).get('/api/health')).body.status).toBe('ok');
  });

  it('logs in and returns role permissions; sets httpOnly refresh cookie', async () => {
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('employee');
    expect(res.body.user.permissions).toContain('borrow.request');
    expect(res.body.user.permissions).not.toContain('user.manage');
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
    expect(JSON.stringify(res.body)).not.toMatch(/password_hash|\$2[aby]\$/);
  });

  it('rejects wrong password and unknown user with the same message', async () => {
    const a = await login('wrongpass1');
    const b = await request(app).post('/api/auth/login').send({ username: 'nobody_here', password: 'wrongpass1' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it('refresh rotates the token and reuse of an old one is rejected', async () => {
    const l = await login();
    const cookie1 = l.headers['set-cookie'][0].split(';')[0];
    const r1 = await request(app).post('/api/auth/refresh').set('Cookie', cookie1);
    expect(r1.status).toBe(200);
    const cookie2 = r1.headers['set-cookie'][0].split(';')[0];
    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie1)).status).toBe(401); // reuse
    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie2)).status).toBe(401); // family revoked
  });

  it('deactivated user is blocked immediately even with a valid token', async () => {
    const l = await login();
    const token = l.body.accessToken;
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    await db('users').where({ username: USER }).update({ is_active: false });
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
    expect((await login()).status).toBe(401);
    await db('users').where({ username: USER }).update({ is_active: true });
  });

  it('change password validates, then invalidates old password', async () => {
    const token = (await login()).body.accessToken;
    const auth = { Authorization: `Bearer ${token}` };
    const weak = await request(app).post('/api/auth/change-password').set(auth).send({ currentPassword: PASS, newPassword: 'short' });
    expect(weak.status).toBe(400);
    const wrong = await request(app).post('/api/auth/change-password').set(auth).send({ currentPassword: 'nope', newPassword: 'NewPassw0rd' });
    expect(wrong.status).toBe(400);
    const ok = await request(app).post('/api/auth/change-password').set(auth).send({ currentPassword: PASS, newPassword: 'NewPassw0rd' });
    expect(ok.status).toBe(200);
    expect((await login()).status).toBe(401);
    expect((await login('NewPassw0rd')).status).toBe(200);
  });

  it('locks the account after repeated failures', async () => {
    const max = Number(process.env.MAX_LOGIN_ATTEMPTS ?? 5);
    for (let i = 0; i < max; i++) await login('badpass123');
    const res = await login('NewPassw0rd');
    expect(res.status).toBe(423);
  });
});

describe('schema integrity (real MySQL)', () => {
  it('allows only one open assignment per asset', async () => {
    const cat = await db('asset_categories').first();
    const [assetId] = await db('assets').insert({ asset_code: 'ITEST-1', name: 't', category_id: cat.id });
    const [emp] = await db('employees').insert({ employee_code: 'ITEST', first_name: 'a', last_name: 'b' });
    try {
      await db('asset_assignments').insert({ asset_id: assetId, employee_id: emp, assigned_at: new Date() });
      await expect(db('asset_assignments').insert({ asset_id: assetId, employee_id: emp, assigned_at: new Date() })).rejects.toThrow();
      await db('asset_assignments').where({ asset_id: assetId }).update({ returned_at: new Date() });
      await db('asset_assignments').insert({ asset_id: assetId, employee_id: emp, assigned_at: new Date() }); // ok after return
    } finally {
      await db('asset_assignments').where({ asset_id: assetId }).del();
      await db('assets').where({ id: assetId }).del();
      await db('employees').where({ id: emp }).del();
    }
  });

  it('rejects negative consumable stock', async () => {
    const [id] = await db('consumables').insert({ code: 'ITEST-C', name: 't', unit: 'pcs', quantity_on_hand: 5 });
    try {
      await expect(db('consumables').where({ id }).update({ quantity_on_hand: -1 })).rejects.toThrow();
    } finally {
      await db('consumables').where({ id }).del();
    }
  });
});

