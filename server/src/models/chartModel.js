import pool from '../config/db.js'
import { assertChartInput } from '../utils/chartInput.js'
import AppError from '../utils/AppError.js'
import { withChartMutation } from '../services/chartMutationService.js'
import { WHOLE_TOOTH_CONDITIONS } from '../utils/validators.js'

// mysql2 returns JSON columns as raw text, not a parsed value — same gotcha
// as xray_images.annotations (see xrayModel.js), same fix: parse on every
// read path so callers get a real array/null, not a string that silently
// misbehaves if spread or truthy-checked as one.
function parseStrokeData(row) {
  if (!row) return row
  if (typeof row.stroke_data === 'string') {
    row.stroke_data = JSON.parse(row.stroke_data)
  }
  return row
}

// Yung CURRENT state ang ipinapakita ng odontogram: yung latest entry per
// (tooth_number, surface). Kapag walang entry para sa isang tooth/surface,
// ibig sabihin "unmarked" — dini-draw 'to ng frontend bilang default
// healthy color, hindi na kailangan pa ng seeded row para sa lahat ng
// 32 teeth.
export async function getCurrentChart(patientId) {
  const [rows] = await pool.execute(
    `SELECT ce.id, ce.treatment_id, ce.tooth_number, ce.surface, ce.condition_code, ce.notes, ce.stroke_data, ce.recorded_at, u.full_name AS dentist_name
     FROM (
       SELECT *, ROW_NUMBER() OVER (
         PARTITION BY tooth_number, surface ORDER BY recorded_at DESC, id DESC
       ) AS rn
       FROM chart_entries
       WHERE patient_id = :patientId
     ) ce
     JOIN users u ON u.id = ce.recorded_by
     WHERE ce.rn = 1 AND ce.is_cleared = 0`,
    { patientId },
  )
  return rows.map(parseStrokeData)
}

export async function getChartHistory(patientId, toothNumber = null) {
  const [rows] = await pool.execute(
    `SELECT h.*, u.full_name AS dentist_name, editor.full_name AS changed_by_name FROM (
       SELECT ce.id, ce.patient_id, ce.tooth_number, ce.surface, ce.condition_code, ce.notes,
         ce.recorded_by, ce.recorded_at, ce.entered_at, ce.is_cleared, NULL AS revision_id,
         'recorded' AS history_action, NULL AS changed_at, NULL AS changed_by
       FROM chart_entries ce WHERE ce.patient_id = :patientId
       UNION ALL
       SELECT r.id, r.patient_id, r.tooth_number, r.surface, r.condition_code, r.notes,
         r.recorded_by, r.recorded_at, r.entered_at, r.is_cleared, r.revision_id,
         r.history_action, r.changed_at, r.changed_by
       FROM chart_entry_revisions r WHERE r.patient_id = :patientId
     ) h
     LEFT JOIN users u ON u.id = h.recorded_by
     LEFT JOIN users editor ON editor.id = h.changed_by
     WHERE (:toothNumber IS NULL OR h.tooth_number = :toothNumber)
     ORDER BY h.recorded_at ASC, COALESCE(h.entered_at, h.recorded_at) ASC, h.id ASC, h.revision_id ASC`,
    { patientId, toothNumber },
  )
  return rows
}

export function getToothHistory(patientId, toothNumber) {
  return getChartHistory(patientId, toothNumber)
}

export async function createChartEntry({ patientId, toothNumber, surface, conditionCode, notes, strokeData, recordedBy }) {
  return withChartMutation({ patientId }, async (connection) => {
    await assertChartInput(connection, { patientId, toothNumber, conditionCode, surfaces: [surface] })
    const [result] = await connection.execute(
      `INSERT INTO chart_entries (patient_id, tooth_number, surface, condition_code, notes, stroke_data, recorded_by, entered_at)
       VALUES (:patientId, :toothNumber, :surface, :conditionCode, :notes, :strokeData, :recordedBy, NOW(6))`,
      { patientId, toothNumber, surface, conditionCode, notes: notes ?? null, strokeData: strokeData ? JSON.stringify(strokeData) : null, recordedBy },
    )
    const [rows] = await connection.execute(`SELECT ce.*, u.full_name AS dentist_name FROM chart_entries ce JOIN users u ON u.id = ce.recorded_by WHERE ce.id = :id`, { id: result.insertId })
    return parseStrokeData(rows[0])
  })
}

const ALL_SURFACES = ['whole', 'mesial', 'distal', 'occlusal', 'facial', 'lingual']

