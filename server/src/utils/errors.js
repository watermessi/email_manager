export class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export function errorHandler(error, _req, res, _next) {
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body contains invalid JSON.' });
  if (error?.name === 'ZodError') {
    return res.status(400).json({ error: 'Please check the form fields.', details: error.issues });
  }
  if (error?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Each attachment must be within the upload size limit.' });
  }
  if (error?.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ error: 'That email address or department already exists.' });
  }
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({ error: status >= 500 ? 'Something went wrong. Please try again.' : error.message, ...(error.details ? { details: error.details } : {}) });
}
