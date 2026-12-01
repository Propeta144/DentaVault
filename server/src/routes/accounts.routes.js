import { Router } from 'express'
import { body, param } from 'express-validator'
import { rateLimit } from 'express-rate-limit'
import { authenticate } from '../middleware/auth.js'
import { requireRole } from '../middleware/rbac.js'
import * as controller from '../controllers/accounts.controller.js'
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '../utils/passwordPolicy.js'

const router = Router()
const changes = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: (req) => `accounts:${req.user.userId}`, message: { error: 'Too many account changes. Try again later.' } })
const password = () => body('password').isString().isLength({ min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH }).withMessage('Enter a valid temporary password.')
const createFields = [
  body('email').trim().isEmail().isLength({ max: 255 }).withMessage('Enter a valid email.'), password(),
  body('fullName').optional().isString().trim().isLength({ max: 150 }),
  body('contactNumber').optional().isString().trim().matches(/^(?:|09\d{9}|\+639\d{9})$/).withMessage('Enter a valid PH mobile number.'),
]
router.use(authenticate)
router.get('/bootstrap-status', requireRole('dentist'), controller.availability)
router.post('/bootstrap', requireRole('dentist'), changes, createFields,
  body('fullName').trim().notEmpty().withMessage('Administrator name is required.'),
  body('currentPassword').isString().notEmpty().withMessage('Enter your current password.'), controller.create)
router.use(requireRole('admin'))
router.get('/', controller.list)
router.get('/patient-options', controller.patientOptions)
router.post('/', changes, createFields,
  body('role').isIn(['admin', 'dentist', 'patient']).withMessage('Choose an account role.'),
  body('fullName').custom((value, { req }) => req.body.role === 'patient' || Boolean(value?.trim())).withMessage('Name is required.'),
  body('patientCode').custom((value, { req }) => req.body.role !== 'patient' || (typeof value === 'string' && /^DV-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/.test(value))).withMessage('Choose a patient.'), controller.create)
router.put('/:id/status', changes, param('id').isInt({ min: 1 }), body('active').isBoolean({ strict: true }), controller.status)
router.put('/:id/password', changes, param('id').isInt({ min: 1 }), password(), controller.resetPassword)
export default router
