import * as userModel from '../models/userModel.js'
import { getRetentionConfig } from '../services/auditRetentionService.js'
import asyncHandler from '../utils/asyncHandler.js'
import AppError from '../utils/AppError.js'
import pool from '../config/db.js'
import { validationResult } from 'express-validator'

// Settings details (dentist at patient). Photo writes ay nasa /settings/photo;
// ang pagpalit ng password ay nasa /auth/change-password pa rin.
export const get = asyncHandler(async (req, res) => {
  const user = await userModel.findUserById(req.user.userId)
  if (!user) throw new AppError('Account not found', 404)

  const isDentist = ['dentist', 'admin'].includes(req.user.role)
  const retention = getRetentionConfig()

  res.json({
    account: { fullName: user.fullName, email: user.email, role: user.role, photoVersion: user.photoVersion, contactNumber: user.contactNumber },
    clinic: { name: 'Teodosio-Rufin Dental Clinic' },
    // Dentist lang: gaano katagal itinatago ang audit log (Feature #10)
    retention: isDentist
      ? { enabled: retention.enabled, viewDays: retention.viewDays, changeDays: retention.changeDays }
      : undefined,
  })
})

export const updateContact = asyncHandler(async (req, res) => {
  const errors = validationResult(req)
  if (!errors.isEmpty()) throw new AppError(errors.array()[0].msg, 422)
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    const [[account]] = await conn.execute('SELECT role, patient_id FROM users WHERE id = :id FOR UPDATE', { id: req.user.userId })
    if (!account) throw new AppError('Account not found', 404)
    if (account.role === 'patient') {
      if (!req.body.contactNumber) throw new AppError('Contact number is required.', 422)
      await conn.execute('UPDATE patients SET contact_number = :phone WHERE id = :id AND deleted_at IS NULL', { id: account.patient_id, phone: req.body.contactNumber })
    } else {
      await conn.execute('UPDATE users SET contact_number = :phone WHERE id = :id', { id: req.user.userId, phone: req.body.contactNumber || null })
    }
    await conn.execute(`INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, ip_address)
      VALUES (:id, 'UPDATE_OWN_CONTACT', 'user', :id, :details, :ip)`, {
      id: req.user.userId, details: JSON.stringify({ changedFields: ['Contact number'] }), ip: req.ip,
    })
    await conn.commit()
    res.json({ contactNumber: req.body.contactNumber })
  } catch (error) { await conn.rollback(); throw error } finally { conn.release() }
})
