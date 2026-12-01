import { Router } from 'express'
import { body } from 'express-validator'
import * as patientsController from '../controllers/patients.controller.js'
import * as patientImportController from '../controllers/patientImport.controller.js'
import { authenticate } from '../middleware/auth.js'
import { requireRole } from '../middleware/rbac.js'
import { uploadImportFile } from '../config/importUpload.js'
import { FIELD_LIMITS, notInFuture, stripPhoneFormatting, isValidToothNumber } from '../utils/validators.js'
import { EXTRA_PATIENT_FIELDS } from '../utils/patientFields.js'
import { passwordProblems } from '../utils/passwordPolicy.js'
import { isValidSurfaceList, CONDITION_PROCEDURE } from '../utils/treatmentChart.js'
import { relationshipErrors } from '../utils/emergencyRelationship.js'
import * as photosController from '../controllers/photos.controller.js'
import { uploadPhoto } from '../config/photoUpload.js'
import { photoUploadLimiter } from '../middleware/rateLimit.js'

const router = Router()

router.use(authenticate)

// PH mobile format lang: 09XXXXXXXXX (11 digits) o +639XXXXXXXXX. Kailangan
// ding i-enforce dito, hindi lang client-side, kasi madaling ma-bypass
// yung client check ng kahit sinong tumatawag diretso sa API.
const PH_MOBILE_PATTERN = /^(09\d{9}|\+639\d{9})$/

// Haba ng bawat field: tignan ang FIELD_LIMITS sa utils/validators.js.
const maxLength = (field, label) =>
  body(field)
    .optional({ values: 'falsy' })
    .isLength({ max: FIELD_LIMITS[field] })
    .withMessage(`${label} must be ${FIELD_LIMITS[field]} characters or fewer`)

const patientValidation = [
  body('firstName').trim().notEmpty().withMessage('First name is required'),
  maxLength('firstName', 'First name'),
  body('lastName').trim().notEmpty().withMessage('Last name is required'),
  maxLength('lastName', 'Last name'),
  // Walang default sa form (dati "Male" na agad), kaya required dito
  body('sex').isIn(['male', 'female']).withMessage('Select the patient’s sex'),
  body('dateOfBirth')
    .isISO8601()
    .withMessage('A valid date of birth is required')
    .bail()
    .custom(notInFuture)
    .withMessage('Date of birth cannot be in the future'),
  body('email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Email must be valid'),
  maxLength('email', 'Email'),
  body('contactNumber')
    .customSanitizer(stripPhoneFormatting)
    .notEmpty()
    .withMessage('Contact number is required')
    .bail()
    .matches(PH_MOBILE_PATTERN)
    .withMessage('Contact number must be a valid PH mobile number (09XXXXXXXXX or +639XXXXXXXXX)'),
  body('address').trim().notEmpty().withMessage('Address is required'),
  maxLength('address', 'Address'),
  body('emergencyContactName').trim().notEmpty().withMessage('Emergency contact name is required'),
  maxLength('emergencyContactName', 'Emergency contact name'),
  body('emergencyContactRelationship').trim().custom((value, { req }) => {
    const error = relationshipErrors({ ...req.body, emergencyContactRelationship: value }).emergencyContactRelationship
    if (error) throw new Error(error)
    return true
  }),
  body('emergencyContactRelationshipOther')
    .customSanitizer((value, { req }) => req.body.emergencyContactRelationship === 'Other' ? String(value ?? '').trim() : '')
    .custom((value, { req }) => {
      const error = relationshipErrors({ ...req.body, emergencyContactRelationshipOther: value }).emergencyContactRelationshipOther
      if (error) throw new Error(error)
      return true
    }),
  body('emergencyContactPhone')
    .customSanitizer(stripPhoneFormatting)
    .notEmpty()
    .withMessage('Emergency contact number is required')
    .bail()
    .matches(PH_MOBILE_PATTERN)
    .withMessage('Emergency contact phone must be a valid PH mobile number (09XXXXXXXXX or +639XXXXXXXXX)'),
  maxLength('medicalHistory', 'Medical history'),
  // Kaligtasan ng pasyente: kapag blangko, hindi malaman kung "walang
  // allergy" o "hindi natanong" — kaya kailangang sagutin ("None" o listahan).
  body('allergies')
    .trim()
    .notEmpty()
    .withMessage('Allergies is required. Choose "None" if the patient has no known allergies.'),
  maxLength('allergies', 'Allergies'),
  // Patient Information Record (migration 015): haba ng text, at Yes/No na
  // true / false / null lang
  ...EXTRA_PATIENT_FIELDS.map((f) =>
    f.type === 'bool'
      ? body(f.key)
          .optional({ values: 'null' })
          .isBoolean({ strict: true })
          .withMessage(`${f.label}: answer Yes or No`)
      : body(f.key)
          .optional({ values: 'falsy' })
          .isString()
          .bail()
          .isLength({ max: f.max })
          .withMessage(`${f.label} must be ${f.max} characters or fewer`),
  ),
]

