import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import multer from 'multer';

const uploadDir = path.resolve(process.env.UPLOAD_DIR || './uploads');
fs.mkdirSync(uploadDir, { recursive: true });

// Keep uploaded files out of the public web root and store them under random names.
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${randomUUID()}`)
});

export const upload = multer({
  storage,
  limits: { fileSize: Number(process.env.MAX_UPLOAD_MB || 10) * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, cb) => {
    if (file.originalname.length > 255) {
      const error = new Error('File name is too long.');
      error.status = 400;
      return cb(error);
    }
    cb(null, true);
  }
});
export { uploadDir };
