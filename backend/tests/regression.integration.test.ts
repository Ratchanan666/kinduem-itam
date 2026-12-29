import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import 'dotenv/config';

// Regression tests for bugs found during the full code review (docs/test_cases_and_results.md, TS-08)
process.env.NODE_ENV = 'test';
const PASS = 'Passw0rdTest';

let app: Express;
let db: typeof import('../src/db/knex.js').db;
const tokens: Record<string, string> = {};
const userIds: Record<string, number> = {};
const bearer = (r: string) => ({ Authorization: `Bearer ${tokens[r]}` });
let empId = 0;
let catId = 0;
let seq = 0;

async function cleanup() {
  const assets = await db('assets').where('asset_code', 'like', 'ITX-%').pluck('id');
  const reps = await db('repair_requests').whereIn('asset_id', assets).pluck('id');
  await db('repair_records').whereIn('repair_request_id', reps).del();
  await db('repair_requests').whereIn('id', reps).del();
  const brws = await db('borrow_requests').where('reason', 'like', 'ITX\\_%').pluck('id');
  await db('borrow_items').whereIn('borrow_request_id', brws).del();
  await db('borrow_requests').whereIn('id', brws).del();
  await db('asset_status_history').whereIn('asset_id', assets).del();
  await db('asset_assignments').whereIn('asset_id', assets).del();
  await db('assets').whereIn('id', assets).del();
  await db('users').where('username', 'like', 'itx\\_%').del();
  await db('employees').where('employee_code', 'like', 'ITX%').del();
  await db('asset_categories').where('code', 'like', 'ITX%').del();
  await db('audit_logs').where('username', 'like', 'itx\\_%').del();
}

beforeAll(async () => {
  db = (await import('../src/db/knex.js')).db;
  app = (await import('../src/app.js')).createApp();
  await cleanup();
  [empId] = await db('employees').insert({ employee_code: 'ITXE1', first_name: 'รีเกรส', last_name: 'ทดสอบ', status: 'active' });
  [catId] = await db('asset_categories').insert({ code: 'ITX', name: 'ITX Cat', is_active: true });
  for (const code of ['admin', 'it_support', 'employee']) {
    const role = await db('roles').where({ code }).first();
    [userIds[code]] = await db('users').insert({
      username: `itx_${code}`, password_hash: await bcrypt.hash(PASS, 4), role_id: role.id, employee_id: code === 'employee' ? empId : null,
    });
    tokens[code] = (await request(app).post('/api/auth/login').send({ username: `itx_${code}`, password: PASS })).body.accessToken;
  }
});
afterAll(async () => {
  await cleanup();
  await db.destroy();
});

const newAsset = async (extra = {}) => {
  const r = await request(app).post('/api/assets').set(bearer('admin'))
    .send({ assetCode: `ITX-${++seq}`, name: `Asset ${seq}`, categoryId: catId, ...extra });
  expect(r.status).toBe(201);
  return r.body.id as number;
};
const assetStatus = async (id: number) => (await request(app).get(`/api/assets/${id}`).set(bearer('admin'))).body.asset.status;
const patchRepair = (id: number, body: object) => request(app).patch(`/api/repairs/${id}`).set(bearer('it_support')).send(body);
const report = async (assetId: number) => {
  const r = await request(app).post('/api/repairs').set(bearer('it_support')).send({ assetId, reportedByEmployeeId: empId, symptom: 'ITX อาการเสีย' });
  expect(r.status).toBe(201);
  return r.body.repair.id as number;
};
const borrowAndHandover = async (assetId: number) => {
  const b = await request(app).post('/api/borrows').set(bearer('employee')).send({ reason: 'ITX_ยืม', neededDate: '2026-12-29', assetIds: [assetId] });
  expect(b.status).toBe(201);
  await request(app).post(`/api/borrows/${b.body.id}/review`).set(bearer('admin')).send({ decision: 'approved' });
  const h = await request(app).post(`/api/borrows/${b.body.id}/handover`).set(bearer('it_support'));
  expect(h.status).toBe(200);
  return h.body;
};
const returnBorrow = (b: any) =>
  request(app).post(`/api/borrows/${b.id}/return`).set(bearer('it_support')).send({ items: [{ borrowItemId: b.items[0].id, damaged: false }] });

describe('input validation', () => {
  it('rejects calendar dates that do not exist with 400 instead of 500', async () => {
    const bad = '2026-02-31';
    const a = await request(app).post('/api/assets').set(bearer('admin')).send({ assetCode: 'ITX-BAD', name: 'x', categoryId: catId, purchaseDate: bad });
    expect(a.status).toBe(400);
    const id = await newAsset();
    const b = await request(app).post('/api/borrows').set(bearer('employee')).send({ reason: 'ITX_วันที่ผิด', neededDate: bad, assetIds: [id] });
    expect(b.status).toBe(400);
    const d = await request(app).post(`/api/assets/${id}/dispose`).set(bearer('admin')).send({ disposalDate: bad, reason: 'other', conditionNote: 'x' });
    expect(d.status).toBe(400);
    expect((await request(app).get(`/api/reports/repairs?dateFrom=${bad}`).set(bearer('admin'))).status).toBe(400);
  });
});

