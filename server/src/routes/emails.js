import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import pool from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { upload, uploadDir } from '../middleware/upload.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

const listQuery = z.object({ folder: z.enum(['inbox', 'sent', 'drafts', 'starred', 'trash']).default('inbox'), q: z.string().trim().max(120).optional() });
const parseIds = (value) => {
  if (!value) return [];
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return z.array(z.coerce.number().int().positive()).max(500).parse(parsed);
  } catch { throw new AppError(400, 'Recipient or department list is invalid.'); }
};

router.get('/', asyncHandler(async (req, res) => {
  const { folder, q } = listQuery.parse(req.query);
  const params = [req.user.id];
  let condition = 'er.user_id = ? AND er.is_deleted = FALSE';
  if (folder === 'starred') condition += " AND er.is_starred = TRUE AND er.folder != 'trash'";
  else if (folder === 'trash') condition = 'er.user_id = ? AND er.folder = \'trash\'';
  else { condition += ' AND er.folder = ?'; params.push(folder); }
  if (q) {
    condition += ' AND (e.subject LIKE ? OR e.body LIKE ? OR sender.name LIKE ? OR sender.email LIKE ?)';
    const match = `%${q}%`;
    params.push(match, match, match, match);
  }
  const [rows] = await pool.execute(
    `SELECT e.id, e.subject, e.body, e.created_at, e.updated_at, e.in_reply_to,
       er.is_read, er.is_starred, er.folder,
       sender.id AS sender_id, sender.name AS sender_name, sender.email AS sender_email,
       (SELECT GROUP_CONCAT(DISTINCT u.name ORDER BY u.name SEPARATOR ', ')
        FROM email_recipients r JOIN users u ON u.id = r.user_id
        WHERE r.email_id = e.id AND r.recipient_type IN ('to','cc')) AS recipient_names,
       (SELECT COUNT(*) FROM attachments a WHERE a.email_id = e.id) AS attachment_count
     FROM email_recipients er JOIN emails e ON e.id = er.email_id
     JOIN users sender ON sender.id = e.sender_id WHERE ${condition}
     ORDER BY e.created_at DESC LIMIT 200`, params
  );
  const [[unread]] = await pool.execute("SELECT COUNT(*) AS count FROM email_recipients WHERE user_id = ? AND folder = 'inbox' AND is_read = FALSE AND is_deleted = FALSE", [req.user.id]);
  res.json({ emails: rows, unreadCount: Number(unread.count) });
}));

async function assertCanView(emailId, userId) {
  const [rows] = await pool.execute('SELECT id, folder FROM email_recipients WHERE email_id = ? AND user_id = ?', [emailId, userId]);
  if (!rows[0]) throw new AppError(404, 'Email not found.');
  return rows[0];
}

router.get('/:id', asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  await assertCanView(id, req.user.id);
  const [rows] = await pool.execute(
    `SELECT e.*, sender.name AS sender_name, sender.email AS sender_email,
      (SELECT JSON_ARRAYAGG(JSON_OBJECT('id', u.id, 'name', u.name, 'email', u.email, 'type', r.recipient_type))
       FROM email_recipients r JOIN users u ON u.id = r.user_id WHERE r.email_id = e.id AND r.recipient_type IN ('to','cc')) AS recipients
     FROM emails e JOIN users sender ON sender.id = e.sender_id WHERE e.id = ?`, [id]
  );
  const [[state]] = await pool.execute('SELECT is_read, is_starred, folder FROM email_recipients WHERE email_id = ? AND user_id = ?', [id, req.user.id]);
  const [attachments] = await pool.execute('SELECT id, original_name, mime_type, size_bytes FROM attachments WHERE email_id = ? ORDER BY id', [id]);
  res.json({ email: { ...rows[0], ...state, recipients: rows[0].recipients || [], attachments } });
}));

async function insertFiles(connection, emailId, files = []) {
  for (const file of files) {
    await connection.execute(
      'INSERT INTO attachments (email_id, original_name, stored_name, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?)',
      [emailId, file.originalname, file.filename, file.mimetype, file.size]
    );
  }
}

