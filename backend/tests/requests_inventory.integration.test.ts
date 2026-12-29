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

let emp1Id = 0;
let emp2Id = 0;
let catId = 0;

async function cleanup() {
  const reqs = await db('requisition_requests').where('reason', 'like', 'ITR_%').pluck('id');
  if (reqs.length) {
    const rItems = await db('requisition_items').whereIn('requisition_request_id', reqs).pluck('id');
    if (rItems.length) await db('consumable_transactions').whereIn('requisition_item_id', rItems).del();
    await db('requisition_items').whereIn('requisition_request_id', reqs).del();
    await db('requisition_requests').whereIn('id', reqs).del();
  }

  const cons = await db('consumables').where('code', 'like', 'ITR-%').pluck('id');
  if (cons.length) {
    await db('consumable_transactions').whereIn('consumable_id', cons).del();
    await db('consumables').whereIn('id', cons).del();
  }

  const brws = await db('borrow_requests').where('reason', 'like', 'ITR_%').pluck('id');
  if (brws.length) {
    await db('borrow_items').whereIn('borrow_request_id', brws).del();
    await db('borrow_requests').whereIn('id', brws).del();
  }

  const assets = await db('assets').where('asset_code', 'like', 'ITR-%').pluck('id');
  if (assets.length) {
    await db('asset_status_history').whereIn('asset_id', assets).del();
    await db('asset_assignments').whereIn('asset_id', assets).del();
    await db('assets').whereIn('id', assets).del();
  }

  await db('users').where('username', 'like', 'itr\\_%').del();
  await db('employees').where('employee_code', 'like', 'ITR%').del();
  await db('asset_categories').where('code', 'like', 'ITR%').del();
  await db('audit_logs').where('username', 'like', 'itr\\_%').del();
}

beforeAll(async () => {
  db = (await import('../src/db/knex.js')).db;
  app = (await import('../src/app.js')).createApp();
  await cleanup();

  [emp1Id] = await db('employees').insert({ employee_code: 'ITRE1', first_name: 'กานดา', last_name: 'ผู้ขอหนึ่ง', status: 'active' });
  [emp2Id] = await db('employees').insert({ employee_code: 'ITRE2', first_name: 'วิชัย', last_name: 'ผู้ขอสอง', status: 'active' });
  [catId] = await db('asset_categories').insert({ code: 'ITR', name: 'ITR Borrow Cat', is_active: true });

  const accounts: { key: string; role: string; empId: number | null }[] = [
    { key: 'admin', role: 'admin', empId: null },
    { key: 'admin_emp1', role: 'admin', empId: emp1Id }, // to test self-approval block even for admin linked to emp1
    { key: 'it_support', role: 'it_support', empId: null },
    { key: 'emp1', role: 'employee', empId: emp1Id },
    { key: 'emp2', role: 'employee', empId: emp2Id },
  ];

  // Ensure users.employee_id unique constraint isn't violated: admin_emp1 shouldn't share emp1Id with emp1!
  // Create empSelf for admin_self instead:
  const [empSelf] = await db('employees').insert({ employee_code: 'ITRES', first_name: 'แอดมิน', last_name: 'ขอเอง', status: 'active' });
  accounts[1].empId = empSelf;

  for (const acc of accounts) {
    const role = await db('roles').where({ code: acc.role }).first();
    await db('users').insert({
      username: `itr_${acc.key}`,
      password_hash: await bcrypt.hash(PASS, 4),
      role_id: role.id,
      employee_id: acc.empId,
    });
    const res = await request(app).post('/api/auth/login').send({ username: `itr_${acc.key}`, password: PASS });
    tokens[acc.key] = res.body.accessToken;
  }
});

afterAll(async () => {
  await cleanup();
  await db.destroy();
});

