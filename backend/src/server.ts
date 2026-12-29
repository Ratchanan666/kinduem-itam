import { createApp } from './app';
import { env } from './config/env';
import { db } from './db/knex';

// Express 5 also calls this callback when listening fails (e.g. the port is already in use).
const server = createApp().listen(env.PORT, (err?: Error) => {
  if (err) {
    const inUse = (err as NodeJS.ErrnoException).code === 'EADDRINUSE';
    console.error(inUse ? `พอร์ต ${env.PORT} ถูกใช้งานอยู่ (EADDRINUSE) กรุณาปิด backend ที่เปิดค้างไว้ก่อน` : err);
    process.exit(1);
  }
  console.log(`API listening on :${env.PORT}`);
});

const shutdown = () => server.close(async () => { await db.destroy(); process.exit(0); });
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