async function copyAttachmentsForForward(emailId) {
  const [attachments] = await pool.execute(
    'SELECT original_name, stored_name, mime_type, size_bytes FROM attachments WHERE email_id = ?', [emailId]
  );
  const copies = [];
  try {
    for (const attachment of attachments) {
      const filename = `${Date.now()}-${randomUUID()}`;
      await fs.copyFile(
        path.join(uploadDir, path.basename(attachment.stored_name)),
        path.join(uploadDir, filename)
      );
      copies.push({ originalname: attachment.original_name, filename, mimetype: attachment.mime_type, size: Number(attachment.size_bytes) });
    }
    return copies;
  } catch (error) {
    await Promise.all(copies.map((file) => fs.unlink(path.join(uploadDir, file.filename)).catch(() => {})));
    if (error.code === 'ENOENT') throw new AppError(404, 'An original attachment is no longer available to forward.');
    throw error;
  }
}

function composeInput(body) {
  return z.object({
    to: z.string().max(5000).optional().default(''), cc: z.string().max(5000).optional().default(''),
    subject: z.string().trim().max(255).optional().default(''), body: z.string().max(100000).optional().default(''),
    departmentIds: z.string().optional().default('[]'), companyWide: z.enum(['true', 'false']).optional().default('false')
  }).parse(body);
}

async function resolveRecipients(values, senderId) {
  // Expand group choices to individual active accounts before creating each mailbox copy.
  const parseEmails = (raw) => raw.split(/[;,\n]/).map((part) => part.trim().toLowerCase()).filter(Boolean);
  const toEmails = parseEmails(values.to);
  const ccEmails = parseEmails(values.cc);
  const departmentIds = parseIds(values.departmentIds);
  if (departmentIds.length) {
    const uniqueDepartmentIds = [...new Set(departmentIds)];
    const [departments] = await pool.query(`SELECT id FROM departments WHERE id IN (${uniqueDepartmentIds.map(() => '?').join(',')})`, uniqueDepartmentIds);
    if (departments.length !== uniqueDepartmentIds.length) throw new AppError(400, 'One of the selected departments no longer exists.');
  }
  let ids = [];
  if (values.companyWide === 'true') {
    const [rows] = await pool.execute("SELECT id FROM users WHERE is_active = TRUE AND account_status = 'active' AND id != ?", [senderId]);
    ids = rows.map((row) => Number(row.id));
  } else if (departmentIds.length) {
    const [rows] = await pool.query(`SELECT id FROM users WHERE is_active = TRUE AND account_status = 'active' AND id != ? AND department_id IN (${departmentIds.map(() => '?').join(',')})`, [senderId, ...departmentIds]);
    ids = rows.map((row) => Number(row.id));
  }
  const emails = [...new Set([...toEmails, ...ccEmails])];
  if (emails.length) {
    const [rows] = await pool.query(`SELECT id, email FROM users WHERE is_active = TRUE AND account_status = 'active' AND email IN (${emails.map(() => '?').join(',')})`, emails);
    const found = new Set(rows.map((row) => row.email.toLowerCase()));
    const missing = emails.filter((email) => !found.has(email));
    if (missing.length) throw new AppError(400, `No active staff account found for: ${missing.join(', ')}`);
    ids.push(...rows.map((row) => Number(row.id)));
  }
  ids = [...new Set(ids)].filter((id) => id !== Number(senderId));
  if (ids.length === 0) throw new AppError(400, 'Add at least one recipient before sending.');
  const all = new Map();
  if (emails.length) {
    const [rows] = await pool.query(`SELECT id, email FROM users WHERE is_active = TRUE AND account_status = 'active' AND email IN (${emails.map(() => '?').join(',')})`, emails);
    rows.forEach((row) => all.set(Number(row.id), ccEmails.includes(row.email.toLowerCase()) && !toEmails.includes(row.email.toLowerCase()) ? 'cc' : 'to'));
  }
  ids.forEach((id) => { if (!all.has(id)) all.set(id, 'to'); });
  return [...all.entries()].filter(([id]) => ids.includes(id));
}