describe('Consumable Inventory & Requisition Flow (real MySQL)', () => {
  let rj45Id = 0;

  it('tracks consumable packs in smallest units (1 box = 100 pcs -> issue 20 -> remaining 80) and blocks over-issue', async () => {
    // Create RJ45 with 0 initial, then receive 1 box x 100 pcs
    const c = await request(app)
      .post('/api/consumables')
      .set(bearer('it_support'))
      .send({ code: 'ITR-RJ45', name: 'หัว RJ45 Cat6', category: 'Network', unit: 'ชิ้น', reorderLevel: 20 });
    expect(c.status).toBe(201);
    rj45Id = c.body.id;

    const rcv = await request(app)
      .post(`/api/consumables/${rj45Id}/receive`)
      .set(bearer('it_support'))
      .send({ packCount: 1, packSize: 100, note: 'รับเข้า 1 กล่อง (100 ชิ้น)' });
    expect(rcv.status).toBe(200);
    expect(rcv.body.quantityOnHand).toBe(100);
    expect(rcv.body.totalReceived).toBe(100);

    // Employee cannot view transaction ledger of others or adjust stock
    expect((await request(app).get(`/api/consumables/${rj45Id}/transactions`).set(bearer('emp1'))).status).toBe(403);
    expect((await request(app).post(`/api/consumables/${rj45Id}/adjust`).set(bearer('emp1')).send({ delta: -5, note: 'x' })).status).toBe(403);
    // IT Support cannot adjust below 0
    expect((await request(app).post(`/api/consumables/${rj45Id}/adjust`).set(bearer('it_support')).send({ delta: -150, note: 'เกินยอด' })).status).toBe(400);

    // Employee cannot request more than current stock (100)
    const overReq = await request(app)
      .post('/api/requisitions')
      .set(bearer('emp1'))
      .send({ reason: 'ITR_เกินสต็อก', items: [{ consumableId: rj45Id, quantityRequested: 120 }] });
    expect(overReq.status).toBe(400);

    // Employee 1 requests 25 pcs
    const req1 = await request(app)
      .post('/api/requisitions')
      .set(bearer('emp1'))
      .send({ reason: 'ITR_เข้าหัวสายแลนห้องประชุม', items: [{ consumableId: rj45Id, quantityRequested: 25 }] });
    expect(req1.status).toBe(201);
    expect(req1.body.status).toBe('pending');
    const req1Id = req1.body.id;
    const req1ItemId = req1.body.items[0].id;

    // Employee 2 cannot view Employee 1's requisition
    expect((await request(app).get(`/api/requisitions/${req1Id}`).set(bearer('emp2'))).status).toBe(403);

    // Employee and IT Support cannot approve
    expect((await request(app).post(`/api/requisitions/${req1Id}/review`).set(bearer('emp1')).send({ decision: 'approved' })).status).toBe(403);
    expect((await request(app).post(`/api/requisitions/${req1Id}/review`).set(bearer('it_support')).send({ decision: 'approved' })).status).toBe(403);

    // Self-approval blocked even if requester is an admin linked to an employee
    const selfReq = await request(app)
      .post('/api/requisitions')
      .set(bearer('admin_emp1'))
      .send({ reason: 'ITR_ขอเอง', items: [{ consumableId: rj45Id, quantityRequested: 5 }] });
    expect(selfReq.status).toBe(201);
    expect((await request(app).post(`/api/requisitions/${selfReq.body.id}/review`).set(bearer('admin_emp1')).send({ decision: 'approved' })).status).toBe(403);

    // Admin approves req1
    const appr = await request(app)
      .post(`/api/requisitions/${req1Id}/review`)
      .set(bearer('admin'))
      .send({ decision: 'approved', note: 'อนุมัติให้เบิก' });
    expect(appr.status).toBe(200);

    // IT Support issues actual 20 pcs (cannot issue 30 > 25 requested)
    expect(
      (await request(app).post(`/api/requisitions/${req1Id}/issue`).set(bearer('it_support')).send({
        items: [{ requisitionItemId: req1ItemId, quantityIssued: 30 }],
      })).status
    ).toBe(400);

    const iss = await request(app)
      .post(`/api/requisitions/${req1Id}/issue`)
      .set(bearer('it_support'))
      .send({ items: [{ requisitionItemId: req1ItemId, quantityIssued: 20 }] });
    expect(iss.status).toBe(200);
    expect(iss.body.status).toBe('issued');

    // Verify stock is now exactly 80 pcs and ledger reflects +100 and -20
    const after = await request(app).get(`/api/consumables/${rj45Id}`).set(bearer('it_support'));
    expect(after.body.quantityOnHand).toBe(80);
    expect(after.body.totalReceived).toBe(100);
    expect(after.body.totalIssued).toBe(20);
    expect(after.body.isLowStock).toBe(false);

    // Verify race/depletion protection: approve a request for 70, adjust stock down by 30 (leaving 50), then issue 70 -> 409 conflict & stock stays 50!
    const req2 = await request(app)
      .post('/api/requisitions')
      .set(bearer('emp2'))
      .send({ reason: 'ITR_เบิกล็อตใหญ่', items: [{ consumableId: rj45Id, quantityRequested: 70 }] });
    await request(app).post(`/api/requisitions/${req2.body.id}/review`).set(bearer('admin')).send({ decision: 'approved' });
    await request(app).post(`/api/consumables/${rj45Id}/adjust`).set(bearer('it_support')).send({ delta: -30, note: 'ตัดชำรุด' });

    const failIssue = await request(app)
      .post(`/api/requisitions/${req2.body.id}/issue`)
      .set(bearer('it_support'))
      .send({ items: [{ requisitionItemId: req2.body.items[0].id, quantityIssued: 70 }] });
    expect(failIssue.status).toBe(409);
    expect((await request(app).get(`/api/consumables/${rj45Id}`).set(bearer('it_support'))).body.quantityOnHand).toBe(50);
  });
});

