import AppError from '../utils/AppError.js'
import pool from '../config/db.js'
import { CORE_FIELDS, HEALTH_FIELDS, EMERGENCY_FIELDS, PATIENT_JOINS, PATIENT_COLUMNS, storageValues } from '../utils/patientStorage.js'
import { limitOffset } from '../utils/sqlLimit.js'
import { generatePatientCode, normalizePatientCode } from '../utils/patientCode.js'
import { patientSearchFilter } from '../utils/patientSearch.js'

// Whitelisted 'to, hindi galing sa user input — sarili nating sinulat na
// ORDER BY clause lang naman palagi yung `sort`, kaya walang injection
// surface kahit direktang na-iinterpolate 'to sa query string sa baba.
// Yung "(x IS NULL) ASC" trick, tinutulak nito sa ilalim yung mga patient
// na wala pang treatment kahit anong direction, dahil wala namang NULLS
// LAST keyword si MySQL.
const PATIENT_SORTS = {
  name: 'p.last_name ASC, p.first_name ASC',
  name_desc: 'p.last_name DESC, p.first_name DESC',
  date_added: 'p.created_at DESC',
  date_added_asc: 'p.created_at ASC',
  last_visit: '(lt.last_treatment_date IS NULL) ASC, lt.last_treatment_date DESC',
}

