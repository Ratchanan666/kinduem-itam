import type { Knex } from 'knex';

/**
 * Serializes generation of one kind of running number (BRW, REQ, REP, ...) until the transaction ends.
 * Without it, two people submitting at the same moment both scan for the highest number and MySQL aborts one with a deadlock.
 */
async function lockSequence(trx: Knex.Transaction, name: string) {
  await trx('settings')
    .insert({ key: `sequence_lock_${name}`, value: '-', description: 'แถวสำหรับล็อกการออกเลขที่เอกสาร (ห้ามลบ)' })
    .onConflict('key')
    .merge(['value']);
}

/** Next code such as BRW-2026-0007: highest existing number with the prefix + 1. */
export async function nextRunningNo(trx: Knex.Transaction, opts: { lock: string; table: string; column: string; prefix: string }): Promise<string> {
  await lockSequence(trx, opts.lock);
  const rows: string[] = await trx(opts.table).where(opts.column, 'like', `${opts.prefix}%`).forUpdate().pluck(opts.column);
  let max = 0;
  for (const code of rows) {
    const tail = String(code).slice(opts.prefix.length);
    if (/^\d+$/.test(tail) && Number(tail) > max) max = Number(tail);
  }
  return `${opts.prefix}${String(max + 1).padStart(4, '0')}`;
}