describe('Borrowing & Return Flow (real MySQL)', () => {
  it('enforces asset availability, approval separation, handover locking, and return state transitions', async () => {
    const assetRes = await request(app)
      .post('/api/assets')
      .set(bearer('admin'))
      .send({ assetCode: 'ITR-PROJ-01', name: 'Projector Epson', categoryId: catId });
    expect(assetRes.status).toBe(201);
    const assetId = assetRes.body.id;

    // Emp1 and Emp2 both submit borrow requests while projector is still available
    const b1 = await request(app)
      .post('/api/borrows')
      .set(bearer('emp1'))
      .send({ reason: 'ITR_ประชุมลูกค้า A', neededDate: '2026-12-29', expectedReturnDate: '2026-12-30', assetIds: [assetId] });
    expect(b1.status).toBe(201);

    const b2 = await request(app)
      .post('/api/borrows')
      .set(bearer('emp2'))
      .send({ reason: 'ITR_ประชุมลูกค้า B', neededDate: '2026-12-29', assetIds: [assetId] });
    expect(b2.status).toBe(201);

    // Emp2 cannot see Emp1's borrow request
    expect((await request(app).get(`/api/borrows/${b1.body.id}`).set(bearer('emp2'))).status).toBe(403);

    // Emp1 and IT Support cannot approve borrow request
    expect((await request(app).post(`/api/borrows/${b1.body.id}/review`).set(bearer('emp1')).send({ decision: 'approved' })).status).toBe(403);
    expect((await request(app).post(`/api/borrows/${b1.body.id}/review`).set(bearer('it_support')).send({ decision: 'approved' })).status).toBe(403);

    // Admin approves both while still available, then IT hands over b1
    expect((await request(app).post(`/api/borrows/${b1.body.id}/review`).set(bearer('admin')).send({ decision: 'approved' })).status).toBe(200);
    expect((await request(app).post(`/api/borrows/${b2.body.id}/review`).set(bearer('admin')).send({ decision: 'approved' })).status).toBe(200);

    const ho1 = await request(app).post(`/api/borrows/${b1.body.id}/handover`).set(bearer('it_support'));
    expect(ho1.status).toBe(200);
    expect(ho1.body.status).toBe('handed_over');

    // Projector is now borrowed by Emp1 -> handing over b2 OR creating a new borrow request MUST fail with 409!
    expect((await request(app).post(`/api/borrows/${b2.body.id}/handover`).set(bearer('it_support'))).status).toBe(409);
    expect(
      (await request(app).post('/api/borrows').set(bearer('emp2')).send({ reason: 'ITR_ซ้ำ', neededDate: '2026-12-30', assetIds: [assetId] })).status
    ).toBe(409);

    // Permanent asset return endpoint rejects returning a borrowed item (forces use of borrow return flow)
    expect((await request(app).post(`/api/assets/${assetId}/return`).set(bearer('it_support')).send({})).status).toBe(400);

    // IT Support receives return via borrow return endpoint
    const ret = await request(app)
      .post(`/api/borrows/${b1.body.id}/return`)
      .set(bearer('it_support'))
      .send({ items: [{ borrowItemId: ho1.body.items[0].id, returnCondition: 'อุปกรณ์และสายครบ', damaged: false }] });
    expect(ret.status).toBe(200);
    expect(ret.body.status).toBe('returned');

    // Projector is available again, so b2 can now be handed over and returned!
    const ho2 = await request(app).post(`/api/borrows/${b2.body.id}/handover`).set(bearer('it_support'));
    expect(ho2.status).toBe(200);
    await request(app)
      .post(`/api/borrows/${b2.body.id}/return`)
      .set(bearer('it_support'))
      .send({ items: [{ borrowItemId: ho2.body.items[0].id, damaged: false }] });
  });
});

