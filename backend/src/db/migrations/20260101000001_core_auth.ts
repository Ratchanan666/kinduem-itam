import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('roles', (t) => {
    t.increments('id');
    t.string('code', 30).notNullable().unique();
    t.string('name_th', 100).notNullable();
    t.string('description', 255);
  });

  await knex.schema.createTable('permissions', (t) => {
    t.increments('id');
    t.string('code', 60).notNullable().unique();
    t.string('description', 255);
  });

  await knex.schema.createTable('role_permissions', (t) => {
    t.integer('role_id').unsigned().notNullable().references('roles.id').onDelete('CASCADE');
    t.integer('permission_id').unsigned().notNullable().references('permissions.id').onDelete('CASCADE');
    t.primary(['role_id', 'permission_id']);
  });

  await knex.schema.createTable('departments', (t) => {
    t.increments('id');
    t.string('name', 120).notNullable().unique();
    t.boolean('is_active').notNullable().defaultTo(true);
    t.timestamps(true, true);
  });

  await knex.schema.createTable('employees', (t) => {
    t.increments('id');
    t.string('employee_code', 30).notNullable().unique();
    t.string('first_name', 100).notNullable();
    t.string('last_name', 100).notNullable();
    t.string('email', 150).nullable().unique();
    t.string('phone', 30);
    t.integer('department_id').unsigned().nullable().references('departments.id').onDelete('RESTRICT');
    t.string('position', 120);
    t.enu('status', ['active', 'resigned', 'on_leave']).notNullable().defaultTo('active');
    t.timestamps(true, true);
    t.index(['department_id']);
    t.index(['last_name', 'first_name']);
  });

  await knex.schema.createTable('users', (t) => {
    t.increments('id');
    t.string('username', 50).notNullable().unique();
    t.string('password_hash', 100).notNullable();
    t.integer('role_id').unsigned().notNullable().references('roles.id').onDelete('RESTRICT');
    // One account per employee; nullable so non-employee accounts (e.g. system admin) are possible
    t.integer('employee_id').unsigned().nullable().unique().references('employees.id').onDelete('SET NULL');
    t.boolean('is_active').notNullable().defaultTo(true);
    t.boolean('must_change_password').notNullable().defaultTo(false);
    t.integer('failed_attempts').unsigned().notNullable().defaultTo(0);
    t.dateTime('locked_until').nullable();
    t.dateTime('last_login_at').nullable();
    t.timestamps(true, true);
  });

  await knex.schema.createTable('refresh_tokens', (t) => {
    t.bigIncrements('id');
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('token_hash', 64).notNullable().unique(); // sha256 of the token
    t.dateTime('expires_at').notNullable();
    t.dateTime('revoked_at').nullable();
    t.string('ip', 64);
    t.string('user_agent', 255);
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['user_id']);
  });

  await knex.schema.createTable('audit_logs', (t) => {
    t.bigIncrements('id');
    t.integer('user_id').unsigned().nullable(); // no FK: logs must survive user removal
    t.string('username', 50);
    t.string('action', 60).notNullable();
    t.string('entity', 60).notNullable();
    t.string('entity_id', 60);
    t.json('old_values');
    t.json('new_values');
    t.string('ip', 64);
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['entity', 'entity_id']);
    t.index(['user_id']);
    t.index(['created_at']);
  });
}

export async function down(knex: Knex): Promise<void> {
  for (const t of ['audit_logs', 'refresh_tokens', 'users', 'employees', 'departments', 'role_permissions', 'permissions', 'roles']) {
    await knex.schema.dropTableIfExists(t);
  }
}