// Removal markers ang pinakabagong entries; sa labas ng ROW_NUMBER filter
// tinatanggal sa current view para hindi bumalik ang mas lumang kondisyon.
export async function clearChartEntry({ patientId, entryId, recordedBy }) {
  return withChartMutation({ patientId, entryId }, async (connection, entry) => {
    const [rows] = await connection.execute(
      `SELECT * FROM chart_entries WHERE patient_id = :patientId AND tooth_number = :toothNumber
       ORDER BY recorded_at DESC, id DESC FOR UPDATE`,
      { patientId, toothNumber: entry.tooth_number },
    )
    const current = new Map()
    for (const row of rows) if (!current.has(row.surface)) current.set(row.surface, row)
    if (entry.is_cleared || current.get(entry.surface)?.id !== entry.id) {
      throw new AppError('This condition has changed. Close the panel and reopen the chart before deleting.', 409)
    }
    const whole = entry.surface === 'whole' || WHOLE_TOOTH_CONDITIONS.includes(entry.condition_code)
    const surfaces = whole ? ALL_SURFACES : [entry.surface]
    const recordedAt = new Date()
    for (const surface of surfaces) {
      await connection.execute(
        `INSERT INTO chart_entries (patient_id, tooth_number, surface, condition_code, notes, recorded_by, is_cleared, recorded_at, entered_at)
         VALUES (:patientId, :toothNumber, :surface, :conditionCode, :notes, :recordedBy, 1, :recordedAt, NOW(6))`,
        { patientId, toothNumber: entry.tooth_number, surface, conditionCode: entry.condition_code,
          notes: 'Condition removed from chart', recordedBy, recordedAt },
      )
    }
    return { entry, whole, surfaces }
  })
}

// Yung whole-tooth fact (extracted, o na-restore pabalik sa present/healthy),
// wala talagang sariling mesial/distal/occlusal state — either missing yung
// ngipin o hindi, hindi naman puwedeng "medyo missing lang". Kaysa iwan
// na lang stale yung 5 surface rows (na nagpapakita pa rin ng huling
// naitala — hal. buhay pa rin yung "caries" entry sa ngiping wala na
// pala, o buhay pa rin yung "extracted" sa ngiping bagong-restore lang),
// isinusulat na lang lahat ng 6 rows (whole + 5 surfaces) bilang isang
// transaction, para consistent pa rin sa whole-tooth state yung per-surface
// query (getToothHistory, o kahit anong future per-surface report), hindi
// na kailangan pang mag-special-case ang frontend ng "eh kung ang whole
// tooth pala ay X...". Uniform 'to sa kahit anong conditionCode ipasa,
// hindi lang 'extracted' — hal. legit ding whole-tooth fact yung
// full-coverage crown.
export async function createWholeToothEntry({ patientId, toothNumber, conditionCode, notes, recordedBy }) {
  return withChartMutation({ patientId }, async (connection) => {
    await assertChartInput(connection, { patientId, toothNumber, conditionCode, surfaces: ['whole'] })
    let wholeEntryId = null
    const recordedAt = new Date()
    for (const surface of ALL_SURFACES) {
      const [result] = await connection.execute(
        `INSERT INTO chart_entries (patient_id, tooth_number, surface, condition_code, notes, recorded_by, recorded_at, entered_at)
         VALUES (:patientId, :toothNumber, :surface, :conditionCode, :notes, :recordedBy, :recordedAt, NOW(6))`,
        { patientId, toothNumber, surface, conditionCode, notes: notes ?? null, recordedBy, recordedAt },
      )
      if (surface === 'whole') wholeEntryId = result.insertId
    }

    const [rows] = await connection.execute(`SELECT ce.*, u.full_name AS dentist_name FROM chart_entries ce JOIN users u ON u.id = ce.recorded_by WHERE ce.id = :id`, { id: wholeEntryId })
    return parseStrokeData(rows[0])
  })
}

// Intraoral Examination (migration 017): isang kasalukuyang record bawat
// patient. JSON column → parse (parehong mysql2 raw-string gotcha sa itaas).
export async function getIntraoralExam(patientId) {
  const [rows] = await pool.execute(
    `SELECT ie.findings, ie.updated_at, u.full_name AS updated_by_name
     FROM intraoral_exams ie
     JOIN users u ON u.id = ie.updated_by
     WHERE ie.patient_id = :patientId`,
    { patientId },
  )
  const row = rows[0]
  if (!row) return null
  if (typeof row.findings === 'string') row.findings = JSON.parse(row.findings)
  return row
}

export async function saveIntraoralExam(patientId, findings, userId) {
  await pool.execute(
    `INSERT INTO intraoral_exams (patient_id, findings, updated_by)
     VALUES (:patientId, :findings, :userId)
     ON DUPLICATE KEY UPDATE findings = VALUES(findings), updated_by = VALUES(updated_by)`,
    { patientId, findings: JSON.stringify(findings), userId },
  )
  return getIntraoralExam(patientId)
}

export async function findChartEntry(id) {
  const [rows] = await pool.execute(
    `SELECT ce.*, u.full_name AS dentist_name FROM chart_entries ce
     JOIN users u ON u.id = ce.recorded_by WHERE ce.id = :id`,
    { id },
  )
  return parseStrokeData(rows[0])
}
