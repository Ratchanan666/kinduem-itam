import type { Knex } from 'knex';

// Urgency chosen when reporting a repair, and photos of the damage.
// Photos are stored in the database, so one mysqldump backs up everything.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('repair_requests', (t) => {
    t.enu('urgency', ['low', 'normal', 'high', 'critical']).notNullable().defaultTo('normal');
  });
  await knex.schema.createTable('repair_photos', (t) => {
    t.increments('id');
    t.integer('repair_request_id').unsigned().notNullable().references('repair_requests.id').onDelete('CASCADE');
    t.string('mime_type', 30).notNullable();
    t.specificType('data', 'mediumblob').notNullable();
    t.dateTime('created_at').notNullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('repair_photos');
  await knex.schema.alterTable('repair_requests', (t) => {
    t.dropColumn('urgency');
  });
}
