import { Request } from 'express';
import type { Knex } from 'knex';
import { db } from '../db/knex';

export async function writeAudit(
  req: Request | null,
  entry: { action: string; entity: string; entityId?: string | number; oldValues?: unknown; newValues?: unknown; userId?: number; username?: string },
  trx: Knex | Knex.Transaction = db
) {
  await trx('audit_logs').insert({
    user_id: entry.userId ?? req?.user?.id ?? null,
    username: entry.username ?? req?.user?.username ?? null,
    action: entry.action,
    entity: entry.entity,
    entity_id: entry.entityId != null ? String(entry.entityId) : null,
    old_values: entry.oldValues ? JSON.stringify(entry.oldValues) : null,
    new_values: entry.newValues ? JSON.stringify(entry.newValues) : null,
    ip: req?.ip ?? null,
  });
}

