import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from './config/db.js';
import { seedAdminFromEnvironment } from './scripts/seedAdmin.js';
import { ensureAccountStatusColumn } from './scripts/migrations.js';
import authRoutes from './routes/auth.js';
import emailRoutes from './routes/emails.js';
import organizationRoutes from './routes/organization.js';
import { errorHandler } from './utils/errors.js';

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET must be set in the server environment.');

// Add the account-status field before serving traffic so existing Railway databases
// can move to the new suspend/reactivate controls without a manual SQL session.
await ensureAccountStatusColumn(pool);

// Apply the private bootstrap password once while it is configured in Railway.
// The password variable is removed after account setup and is never logged.
if (process.env.ADMIN_PASSWORD) {
  await seedAdminFromEnvironment();
  delete process.env.ADMIN_PASSWORD;
}

const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false }));
app.get('/api/health', async (_req, res, next) => {
  try { await pool.query('SELECT 1'); res.json({ status: 'ok' }); } catch (error) { next(error); }
});
app.use('/api/auth', authRoutes);
app.use('/api/emails', emailRoutes);
app.use('/api', organizationRoutes);

// Railway can run the API and compiled React client from one service and one domain.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
app.use('/api', (req, res) => res.status(404).json({ error: 'The requested API route does not exist.' }));
app.use(express.static(clientDist, { index: false }));
app.get('*', (req, res, next) => {
  if (!req.accepts('html')) return next();
  res.sendFile(path.join(clientDist, 'index.html'), (error) => { if (error) next(error); });
});
app.use((req, res) => res.status(404).json({ error: 'The requested route does not exist.' }));
app.use(errorHandler);

const port = Number(process.env.PORT || 4000);
app.listen(port, () => console.log(`Staff Mail API listening on http://localhost:${port}`));
