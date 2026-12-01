import bcrypt from 'bcryptjs'
import { recordAuditLog } from '../models/auditLogModel.js'
import pool from '../config/db.js'
import { hashPassword } from '../services/authService.js'
import { passwordProblems } from '../utils/passwordPolicy.js'
import { queryText, queryInt } from '../utils/query.js'
import { limitOffset } from '../utils/sqlLimit.js'
import { validationResult } from 'express-validator'
import asyncHandler from '../utils/asyncHandler.js'
import AppError from '../utils/AppError.js'

function valid(req) {
  const errors = validationResult(req)
  if (!errors.isEmpty()) throw new AppError(errors.array()[0].msg, 422)
}

async function transaction(req, work) {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    await conn.execute('SELECT id FROM account_management_lock WHERE id = 1 FOR UPDATE')
    const [[actor]] = await conn.execute('SELECT is_active, token_version, role FROM users WHERE id = :id', { id: req.user.userId })
    if (!actor?.is_active || actor.role !== req.user.role || Number(actor.token_version) !== Number(req.user.tv)) throw new AppError('Your session has ended. Sign in again.', 401)
    const result = await work(conn)
    await conn.commit()
    return result
  } catch (error) {
    await conn.rollback()
    if (error.code === 'ER_DUP_ENTRY') throw new AppError('This email or patient already has an account.', 409)
    throw error
  } finally { conn.release() }
}

async function audit(conn, req, action, target, details = {}) {
  const [[account]] = await conn.execute('SELECT full_name, role FROM users WHERE id = :id', { id: target })
  details = { ...details, accountName: account?.full_name || 'Account unavailable', accountRole: account?.role || '' }
  await conn.execute(`INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, ip_address)
    VALUES (:actor, :action, 'user', :target, :details, :ip)`, {
    actor: req.user.userId, action, target, details: JSON.stringify(details), ip: req.ip,
  })
}

export const availability = asyncHandler(async (req, res) => {
  const [[{ count }]] = await pool.execute("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'")
  res.json({ available: Number(count) === 0 })
})

