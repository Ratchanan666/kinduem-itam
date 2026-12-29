import type { Knex } from 'knex';

// Who cancelled a borrow / requisition request, when, and why. Existing rows keep NULL.
const TABLES = ['borrow_requests', 'requisition_requests'];

export async function up(knex: Knex): Promise<void> {
  for (const table of TABLES) {
    await knex.schema.alterTable(table, (t) => {
      t.string('cancel_reason', 255).nullable();
      t.integer('cancelled_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
      t.dateTime('cancelled_at').nullable();
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  for (const table of TABLES) {
    await knex.schema.alterTable(table, (t) => {
      t.dropForeign(['cancelled_by']);
      t.dropColumns('cancel_reason', 'cancelled_by', 'cancelled_at');
    });
  }
}
