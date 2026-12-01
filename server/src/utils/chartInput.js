import AppError from './AppError.js'

export const SURFACE_ONLY_CONDITIONS = ['caries', 'fractured', 'filling', 'amalgam', 'composite', 'inlay', 'sealant']
const absent = new Set(['extracted', 'extraction_other', 'missing', 'missing_caries', 'missing_other', 'congenitally_missing'])

// A correction is explicit: clear the mistaken absent mark before recording a present tooth.
// Prosthetic findings remain possible at an absent tooth position.
export function chartInputProblem(rows, { conditionCode, surfaces }) {
  if (surfaces.includes('whole') && SURFACE_ONLY_CONDITIONS.includes(conditionCode)) {
    return 'Choose a tooth surface for this condition.'
  }
  const current = new Map()
  for (const row of rows) if (!current.has(row.surface)) current.set(row.surface, row)
  const whole = current.get('whole')
  if (!whole || whole.is_cleared || !absent.has(whole.condition_code)) return null
  if (['extracted', 'extraction_other'].includes(conditionCode)) {
    return 'This tooth is already recorded as extracted or missing. Clear the incorrect condition before recording an extraction.'
  }
  if (['healthy', 'caries', 'fractured', 'filling', 'amalgam', 'composite', 'inlay', 'sealant', 'root_canal', 'crown', 'indicated_extraction'].includes(conditionCode)) {
    return 'This tooth is recorded as extracted or missing. Clear the incorrect condition before recording a finding or treatment on the tooth.'
  }
  return null
}

export async function assertChartInput(connection, { patientId, toothNumber, conditionCode, surfaces, before, excludeTreatmentId }) {
  const [rows] = await connection.execute(
    `SELECT * FROM chart_entries WHERE patient_id = :patientId AND tooth_number = :toothNumber
     ${before ? 'AND recorded_at <= :before' : ''}
     ${excludeTreatmentId ? 'AND (treatment_id IS NULL OR treatment_id <> :excludeTreatmentId)' : ''}
     ORDER BY recorded_at DESC, id DESC FOR UPDATE`,
    { patientId, toothNumber, before, excludeTreatmentId },
  )
  const problem = chartInputProblem(rows, { conditionCode, surfaces })
  if (problem) throw new AppError(problem, 409)
}
