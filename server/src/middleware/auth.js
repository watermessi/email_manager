import jwt from 'jsonwebtoken';
import pool from '../config/db.js';
import { AppError, asyncHandler } from '../utils/errors.js';

// Verify JWT and reload the account so suspended/deactivated staff lose access promptly.
export const requireAuth = asyncHandler(async (req, _res, next) => {
  const token = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : null;
  if (!token) throw new AppError(401, 'Please sign in to continue.');
  let payload;
  try { payload = jwt.verify(token, process.env.JWT_SECRET); }
  catch { throw new AppError(401, 'Your session has expired. Please sign in again.'); }

  const [rows] = await pool.execute(
    `SELECT u.id, u.name, u.email, u.role, u.department_id, u.title, u.phone, u.is_active, u.account_status,
            d.name AS department_name
     FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?`,
    [payload.sub]
  );
  if (!rows[0] || !rows[0].is_active || rows[0].account_status !== 'active') {
    const reason = rows[0]?.account_status === 'suspended' ? 'suspended' : 'deactivated';
    throw new AppError(401, `This account is ${reason}. Contact your administrator to restore access.`);
  }
  req.user = rows[0];
  // Refresh activity at most once every five minutes instead of writing on every API call.
  await pool.execute(
    'UPDATE users SET last_active_at = UTC_TIMESTAMP() WHERE id = ? AND (last_active_at IS NULL OR last_active_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE))',
    [req.user.id]
  );
  next();
});

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return next(new AppError(403, 'You do not have permission to do that.'));
    next();
  };
}
