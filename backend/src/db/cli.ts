// Usage: tsx src/db/cli.ts <latest|rollback|seed|status>
import { db } from './knex';

async function main() {
  const cmd = process.argv[2];
  switch (cmd) {
    case 'latest': {
      const [batch, log] = await db.migrate.latest();
      console.log(`Batch ${batch}:`, log.length ? log.join(', ') : 'already up to date');
      break;
    }
    case 'rollback': {
      const [batch, log] = await db.migrate.rollback();
      console.log(`Rolled back batch ${batch}:`, log.join(', '));
      break;
    }
    case 'seed': {
      const [log] = await db.seed.run();
      console.log('Seeded:', log.join(', '));
      break;
    }
    case 'status':
      console.log(await db.migrate.list());
      break;
    default:
      console.error('Usage: cli.ts <latest|rollback|seed|status>');
      process.exitCode = 1;
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.destroy());