const treatmentValidation = [
  body('procedureName').trim().notEmpty().withMessage('Procedure name is required'),
  maxLength('procedureName', 'Procedure name'),
  // Opsyonal ang ngipin; kapag meron: "ALL" (buong bibig) o FDI number
  body('toothNumber')
    .optional({ values: 'falsy' })
    .custom((v) => v === 'ALL' || isValidToothNumber(v))
    .withMessage('Tooth must be an FDI number (11–48, or 51–85 for baby teeth) or ALL'),
  body('treatmentDate')
    .isISO8601()
    .withMessage('A valid treatment date is required')
    .bail()
    .custom(notInFuture)
    .withMessage('Treatment date cannot be in the future'),
  maxLength('notes', 'Notes'),
  // Feature #30 (sync sa chart): surfaces ng pang-surface na procedure (hal.
  // filling), at ang chart condition kapag may pagpipilian (Extraction: X/XO)
  body('surfaces')
    .optional({ values: 'null' })
    .custom(isValidSurfaceList)
    .withMessage('Surfaces must be mesial, distal, occlusal, facial, or lingual'),
  body('chartCondition')
    .optional({ values: 'falsy' })
    .isIn(Object.keys(CONDITION_PROCEDURE))
    .withMessage('Invalid chart condition'),
]

// Dentist lang ang nagrerehistro/nag-eedit ng patients at nag-lo-log ng
// treatments — read-only ang Patient role, ini-enforce dito (list/create/
// update) at per-record din sa loob ng controller (getOne/listTreatments/
// summary).
router.get('/', requireRole('dentist'), patientsController.list)
router.post('/', requireRole('dentist'), patientValidation, patientsController.create)

// DAPAT maregister ang mga 'to bago yung '/:code' sa baba — kung hindi,
// ipapares ni Express yung "/import" o "/export" bilang :code =
// "import"/"export" tapos hindi na kailanman tatakbo itong mga route na
// 'to.
router.get('/import/template', requireRole('dentist'), patientImportController.downloadTemplate)
router.post(
  '/import/preview',
  requireRole('dentist'),
  uploadImportFile.single('file'),
  patientImportController.previewFile,
)
router.post(
  '/import',
  requireRole('dentist'),
  uploadImportFile.single('file'),
  patientImportController.importFile,
)
router.get('/export', requireRole('dentist'), patientsController.exportCsv)

router.get('/:code', patientsController.getOne)
router.get('/:code/photo', photosController.get)
router.put('/:code/photo', requireRole('dentist'), photoUploadLimiter, uploadPhoto.single('file'), photosController.save)
router.delete('/:code/photo', requireRole('dentist'), photosController.remove)
router.put('/:code', requireRole('dentist'), patientValidation, patientsController.update)
router.delete('/:code', requireRole('dentist'), patientsController.remove)

router.get('/:code/treatments', patientsController.listTreatments)
router.post(
  '/:code/treatments',
  requireRole('dentist'),
  treatmentValidation,
  patientsController.addTreatment,
)

// Edit at Delete ng treatment (Feature #30): dentist lang. Kasama ang marka
// nito sa 2D/3D chart (naka-sync).
router.put(
  '/:code/treatments/:treatmentId',
  requireRole('dentist'),
  treatmentValidation,
  patientsController.updateTreatment,
)
router.delete('/:code/treatments/:treatmentId', requireRole('dentist'), patientsController.deleteTreatment)

// Legacy Record Migration → Manual Entry (maraming lumang treatment nang sabay)
router.post('/:code/treatments/visit', requireRole('dentist'), patientsController.addVisitTreatments)
router.post('/:code/treatments/batch', requireRole('dentist'), patientsController.addTreatmentsBatch)

router.get('/:code/summary', patientsController.summary)

// Temporary password ng portal account: parehong patakaran (#33), kahit
// papalitan din ito ng patient sa unang login.
function strongTemporaryPassword(value, { req }) {
  const problems = passwordProblems(value, { email: req.body.email })
  if (problems.length) throw new Error(problems[0])
  return true
}

router.get('/:code/portal-account', requireRole('dentist'), patientsController.getPortalAccount)
router.post(
  '/:code/portal-account',
  requireRole('dentist'),
  [
    body('email').isEmail().withMessage('A valid email is required'),
    body('password').custom(strongTemporaryPassword),
  ],
  patientsController.createPortalAccount,
)
router.put(
  '/:code/portal-account/password',
  requireRole('dentist'),
  [body('password').custom(strongTemporaryPassword)],
  patientsController.resetPortalAccountPassword,
)

export default router
