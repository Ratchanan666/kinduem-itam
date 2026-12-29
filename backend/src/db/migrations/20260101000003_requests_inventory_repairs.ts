import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // ---------- Borrow (assets) ----------
  await knex.schema.createTable('borrow_requests', (t) => {
    t.increments('id');
    t.string('request_no', 30).notNullable().unique();
    t.integer('employee_id').unsigned().notNullable().references('employees.id').onDelete('RESTRICT');
    t.text('reason').notNullable();
    t.date('needed_date').notNullable();
    t.date('expected_return_date').nullable();
    t.enu('status', ['pending', 'approved', 'rejected', 'cancelled', 'handed_over', 'returned']).notNullable().defaultTo('pending');
    t.integer('reviewed_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.dateTime('reviewed_at').nullable();
    t.string('review_note', 255);
    t.integer('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamps(true, true);
    t.index(['status']);
    t.index(['employee_id']);
  });

  await knex.schema.createTable('borrow_items', (t) => {
    t.increments('id');
    t.integer('borrow_request_id').unsigned().notNullable().references('borrow_requests.id').onDelete('CASCADE');
    t.integer('asset_id').unsigned().notNullable().references('assets.id').onDelete('RESTRICT');
    t.dateTime('handed_over_at').nullable();
    t.integer('handed_over_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.dateTime('returned_at').nullable();
    t.integer('received_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.string('return_condition', 255);
    t.unique(['borrow_request_id', 'asset_id']);
  });

  // ---------- Consumables ----------
  await knex.schema.createTable('consumables', (t) => {
    t.increments('id');
    t.string('code', 30).notNullable().unique();
    t.string('name', 150).notNullable();
    t.string('category', 80);
    t.string('unit', 30).notNullable(); // smallest unit e.g. ชิ้น, เส้น
    t.integer('quantity_on_hand').notNullable().defaultTo(0); // in smallest unit
    t.integer('reorder_level').unsigned().notNullable().defaultTo(0);
    t.boolean('is_active').notNullable().defaultTo(true);
    t.timestamps(true, true);
  });
  await knex.raw('ALTER TABLE consumables ADD CONSTRAINT chk_consumable_qty CHECK (quantity_on_hand >= 0)');

  await knex.schema.createTable('requisition_requests', (t) => {
    t.increments('id');
    t.string('request_no', 30).notNullable().unique();
    t.integer('employee_id').unsigned().notNullable().references('employees.id').onDelete('RESTRICT');
    t.text('reason').notNullable();
    t.enu('status', ['pending', 'approved', 'rejected', 'cancelled', 'issued']).notNullable().defaultTo('pending');
    t.integer('reviewed_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.dateTime('reviewed_at').nullable();
    t.string('review_note', 255);
    t.integer('issued_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.dateTime('issued_at').nullable();
    t.integer('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamps(true, true);
    t.index(['status']);
    t.index(['employee_id']);
  });

  await knex.schema.createTable('requisition_items', (t) => {
    t.increments('id');
    t.integer('requisition_request_id').unsigned().notNullable().references('requisition_requests.id').onDelete('CASCADE');
    t.integer('consumable_id').unsigned().notNullable().references('consumables.id').onDelete('RESTRICT');
    t.integer('quantity_requested').unsigned().notNullable();
    t.integer('quantity_issued').unsigned().nullable();
    t.unique(['requisition_request_id', 'consumable_id']);
  });

  await knex.schema.createTable('consumable_transactions', (t) => {
    t.bigIncrements('id');
    t.integer('consumable_id').unsigned().notNullable().references('consumables.id').onDelete('RESTRICT');
    t.enu('type', ['IN', 'OUT', 'ADJUST']).notNullable();
    t.integer('quantity').notNullable(); // signed delta in smallest unit (+ in, - out)
    t.integer('balance_after').notNullable();
    t.integer('pack_count').unsigned().nullable(); // informational: e.g. 1 box
    t.integer('pack_size').unsigned().nullable(); // informational: e.g. 100 pcs per box
    t.integer('requisition_item_id').unsigned().nullable().references('requisition_items.id').onDelete('SET NULL');
    t.string('note', 255);
    t.integer('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['consumable_id', 'created_at']);
  });

  // ---------- Repairs ----------
  await knex.schema.createTable('vendors', (t) => {
    t.increments('id');
    t.string('name', 150).notNullable().unique();
    t.string('contact', 150);
    t.boolean('is_active').notNullable().defaultTo(true);
  });

  await knex.schema.createTable('repair_requests', (t) => {
    t.increments('id');
    t.string('repair_no', 30).notNullable().unique();
    t.integer('asset_id').unsigned().notNullable().references('assets.id').onDelete('RESTRICT');
    t.integer('reported_by_employee_id').unsigned().notNullable().references('employees.id').onDelete('RESTRICT');
    t.dateTime('reported_at').notNullable();
    t.text('symptom').notNullable();
    t.enu('repair_type', ['in_house', 'external']).nullable(); // decided at triage
    t.enu('status', ['pending_review', 'in_progress', 'sent_external', 'completed', 'unrepairable']).notNullable().defaultTo('pending_review');
    t.integer('assigned_to').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.integer('vendor_id').unsigned().nullable().references('vendors.id').onDelete('SET NULL');
    t.decimal('cost', 12, 2).nullable();
    t.dateTime('completed_at').nullable();
    t.text('result_detail');
    t.timestamps(true, true);
    t.index(['status']);
    t.index(['asset_id']);
  });

  // Append-only progress log: every status change / note is kept
  await knex.schema.createTable('repair_records', (t) => {
    t.bigIncrements('id');
    t.integer('repair_request_id').unsigned().notNullable().references('repair_requests.id').onDelete('CASCADE');
    t.string('status', 20).notNullable();
    t.text('detail');
    t.decimal('cost', 12, 2).nullable();
    t.integer('recorded_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('recorded_at').notNullable().defaultTo(knex.fn.now());
    t.index(['repair_request_id']);
  });

  // ---------- Misc ----------
  await knex.schema.createTable('import_batches', (t) => {
    t.increments('id');
    t.string('type', 30).notNullable(); // e.g. employees
    t.string('filename', 255);
    t.integer('total_rows').unsigned().defaultTo(0);
    t.integer('success_rows').unsigned().defaultTo(0);
    t.integer('failed_rows').unsigned().defaultTo(0);
    t.json('errors');
    t.integer('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('settings', (t) => {
    t.string('key', 60).primary();
    t.string('value', 255).notNullable();
    t.string('description', 255);
  });
}

export async function down(knex: Knex): Promise<void> {
  for (const t of [
    'settings', 'import_batches', 'repair_records', 'repair_requests', 'vendors',
    'consumable_transactions', 'requisition_items', 'requisition_requests', 'consumables',
    'borrow_items', 'borrow_requests',
  ]) {
    await knex.schema.dropTableIfExists(t);
  }
}

