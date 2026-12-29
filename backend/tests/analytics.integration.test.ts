import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import type { Express } from 'express';
import 'dotenv/config';

process.env.NODE_ENV = 'test';
const PASS = 'Passw0rdTest';

let app: Express;
let db: typeof import('../src/db/knex.js').db;
const tokens: Record<string, string> = {};
const bearer = (r: string) => ({ Authorization: `Bearer ${tokens[r]}` });

let empId = 0;
let catId = 0;
let assetId = 0;

async function cleanup() {
  const assets = await db('assets').where('asset_code', 'like', 'ITAN-%').pluck('id');
  if (assets.length) {
    const reps = await db('repair_requests').whereIn('asset_id', assets).pluck('id');
    if (reps.length) {
      await db('repair_records').whereIn('repair_request_id', reps).del();
      await db('repair_requests').whereIn('id', reps).del();
    }
    await db('asset_disposals').whereIn('asset_id', assets).del();
    await db('asset_status_history').whereIn('asset_id', assets).del();
    await db('asset_assignments').whereIn('asset_id', assets).del();
    await db('assets').whereIn('id', assets).del();
  }
  await db('users').where('username', 'like', 'itan\\_%').del();
  await db('employees').where('employee_code', 'like', 'ITAN%').del();
  await db('asset_categories').where('code', 'like', 'ITAN%').del();
  await db('audit_logs').where('username', 'like', 'itan\\_%').del();
}

beforeAll(async () => {
  db = (await import('../src/db/knex.js')).db;
  app = (await import('../src/app.js')).createApp();
  await cleanup();

  [empId] = await db('employees').insert({ employee_code: 'ITANE1', first_name: 'สุชาติ', last_name: 'รายงาน', status: 'active' });
  [catId] = await db('asset_categories').insert({ code: 'ITAN', name: 'ITAN Analytics Cat', is_active: true });

  for (const roleCode of ['admin', 'it_support', 'employee', 'finance', 'purchasing'] as const) {
    const role = await db('roles').where({ code: roleCode }).first();
    await db('users').insert({
      username: `itan_${roleCode}`,
      password_hash: await bcrypt.hash(PASS, 4),
      role_id: role.id,
      employee_id: roleCode === 'employee' ? empId : null,
    });
    const res = await request(app).post('/api/auth/login').send({ username: `itan_${roleCode}`, password: PASS });
    tokens[roleCode] = res.body.accessToken;
  }

  const a = await request(app)
    .post('/api/assets')
    .set(bearer('admin'))
    .send({
      assetCode: 'ITAN-PC-01',
      name: 'คอมพิวเตอร์ทดสอบรายงาน',
      categoryId: catId,
      purchaseDate: '2025-06-01',
      purchasePrice: 32500,
      warrantyStartDate: '2025-06-01',
      warrantyEndDate: '2027-01-10',
      usefulLifeMonths: 19,
    });
  assetId = a.body.id;
  await request(app).post(`/api/assets/${assetId}/assign`).set(bearer('it_support')).send({ employeeId: empId });
});

afterAll(async () => {
  await cleanup();
  await db.destroy();
});