export async function listPatients({ search, searchMode, sort, limit, offset }) {
  const { where, params } = patientSearchFilter({ search, searchMode })
  // Object.hasOwn: para hindi tumama ang "__proto__"/"constructor" (500 dati)
  const orderBy = Object.hasOwn(PATIENT_SORTS, sort ?? '') ? PATIENT_SORTS[sort] : PATIENT_SORTS.name

  const [rows] = await pool.execute(
    `SELECT p.id, p.patient_code, p.first_name, p.last_name, p.sex, p.date_of_birth, p.contact_number, p.email,
            h.allergies, h.medical_history, p.is_legacy_migrated, p.created_at, p.photo_version, lt.last_treatment_date
     FROM patients p
     LEFT JOIN patient_health_records h ON h.patient_id = p.id
     LEFT JOIN (
       SELECT patient_id, MAX(treatment_date) AS last_treatment_date
       FROM treatments
       GROUP BY patient_id
     ) lt ON lt.patient_id = p.id
     ${where}
     ORDER BY ${orderBy}
     ${limitOffset(limit, offset)}`,
    params,
  )

  const [[{ total }]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM patients p ${where}`,
    params,
  )

  return { rows, total }
}

// Full, unpaginated column set 'to para sa CSV export — dentist-only
// (tignan route). Ginagamit ulit yung parehong search filter ng list
// view, kaya kapag "Export CSV" pagkatapos mag-search, filtered results
// lang ang lalabas, hindi lahat ng patient.
export async function listPatientsForExport({ search, searchMode }) {
  const { where, params } = patientSearchFilter({ search, searchMode })
  const [rows] = await pool.execute(
    `SELECT ${PATIENT_COLUMNS} FROM patients p ${PATIENT_JOINS} ${where} ORDER BY p.last_name, p.first_name`,
    params,
  )
  return rows
}

// Sa point of view ng app, yung mga soft-deleted patients, parang wala
// nang existing (404, kagaya ng invalid id) — kept pa rin naman yung row
// mismo para sa compliance/retention, pero wala nang lalabas dito sa API.
export async function findPatientById(id, { conn = pool } = {}) {
  const [rows] = await conn.execute(
    `SELECT ${PATIENT_COLUMNS} FROM patients p ${PATIENT_JOINS} WHERE p.id = :id AND p.deleted_at IS NULL`,
    { id },
  )
  return rows[0] || null
}

// Ito yung ginagamit ng lahat ng route na may patient sa URL
// (/patients/:code/...) — Patient Code na ang laman ng URL, hindi na yung
// numeric id. Kapag mali ang format, diretsong null (404) na.
export async function findPatientByCode(value) {
  const code = normalizePatientCode(value)
  if (!code) return null
  const [rows] = await pool.execute(
    `SELECT ${PATIENT_COLUMNS} FROM patients p ${PATIENT_JOINS} WHERE p.patient_code = :code AND p.deleted_at IS NULL`,
    { code },
  )
  return rows[0] || null
}

// Ginagamit 'to ng legacy import para ma-detect yung duplicate profiles.
// Name + DOB, same de-dup key din naman na gagamitin ng front-desk clerk
// kung titignan lang niya mismo sa paper folder. Hindi binibilang na
// duplicate yung mga deleted patients — kapag ni-reimport ulit yung
// parehong tao pagkatapos ma-delete ang record niya, dapat gumawa 'to ng
// bago.
export async function findPatientByNameAndDob(firstName, lastName, dateOfBirth, { conn = pool } = {}) {
  const [rows] = await conn.execute(
    `SELECT ${PATIENT_COLUMNS} FROM patients p ${PATIENT_JOINS}
     WHERE LOWER(p.first_name) = LOWER(:firstName)
       AND LOWER(p.last_name) = LOWER(:lastName)
       AND p.date_of_birth = :dateOfBirth
       AND p.deleted_at IS NULL
     LIMIT 2`,
    { firstName, lastName, dateOfBirth },
  )
  if (rows.length > 1) throw new AppError('More than one patient matches this name and birth date. Use Manual Entry to choose the correct record.', 409)
  return rows[0] || null
}

// One transaction covers the core profile, health answers and emergency contact.
async function withPatientTransaction(outerConn, action) {
  if (outerConn) return action(outerConn)
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    const result = await action(conn)
    await conn.commit()
    return result
  } catch (error) {
    await conn.rollback()
    throw error
  } finally { conn.release() }
}

async function writeChild(conn, table, patientId, values) {
  const params = { patientId, ...Object.fromEntries(values.map(v=>[v.key,v.value])) }
  await conn.execute(`INSERT INTO ${table} (patient_id${values.map(v=>`, ${v.column}`).join('')})
    VALUES (:patientId${values.map(v=>`, :${v.key}`).join('')})
    ON DUPLICATE KEY UPDATE ${values.length ? values.map(v=>`${v.column}=VALUES(${v.column})`).join(', ') : 'patient_id=VALUES(patient_id)'}`,params)
}

export async function createPatient(data, { conn } = {}) {
  return withPatientTransaction(conn, async (db) => {
    for(let attempt=1;;attempt++) {
      const core=storageValues(data,CORE_FIELDS,data.sex)
      const params={...Object.fromEntries(core.map(v=>[v.key,v.value])),patientCode:generatePatientCode(),isLegacyMigrated:data.isLegacyMigrated?1:0}
      let result
      try {
        ;[result]=await db.execute(`INSERT INTO patients (patient_code,is_legacy_migrated${core.map(v=>`, ${v.column}`).join('')})
          VALUES (:patientCode,:isLegacyMigrated${core.map(v=>`, :${v.key}`).join('')})`,params)
      } catch(error) {
        if(error.code==='ER_DUP_ENTRY'&&error.message.includes('patient_code')&&attempt<5)continue
        throw error
      }
      await writeChild(db,'patient_health_records',result.insertId,storageValues(data,HEALTH_FIELDS,data.sex))
      await writeChild(db,'patient_emergency_contacts',result.insertId,storageValues(data,EMERGENCY_FIELDS,data.sex))
      return findPatientById(result.insertId,{conn:db})
    }
  })
}

export async function updatePatient(id, data, { conn } = {}) {
  return withPatientTransaction(conn, async (db) => {
    const [[locked]]=await db.execute('SELECT id, sex FROM patients WHERE id=:id AND deleted_at IS NULL FOR UPDATE',{id})
    if(!locked)throw new AppError('Patient not found',404)
    const sex=data.sex??locked.sex
    const core=storageValues(data,CORE_FIELDS,sex)
    const health=storageValues(data,HEALTH_FIELDS,sex)
    const emergency=storageValues(data,EMERGENCY_FIELDS,sex)
    if(core.length||health.length||emergency.length) {
      await db.execute(`UPDATE patients SET updated_at=CURRENT_TIMESTAMP${core.map(v=>`, ${v.column}=:${v.key}`).join('')} WHERE id=:id`,{id,...Object.fromEntries(core.map(v=>[v.key,v.value]))})
      if(health.length)await writeChild(db,'patient_health_records',id,health)
      if(emergency.length)await writeChild(db,'patient_emergency_contacts',id,emergency)
    }
    return findPatientById(id,{conn:db})
  })
}

export async function softDeletePatient(id) {
  await pool.execute('UPDATE patients SET deleted_at = NOW() WHERE id = :id', { id })
}
