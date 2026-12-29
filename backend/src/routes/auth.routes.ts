import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as c from '../controllers/auth.controller';
import { getOwnProfile, ownProfileSchema, updateOwnProfile } from '../services/employee.service';
import { asyncHandler, authenticate } from '../middleware/auth';
import { validateBody } from '../middleware/error';

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'ลองเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่' } },
});

const r = Router();
r.post('/login', loginLimiter, validateBody(c.loginSchema), asyncHandler(c.login));
r.post('/refresh', asyncHandler(c.refresh));
r.post('/logout', asyncHandler(c.logout));
r.get('/me', authenticate, asyncHandler(c.me));
r.get('/profile', authenticate, asyncHandler(async (req, res) => res.json(await getOwnProfile(req))));
r.put('/profile', authenticate, validateBody(ownProfileSchema), asyncHandler(async (req, res) => res.json(await updateOwnProfile(req, req.body))));
r.post('/change-password', authenticate, validateBody(c.changePasswordSchema), asyncHandler(c.changePassword));
export default r;

