import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import 'dotenv/config';

process.env.NODE_ENV = 'test';
const PASS = 'Passw0rdTest';
const ROLES = ['admin', 'it_support', 'employee', 'finance', 'purchasing'] as const;

let app: Express;
let db: typeof import('../src/db/knex.js').db;
const tokens: Record<string, string> = {};
const bearer = (r: string) => ({ Authorization: `Bearer ${tokens[r]}` });

let empAId = 0;
let empBId = 0;
let catId = 0;
let locId = 0;

async function cleanup() {
  const assets = await db('assets').where('asset_code', 'like', 'ITA-%').orWhere('name', 'like', 'ITA_%').pluck('id');
  if (assets.length) {
    await db('asset_disposals').whereIn('asset_id', assets).del();
    await db('asset_status_history').whereIn('asset_id', assets).del();
    await db('asset_assignments').whereIn('asset_id', assets).del();
    await db('assets').whereIn('id', assets).del();
  }
  await db('users').where('username', 'like', 'ita\\_%').del();
  await db('employees').where('employee_code', 'like', 'ITA%').del();
  await db('asset_categories').where('code', 'like', 'ITA%').del();
  await db('locations').where('name', 'like', 'ITA%').del();
  await db('audit_logs').where('username', 'like', 'ita\\_%').del();
}

beforeAll(async () => {
  db = (await import('../src/db/knex.js')).db;
  app = (await import('../src/app.js')).createApp();
  await cleanup();

  [empAId] = await db('employees').insert({ employee_code: 'ITAE1', first_name: 'สมศรี', last_name: 'ถือครอง', status: 'active' });
  [empBId] = await db('employees').insert({ employee_code: 'ITAE2', first_name: 'สมปอง', last_name: 'คนอื่น', status: 'active' });
  [catId] = await db('asset_categories').insert({ code: 'ITA', name: 'ITA Test Category', is_active: true });
  [locId] = await db('locations').insert({ name: 'ITA ห้องทดสอบ', is_active: true });

  for (const code of ROLES) {
    const role = await db('roles').where({ code }).first();
    await db('users').insert({
      username: `ita_${code}`,
      password_hash: await bcrypt.hash(PASS, 4),
      role_id: role.id,
      employee_id: code === 'employee' ? empAId : null,
    });
    const res = await request(app).post('/api/auth/login').send({ username: `ita_${code}`, password: PASS });
    tokens[code] = res.body.accessToken;
  }
});

afterAll(async () => {
  await cleanup();
  await db.destroy();
});

