import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import type { Express } from 'express';
import 'dotenv/config';

process.env.NODE_ENV = 'test';
const PASS = 'Passw0rdTest';
const ROLES = ['admin', 'it_support', 'employee', 'finance', 'purchasing'] as const;

let app: Express;
let db: typeof import('../src/db/knex.js').db;
const tokens: Record<string, string> = {};
const bearer = (r: string) => ({ Authorization: `Bearer ${tokens[r]}` });

async function cleanup() {
  const emps = await db('employees').where('employee_code', 'like', 'ITP%').pluck('id');
  await db('users').where('username', 'like', 'itp\\_%').del();
  if (emps.length) await db('asset_assignments').whereIn('employee_id', emps).del();
  await db('assets').where('asset_code', 'like', 'ITP%').del();
  await db('employees').where('employee_code', 'like', 'ITP%').del();
  await db('departments').where('name', 'like', 'ITP%').del();
  await db('import_batches').where('filename', 'like', 'itp%').del();
  await db('audit_logs').where('username', 'like', 'itp\\_%').del();
}

beforeAll(async () => {
  db = (await import('../src/db/knex.js')).db;
  app = (await import('../src/app.js')).createApp();
  await cleanup();
  for (const code of ROLES) {
    const role = await db('roles').where({ code }).first();
    await db('users').insert({ username: `itp_${code}`, password_hash: await bcrypt.hash(PASS, 4), role_id: role.id });
    const res = await request(app).post('/api/auth/login').send({ username: `itp_${code}`, password: PASS });
    tokens[code] = res.body.accessToken;
  }
});
afterAll(async () => {
  await cleanup();
  await db.destroy();
});

const emp = (n: string, extra = {}) => ({ employeeCode: `ITP${n}`, firstName: 'ทดสอบ', lastName: `ระบบ${n}`, ...extra });

async function xlsx(rows: (string | null)[][], name = 'itp.xlsx') {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('s');
  ws.addRow(['รหัสพนักงาน', 'ชื่อ', 'นามสกุล', 'แผนก', 'ตำแหน่ง', 'อีเมล', 'สถานะ']);
  rows.forEach((r) => ws.addRow(r));
  return { buf: Buffer.from(await wb.xlsx.writeBuffer()), name };
}

describe('permissions (backend RBAC)', () => {
  it.each(['it_support', 'employee', 'finance', 'purchasing'])('%s cannot manage users', async (r) => {
    expect((await request(app).get('/api/users').set(bearer(r))).status).toBe(403);
    expect((await request(app).post('/api/users').set(bearer(r)).send({})).status).toBe(403);
  });
  it.each(['employee', 'finance', 'purchasing'])('%s cannot read employees', async (r) => {
    expect((await request(app).get('/api/employees').set(bearer(r))).status).toBe(403);
  });
  it('it_support can read but not modify employees', async () => {
    expect((await request(app).get('/api/employees').set(bearer('it_support'))).status).toBe(200);
    expect((await request(app).post('/api/employees').set(bearer('it_support')).send(emp('X1'))).status).toBe(403);
    expect((await request(app).post('/api/employees/import').set(bearer('it_support'))).status).toBe(403);
  });
  it('unauthenticated is 401', async () => {
    expect((await request(app).get('/api/employees')).status).toBe(401);
  });
});

describe('employees', () => {
  it('creates, rejects duplicates and invalid input, updates, searches', async () => {
    const a = bearer('admin');
    const c = await request(app).post('/api/employees').set(a).send(emp('1', { email: 'ITP1@Example.com' }));
    expect(c.status).toBe(201);
    expect(c.body.email).toBe('itp1@example.com');
    expect((await request(app).post('/api/employees').set(a).send(emp('1'))).status).toBe(409);
    expect((await request(app).post('/api/employees').set(a).send(emp('2', { email: 'itp1@example.com' }))).status).toBe(409);
    expect((await request(app).post('/api/employees').set(a).send(emp('3', { email: 'bad' }))).status).toBe(400);
    expect((await request(app).post('/api/employees').set(a).send({ employeeCode: '' })).status).toBe(400);
    const u = await request(app).put(`/api/employees/${c.body.id}`).set(a).send(emp('1', { position: 'เจ้าหน้าที่' }));
    expect(u.body.position).toBe('เจ้าหน้าที่');
    const l = await request(app).get('/api/employees?search=ITP1').set(a);
    expect(l.body.pagination.total).toBe(1);
    expect((await request(app).get('/api/employees/999999').set(a)).status).toBe(404);
  });

  it('search treats % as a literal, not a wildcard', async () => {
    const l = await request(app).get('/api/employees?search=%25').set(bearer('admin'));
    expect(l.body.pagination.total).toBe(0);
  });

  it('resigning deactivates the linked user; blocked while holding assets', async () => {
    const a = bearer('admin');
    const e = await request(app).post('/api/employees').set(a).send(emp('R1'));
    const role = await db('roles').where({ code: 'employee' }).first();
    await db('users').insert({ username: 'itp_resign', password_hash: 'x', role_id: role.id, employee_id: e.body.id });
    const cat = await db('asset_categories').first();
    const [assetId] = await db('assets').insert({ asset_code: 'ITPA1', name: 'x', category_id: cat.id });
    await db('asset_assignments').insert({ asset_id: assetId, employee_id: e.body.id, assigned_at: new Date() });

    const blocked = await request(app).put(`/api/employees/${e.body.id}`).set(a).send(emp('R1', { status: 'resigned' }));
    expect(blocked.status).toBe(400);
    await db('asset_assignments').where({ asset_id: assetId }).update({ returned_at: new Date() });
    const ok = await request(app).put(`/api/employees/${e.body.id}`).set(a).send(emp('R1', { status: 'resigned' }));
    expect(ok.status).toBe(200);
    expect((await db('users').where({ username: 'itp_resign' }).first()).is_active).toBe(0);
  });
});

