import type { Knex } from 'knex';

// Handover document (ใบส่งมอบ): one per permanent assignment, or one per borrow request.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('handover_documents', (t) => {
    t.increments('id');
    t.string('doc_no', 30).notNullable().unique();
    t.enu('doc_type', ['assignment', 'borrow']).notNullable();
    t.bigInteger('assignment_id').unsigned().nullable().unique().references('asset_assignments.id').onDelete('RESTRICT');
    t.integer('borrow_request_id').unsigned().nullable().unique().references('borrow_requests.id').onDelete('RESTRICT');
    t.integer('issued_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.dateTime('issued_at').notNullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('handover_documents');
}
