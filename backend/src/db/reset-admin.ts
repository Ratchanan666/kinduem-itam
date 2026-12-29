// Usage: npm run admin:reset
// Resets the bootstrap admin's password to SEED_ADMIN_PASSWORD (from .env), unlocks the account and forces a password change.
import bcrypt from 'bcryptjs';
import { db } from './knex';
import { env } from '../config/env';

async function main() {
  if (!env.SEED_ADMIN_PASSWORD) throw new Error('Set SEED_ADMIN_PASSWORD in .env first');
  const n = await db('users').where({ username: env.SEED_ADMIN_USERNAME }).update({
    password_hash: await bcrypt.hash(env.SEED_ADMIN_PASSWORD, 12),
    must_change_password: true, is_active: true, failed_attempts: 0, locked_until: null,
  });
  if (!n) throw new Error(`User "${env.SEED_ADMIN_USERNAME}" not found`);
  await db('refresh_tokens').whereIn('user_id', db('users').select('id').where({ username: env.SEED_ADMIN_USERNAME })).update({ revoked_at: new Date() });
  console.log(`Reset OK for "${env.SEED_ADMIN_USERNAME}". Log in with SEED_ADMIN_PASSWORD from .env.`);
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => db.destroy());