async function storeMessage({ req, values, emailId = null, replyTo = null, files = [], draft = false }) {
  const connection = await pool.getConnection();
  try {
    // Keep the message and its recipients together so failed sends do not leave partial mail.
    await connection.beginTransaction();
    let id = emailId;
    if (id) {
      const [owned] = await connection.execute("SELECT id FROM email_recipients WHERE email_id = ? AND user_id = ? AND folder = 'drafts'", [id, req.user.id]);
      if (!owned[0]) throw new AppError(404, 'Draft not found.');
      await connection.execute('UPDATE emails SET subject = ?, body = ?, draft_to = ?, draft_cc = ?, draft_department_ids = ?, draft_company_wide = ? WHERE id = ?', [values.subject, values.body, values.to, values.cc, JSON.stringify(parseIds(values.departmentIds)), values.companyWide === 'true', id]);
    } else {
      const [result] = await connection.execute('INSERT INTO emails (sender_id, in_reply_to, subject, body, draft_to, draft_cc, draft_department_ids, draft_company_wide) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [req.user.id, replyTo, values.subject, values.body, values.to, values.cc, JSON.stringify(parseIds(values.departmentIds)), values.companyWide === 'true']);
      id = result.insertId;
    }
    if (draft) {
      await connection.execute("INSERT INTO email_recipients (email_id, user_id, recipient_type, folder, is_read) VALUES (?, ?, 'sender', 'drafts', TRUE) ON DUPLICATE KEY UPDATE folder = 'drafts'", [id, req.user.id]);
    } else {
      const recipients = await resolveRecipients(values, req.user.id);
      await connection.execute("INSERT INTO email_recipients (email_id, user_id, recipient_type, folder, is_read) VALUES (?, ?, 'sender', 'sent', TRUE) ON DUPLICATE KEY UPDATE folder = 'sent'", [id, req.user.id]);
      for (const [recipientId, type] of recipients) {
        await connection.execute("INSERT INTO email_recipients (email_id, user_id, recipient_type, folder) VALUES (?, ?, ?, 'inbox') ON DUPLICATE KEY UPDATE recipient_type = VALUES(recipient_type), folder = 'inbox', is_deleted = FALSE", [id, recipientId, type]);
      }
    }
    await insertFiles(connection, id, files);
    await connection.commit();
    return id;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

router.post('/', upload.array('attachments', 8), asyncHandler(async (req, res) => {
  const values = composeInput(req.body);
  const draft = req.body.saveAs === 'draft';
  if (!draft && (!values.subject || !values.body.trim())) throw new AppError(400, 'Add a subject and message before sending.');
  const id = await storeMessage({ req, values, files: req.files, draft });
  res.status(201).json({ id, message: draft ? 'Draft saved.' : 'Email sent.' });
}));

router.put('/:id/draft', upload.array('attachments', 8), asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const values = composeInput(req.body);
  await storeMessage({ req, values, emailId: id, files: req.files, draft: true });
  res.json({ id, message: 'Draft updated.' });
}));

router.post('/:id/send', upload.array('attachments', 8), asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const values = composeInput(req.body);
  if (!values.subject || !values.body.trim()) throw new AppError(400, 'Add a subject and message before sending.');
  await storeMessage({ req, values, emailId: id, files: req.files });
  res.json({ id, message: 'Email sent.' });
}));

router.patch('/:id/flags', asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const flags = z.object({ isRead: z.boolean().optional(), isStarred: z.boolean().optional() }).refine((v) => Object.keys(v).length > 0).parse(req.body);
  await assertCanView(id, req.user.id);
  const updates = [];
  const params = [];
  if (flags.isRead !== undefined) { updates.push('is_read = ?'); params.push(flags.isRead); }
  if (flags.isStarred !== undefined) { updates.push('is_starred = ?'); params.push(flags.isStarred); }
  await pool.execute(`UPDATE email_recipients SET ${updates.join(', ')} WHERE email_id = ? AND user_id = ?`, [...params, id, req.user.id]);
  res.json({ message: 'Email updated.' });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const mailbox = await assertCanView(id, req.user.id);
  if (mailbox.folder === 'trash') throw new AppError(400, 'This email is already in Trash.');
  await pool.execute("UPDATE email_recipients SET previous_folder = folder, folder = 'trash', is_deleted = TRUE WHERE email_id = ? AND user_id = ?", [id, req.user.id]);
  res.json({ message: 'Email moved to trash.' });
}));

router.post('/:id/restore', asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const [rows] = await pool.execute("SELECT id, recipient_type, previous_folder FROM email_recipients WHERE email_id = ? AND user_id = ? AND folder = 'trash'", [id, req.user.id]);
  if (!rows[0]) throw new AppError(404, 'Email not found in trash.');
  const folder = rows[0].previous_folder || (rows[0].recipient_type === 'sender' ? 'sent' : 'inbox');
  await pool.execute('UPDATE email_recipients SET folder = ?, previous_folder = NULL, is_deleted = FALSE WHERE id = ?', [folder, rows[0].id]);
  res.json({ message: 'Email restored.' });
}));

