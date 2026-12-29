// Idempotent UAT / test seed data for KINDUEM CO., LTD. HQ
// Run with: npm --prefix backend run db:seed:demo
import bcrypt from 'bcryptjs';
import { db } from './knex';

const DEMO_PASS = 'Kinduem123';

async function main() {
  await db.seed.run(); // ensure base roles, permissions, categories, locations, settings exist

  const rolesRows = await db('roles').select('id', 'code');
  const roleId = Object.fromEntries(rolesRows.map((r: any) => [r.code, r.id]));

  const deptRows = await db('departments').select('id', 'name');
  const deptId = Object.fromEntries(deptRows.map((d: any) => [d.name, d.id]));

  const catRows = await db('asset_categories').select('id', 'code');
  const catId = Object.fromEntries(catRows.map((c: any) => [c.code, c.id]));

  const locRows = await db('locations').select('id', 'name');
  const loc1 = locRows[0]?.id ?? null;
  const loc2 = locRows[1]?.id ?? loc1;
  const locIt = locRows[2]?.id ?? loc1;

  // 1. Sample HQ Employees
  const sampleEmployees = [
    { employee_code: 'EMP-0001', first_name: 'ธีรภัทร', last_name: 'สายไอที', email: 'teerapat@kinduem.co.th', phone: '081-111-0001', department_id: deptId['IT'], position: 'IT Support Specialist', status: 'active' },
    { employee_code: 'EMP-0002', first_name: 'สมชาย', last_name: 'ใจดี', email: 'somchai@kinduem.co.th', phone: '081-111-0002', department_id: deptId['ขาย'], position: 'เจ้าหน้าที่ฝ่ายขาย', status: 'active' },
    { employee_code: 'EMP-0003', first_name: 'วิภาดา', last_name: 'การเงินเป๊ะ', email: 'wipada@kinduem.co.th', phone: '081-111-0003', department_id: deptId['การเงิน'], position: 'นักบัญชีอาวุโส', status: 'active' },
    { employee_code: 'EMP-0004', first_name: 'ณัฐพงศ์', last_name: 'จัดซื้อไว', email: 'nattapong@kinduem.co.th', phone: '081-111-0004', department_id: deptId['จัดซื้อ'], position: 'เจ้าหน้าที่จัดซื้อ', status: 'active' },
    { employee_code: 'EMP-0005', first_name: 'พิมพ์ชนก', last_name: 'บุคคลดี', email: 'pimchanok@kinduem.co.th', phone: '081-111-0005', department_id: deptId['HR'], position: 'HR Officer', status: 'active' },
  ];
  for (const e of sampleEmployees) {
    await db('employees').insert(e).onConflict('employee_code').ignore();
  }
  const empRows = await db('employees').whereIn('employee_code', sampleEmployees.map((e) => e.employee_code)).select('id', 'employee_code');
  const empMap = Object.fromEntries(empRows.map((e: any) => [e.employee_code, e.id]));

  // 2. Sample Role Accounts (password: Kinduem123, no forced change)
  const hash = await bcrypt.hash(DEMO_PASS, 10);
  const sampleUsers = [
    { username: 'it_support1', role_id: roleId.it_support, employee_id: empMap['EMP-0001'] },
    { username: 'employee1', role_id: roleId.employee, employee_id: empMap['EMP-0002'] },
    { username: 'finance1', role_id: roleId.finance, employee_id: empMap['EMP-0003'] },
    { username: 'purchasing1', role_id: roleId.purchasing, employee_id: empMap['EMP-0004'] },
  ];
  for (const u of sampleUsers) {
    const exists = await db('users').where({ username: u.username }).first();
    if (!exists) {
      const empTaken = await db('users').where({ employee_id: u.employee_id }).first();
      await db('users').insert({
        username: u.username,
        password_hash: hash,
        role_id: u.role_id,
        employee_id: empTaken ? null : u.employee_id,
        is_active: true,
        must_change_password: false,
      });
    }
  }
  const adminUser = await db('users').where({ role_id: roleId.admin }).first();
  const itUser = await db('users').where({ username: 'it_support1' }).first();
  const actorId = itUser?.id ?? adminUser?.id ?? null;

  // 3. Vendors
  await db('vendors')
    .insert([
      { name: 'ศูนย์บริการ Lenovo Authorized Service', contact: '02-689-6455', is_active: true },
      { name: 'บริษัท ไอที แคร์ โซลูชั่น จำกัด', contact: '02-555-1234', is_active: true },
    ])
    .onConflict('name')
    .ignore();
  const vendor1 = await db('vendors').first();

  // 4. Sample IT Assets (only insert if not already seeded)
  const existingAsset = await db('assets').where({ asset_code: 'NB-2026-0001' }).first();
  if (!existingAsset) {
    const assetsToSeed = [
      {
        asset_code: 'NB-2026-0001',
        name: 'Lenovo ThinkPad L14 Gen 4',
        category_id: catId.NB,
        brand: 'Lenovo',
        model: 'ThinkPad L14 G4',
        serial_number: 'PF4KD001',
        purchase_date: '2026-01-15',
        purchase_price: 34900,
        warranty_start_date: '2026-01-15',
        warranty_end_date: '2029-01-15',
        useful_life_months: 36,
        department_id: deptId['ขาย'],
        location_id: loc1,
        current_employee_id: empMap['EMP-0002'],
        status: 'in_use',
        description: 'เครื่องประจำตำแหน่งฝ่ายขาย',
      },
      {
        asset_code: 'NB-2026-0002',
        name: 'Dell Latitude 5440 (เครื่องสำรองให้ยืม)',
        category_id: catId.NB,
        brand: 'Dell',
        model: 'Latitude 5440',
        serial_number: 'DL544002',
        purchase_date: '2026-02-10',
        purchase_price: 36500,
        warranty_start_date: '2026-02-10',
        warranty_end_date: '2029-02-10',
        useful_life_months: 36,
        department_id: deptId['IT'],
        location_id: locIt,
        status: 'available',
        description: 'เครื่องส่วนกลางสำหรับขอยืมประชุม/ออกงาน',
      },
      {
        asset_code: 'PC-2024-0001',
        name: 'HP ProDesk 400 G9 (ใกล้ครบอายุใช้งาน)',
        category_id: catId.PC,
        brand: 'HP',
        model: 'ProDesk 400 G9',
        serial_number: 'HP400G901',
        purchase_date: '2024-02-01',
        purchase_price: 24500,
        warranty_start_date: '2024-02-01',
        warranty_end_date: '2027-01-15', // near warranty end
        useful_life_months: 36, // EOL 2027-02-01 -> near EOL
        department_id: deptId['การเงิน'],
        location_id: loc2,
        current_employee_id: empMap['EMP-0003'],
        status: 'in_use',
        description: 'คอมพิวเตอร์ตั้งโต๊ะฝ่ายการเงิน',
      },
      {
        asset_code: 'PR-2025-0001',
        name: 'Brother Laser Printer HL-L5100DN',
        category_id: catId.PR,
        brand: 'Brother',
        model: 'HL-L5100DN',
        serial_number: 'BR510099',
        purchase_date: '2025-03-01',
        purchase_price: 12900,
        warranty_start_date: '2025-03-01',
        warranty_end_date: '2028-03-01',
        useful_life_months: 60,
        department_id: deptId['HR'],
        location_id: loc1,
        status: 'repairing',
        description: 'เครื่องพิมพ์ส่วนกลางชั้น 1',
      },
      {
        asset_code: 'MN-2026-0001',
        name: 'Dell UltraSharp 24" U2422H',
        category_id: catId.MN,
        brand: 'Dell',
        model: 'U2422H',
        serial_number: 'DLU242201',
        purchase_date: '2026-03-10',
        purchase_price: 8900,
        warranty_start_date: '2026-03-10',
        warranty_end_date: '2029-03-10',
        useful_life_months: 60,
        department_id: deptId['IT'],
        location_id: locIt,
        status: 'available',
        description: 'จอเสริมพร้อมให้ยืม',
      },
    ];

    for (const a of assetsToSeed) {
      const [aid] = await db('assets').insert(a);
      await db('asset_status_history').insert({
        asset_id: aid,
        from_status: null,
        to_status: a.status,
        note: 'นำเข้าข้อมูลตั้งต้น',
        changed_by: actorId,
      });
      if (a.current_employee_id) {
        await db('asset_assignments').insert({
          asset_id: aid,
          employee_id: a.current_employee_id,
          type: 'permanent',
          assigned_at: new Date(),
          assigned_by: actorId,
          note: 'มอบหมายเครื่องประจำตำแหน่ง',
        });
      }
    }

    // Seed sample repair on Printer PR-2025-0001
    const printer = await db('assets').where({ asset_code: 'PR-2025-0001' }).first();
    if (printer) {
      const [repId] = await db('repair_requests').insert({
        repair_no: 'REP-2026-0001',
        asset_id: printer.id,
        reported_by_employee_id: empMap['EMP-0005'],
        reported_at: new Date(),
        symptom: 'กระดาษติดบ่อยและชุดความร้อนขึ้น Error',
        repair_type: 'external',
        status: 'sent_external',
        assigned_to: actorId,
        vendor_id: vendor1?.id ?? null,
        cost: 1850,
      });
      await db('repair_records').insert([
        { repair_request_id: repId, status: 'pending_review', detail: 'รับแจ้งซ่อมจากแผนก HR', recorded_by: actorId },
        { repair_request_id: repId, status: 'sent_external', detail: 'ส่งเปลี่ยนชุด Fuser ที่ร้านซ่อมภายนอก', cost: 1850, recorded_by: adminUser?.id ?? actorId },
      ]);
    }
  }

  // 5. Sample Consumables (exact RJ45 1 box = 100 pcs, issued 20, balance 80 + cables)
  const existingCon = await db('consumables').where({ code: 'CON-0001' }).first();
  if (!existingCon) {
    const [rjId] = await db('consumables').insert({
      code: 'CON-0001',
      name: 'หัว RJ45 Cat6',
      category: 'อุปกรณ์เครือข่าย',
      unit: 'ชิ้น',
      quantity_on_hand: 80,
      reorder_level: 20,
      is_active: true,
    });
    await db('consumable_transactions').insert({
      consumable_id: rjId,
      type: 'IN',
      quantity: 100,
      balance_after: 100,
      pack_count: 1,
      pack_size: 100,
      note: 'รับเข้า 1 กล่อง (100 ชิ้น)',
      created_by: actorId,
    });

    const [reqId] = await db('requisition_requests').insert({
      request_no: 'REQ-2026-0001',
      employee_id: empMap['EMP-0001'],
      reason: 'เข้าหัวสาย LAN ห้องประชุมใหญ่ชั้น 2',
      status: 'issued',
      reviewed_by: adminUser?.id ?? null,
      reviewed_at: new Date(),
      issued_by: actorId,
      issued_at: new Date(),
      created_by: actorId,
    });
    const [reqItemId] = await db('requisition_items').insert({
      requisition_request_id: reqId,
      consumable_id: rjId,
      quantity_requested: 20,
      quantity_issued: 20,
    });
    await db('consumable_transactions').insert({
      consumable_id: rjId,
      type: 'OUT',
      quantity: -20,
      balance_after: 80,
      requisition_item_id: reqItemId,
      note: 'เบิกตามใบคำขอ REQ-2026-0001',
      created_by: actorId,
    });

    const otherConsumables = [
      { code: 'CON-0002', name: 'สาย LAN Cat6 สำเร็จรูป 3 เมตร', category: 'สายสัญญาณ', unit: 'เส้น', qty: 25, reorder: 10 },
      { code: 'CON-0003', name: 'สาย HDMI 2.0 ความยาว 2 เมตร', category: 'สายสัญญาณ', unit: 'เส้น', qty: 8, reorder: 10 }, // low stock alert!
      { code: 'CON-0004', name: 'เมาส์ไร้สาย USB (สำรอง)', category: 'อุปกรณ์ต่อพ่วง', unit: 'อัน', qty: 12, reorder: 5 },
    ];
    for (const c of otherConsumables) {
      const [cid] = await db('consumables').insert({
        code: c.code,
        name: c.name,
        category: c.category,
        unit: c.unit,
        quantity_on_hand: c.qty,
        reorder_level: c.reorder,
        is_active: true,
      });
      await db('consumable_transactions').insert({
        consumable_id: cid,
        type: 'IN',
        quantity: c.qty,
        balance_after: c.qty,
        note: 'ยอดรับเข้าเริ่มต้น',
        created_by: actorId,
      });
    }
  }

  console.log('Demo seed data ready! Demo accounts: it_support1, employee1, finance1, purchasing1 (password: Kinduem123)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.destroy());

