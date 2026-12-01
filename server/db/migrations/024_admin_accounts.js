export async function up(connection) {
  const [[{ version }]] = await connection.query('SELECT VERSION() AS version')
  const [checks] = await connection.query(`SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND CONSTRAINT_NAME = 'chk_patient_role'`)
  if (checks.length) await connection.query(`ALTER TABLE users DROP ${version.includes('MariaDB') ? 'CONSTRAINT' : 'CHECK'} chk_patient_role`)
  await connection.query("ALTER TABLE users MODIFY role ENUM('dentist','patient','admin') NOT NULL")
  await connection.query(`ALTER TABLE users ADD CONSTRAINT chk_patient_role CHECK (
    (role = 'patient' AND patient_id IS NOT NULL) OR (role IN ('dentist','admin') AND patient_id IS NULL))`)
  const [columns] = await connection.query("SHOW COLUMNS FROM users LIKE 'contact_number'")
  if (!columns.length) await connection.query('ALTER TABLE users ADD COLUMN contact_number VARCHAR(20) NULL')
  const [indexes] = await connection.query("SHOW INDEX FROM users WHERE Key_name = 'uniq_user_patient'")
  if (!indexes.length) await connection.query('ALTER TABLE users ADD UNIQUE KEY uniq_user_patient (patient_id)')
  await connection.query('CREATE TABLE IF NOT EXISTS account_management_lock (id TINYINT PRIMARY KEY)')
  await connection.query('INSERT IGNORE INTO account_management_lock (id) VALUES (1)')
}
