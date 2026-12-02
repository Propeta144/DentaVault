// Split the existing patient aggregate without inventing values or dates.
// Safe to rerun after an interruption: copy and verify all remaining source
// columns before dropping them. Includes inactive/deleted patients.
export const HEALTH_COLUMNS = {
  medical_history:'TEXT',allergies:'TEXT',previous_dentist:'VARCHAR(150)',last_dental_visit:'VARCHAR(100)',
  physician_name:'VARCHAR(150)',physician_specialty:'VARCHAR(100)',physician_office_address:'VARCHAR(255)',physician_office_number:'VARCHAR(30)',
  in_good_health:'TINYINT(1)',under_medical_treatment:'TINYINT(1)',medical_treatment_details:'VARCHAR(255)',
  serious_illness:'TINYINT(1)',serious_illness_details:'VARCHAR(255)',hospitalized:'TINYINT(1)',hospitalization_details:'VARCHAR(255)',
  taking_medication:'TINYINT(1)',medication_details:'VARCHAR(255)',uses_tobacco:'TINYINT(1)',uses_alcohol_drugs:'TINYINT(1)',
  bleeding_time:'VARCHAR(50)',is_pregnant:'TINYINT(1)',is_nursing:'TINYINT(1)',taking_birth_control:'TINYINT(1)',blood_type:'VARCHAR(10)',blood_pressure:'VARCHAR(20)',
}
export const EMERGENCY_COLUMNS = {emergency_contact_name:'VARCHAR(150)',emergency_contact_phone:'VARCHAR(20)',emergency_contact_relationship:'VARCHAR(20)',emergency_contact_relationship_other:'VARCHAR(100)'}
export async function up(connection) {
  const [columns] = await connection.query('SHOW COLUMNS FROM patients')
  const source = new Set(columns.map(c=>c.Field))
  const groups=[['patient_health_records',HEALTH_COLUMNS],['patient_emergency_contacts',EMERGENCY_COLUMNS]]
  for(const [table,fields] of groups) {
    await connection.query(`CREATE TABLE IF NOT EXISTS ${table} (
      patient_id INT UNSIGNED NOT NULL PRIMARY KEY,
      ${Object.entries(fields).map(([name,type])=>`${name} ${type} NULL`).join(',\n')},
      CONSTRAINT fk_${table}_patient FOREIGN KEY(patient_id) REFERENCES patients(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB`)
    const names=Object.keys(fields).filter(name=>source.has(name))
    if(names.length) {
      await connection.query(`INSERT INTO ${table}(patient_id,${names.join(',')})
        SELECT id,${names.join(',')} FROM patients
        ON DUPLICATE KEY UPDATE ${names.map(name=>`${name}=VALUES(${name})`).join(',')}`)
      const [[mismatch]]=await connection.query(`SELECT COUNT(*) AS count FROM patients p
        LEFT JOIN ${table} c ON c.patient_id=p.id
        WHERE c.patient_id IS NULL OR ${names.map(name=>`NOT (BINARY p.${name} <=> BINARY c.${name})`).join(' OR ')}`)
      if(Number(mismatch.count))throw Error(`Patient split stopped: ${table} data verification failed. Original columns were kept.`)
    }
  }
  // Both groups have been copied and verified before any source column is dropped.
  const moved=groups.flatMap(([,fields])=>Object.keys(fields)).filter(name=>source.has(name))
  if(moved.length) await connection.query(`ALTER TABLE patients ${moved.map(name=>`DROP COLUMN ${name}`).join(', ')}`)
}
