import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();
const loginSchema = z.object({ email: z.string().trim().email().max(190), password: z.string().min(1).max(200) });
const profileSchema = z.object({ name: z.string().trim().min(2).max(120), title: z.string().trim().max(120).optional().nullable(), phone: z.string().trim().max(40).optional().nullable() });
const passwordSchema = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(10).max(200) });

router.post('/login', asyncHandler(async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const [rows] = await pool.execute('SELECT id, name, email, password_hash, role, is_active, account_status FROM users WHERE email = ?', [email.toLowerCase()]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) throw new AppError(401, 'Email or password is incorrect.');
  if (!user.is_active || user.account_status !== 'active') {
    const reason = user.account_status === 'suspended' ? 'suspended' : 'deactivated';
    throw new AppError(403, `This account is ${reason}. Contact your administrator to restore access.`);
  }
  await pool.execute('UPDATE users SET last_active_at = UTC_TIMESTAMP() WHERE id = ?', [user.id]);
  const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '12h' });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
}));

router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

router.patch('/profile', requireAuth, asyncHandler(async (req, res) => {
  const values = profileSchema.parse(req.body);
  await pool.execute('UPDATE users SET name = ?, title = ?, phone = ? WHERE id = ?', [values.name, values.title || null, values.phone || null, req.user.id]);
  const [rows] = await pool.execute('SELECT u.id, u.name, u.email, u.role, u.department_id, u.title, u.phone, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?', [req.user.id]);
  res.json({ user: rows[0] });
}));

router.post('/change-password', requireAuth, asyncHandler(async (req, res) => {
  const values = passwordSchema.parse(req.body);
  const [rows] = await pool.execute('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!(await bcrypt.compare(values.currentPassword, rows[0].password_hash))) throw new AppError(400, 'Current password is incorrect.');
  await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(values.newPassword, 12), req.user.id]);
  res.json({ message: 'Password updated.' });
}));

export default router;