describe('own profile', () => {
  it('lets people change only their own email and phone', async () => {
    const role = await db('roles').where({ code: 'employee' }).first();
    const [mine] = await db('employees').insert({ employee_code: 'ITPME', first_name: 'เจ้าของ', last_name: 'โปรไฟล์', email: 'itpme@example.com', position: 'เดิม' });
    const [other] = await db('employees').insert({ employee_code: 'ITPOTHER', first_name: 'คนอื่น', last_name: 'x', email: 'itpother@example.com' });
    await db('users').insert({ username: 'itp_me', password_hash: await bcrypt.hash(PASS, 4), role_id: role.id, employee_id: mine });
    try {
      const token = (await request(app).post('/api/auth/login').send({ username: 'itp_me', password: PASS })).body.accessToken;
      const put = (body: object) => request(app).put('/api/auth/profile').set({ Authorization: `Bearer ${token}` }).send(body);

      const ok = await put({ email: 'ITPME2@example.com', phone: ' 081-000-0000 ', position: 'ผู้จัดการ', firstName: 'แอบแก้', status: 'resigned' });
      expect(ok.status).toBe(200);
      expect(ok.body.employee).toMatchObject({ id: mine, email: 'itpme2@example.com', phone: '081-000-0000', position: 'เดิม', firstName: 'เจ้าของ', status: 'active' });
      expect((await put({ email: 'itpother@example.com', phone: '' })).status).toBe(409);
      expect((await put({ email: 'not-an-email', phone: '' })).status).toBe(400);
      expect((await db('employees').where({ id: other }).first()).email).toBe('itpother@example.com');
      expect((await request(app).get('/api/auth/profile')).status).toBe(401);
    } finally {
      const me = await db('users').where({ username: 'itp_me' }).first();
      await db('refresh_tokens').where({ user_id: me.id }).del();
      await db('users').where({ id: me.id }).del();
      await db('employees').whereIn('id', [mine, other]).del();
    }
  });

  it('tells an account without an employee record that there is nothing to edit', async () => {
    const auth = { Authorization: `Bearer ${(await request(app).post('/api/auth/login').send({ username: 'itp_admin', password: PASS })).body.accessToken}` };
    expect((await request(app).get('/api/auth/profile').set(auth)).body.employee).toBeNull();
    expect((await request(app).put('/api/auth/profile').set(auth).send({ email: '', phone: '1' })).status).toBe(400);
  });
});