describe('asset status stays consistent with repair tickets', () => {
  it('returning a borrowed asset keeps it "repairing" while its repair ticket is open, and it is released when the repair completes', async () => {
    const id = await newAsset();
    const b = await borrowAndHandover(id);
    const rep = await report(id);
    expect((await patchRepair(rep, { status: 'in_progress' })).status).toBe(200);
    expect((await returnBorrow(b)).status).toBe(200);
    expect(await assetStatus(id)).toBe('repairing');
    expect((await patchRepair(rep, { status: 'completed', resultDetail: 'ok' })).status).toBe(200);
    expect(await assetStatus(id)).toBe('available');
  });

  it('returning a borrowed asset that was judged unrepairable does not make it available again', async () => {
    const id = await newAsset();
    const b = await borrowAndHandover(id);
    const rep = await report(id);
    expect((await patchRepair(rep, { status: 'unrepairable', resultDetail: 'บอร์ดไหม้' })).status).toBe(200);
    expect((await returnBorrow(b)).status).toBe(200);
    expect(await assetStatus(id)).toBe('repairing');
  });

  it('blocks a manual switch to available/lost while a repair ticket is open', async () => {
    const id = await newAsset();
    const rep = await report(id);
    await patchRepair(rep, { status: 'in_progress' });
    for (const status of ['available', 'lost']) {
      const r = await request(app).post(`/api/assets/${id}/status`).set(bearer('it_support')).send({ status, note: 'x' });
      expect(r.status).toBe(409);
    }
    // moving it to another location without changing the status is still allowed
    expect((await request(app).post(`/api/assets/${id}/status`).set(bearer('it_support')).send({ status: 'repairing', note: 'ย้ายที่เก็บ' })).status).toBe(200);
  });

  it('assigns the repair to the current account when no technician is chosen', async () => {
    const rep = await report(await newAsset());
    const r = await patchRepair(rep, { status: 'in_progress', assignedTo: null });
    expect(r.body.repair.assignedTo).toBe(userIds.it_support);
  });
});

describe('master data', () => {
  it('an asset whose category was deactivated can still be edited', async () => {
    const [oldCat] = await db('asset_categories').insert({ code: 'ITXOLD', name: 'ITX Old', is_active: true });
    const id = await newAsset({ categoryId: oldCat });
    await db('asset_categories').where({ id: oldCat }).update({ is_active: false });
    const code = `ITX-${seq}`;
    expect((await request(app).put(`/api/assets/${id}`).set(bearer('admin')).send({ assetCode: code, name: 'แก้ชื่อ', categoryId: oldCat })).status).toBe(200);
  });
});

describe('time and concurrency', () => {
  it('timestamps written by MySQL are UTC, like the ones written by the API', async () => {
    const id = await newAsset();
    const { body } = await request(app).get(`/api/assets/${id}`).set(bearer('admin'));
    const t = Date.parse(`${body.statusHistory[0].changedAt.replace(' ', 'T')}Z`);
    expect(Math.abs(Date.now() - t)).toBeLessThan(60_000);
  });

  it('simultaneous requests all succeed and get unique running numbers', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 8; i++) ids.push(await newAsset());
    const res = await Promise.all(ids.map((id) =>
      request(app).post('/api/borrows').set(bearer('employee')).send({ reason: 'ITX_พร้อมกัน', neededDate: '2026-12-29', assetIds: [id] })));
    expect(res.map((r) => r.status)).toEqual(ids.map(() => 201));
    expect(new Set(res.map((r) => r.body.requestNo)).size).toBe(ids.length);
  });

  it('simultaneous uses of one refresh token cannot create two sessions', async () => {
    const l = await request(app).post('/api/auth/login').send({ username: 'itx_employee', password: PASS });
    const cookie = l.headers['set-cookie'][0].split(';')[0];
    const res = await Promise.all([1, 2, 3].map(() => request(app).post('/api/auth/refresh').set('Cookie', cookie)));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
  });
});

