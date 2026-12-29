import type { Knex } from 'knex';
import bcrypt from 'bcryptjs';
import { PERMISSIONS, ROLE_DEFINITIONS, ROLES } from '../../config/permissions';
import { env } from '../../config/env';

// Idempotent: safe to run repeatedly (upserts by unique code).
export async function seed(knex: Knex): Promise<void> {
  for (const code of Object.values(PERMISSIONS)) {
    await knex('permissions').insert({ code }).onConflict('code').ignore();
  }

  for (const [code, def] of Object.entries(ROLE_DEFINITIONS)) {
    await knex('roles').insert({ code, name_th: def.name }).onConflict('code').merge(['name_th']);
    const role = await knex('roles').where({ code }).first();
    const perms = await knex('permissions').whereIn('code', def.permissions).select('id');
    await knex('role_permissions').where({ role_id: role.id }).del();
    await knex('role_permissions').insert(perms.map((p) => ({ role_id: role.id, permission_id: p.id })));
  }

  await knex('departments').insert([{ name: 'IT' }, { name: 'HR' }, { name: 'การเงิน' }, { name: 'จัดซื้อ' }, { name: 'ขาย' }, { name: 'ปฏิบัติการ' }])
    .onConflict('name').ignore();

  await knex('asset_categories').insert([
    { code: 'NB', name: 'Notebook' }, { code: 'PC', name: 'Desktop PC' }, { code: 'MN', name: 'Monitor' },
    { code: 'PR', name: 'Printer' }, { code: 'NW', name: 'Network Device' }, { code: 'PH', name: 'Mobile/Tablet' },
    { code: 'OT', name: 'อื่น ๆ' },
  ]).onConflict('code').ignore();

  await knex('locations').insert([{ name: 'สำนักงานใหญ่ - ชั้น 1' }, { name: 'สำนักงานใหญ่ - ชั้น 2' }, { name: 'ห้อง IT / คลังอุปกรณ์' }])
    .onConflict('name').ignore();

  await knex('settings')
    .insert([
      { key: 'company_name', value: 'บริษัท กินดื่ม จำกัด (KINDUEM CO., LTD.)', description: 'ชื่อบริษัทบนรายงานและสติกเกอร์บาร์โค้ด' },
      { key: 'warranty_alert_days', value: '30', description: 'จำนวนวันแจ้งเตือนก่อนหมดประกัน' },
      { key: 'eol_alert_days', value: '90', description: 'จำนวนวันแจ้งเตือนก่อนครบอายุการใช้งาน' },
    ])
    .onConflict('key')
    .ignore();

  // Bootstrap admin (only when no admin exists). Password MUST come from env; user must change it at first login.
  const adminRole = await knex('roles').where({ code: ROLES.ADMIN }).first();
  const existing = await knex('users').where({ role_id: adminRole.id }).first();
  if (!existing) {
    if (!env.SEED_ADMIN_PASSWORD) {
      throw new Error('SEED_ADMIN_PASSWORD is required to create the first admin account');
    }
    await knex('users').insert({
      username: env.SEED_ADMIN_USERNAME,
      password_hash: await bcrypt.hash(env.SEED_ADMIN_PASSWORD, 12),
      role_id: adminRole.id,
      must_change_password: true,
    });
  }
}