describe('users', () => {
  it('creates a user linked to an employee, forces password change, blocks duplicates', async () => {
    const a = bearer('admin');
    const e = await request(app).post('/api/employees').set(a).send(emp('U1'));
    const role = await db('roles').where({ code: 'employee' }).first();
    const body = { username: 'itp_new', password: 'Initial123', roleId: role.id, employeeId: e.body.id };
    const c = await request(app).post('/api/users').set(a).send(body);
    expect(c.status).toBe(201);
    expect(c.body.mustChangePassword).toBe(false); // default: no forced change
    const forced = await request(app).post('/api/users').set(a).send({ ...body, username: 'itp_forced', employeeId: null, mustChangePassword: true });
    expect(forced.body.mustChangePassword).toBe(true);
    expect(JSON.stringify(c.body)).not.toMatch(/password_hash|\$2[aby]\$/);
    expect((await request(app).post('/api/users').set(a).send(body)).status).toBe(409);
    expect((await request(app).post('/api/users').set(a).send({ ...body, username: 'itp_new2' })).status).toBe(409); // employee already linked
    expect((await request(app).post('/api/users').set(a).send({ ...body, username: 'itp_weak', password: 'abc' })).status).toBe(400);
    const login = await request(app).post('/api/auth/login').send({ username: 'itp_new', password: 'Initial123' });
    expect(login.body.user.mustChangePassword).toBe(false);
  });

  it('prevents admin from deactivating or demoting self', async () => {
    const me = await db('users').where({ username: 'itp_admin' }).first();
    const a = bearer('admin');
    expect((await request(app).patch(`/api/users/${me.id}`).set(a).send({ isActive: false })).status).toBe(400);
    const r = await db('roles').where({ code: 'employee' }).first();
    expect((await request(app).patch(`/api/users/${me.id}`).set(a).send({ roleId: r.id })).status).toBe(400);
  });

  it('deactivation and role change revoke access immediately; reset password works', async () => {
    const a = bearer('admin');
    const target = await db('users').where({ username: 'itp_finance' }).first();
    expect((await request(app).get('/api/dashboard-probe').set(bearer('finance'))).status).toBe(404); // token valid (route absent)
    const d = await request(app).patch(`/api/users/${target.id}`).set(a).send({ isActive: false });
    expect(d.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(bearer('finance'))).status).toBe(401);
    await request(app).patch(`/api/users/${target.id}`).set(a).send({ isActive: true });

    const rp = await request(app).post(`/api/users/${target.id}/reset-password`).set(a).send({ newPassword: 'Another123', mustChangePassword: true });
    expect(rp.status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ username: 'itp_finance', password: PASS })).status).toBe(401);
    const l = await request(app).post('/api/auth/login').send({ username: 'itp_finance', password: 'Another123' });
    expect(l.body.user.mustChangePassword).toBe(true);
  });

  it('writes audit logs for user changes', async () => {
    const n = await db('audit_logs').where({ username: 'itp_admin', entity: 'user' }).count({ c: '*' }).first();
    expect(Number(n?.c)).toBeGreaterThan(0);
  });
});

describe('employee Excel import', () => {
  it('previews without writing, then commits only valid rows and creates new departments', async () => {
    const a = bearer('admin');
    const { buf, name } = await xlsx([
      ['ITPI1', 'สมชาย', 'ใจดี', 'ITP แผนกใหม่', 'พนักงาน', 'itpi1@example.com', 'ทำงาน'],
      ['ITPI2', 'สมหญิง', 'รักดี', null, null, 'not-an-email', null],
      ['ITPI1', 'ซ้ำ', 'ในไฟล์', null, null, null, null],
      ['ITP1', 'ซ้ำ', 'ในระบบ', null, null, null, null],
      ['ITPI3', 'สมศักดิ์', 'มั่นคง', null, null, null, 'สถานะมั่ว'],
    ]);
    const prev = await request(app).post('/api/employees/import').set(a).attach('file', buf, name);
    expect(prev.status).toBe(200);
    expect(prev.body.committed).toBe(false);
    expect(prev.body.summary).toMatchObject({ total: 5, valid: 1, invalid: 4 });
    expect(prev.body.summary.newDepartments).toEqual(['ITP แผนกใหม่']);
    expect(await db('employees').where({ employee_code: 'ITPI1' }).first()).toBeUndefined();

    const done = await request(app).post('/api/employees/import?commit=true').set(a).attach('file', buf, name);
    expect(done.body.committed).toBe(true);
    const row = await db('employees as e').join('departments as d', 'd.id', 'e.department_id').where('e.employee_code', 'ITPI1').first();
    expect(row.name).toBe('ITP แผนกใหม่');
    expect(await db('employees').where({ employee_code: 'ITPI2' }).first()).toBeUndefined();

    const again = await request(app).post('/api/employees/import?commit=true').set(a).attach('file', buf, name);
    expect(again.body.summary.valid).toBe(0); // idempotent: nothing duplicated
  });

  it('rejects non-xlsx, missing headers, and missing file', async () => {
    const a = bearer('admin');
    expect((await request(app).post('/api/employees/import').set(a).attach('file', Buffer.from('a,b'), 'x.csv')).status).toBe(400);
    expect((await request(app).post('/api/employees/import').set(a)).status).toBe(400);
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('s').addRow(['foo', 'bar']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    expect((await request(app).post('/api/employees/import').set(a).attach('file', buf, 'itp_bad.xlsx')).status).toBe(400);
  });

  it('serves a template to admin', async () => {
    const r = await request(app).get('/api/employees/import/template').set(bearer('admin'));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/spreadsheetml/);
  });
});