describe('Dashboard, Reports (Excel & PDF) and Settings RBAC (real MySQL)', () => {
  it('returns role-scoped dashboards without leaking finance totals to IT Support, Purchasing, or Employee', async () => {
    const adm = await request(app).get('/api/dashboard').set(bearer('admin'));
    expect(adm.status).toBe(200);
    expect(adm.body.mode).toBe('enterprise');
    expect(adm.body.finance.totalPurchaseValue).toBeGreaterThanOrEqual(32500);

    const fin = await request(app).get('/api/dashboard').set(bearer('finance'));
    expect(fin.status).toBe(200);
    expect(fin.body.finance.totalPurchaseValue).toBeGreaterThanOrEqual(32500);

    for (const r of ['it_support', 'purchasing'] as const) {
      const d = await request(app).get('/api/dashboard').set(bearer(r));
      expect(d.status).toBe(200);
      expect(d.body.mode).toBe('enterprise');
      expect(d.body.finance).toBeNull();
    }

    const empDash = await request(app).get('/api/dashboard').set(bearer('employee'));
    expect(empDash.status).toBe(200);
    expect(empDash.body.mode).toBe('employee');
    expect(empDash.body.counts.myAssets).toBe(1);
    expect(JSON.stringify(empDash.body)).not.toContain('32500');
  });

  it('generates JSON, Excel (.xlsx), and Thai PDF (.pdf) reports with per-role column RBAC', async () => {
    // Employee has no report.view
    expect((await request(app).get('/api/reports/assets').set(bearer('employee'))).status).toBe(403);

    // Finance sees purchasePrice in assets report, cannot access borrows report
    const finRep = await request(app).get('/api/reports/assets').set(bearer('finance'));
    expect(finRep.status).toBe(200);
    expect(finRep.body.columns.some((c: any) => c.key === 'purchasePrice')).toBe(true);
    expect((await request(app).get('/api/reports/borrows').set(bearer('finance'))).status).toBe(403);

    // IT Support and Purchasing see assets report WITHOUT purchasePrice
    const itRep = await request(app).get('/api/reports/assets').set(bearer('it_support'));
    expect(itRep.status).toBe(200);
    expect(itRep.body.columns.some((c: any) => c.key === 'purchasePrice')).toBe(false);

    // Excel binary export parses back cleanly with ExcelJS
    const xlsxRes = await request(app)
      .get('/api/reports/assets?format=xlsx')
      .set(bearer('admin'))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toMatch(/spreadsheetml/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.body);
    expect(wb.worksheets[0].rowCount).toBeGreaterThan(5);

    // PDF binary export starts with %PDF-1.
    const pdfRes = await request(app)
      .get('/api/reports/assets?format=pdf')
      .set(bearer('admin'))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toMatch(/application\/pdf/);
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  const report = (role: string, path: string) => request(app).get(`/api/reports/${path}`).set(bearer(role));
  const summaryOf = (body: any) => Object.fromEntries(body.summary.map((s: any) => [s.label, s.value]));

  it('depreciates assets in a straight line, by day, down to 1 baht', async () => {
    // 1,097 baht over 36 months from 2023-01-01 = 1,096 days (2024 is a leap year), so exactly 1 baht a day.
    const [id] = await db('assets').insert({
      asset_code: 'ITAN-DEP', name: 'ทดสอบค่าเสื่อม', category_id: catId, status: 'available',
      purchase_date: '2023-01-01', purchase_price: 1097, useful_life_months: 36,
    });
    const [incomplete] = await db('assets').insert({ asset_code: 'ITAN-NOPRICE', name: 'ไม่มีราคา', category_id: catId, status: 'available' });
    const at = async (date: string) => {
      const res = await report('finance', `depreciation?categoryId=${catId}&dateTo=${date}`);
      expect(res.status).toBe(200);
      return { body: res.body, row: res.body.rows.find((r: any) => r.assetCode === 'ITAN-DEP') };
    };

    expect((await at('2022-12-31')).row).toBeUndefined(); // not bought yet
    expect((await at('2023-01-01')).row).toMatchObject({ accumulated: '0.00', bookValue: '1,097.00' });
    expect((await at('2023-12-31')).row).toMatchObject({ thisYear: '364.00', accumulated: '364.00', bookValue: '733.00' });
    const y2024 = await at('2024-12-31');
    expect(y2024.row).toMatchObject({ thisYear: '366.00', accumulated: '730.00', bookValue: '367.00' });
    expect(y2024.body.rows.find((r: any) => r.assetCode === 'ITAN-NOPRICE')).toMatchObject({ price: '-', bookValue: '-' });
    expect(summaryOf(y2024.body)['ราคาซื้อรวม']).toBe('1,097.00 บาท');
    expect((await at('2030-06-30')).row).toMatchObject({ thisYear: '0.00', accumulated: '1,096.00', bookValue: '1.00' });

    const admin = await db('users').where({ username: 'itan_admin' }).first();
    await db('asset_disposals').insert({ asset_id: id, disposal_date: '2025-01-10', reason: 'end_of_life', condition_note: 'ทดสอบ', approved_by: admin.id });
    expect((await at('2025-01-09')).row).toBeDefined();
    expect((await at('2025-01-10')).row).toBeUndefined(); // off the books
    await db('asset_disposals').where({ asset_id: id }).del();
    await db('assets').whereIn('id', [id, incomplete]).del();
  });

  it('lists purchase and repair spending with totals per year', async () => {
    await db('repair_requests').insert({
      repair_no: 'ITAN-REP-1', asset_id: assetId, reported_by_employee_id: empId, symptom: 'ทดสอบ', status: 'completed',
      reported_at: '2025-12-20 03:00:00', completed_at: '2025-12-31 18:00:00', cost: 1500.5, // 1 Jan 2026 in Thailand
    });
    const all = await report('finance', `expenses?categoryId=${catId}`);
    expect(all.status).toBe(200);
    expect(all.body.rows.map((r: any) => [r.date, r.kind, r.amount])).toEqual([
      ['2026-01-01', 'ซ่อมบำรุง', '1,500.50'],
      ['2025-06-01', 'ซื้อทรัพย์สิน', '32,500.00'],
    ]);
    expect(summaryOf(all.body)).toMatchObject({
      'ค่าซื้อทรัพย์สิน': '32,500.00 บาท', 'ค่าซ่อมบำรุง': '1,500.50 บาท', 'ค่าใช้จ่ายรวม': '34,000.50 บาท',
      'รวมปี 2026': '1,500.50 บาท', 'รวมปี 2025': '32,500.00 บาท',
    });
    const y2025 = await report('finance', `expenses?categoryId=${catId}&dateFrom=2025-01-01&dateTo=2025-12-31`);
    expect(y2025.body.rows).toHaveLength(1);
    expect(summaryOf(y2025.body)['ค่าใช้จ่ายรวม']).toBe('32,500.00 บาท');
  });

  it('allows the finance reports only for Admin and Finance, in every format', async () => {
    for (const type of ['depreciation', 'expenses']) {
      for (const role of ['it_support', 'purchasing', 'employee']) expect((await report(role, type)).status).toBe(403);
      for (const format of ['json', 'xlsx', 'pdf']) expect((await report('admin', `${type}?format=${format}`)).status).toBe(200);
    }
  });

  it('restricts system settings and audit logs strictly to Admin', async () => {
    for (const r of ['it_support', 'employee', 'finance', 'purchasing'] as const) {
      expect((await request(app).get('/api/settings').set(bearer(r))).status).toBe(403);
      expect((await request(app).get('/api/settings/audit-logs').set(bearer(r))).status).toBe(403);
    }

    const upd = await request(app)
      .put('/api/settings')
      .set(bearer('admin'))
      .send({ companyName: 'บริษัท กินดื่ม จำกัด (KINDUEM CO., LTD.)', warrantyDays: 30, eolDays: 90 });
    expect(upd.status).toBe(200);
    expect(upd.body.warrantyDays).toBe(30);

    const logs = await request(app).get('/api/settings/audit-logs?entity=settings').set(bearer('admin'));
    expect(logs.status).toBe(200);
    expect(logs.body.items.length).toBeGreaterThan(0);
  });
});