describe('cancelling requests', () => {
  const cancel = (kind: string, id: number, role: string, body?: object) => {
    const r = request(app).post(`/api/${kind}/${id}/cancel`).set(bearer(role));
    return body ? r.send(body) : r;
  };
  const lastAudit = async (entity: string, id: number) => db('audit_logs').where({ entity, entity_id: String(id), action: 'CANCEL' }).first();

  it('an approved borrow needs a reason to cancel, keeps the history, and can no longer be handed over', async () => {
    const assetId = await newAsset();
    const b = await request(app).post('/api/borrows').set(bearer('employee')).send({ reason: 'ITX_ยกเลิก', neededDate: '2026-12-29', assetIds: [assetId] });
    const id = b.body.id;
    await request(app).post(`/api/borrows/${id}/review`).set(bearer('admin')).send({ decision: 'approved', note: 'อนุมัติ' });
    expect((await cancel('borrows', id, 'employee')).status).toBe(400);
    expect((await cancel('borrows', id, 'employee', { reason: '   ' })).status).toBe(400);
    expect((await cancel('borrows', id, 'it_support', { reason: 'x' })).status).toBe(403);
    const c = await cancel('borrows', id, 'employee', { reason: 'ไม่ได้ใช้แล้ว' });
    expect(c.body).toMatchObject({ status: 'cancelled', cancelReason: 'ไม่ได้ใช้แล้ว', cancelledBy: 'itx_employee', reviewedBy: 'itx_admin', reviewNote: 'อนุมัติ' });
    expect(c.body.cancelledAt).toBeTruthy();
    const log = await lastAudit('borrow_request', id);
    expect(JSON.stringify([log.old_values, log.new_values])).toMatch(/approved.*ไม่ได้ใช้แล้ว/);
    expect((await request(app).post(`/api/borrows/${id}/handover`).set(bearer('it_support'))).status).toBe(400);
    expect(await assetStatus(assetId)).toBe('available');
  });

  it('a pending borrow can still be cancelled without a reason; a handed-over one cannot be cancelled', async () => {
    const id1 = await newAsset();
    const b = await request(app).post('/api/borrows').set(bearer('employee')).send({ reason: 'ITX_รอ', neededDate: '2026-12-29', assetIds: [id1] });
    expect((await cancel('borrows', b.body.id, 'employee')).status).toBe(200);
    const h = await borrowAndHandover(await newAsset());
    expect((await cancel('borrows', h.id, 'admin', { reason: 'x' })).status).toBe(400);
  });

  it('an approved requisition can be cancelled with a reason; stock is untouched and it cannot be issued', async () => {
    const [con] = await db('consumables').insert({ code: 'ITX-CON', name: 'ITX', unit: 'ชิ้น', quantity_on_hand: 10, reorder_level: 0 });
    const r = await request(app).post('/api/requisitions').set(bearer('employee')).send({ reason: 'ITX_เบิก', items: [{ consumableId: con, quantityRequested: 4 }] });
    const id = r.body.id;
    try {
      await request(app).post(`/api/requisitions/${id}/review`).set(bearer('admin')).send({ decision: 'approved' });
      expect((await cancel('requisitions', id, 'admin', {})).status).toBe(400);
      const c = await cancel('requisitions', id, 'admin', { reason: 'ของหมด' });
      expect(c.body).toMatchObject({ status: 'cancelled', cancelReason: 'ของหมด', cancelledBy: 'itx_admin' });
      expect(await lastAudit('requisition_request', id)).toBeTruthy();
      const i = await request(app).post(`/api/requisitions/${id}/issue`).set(bearer('it_support')).send({ items: [{ requisitionItemId: r.body.items[0].id, quantityIssued: 4 }] });
      expect(i.status).toBe(400);
      expect((await db('consumables').where({ id: con }).first()).quantity_on_hand).toBe(10);
    } finally {
      await db('requisition_items').where({ requisition_request_id: id }).del();
      await db('requisition_requests').where({ id }).del();
      await db('consumables').where({ id: con }).del();
    }
  });
});

describe('employee search', () => {
  it('finds staff beyond the first 100 by name or code, and can exclude those who already have an account', async () => {
    await db('employees').insert(Array.from({ length: 130 }, (_, i) => ({ employee_code: `ITXM${String(i).padStart(3, '0')}`, first_name: 'มวลชน', last_name: `คนที่${i}`, status: 'active' })));
    const get = async (qs: string) => (await request(app).get(`/api/employees?status=active&pageSize=20&${qs}`).set(bearer('admin'))).body;
    expect((await get('search=ITXM129')).items).toHaveLength(1);
    expect((await get(`search=${encodeURIComponent('คนที่129')}`)).items[0].employeeCode).toBe('ITXM129');
    const page7 = await get(`search=${encodeURIComponent('มวลชน')}&page=7`);
    expect(page7.pagination.total).toBe(130);
    expect(page7.items).toHaveLength(10);
    expect((await get('search=ITXE1')).items).toHaveLength(1);
    expect((await get('search=ITXE1&hasAccount=false')).items).toHaveLength(0);
  });
});
