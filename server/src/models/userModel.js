import pool from '../config/db.js'

// Kasama yung patient_code (null kung dentist) — kailangan ng login
// response para malaman ng client kung saang /patients/:code dadalhin
// yung patient account.
export async function findUserByEmail(email) {
  const [rows] = await pool.execute(
    `SELECT u.*, p.patient_code, p.photo_version AS patient_photo_version
     FROM users u
     LEFT JOIN patients p ON p.id = u.patient_id
     WHERE u.email = :email LIMIT 1`,
    { email },
  )
  return rows[0] || null
}

// Aliased papuntang camelCase para tumugma sa shape na binabalik na ng
// authService.login() — kung hindi, ang ibibigay ng /auth/me (na tinatawag
// nito sa bawat app reload) sa client ay patient_id/full_name, samantalang
// yung login, patientId/fullName ang ibinibigay, kaya kahit ano mang
// nagbabasa ng user.patientId o user.fullName, sisira nang tahimik
// pagkatapos ng refresh.
export async function findUserById(id) {
  const [rows] = await pool.execute(
    `SELECT u.id, u.patient_id AS patientId, p.patient_code AS patientCode, u.role, u.email,
            u.full_name AS fullName, u.is_active AS isActive,
            CASE WHEN u.role = 'patient' THEN p.contact_number ELSE u.contact_number END AS contactNumber,
            u.must_change_password AS mustChangePassword, u.token_version AS tokenVersion,
            CASE WHEN u.role = 'patient' THEN p.photo_version ELSE u.photo_version END AS photoVersion
     FROM users u
     LEFT JOIN patients p ON p.id = u.patient_id
     WHERE u.id = :id LIMIT 1`,
    { id },
  )
  const user = rows[0]
  if (!user) return null
  // TINYINT 0/1 → tunay na boolean para sa client
  return { ...user, mustChangePassword: Boolean(user.mustChangePassword) }
}

// Para sa authenticate middleware, sa bawat request: buhay pa ba ang
// account, at tugma pa ba ang token_version ng token? Maliit na query lang
// (primary key), pero ito ang nagpapahinto agad sa mga lumang token.
export async function findUserAuthState(id) {
  const [rows] = await pool.execute(
    `SELECT u.is_active AS isActive, u.token_version AS tokenVersion, u.role,
            u.patient_id AS patientId, u.must_change_password AS mustChangePassword,
            u.session_end_reason AS sessionEndReason,
            (p.deleted_at IS NOT NULL) AS patientDeleted
     FROM users u
     LEFT JOIN patients p ON p.id = u.patient_id
     WHERE u.id = :id LIMIT 1`,
    { id },
  )
  const row = rows[0]
  if (!row) return null
  return {
    isActive: Boolean(row.isActive),
    role: row.role,
    patientId: row.patientId,
    mustChangePassword: Boolean(row.mustChangePassword),
    tokenVersion: Number(row.tokenVersion),
    sessionEndReason: row.sessionEndReason,
    patientDeleted: Boolean(row.patientDeleted),
  }
}

// Sign out / pag-revoke: lahat ng token na naibigay na sa user na 'to ay
// hindi na gagana (lahat ng device).
// `reason` = session_end_reason: ang ipapakita sa mga na-log out na device.
export async function bumpTokenVersion(userId, reason = 'signed_out') {
  await pool.execute(
    'UPDATE users SET token_version = token_version + 1, session_end_reason = :reason WHERE id = :userId',
    { userId, reason },
  )
}

// Pag-login (#39): isang session lang bawat account, kaya tinataasan ang
// token_version at ibinabalik ang bagong halaga para sa bagong token.
// LAST_INSERT_ID(expr) para atomic: kahit sabay na mag-login ang dalawang
// device, magkaiba ang makukuha nilang version (ang huli lang ang gagana).
export async function startNewSession(userId) {
  const [result] = await pool.execute(
    `UPDATE users SET token_version = LAST_INSERT_ID(token_version + 1),
            session_end_reason = 'signed_in_elsewhere'
     WHERE id = :userId`,
    { userId },
  )
  return Number(result.insertId)
}

// Kapag na-delete ang patient: hindi na makakapag-login ang portal account
// niya, at agad na hihinto ang mga bukas na session.
export async function deactivateUserForPatient(patientId) {
  await pool.execute(
    `UPDATE users SET is_active = 0, token_version = token_version + 1, session_end_reason = 'account_closed'
     WHERE patient_id = :patientId`,
    { patientId },
  )
}

export async function findUserByPatientId(patientId) {
  const [rows] = await pool.execute(
    `SELECT id, patient_id AS patientId, role, email, full_name AS fullName, is_active AS isActive
     FROM users WHERE patient_id = :patientId LIMIT 1`,
    { patientId },
  )
  return rows[0] || null
}

// `mustChangePassword`: true kapag ang dentist ang nag-set (temporary
// password na alam niya); false kapag ang user mismo ang nagpalit.
// Laging tinataasan ang token_version: kapag napalitan ang password, hindi
// na dapat gumana ang mga token na nakuha gamit ang lumang password.
export async function updatePasswordHash(userId, passwordHash, { mustChangePassword = false } = {}) {
  await pool.execute(
    `UPDATE users SET password_hash = :passwordHash, must_change_password = :mustChange,
            token_version = token_version + 1, session_end_reason = 'password_changed'
     WHERE id = :userId`,
    { userId, passwordHash, mustChange: mustChangePassword ? 1 : 0 },
  )
}

// Sapilitang pagpalit sa susunod na hakbang (#33): ang lumang password na
// hindi pasado sa bagong patakaran. Hindi tinataasan ang token_version: ang
// bagong token mismo ang may mustChangePassword.
export async function requirePasswordChange(userId) {
  await pool.execute('UPDATE users SET must_change_password = 1 WHERE id = :userId', { userId })
}

export async function createUser({ patientId, role, email, passwordHash, fullName, mustChangePassword = false }) {
  const [result] = await pool.execute(
    `INSERT INTO users (patient_id, role, email, password_hash, must_change_password, full_name)
     VALUES (:patientId, :role, :email, :passwordHash, :mustChange, :fullName)`,
    { patientId: patientId ?? null, role, email, passwordHash, mustChange: mustChangePassword ? 1 : 0, fullName },
  )
  return findUserById(result.insertId)
}

// Feature #30: kapag binago ng dentist ang email/pangalan ng patient,
// sumusunod ang portal account (dati kailangang gumawa ulit ng account).
// Hindi binabago ang password at hindi nasisira ang session.
export async function updatePortalIdentity(userId, { email, fullName }) {
  await pool.execute('UPDATE users SET email = :email, full_name = :fullName WHERE id = :userId', {
    userId,
    email,
    fullName,
  })
}