export const list = asyncHandler(async (req, res) => {
  const search = (queryText(req.query.search) || '').slice(0, 150)
  const role = ['admin', 'dentist', 'patient'].includes(req.query.role) ? req.query.role : ''
  const status = ['active', 'inactive'].includes(req.query.status) ? req.query.status : ''
  const page = queryInt(req.query.page, { min: 1, max: 100000, fallback: 1 })
  const params = { search: `%${search.replace(/[=%_]/g, '=$&')}%`, role }
  const where = `WHERE (u.full_name LIKE :search ESCAPE '=' OR u.email LIKE :search ESCAPE '=')
    ${role ? 'AND u.role = :role' : ''} ${status ? `AND u.is_active = ${status === 'active' ? 1 : 0}` : ''}`
  const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM users u ${where}`, params)
  const [accounts] = await pool.execute(`SELECT u.id, u.full_name, u.email, u.role, u.is_active,
    u.must_change_password, u.created_at, u.updated_at,
    CASE WHEN u.role = 'patient' THEN p.contact_number ELSE u.contact_number END AS contact_number,
    p.deleted_at AS patient_deleted_at
    FROM users u LEFT JOIN patients p ON p.id = u.patient_id ${where}
    ORDER BY u.full_name, u.id ${limitOffset(20, (page - 1) * 20)}`, params)
  await recordAuditLog({ userId: req.user.userId, action: 'VIEW_ACCOUNTS', entityType: 'user', ipAddress: req.ip })
  res.json({ accounts, total, page })
})

export const patientOptions = asyncHandler(async (req, res) => {
  const search = (queryText(req.query.search) || '').slice(0, 150)
  const [patients] = await pool.execute(`SELECT p.patient_code, p.first_name, p.last_name, p.date_of_birth, p.email
    FROM patients p WHERE p.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM users u WHERE u.patient_id = p.id)
    AND CONCAT(p.first_name, ' ', p.last_name) LIKE :search ESCAPE '='
    ORDER BY p.last_name, p.first_name LIMIT 20`, { search: `%${search.replace(/[=%_]/g, '=$&')}%` })
  res.json({ patients })
})

export const create = asyncHandler(async (req, res) => {
  valid(req)
  const bootstrap = req.path === '/bootstrap'
  const { email, password, contactNumber = '', fullName = '', patientCode } = req.body
  const role = bootstrap ? 'admin' : req.body.role
  if (bootstrap) {
    const [[actor]] = await pool.execute('SELECT password_hash FROM users WHERE id = :id', { id: req.user.userId })
    if (!await bcrypt.compare(req.body.currentPassword, actor.password_hash)) throw new AppError('Current password is incorrect', 422)
  }
  // Hash before acquiring the management lock. Patient identity is checked again inside it.
  const problems = passwordProblems(password, { email, fullName })
  if (problems.length) throw new AppError(problems[0], 422)
  const passwordHash = await hashPassword(password)
  const id = await transaction(req, async (conn) => {
    if (bootstrap) {
      const [[{ count }]] = await conn.execute("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'")
      if (Number(count)) throw new AppError('An administrator already exists. Ask the administrator to manage accounts.', 409)
    }
    let patientId = null, name = fullName
    if (role === 'patient') {
      const [[patient]] = await conn.execute('SELECT * FROM patients WHERE patient_code = :patientCode AND deleted_at IS NULL FOR UPDATE', { patientCode })
      if (!patient) throw new AppError('Choose an existing patient without a portal account.', 422)
      patientId = patient.id
      name = [patient.first_name, patient.middle_name, patient.last_name].filter(Boolean).join(' ')
      const patientProblems = passwordProblems(password, { email, fullName: name })
      if (patientProblems.length) throw new AppError(patientProblems[0], 422)
      await conn.execute('UPDATE patients SET email = :email WHERE id = :patientId', { email, patientId })
    }
    const [result] = await conn.execute(`INSERT INTO users
      (role, patient_id, full_name, email, password_hash, must_change_password, contact_number)
      VALUES (:role, :patientId, :name, :email, :passwordHash, 1, :phone)`,
      { role, patientId, name, email, passwordHash, phone: role === 'patient' ? null : contactNumber || null })
    await audit(conn, req, 'CREATE_ACCOUNT', result.insertId, { role, bootstrap })
    return result.insertId
  })
  res.status(201).json({ id, created: true })
})

export const status = asyncHandler(async (req, res) => {
  valid(req)
  const id = Number(req.params.id)
  if (id === req.user.userId) throw new AppError('You cannot activate or deactivate your own account.', 409)
  await transaction(req, async (conn) => {
    const [[target]] = await conn.execute(`SELECT u.*, p.deleted_at AS patient_deleted_at
      FROM users u LEFT JOIN patients p ON p.id = u.patient_id WHERE u.id = :id FOR UPDATE`, { id })
    if (!target) throw new AppError('Account not found', 404)
    if (req.body.active && target.patient_deleted_at) throw new AppError('Restore the patient record before activating this account.', 409)
    if (!req.body.active && target.role === 'admin' && target.is_active) {
      const [[{ count }]] = await conn.execute("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1")
      if (Number(count) <= 1) throw new AppError('Keep at least one active administrator.', 409)
    }
    await conn.execute(`UPDATE users SET is_active = :active, token_version = token_version + 1,
      session_end_reason = 'account_closed' WHERE id = :id`, { id, active: req.body.active ? 1 : 0 })
    await audit(conn, req, req.body.active ? 'ACTIVATE_ACCOUNT' : 'DEACTIVATE_ACCOUNT', id)
  })
  res.json({ updated: true })
})

export const resetPassword = asyncHandler(async (req, res) => {
  valid(req)
  const id = Number(req.params.id)
  if (id === req.user.userId) throw new AppError('Use Change password for your own account.', 409)
  await transaction(req, async (conn) => {
    const [[target]] = await conn.execute('SELECT full_name, email, is_active FROM users WHERE id = :id FOR UPDATE', { id })
    if (!target) throw new AppError('Account not found', 404)
    if (!target.is_active) throw new AppError('Activate the account before resetting its password.', 409)
    const problems = passwordProblems(req.body.password, { email: target.email, fullName: target.full_name })
    if (problems.length) throw new AppError(problems[0], 422)
    const hash = await hashPassword(req.body.password)
    await conn.execute(`UPDATE users SET password_hash = :hash, must_change_password = 1,
      token_version = token_version + 1, session_end_reason = 'password_changed' WHERE id = :id`, { hash, id })
    await audit(conn, req, 'RESET_ACCOUNT_PASSWORD', id)
  })
  res.json({ reset: true })
})
