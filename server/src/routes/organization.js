import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import pool from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

router.get('/contacts', asyncHandler(async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT u.id, u.name, u.email, u.role, u.title, u.phone, u.department_id, d.name AS department_name
     FROM users u LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.is_active = TRUE AND u.account_status = 'active' ORDER BY u.name`
  );
  res.json({ contacts: rows });
}));

router.get('/departments', asyncHandler(async (_req, res) => {
  const [rows] = await pool.execute(
    `SELECT d.id, d.name, d.description, COUNT(u.id) AS member_count FROM departments d
     LEFT JOIN users u ON u.department_id = d.id AND u.is_active = TRUE AND u.account_status = 'active' GROUP BY d.id ORDER BY d.name`
  );
  res.json({ departments: rows });
}));

router.get('/admin/users', requireRole('admin'), asyncHandler(async (_req, res) => {
  const [users] = await pool.execute(
    `SELECT u.id, u.name, u.email, u.role, u.title, u.phone, u.department_id, u.is_active, u.account_status,
      u.last_active_at, u.created_at, d.name AS department_name
     FROM users u LEFT JOIN departments d ON d.id = u.department_id ORDER BY u.created_at DESC`
  );
  res.json({ users });
}));

router.post('/admin/users', requireRole('admin'), asyncHandler(async (req, res) => {
  const input = z.object({
    name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(190),
    password: z.string().min(10).max(200), role: z.enum(['staff', 'admin']).default('staff'),
    departmentId: z.union([z.coerce.number().int().positive(), z.null()]).optional(),
    title: z.string().trim().max(120).optional(), phone: z.string().trim().max(40).optional()
  }).parse(req.body);
  if (input.departmentId) {
    const [departments] = await pool.execute('SELECT id FROM departments WHERE id = ?', [input.departmentId]);
    if (!departments[0]) throw new AppError(400, 'Choose a department that exists in this workspace.');
  }
  const [result] = await pool.execute(
    'INSERT INTO users (name, email, password_hash, role, department_id, title, phone) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [input.name, input.email.toLowerCase(), await bcrypt.hash(input.password, 12), input.role, input.departmentId || null, input.title || null, input.phone || null]
  );
  res.status(201).json({ id: result.insertId, message: 'Staff account created.' });
}));

router.patch('/admin/users/:id/status', requireRole('admin'), asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const { status } = z.object({ status: z.enum(['active', 'suspended', 'deactivated']) }).parse(req.body);
  if (Number(req.user.id) === id && status !== 'active') throw new AppError(400, 'You cannot suspend or deactivate your own account.');
  const [users] = await pool.execute('SELECT id FROM users WHERE id = ?', [id]);
  if (!users[0]) throw new AppError(404, 'Staff account not found.');

  // This is a soft status change. It deliberately keeps the user row, messages,
  // drafts, recipient flags, attachment metadata, and attachment files intact.
  await pool.execute('UPDATE users SET account_status = ?, is_active = ? WHERE id = ?', [status, status === 'active', id]);
  const message = status === 'active' ? 'Staff account reactivated.' : status === 'suspended' ? 'Staff account suspended.' : 'Staff account deactivated.';
  res.json({ status, message, dataRetained: true });
}));

// Keep old clients compatible; DELETE remains a soft deactivation and never removes data.
router.delete('/admin/users/:id', requireRole('admin'), asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  if (Number(req.user.id) === id) throw new AppError(400, 'You cannot deactivate your own account.');
  const [users] = await pool.execute('SELECT id FROM users WHERE id = ?', [id]);
  if (!users[0]) throw new AppError(404, 'Staff account not found.');
  await pool.execute("UPDATE users SET account_status = 'deactivated', is_active = FALSE WHERE id = ?", [id]);
  res.json({ status: 'deactivated', message: 'Staff account deactivated. Existing messages and attachments are retained.', dataRetained: true });
}));

router.post('/admin/departments', requireRole('admin'), asyncHandler(async (req, res) => {
  const input = z.object({ name: z.string().trim().min(2).max(100), description: z.string().trim().max(255).optional() }).parse(req.body);
  const [result] = await pool.execute('INSERT INTO departments (name, description) VALUES (?, ?)', [input.name, input.description || null]);
  res.status(201).json({ id: result.insertId, message: 'Department created.' });
}));

router.delete('/admin/departments/:id', requireRole('admin'), asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const [result] = await pool.execute('DELETE FROM departments WHERE id = ?', [id]);
  if (!result.affectedRows) throw new AppError(404, 'Department not found.');
  res.json({ message: 'Department deleted.' });
}));

router.get('/admin/stats', requireRole('admin'), asyncHandler(async (_req, res) => {
  const [[users]] = await pool.query(
    "SELECT SUM(is_active = TRUE AND account_status = 'active') AS totalUsers, SUM(is_active = TRUE AND account_status = 'active' AND last_active_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY)) AS activeUsers FROM users"
  );
  const [[emails]] = await pool.query('SELECT COUNT(*) AS totalEmails FROM emails');
  res.json({ totalUsers: Number(users.totalUsers), activeUsers: Number(users.activeUsers || 0), totalEmails: Number(emails.totalEmails) });
}));

export default router;
