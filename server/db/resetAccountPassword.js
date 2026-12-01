import 'dotenv/config'
import { parseArgs } from 'node:util'
import pool from '../src/config/db.js'
import { findUserByEmail } from '../src/models/userModel.js'
import { hashPassword } from '../src/services/authService.js'
import { passwordProblems } from '../src/utils/passwordPolicy.js'

// Maintainer recovery: exact existing account only, never creates a user.
// Read the password from stdin, not command-line arguments or a saved file.
async function run() {
  const { values } = parseArgs({ options: { email: { type: 'string' }, role: { type: 'string' } } })
  if (!values.email || !['admin', 'dentist', 'patient'].includes(values.role)) {
    throw new Error('Use --email <existing-email> --role admin|dentist|patient, with the new temporary password piped through stdin.')
  }
  if (process.stdin.isTTY) throw new Error('Pipe the new temporary password through stdin; do not pass it as an argument.')
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  const password = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '')
  const account = await findUserByEmail(values.email.trim())
  if (!account || account.role !== values.role) throw new Error('No matching existing account for that email and role. Nothing was changed.')
  if (!account.is_active) throw new Error('The account is inactive. An administrator must activate it first.')
  const problems = passwordProblems(password, { email: account.email, fullName: account.full_name })
  if (problems.length) throw new Error(problems[0])
  const hash = await hashPassword(password)
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [[locked]] = await connection.execute(`SELECT id FROM users
      WHERE id = :id AND email = :email AND role = :role AND is_active = 1 FOR UPDATE`,
      { id: account.id, email: values.email.trim(), role: values.role })
    if (!locked) throw new Error('The account changed. Verify its identity and status before retrying.')
    await connection.execute(`UPDATE users SET password_hash = :hash, must_change_password = 1,
      token_version = token_version + 1, session_end_reason = 'password_changed' WHERE id = :id`, { hash, id: account.id })
    await connection.execute(`INSERT INTO audit_logs (action, entity_type, entity_id, details)
      VALUES ('MAINTAINER_PASSWORD_RESET', 'user', :id, :details)`, {
      id: account.id, details: JSON.stringify({ accountName: account.full_name, accountRole: account.role }),
    })
    await connection.commit()
  } catch (error) { await connection.rollback(); throw error } finally { connection.release() }
  console.log('Temporary password updated. Old sessions are invalid; the user must change this password at sign-in.')
}

run().catch((error) => { console.error(error.message); process.exitCode = 1 }).finally(() => pool.end())