router.delete('/:id/permanent', asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const connection = await pool.getConnection();
  let filesToRemove = [];
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute("DELETE FROM email_recipients WHERE email_id = ? AND user_id = ? AND folder = 'trash'", [id, req.user.id]);
    if (!result.affectedRows) throw new AppError(404, 'Email not found in trash.');
    const [[remaining]] = await connection.execute('SELECT COUNT(*) AS count FROM email_recipients WHERE email_id = ?', [id]);
    if (Number(remaining.count) === 0) {
      const [attachments] = await connection.execute('SELECT stored_name FROM attachments WHERE email_id = ?', [id]);
      filesToRemove = attachments.map((file) => file.stored_name);
      await connection.execute('DELETE FROM emails WHERE id = ?', [id]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
  // Remove private files only after the database confirms no mailbox copy remains.
  await Promise.all(filesToRemove.map(async (name) => {
    try { await fs.unlink(path.join(uploadDir, path.basename(name))); }
    catch (error) { if (error.code !== 'ENOENT') console.warn('Could not remove an orphaned attachment:', error.message); }
  }));
  res.json({ message: 'Email permanently removed from your mailbox.' });
}));

router.get('/:id/attachments/:attachmentId', asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const attachmentId = z.coerce.number().int().positive().parse(req.params.attachmentId);
  await assertCanView(id, req.user.id);
  const [rows] = await pool.execute('SELECT stored_name, original_name, mime_type FROM attachments WHERE id = ? AND email_id = ?', [attachmentId, id]);
  if (!rows[0]) throw new AppError(404, 'Attachment not found.');
  const diskPath = path.join(uploadDir, path.basename(rows[0].stored_name));
  try { await fs.access(diskPath); } catch { throw new AppError(404, 'Attachment file is no longer available.'); }
  res.download(diskPath, rows[0].original_name, { headers: { 'Content-Type': rows[0].mime_type } });
}));

// Reply starts as a draft so the user can edit the quoted context before sending.
router.post('/:id/reply', asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  await assertCanView(id, req.user.id);
  const [[source]] = await pool.execute('SELECT subject, sender_id FROM emails WHERE id = ?', [id]);
  let to = '';
  let cc = '';
  if (Number(source.sender_id) === Number(req.user.id)) {
    // A reply from Sent should address the original To and CC recipients, not the sender.
    const [originalRecipients] = await pool.execute(
      `SELECT u.email, r.recipient_type FROM email_recipients r JOIN users u ON u.id = r.user_id
       WHERE r.email_id = ? AND r.recipient_type IN ('to', 'cc')`, [id]
    );
    to = originalRecipients.filter((person) => person.recipient_type === 'to').map((person) => person.email).join(', ');
    cc = originalRecipients.filter((person) => person.recipient_type === 'cc').map((person) => person.email).join(', ');
    if (!to && cc) { to = cc; cc = ''; }
  } else {
    const [[sender]] = await pool.execute('SELECT email FROM users WHERE id = ?', [source.sender_id]);
    to = sender.email;
  }
  const subject = source.subject.toLowerCase().startsWith('re:') ? source.subject : `Re: ${source.subject}`;
  const values = { to, cc, subject, body: '', departmentIds: '[]', companyWide: 'false' };
  const newId = await storeMessage({ req, values, replyTo: id, draft: true });
  res.status(201).json({ id: newId });
}));

// Forward creates a draft with the original content appended for context.
router.post('/:id/forward', asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  await assertCanView(id, req.user.id);
  const [[source]] = await pool.execute('SELECT subject, body, sender_id, created_at FROM emails WHERE id = ?', [id]);
  const [[sender]] = await pool.execute('SELECT name, email FROM users WHERE id = ?', [source.sender_id]);
  const body = `\n\n---------- Forwarded message ----------\nFrom: ${sender.name} <${sender.email}>\nDate: ${new Date(source.created_at).toLocaleString()}\nSubject: ${source.subject}\n\n${source.body}`;
  const subject = source.subject.toLowerCase().startsWith('fwd:') ? source.subject : `Fwd: ${source.subject}`;
  const values = { to: '', cc: '', subject, body, departmentIds: '[]', companyWide: 'false' };
  const copiedFiles = await copyAttachmentsForForward(id);
  try {
    const newId = await storeMessage({ req, values, replyTo: id, files: copiedFiles, draft: true });
    res.status(201).json({ id: newId });
  } catch (error) {
    await Promise.all(copiedFiles.map((file) => fs.unlink(path.join(uploadDir, file.filename)).catch(() => {})));
    throw error;
  }
}));

export default router;
