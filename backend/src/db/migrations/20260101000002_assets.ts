import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('asset_categories', (t) => {
    t.increments('id');
    t.string('code', 10).notNullable().unique(); // used as asset_code prefix e.g. NB, PC
    t.string('name', 100).notNullable().unique();
    t.boolean('is_active').notNullable().defaultTo(true);
  });

  await knex.schema.createTable('locations', (t) => {
    t.increments('id');
    t.string('name', 120).notNullable().unique();
    t.boolean('is_active').notNullable().defaultTo(true);
  });

  await knex.schema.createTable('assets', (t) => {
    t.increments('id');
    t.string('asset_code', 30).notNullable().unique(); // also the barcode value (Code128)
    t.string('name', 150).notNullable();
    t.integer('category_id').unsigned().notNullable().references('asset_categories.id').onDelete('RESTRICT');
    t.string('brand', 80);
    t.string('model', 80);
    t.string('serial_number', 100).nullable().unique();
    t.date('purchase_date');
    t.decimal('purchase_price', 12, 2).nullable();
    t.date('warranty_start_date');
    t.date('warranty_end_date');
    t.integer('useful_life_months').unsigned().nullable(); // end of life = purchase_date + useful_life (computed)
    t.integer('department_id').unsigned().nullable().references('departments.id').onDelete('SET NULL');
    t.integer('location_id').unsigned().nullable().references('locations.id').onDelete('SET NULL');
    // cache of the open row in asset_assignments, maintained in the same transaction
    t.integer('current_employee_id').unsigned().nullable().references('employees.id').onDelete('SET NULL');
    t.enu('status', ['available', 'in_use', 'borrowed', 'repairing', 'retired', 'lost']).notNullable().defaultTo('available');
    t.text('description');
    t.timestamps(true, true);
    t.index(['status']);
    t.index(['category_id']);
    t.index(['current_employee_id']);
    t.index(['warranty_end_date']);
  });

  await knex.schema.createTable('asset_assignments', (t) => {
    t.bigIncrements('id');
    t.integer('asset_id').unsigned().notNullable().references('assets.id').onDelete('RESTRICT');
    t.integer('employee_id').unsigned().notNullable().references('employees.id').onDelete('RESTRICT');
    t.enu('type', ['permanent', 'borrow']).notNullable().defaultTo('permanent');
    t.dateTime('assigned_at').notNullable();
    t.dateTime('returned_at').nullable();
    t.integer('assigned_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.string('note', 255);
    t.index(['employee_id']);
  });
  // Guarantee at most ONE open assignment per asset.
  await knex.raw(
    'ALTER TABLE asset_assignments ADD COLUMN open_flag TINYINT AS (IF(returned_at IS NULL, 1, NULL)) STORED, ADD UNIQUE KEY uq_asset_open (asset_id, open_flag)'
  );

  await knex.schema.createTable('asset_status_history', (t) => {
    t.bigIncrements('id');
    t.integer('asset_id').unsigned().notNullable().references('assets.id').onDelete('CASCADE');
    t.string('from_status', 20);
    t.string('to_status', 20).notNullable();
    t.string('note', 255);
    t.integer('changed_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('changed_at').notNullable().defaultTo(knex.fn.now());
    t.index(['asset_id']);
  });

  await knex.schema.createTable('asset_disposals', (t) => {
    t.increments('id');
    t.integer('asset_id').unsigned().notNullable().unique().references('assets.id').onDelete('RESTRICT');
    t.date('disposal_date').notNullable();
    t.enu('reason', ['end_of_life', 'irreparable', 'not_cost_effective', 'lost', 'other']).notNullable();
    t.text('condition_note');
    t.integer('approved_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamps(true, true);
  });
}

export async function down(knex: Knex): Promise<void> {
  for (const t of ['asset_disposals', 'asset_status_history', 'asset_assignments', 'assets', 'locations', 'asset_categories']) {
    await knex.schema.dropTableIfExists(t);
  }
}

