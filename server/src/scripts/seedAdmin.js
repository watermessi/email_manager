import 'dotenv/config';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import pool from '../config/db.js';
import { fileURLToPath } from 'node:url';

// Create or refresh the configured first administrator without printing its password.
export async function seedAdminFromEnvironment() {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10) {
    throw new Error('Set ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD (at least 10 characters).');
  }

  const email = ADMIN_EMAIL.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);
  const [existingUsers] = await pool.execute(
    'SELECT id FROM users WHERE email = ? LIMIT 1',
    [email]
  );

  if (existingUsers.length) {
    // The email was explicitly selected as the organization administrator.
    await pool.execute(
      "UPDATE users SET name = ?, password_hash = ?, role = 'admin' WHERE id = ?",
      [ADMIN_NAME.trim(), passwordHash, existingUsers[0].id]
    );
  } else {
    await pool.execute(
      "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')",
      [ADMIN_NAME.trim(), email, passwordHash]
    );
  }

  console.log('Administrator account is ready.');
}

// Keep this script usable from the Railway Console as well as from app startup.
const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  try {
    await seedAdminFromEnvironment();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