describe('Asset Management, Barcode & Lifecycle (real MySQL)', () => {
  let asset1Id = 0;
  let asset1Code = '';
  let asset2Id = 0;

  it('auto-generates non-duplicate asset_code/barcode and enforces RBAC on purchasePrice', async () => {
    const c1 = await request(app)
      .post('/api/assets')
      .set(bearer('admin'))
      .send({
        name: 'ITA_ThinkPad X1',
        categoryId: catId,
        brand: 'Lenovo',
        model: 'X1 Carbon',
        serialNumber: 'ITA-SN-001',
        purchaseDate: '2024-01-15',
        purchasePrice: 48500.5,
        warrantyStartDate: '2024-01-15',
        warrantyEndDate: '2027-01-15',
        usefulLifeMonths: 36,
        locationId: locId,
      });
    expect(c1.status).toBe(201);
    expect(c1.body.assetCode).toMatch(/^ITA-\d{4}-0001$/);
    expect(c1.body.barcode).toBe(c1.body.assetCode);
    expect(c1.body.purchasePrice).toBe(48500.5);
    expect(c1.body.endOfLifeDate).toBe('2027-01-15');
    asset1Id = c1.body.id;
    asset1Code = c1.body.assetCode;

    // Next auto-generated code increments sequence
    const c2 = await request(app)
      .post('/api/assets')
      .set(bearer('it_support'))
      .send({
        name: 'ITA_Dell Monitor',
        categoryId: catId,
        serialNumber: 'ITA-SN-002',
        purchasePrice: 9999, // IT Support lacks asset.price.read -> ignored/null
      });
    expect(c2.status).toBe(201);
    expect(c2.body.assetCode).toMatch(/^ITA-\d{4}-0002$/);
    expect(c2.body.purchasePrice).toBeUndefined();
    asset2Id = c2.body.id;

    // Duplicate serial number or duplicate custom code rejected with 409
    const dupSn = await request(app)
      .post('/api/assets')
      .set(bearer('admin'))
      .send({ name: 'ITA_Dup', categoryId: catId, serialNumber: 'ITA-SN-001' });
    expect(dupSn.status).toBe(409);

    const dupCode = await request(app)
      .post('/api/assets')
      .set(bearer('admin'))
      .send({ assetCode: asset1Code, name: 'ITA_DupCode', categoryId: catId });
    expect(dupCode.status).toBe(409);

    // Invalid warranty range rejected
    const badWarranty = await request(app)
      .post('/api/assets')
      .set(bearer('admin'))
      .send({ name: 'ITA_BadDate', categoryId: catId, warrantyStartDate: '2026-05-10', warrantyEndDate: '2026-05-01' });
    expect(badWarranty.status).toBe(400);
  });

  it('hides purchasePrice from IT Support and Purchasing, shows to Admin and Finance, and preserves price on IT Support edit', async () => {
    const fin = await request(app).get(`/api/assets/${asset1Id}`).set(bearer('finance'));
    expect(fin.status).toBe(200);
    expect(fin.body.asset.purchasePrice).toBe(48500.5);

    for (const role of ['it_support', 'purchasing'] as const) {
      const r = await request(app).get(`/api/assets/${asset1Id}`).set(bearer(role));
      expect(r.status).toBe(200);
      expect(r.body.asset.purchasePrice).toBeUndefined();
      expect(JSON.stringify(r.body)).not.toContain('48500.5');
    }

    // IT Support edits asset description; stored purchase_price must remain 48500.5
    const edit = await request(app)
      .put(`/api/assets/${asset1Id}`)
      .set(bearer('it_support'))
      .send({
        name: 'ITA_ThinkPad X1',
        categoryId: catId,
        brand: 'Lenovo',
        model: 'X1 Carbon',
        serialNumber: 'ITA-SN-001',
        purchaseDate: '2024-01-15',
        warrantyStartDate: '2024-01-15',
        warrantyEndDate: '2027-01-15',
        usefulLifeMonths: 36,
        locationId: locId,
        description: 'อัปเดตโดย IT',
      });
    expect(edit.status).toBe(200);
    const finAfter = await request(app).get(`/api/assets/${asset1Id}`).set(bearer('finance'));
    expect(finAfter.body.asset.purchasePrice).toBe(48500.5);

    // Non-managers cannot edit assets
    for (const role of ['employee', 'finance', 'purchasing'] as const) {
      expect((await request(app).post('/api/assets').set(bearer(role)).send({ name: 'X', categoryId: catId })).status).toBe(403);
    }
  });

  it('enforces Employee isolation, assignment/return transactions, and barcode scan lookup', async () => {
    // Before assignment, employee sees 0 assets and cannot view asset1 detail
    const listBefore = await request(app).get('/api/assets').set(bearer('employee'));
    expect(listBefore.status).toBe(200);
    expect(listBefore.body.items).toHaveLength(0);
    expect((await request(app).get(`/api/assets/${asset1Id}`).set(bearer('employee'))).status).toBe(403);
    expect((await request(app).get(`/api/assets/scan/${asset1Code}`).set(bearer('employee'))).status).toBe(403);

    // Assign asset1 to empA
    const assign = await request(app)
      .post(`/api/assets/${asset1Id}/assign`)
      .set(bearer('it_support'))
      .send({ employeeId: empAId, note: 'มอบเครื่องประจำตำแหน่ง' });
    expect(assign.status).toBe(200);
    expect(assign.body.asset.status).toBe('in_use');
    expect(assign.body.asset.currentEmployeeId).toBe(empAId);

    // Cannot double-assign an already in_use asset
    const assignAgain = await request(app)
      .post(`/api/assets/${asset1Id}/assign`)
      .set(bearer('it_support'))
      .send({ employeeId: empBId });
    expect(assignAgain.status).toBe(400);

    // Employee A now sees ONLY asset1 (without purchasePrice!) and can scan its barcode
    const listOwn = await request(app).get('/api/assets').set(bearer('employee'));
    expect(listOwn.body.items).toHaveLength(1);
    expect(listOwn.body.items[0].id).toBe(asset1Id);
    expect(listOwn.body.items[0].purchasePrice).toBeUndefined();

    const scanOwn = await request(app).get(`/api/assets/scan/${asset1Code.toLowerCase()}`).set(bearer('employee'));
    expect(scanOwn.status).toBe(200);
    expect(scanOwn.body.asset.currentEmployeeId).toBe(empAId);
    expect(scanOwn.body.asset.purchasePrice).toBeUndefined();

    // Employee still cannot view asset2
    expect((await request(app).get(`/api/assets/${asset2Id}`).set(bearer('employee'))).status).toBe(403);

    // Batch barcode labels works for IT/Admin, blocked for Employee
    expect((await request(app).post('/api/assets/barcodes').set(bearer('employee')).send({ assetIds: [asset1Id] })).status).toBe(403);
    const labels = await request(app).post('/api/assets/barcodes').set(bearer('it_support')).send({ assetIds: [asset1Id, asset2Id] });
    expect(labels.status).toBe(200);
    expect(labels.body.items).toHaveLength(2);
  });

  it('prevents disposing an assigned asset, returns it cleanly, and disposes with full lifecycle history', async () => {
    // Cannot dispose while assigned
    const blockedDispose = await request(app)
      .post(`/api/assets/${asset1Id}/dispose`)
      .set(bearer('admin'))
      .send({ disposalDate: '2026-12-28', reason: 'end_of_life', conditionNote: 'ครบอายุ' });
    expect(blockedDispose.status).toBe(400);

    // Return asset from employee
    const ret = await request(app)
      .post(`/api/assets/${asset1Id}/return`)
      .set(bearer('it_support'))
      .send({ note: 'รับคืนเข้าคลัง IT' });
    expect(ret.status).toBe(200);
    expect(ret.body.asset.status).toBe('available');
    expect(ret.body.asset.currentEmployeeId).toBeNull();
    expect(ret.body.assignments[0].returnedAt).toBeTruthy();

    // Dispose asset2
    const disp = await request(app)
      .post(`/api/assets/${asset2Id}/dispose`)
      .set(bearer('it_support'))
      .send({ disposalDate: '2026-12-28', reason: 'not_cost_effective', conditionNote: 'จอแตก ค่าซ่อมเกินมูลค่า' });
    expect(disp.status).toBe(200);
    expect(disp.body.asset.status).toBe('retired');
    expect(disp.body.disposal.reason).toBe('not_cost_effective');
    expect(disp.body.statusHistory.length).toBeGreaterThanOrEqual(2);

    // Retired asset cannot be assigned, edited, or disposed twice
    expect((await request(app).post(`/api/assets/${asset2Id}/assign`).set(bearer('admin')).send({ employeeId: empAId })).status).toBe(400);
    expect((await request(app).put(`/api/assets/${asset2Id}`).set(bearer('admin')).send({ name: 'EditRetired', categoryId: catId })).status).toBe(400);
    expect(
      (await request(app).post(`/api/assets/${asset2Id}/dispose`).set(bearer('admin')).send({ disposalDate: '2026-12-28', reason: 'other', conditionNote: 'ซ้ำ' }))
        .status
    ).toBe(409);
  });
});

