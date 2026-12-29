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
  const reps = await db('repair_requests').where('symptom', 'like', 'ITRP_%').pluck('id');
  if (reps.length) {
    await db('repair_records').whereIn('repair_request_id', reps).del();
    await db('repair_requests').whereIn('id', reps).del();
  }
  const assets = await db('assets').where('asset_code', 'like', 'ITRP-%').pluck('id');
  if (assets.length) {
    await db('asset_disposals').whereIn('asset_id', assets).del();
    await db('asset_status_history').whereIn('asset_id', assets).del();
    await db('asset_assignments').whereIn('asset_id', assets).del();
    await db('assets').whereIn('id', assets).del();
  }
  await db('vendors').where('name', 'like', 'ITRP_%').del();
  await db('users').where('username', 'like', 'itrp\\_%').del();
  await db('employees').where('employee_code', 'like', 'ITRP%').del();
  await db('asset_categories').where('code', 'like', 'ITRP%').del();
  await db('audit_logs').where('username', 'like', 'itrp\\_%').del();
}

beforeAll(async () => {
  db = (await import('../src/db/knex.js')).db;
  app = (await import('../src/app.js')).createApp();
  await cleanup();

  [emp1Id] = await db('employees').insert({ employee_code: 'ITRPE1', first_name: 'ปิติ', last_name: 'แจ้งซ่อม', status: 'active' });
  [emp2Id] = await db('employees').insert({ employee_code: 'ITRPE2', first_name: 'มานะ', last_name: 'คนอื่น', status: 'active' });
  [catId] = await db('asset_categories').insert({ code: 'ITRP', name: 'ITRP Cat', is_active: true });

  for (const roleCode of ['admin', 'it_support', 'employee', 'finance', 'purchasing'] as const) {
    const role = await db('roles').where({ code: roleCode }).first();
    await db('users').insert({
      username: `itrp_${roleCode}`,
      password_hash: await bcrypt.hash(PASS, 4),
      role_id: role.id,
      employee_id: roleCode === 'employee' ? emp1Id : null,
    });
    const res = await request(app).post('/api/auth/login').send({ username: `itrp_${roleCode}`, password: PASS });
    tokens[roleCode] = res.body.accessToken;
  }
});

afterAll(async () => {
  await cleanup();
  await db.destroy();
});

describe('Repair & Maintenance Flow (real MySQL)', () => {
  it('supports in-house and external repairs, preserves repair_records history, syncs asset status, and enforces cost RBAC', async () => {
    const a1 = await request(app)
      .post('/api/assets')
      .set(bearer('admin'))
      .send({ assetCode: 'ITRP-NB-01', name: 'Notebook A', categoryId: catId });
    const a2 = await request(app)
      .post('/api/assets')
      .set(bearer('admin'))
      .send({ assetCode: 'ITRP-NB-02', name: 'Notebook B', categoryId: catId });
    const asset1Id = a1.body.id;
    const asset2Id = a2.body.id;

    // Assign asset1 to emp1; asset2 stays unassigned
    await request(app).post(`/api/assets/${asset1Id}/assign`).set(bearer('it_support')).send({ employeeId: emp1Id });

    // Employee CANNOT report repair on asset2 (not held by them)
    expect(
      (await request(app).post('/api/repairs').set(bearer('employee')).send({ assetId: asset2Id, symptom: 'ITRP_ไม่ใช่เครื่องตัวเอง' })).status
    ).toBe(403);

    // Employee reports repair on asset1
    const rep1 = await request(app)
      .post('/api/repairs')
      .set(bearer('employee'))
      .send({ assetId: asset1Id, symptom: 'ITRP_เปิดไม่ติด ไฟคีย์บอร์ดกระพริบ' });
    expect(rep1.status).toBe(201);
    expect(rep1.body.repair.status).toBe('pending_review');
    const rep1Id = rep1.body.repair.id;

    // Duplicate active repair on same asset rejected with 409
    expect(
      (await request(app).post('/api/repairs').set(bearer('employee')).send({ assetId: asset1Id, symptom: 'ITRP_แจ้งซ้ำ' })).status
    ).toBe(409);

    // Sent external without vendorId rejected with 400
    expect(
      (await request(app).patch(`/api/repairs/${rep1Id}`).set(bearer('it_support')).send({ status: 'sent_external' })).status
    ).toBe(400);

    // Create vendor, send external, then Admin records completion with cost 3500
    const vendor = await request(app)
      .post('/api/repairs/vendors')
      .set(bearer('it_support'))
      .send({ name: 'ITRP_ศูนย์บริการ Lenovo', contact: '02-000-0000' });
    expect(vendor.status).toBe(201);

    const ext = await request(app)
      .patch(`/api/repairs/${rep1Id}`)
      .set(bearer('it_support'))
      .send({ status: 'sent_external', repairType: 'external', vendorId: vendor.body.id, progressNote: 'ส่งเคลมเมนบอร์ด' });
    expect(ext.status).toBe(200);
    // Asset status became 'repairing'
    expect((await request(app).get(`/api/assets/${asset1Id}`).set(bearer('it_support'))).body.asset.status).toBe('repairing');

    // Closing without resultDetail fails
    expect((await request(app).patch(`/api/repairs/${rep1Id}`).set(bearer('admin')).send({ status: 'completed' })).status).toBe(400);

    const done = await request(app)
      .patch(`/api/repairs/${rep1Id}`)
      .set(bearer('admin'))
      .send({ status: 'completed', cost: 3500, resultDetail: 'เปลี่ยนเมนบอร์ดใหม่ ใช้งานได้ปกติ' });
    expect(done.status).toBe(200);
    expect(done.body.repair.cost).toBe(3500);
    expect(done.body.records).toHaveLength(3); // pending_review -> sent_external -> completed

    // Asset status restored to 'in_use' since emp1 still holds permanent assignment!
    expect((await request(app).get(`/api/assets/${asset1Id}`).set(bearer('it_support'))).body.asset.status).toBe('in_use');

    // RBAC on repair cost: visible to Finance, hidden from IT Support, Employee, Purchasing
    expect((await request(app).get(`/api/repairs/${rep1Id}`).set(bearer('finance'))).body.repair.cost).toBe(3500);
    for (const r of ['it_support', 'employee', 'purchasing'] as const) {
      const check = await request(app).get(`/api/repairs/${rep1Id}`).set(bearer(r));
      expect(check.status).toBe(200);
      expect(check.body.repair.cost).toBeUndefined();
      expect(JSON.stringify(check.body)).not.toContain('3500');
    }

    // Unrepairable flow on asset2: marks unrepairable, does NOT auto-retire, flags hasUnrepairableRecord for Purchasing/IT!
    const rep2 = await request(app)
      .post('/api/repairs')
      .set(bearer('it_support'))
      .send({ assetId: asset2Id, reportedByEmployeeId: emp2Id, symptom: 'ITRP_น้ำหกใส่เครื่องช็อต' });
    expect(rep2.status).toBe(201);

    await request(app)
      .patch(`/api/repairs/${rep2.body.repair.id}`)
      .set(bearer('it_support'))
      .send({ status: 'unrepairable', repairType: 'in_house', resultDetail: 'บอร์ดไหม้ ซ่อมไม่คุ้ม' });

    const a2After = await request(app).get(`/api/assets/${asset2Id}`).set(bearer('purchasing'));
    expect(a2After.body.asset.status).toBe('repairing'); // not auto-retired!
    expect(a2After.body.asset.hasUnrepairableRecord).toBe(true);
  });
});

