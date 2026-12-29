import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import 'dotenv/config';

process.env.NODE_ENV = 'test';
const PASS = 'Passw0rdTest';

let app: Express;
let db: typeof import('../src/db/knex.js').db;
const tokens: Record<string, string> = {};
const bearer = (r: string) => ({ Authorization: `Bearer ${tokens[r]}` });
const issue = (role: string, body: object) => request(app).post('/api/handover-documents').set(bearer(role)).send(body);

let empId = 0;
let assetA = 0;
let assetB = 0;

async function cleanup() {
  const assets = await db('assets').where('asset_code', 'like', 'ITHO-%').pluck('id');
  const emps = await db('employees').where('employee_code', 'like', 'ITHOE%').pluck('id');
  const borrows = await db('borrow_requests').whereIn('employee_id', emps).pluck('id');
  const assigns = await db('asset_assignments').whereIn('asset_id', assets).pluck('id');
  await db('handover_documents').whereIn('assignment_id', assigns).orWhereIn('borrow_request_id', borrows).del();
  await db('borrow_requests').whereIn('id', borrows).del();
  await db('asset_status_history').whereIn('asset_id', assets).del();
  await db('asset_assignments').whereIn('id', assigns).del();
  await db('assets').whereIn('id', assets).del();
  await db('users').where('username', 'like', 'itho\\_%').del();
  await db('employees').whereIn('id', emps).del();
  await db('asset_categories').where({ code: 'ITHO' }).del();
  await db('audit_logs').where('username', 'like', 'itho\\_%').del();
}

beforeAll(async () => {
  db = (await import('../src/db/knex.js')).db;
  app = (await import('../src/app.js')).createApp();
  await cleanup();

  [empId] = await db('employees').insert({ employee_code: 'ITHOE1', first_name: 'รับมอบ', last_name: 'ทดสอบ', status: 'active' });
  const [catId] = await db('asset_categories').insert({ code: 'ITHO', name: 'ITHO Test Category', is_active: true });
  [assetA] = await db('assets').insert({ asset_code: 'ITHO-A', name: 'โน้ตบุ๊กทดสอบ', category_id: catId, status: 'available', purchase_price: 999 });
  [assetB] = await db('assets').insert({ asset_code: 'ITHO-B', name: 'จอทดสอบ', category_id: catId, status: 'available' });

  for (const code of ['admin', 'it_support', 'employee', 'finance']) {
    const role = await db('roles').where({ code }).first();
    await db('users').insert({
      username: `itho_${code}`, password_hash: await bcrypt.hash(PASS, 4), role_id: role.id, employee_id: code === 'employee' ? empId : null,
    });
    tokens[code] = (await request(app).post('/api/auth/login').send({ username: `itho_${code}`, password: PASS })).body.accessToken;
  }
});

afterAll(async () => {
  await cleanup();
  await db.destroy();
});

describe('Handover documents (real MySQL)', () => {
  it('issues one numbered document per assignment and reuses it on reprint', async () => {
    await request(app).post(`/api/assets/${assetA}/assign`).set(bearer('it_support')).send({ employeeId: empId, note: 'เครื่องประจำ' });
    const { id: assignmentId } = await db('asset_assignments').where({ asset_id: assetA }).first();

    const [one, two] = await Promise.all([issue('it_support', { assignmentId }), issue('admin', { assignmentId })]);
    expect(one.status).toBe(200);
    expect(two.status).toBe(200);
    expect(one.body.docNo).toMatch(/^HO-\d{4}-\d{4,}$/);
    expect(two.body.docNo).toBe(one.body.docNo);
    expect(one.body.receiver).toMatchObject({ code: 'ITHOE1', name: 'รับมอบ ทดสอบ' });
    expect(one.body.giverName).toBe('itho_it_support');
    expect(one.body.items).toHaveLength(1);
    expect(one.body.items[0]).toMatchObject({ assetCode: 'ITHO-A', note: 'เครื่องประจำ' });
    expect(JSON.stringify(one.body)).not.toMatch(/price/i);

    const got = await request(app).get(`/api/handover-documents/${one.body.id}`).set(bearer('it_support'));
    expect(got.body).toEqual(one.body);
    for (const role of ['employee', 'finance']) {
      expect((await request(app).get(`/api/handover-documents/${one.body.id}`).set(bearer(role))).status).toBe(403);
      expect((await issue(role, { assignmentId })).status).toBe(403);
    }
  });

  it('issues a borrow document only after the equipment was handed over', async () => {
    const b = await request(app).post('/api/borrows').set(bearer('employee')).send({
      assetIds: [assetB], neededDate: '2026-12-01', expectedReturnDate: '2026-12-05', reason: 'ทดสอบใบส่งมอบ',
    });
    expect(b.status).toBe(201);
    const borrowRequestId = b.body.id;
    expect((await issue('it_support', { borrowRequestId })).status).toBe(400);
    await request(app).post(`/api/borrows/${borrowRequestId}/review`).set(bearer('admin')).send({ decision: 'approved' });
    expect((await issue('it_support', { borrowRequestId })).status).toBe(400);
    await request(app).post(`/api/borrows/${borrowRequestId}/handover`).set(bearer('it_support'));

    const doc = await issue('it_support', { borrowRequestId });
    expect(doc.status).toBe(200);
    expect(doc.body.docType).toBe('borrow');
    expect(doc.body.borrow).toMatchObject({ requestNo: b.body.requestNo, expectedReturnDate: '2026-12-05' });
    expect(doc.body.items.map((i: any) => i.assetCode)).toEqual(['ITHO-B']);

    const { id: assignmentId } = await db('asset_assignments').where({ asset_id: assetB }).first();
    expect((await issue('it_support', { assignmentId })).status).toBe(400); // borrowed items use the borrow document
  });

  it('rejects unknown or ambiguous targets', async () => {
    expect((await issue('it_support', {})).status).toBe(400);
    expect((await issue('it_support', { assignmentId: 1, borrowRequestId: 1 })).status).toBe(400);
    expect((await issue('it_support', { assignmentId: 999999999 })).status).toBe(404);
    expect((await request(app).get('/api/handover-documents/999999999').set(bearer('admin'))).status).toBe(404);
  });
});
