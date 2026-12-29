import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { env } from './config/env';
import authRoutes from './routes/auth.routes';
import userRoutes from './routes/user.routes';
import { employeeRouter, departmentRouter } from './routes/employee.routes';
import assetRoutes from './routes/asset.routes';
import consumableRoutes from './routes/consumable.routes';
import borrowRoutes from './routes/borrow.routes';
import handoverRoutes from './routes/handover.routes';
import requisitionRoutes from './routes/requisition.routes';
import repairRoutes from './routes/repair.routes';
import { dashboardRouter, reportRouter, settingRouter } from './routes/analytics.routes';
import { db } from './db/knex';
import { errorHandler, notFoundHandler } from './middleware/error';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind a reverse proxy; adjust to the real topology on deployment
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN.split(','), credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }));

  app.get('/api/health', async (_req, res) => {
    try {
      await db.raw('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'db_unavailable' });
    }
  });
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/employees', employeeRouter);
  app.use('/api/departments', departmentRouter);
  app.use('/api/assets', assetRoutes);
  app.use('/api/consumables', consumableRoutes);
  app.use('/api/borrows', borrowRoutes);
  app.use('/api/handover-documents', handoverRoutes);
  app.use('/api/requisitions', requisitionRoutes);
  app.use('/api/repairs', repairRoutes);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/reports', reportRouter);
  app.use('/api/settings', settingRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

