import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { ensureAccountStatusColumn } from './migrations.js';

// Apply the shared schema to the database selected by DB_NAME (or Railway's MYSQLDATABASE).
// The local schema file also creates/selects a database; remove those two lines here so this
// script can safely initialize a managed database that has already been provisioned.
const schemaPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../database/schema.sql');
const schema = (await fs.readFile(schemaPath, 'utf8'))
  .replace(/^CREATE DATABASE IF NOT EXISTS staff_mail[^;]*;\s*$/m, '')
  .replace(/^USE staff_mail;\s*$/m, '');

const connection = await mysql.createConnection({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'staff_mail',
  multipleStatements: true
});

try {
  await connection.query(schema);
  await ensureAccountStatusColumn(connection);
  console.log(`Schema initialized in database "${process.env.DB_NAME || 'staff_mail'}".`);
} finally {
  await connection.end();
}
