// Small, idempotent database migrations run at startup and from the schema helper.
// Keeping account_status separate from is_active lets older code and existing data
// continue to work while admins can distinguish a temporary suspension from an offboarding.
export async function ensureAccountStatusColumn(connection) {
  const [columns] = await connection.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'account_status'`
  );

  if (columns.length) return;

  await connection.query(
    "ALTER TABLE users ADD COLUMN account_status ENUM('active', 'suspended', 'deactivated') NOT NULL DEFAULT 'active' AFTER is_active"
  );
  // Existing inactive accounts were already soft-deactivated; preserve that state.
  await connection.query(
    "UPDATE users SET account_status = CASE WHEN is_active = TRUE THEN 'active' ELSE 'deactivated' END"
  );
  await connection.query('CREATE INDEX idx_users_status ON users (account_status, last_active_at)');
}
