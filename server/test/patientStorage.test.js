import test from 'node:test'
import assert from 'node:assert/strict'
import { CORE_FIELDS, HEALTH_FIELDS, EMERGENCY_FIELDS, storageValues } from '../src/utils/patientStorage.js'
import { EXTRA_PATIENT_FIELDS } from '../src/utils/patientFields.js'
import { HEALTH_COLUMNS, EMERGENCY_COLUMNS, up } from '../db/migrations/026_split_patient_records.js'

test('patient storage assigns every existing field exactly once and matches migration columns', () => {
  const all = [...CORE_FIELDS, ...HEALTH_FIELDS, ...EMERGENCY_FIELDS]
  assert.equal(new Set(all.map(([key]) => key)).size, all.length)
  for (const field of EXTRA_PATIENT_FIELDS) assert.equal(all.filter(([key]) => key === field.key).length, 1)
  assert.deepEqual(HEALTH_FIELDS.map(([, c]) => c).sort(), Object.keys(HEALTH_COLUMNS).sort())
  assert.deepEqual(EMERGENCY_FIELDS.map(([, c]) => c).sort(), Object.keys(EMERGENCY_COLUMNS).sort())
})

test('partial updates preserve unknown answers and clear only women-only fields for male patients', () => {
  const values = storageValues({ medicalHistory: 'Updated', takingMedication: false }, HEALTH_FIELDS, 'female')
  assert.deepEqual(values.map(v => v.key).sort(), ['medicalHistory', 'takingMedication'])
  assert.equal(values.find(v => v.key === 'takingMedication').value, 0)
  const male = storageValues({}, HEALTH_FIELDS, 'male')
  assert.deepEqual(male.map(v => v.key).sort(), ['isNursing', 'isPregnant', 'takingBirthControl'])
  assert.ok(male.every(v => v.value === null))
  assert.deepEqual(storageValues({}, EMERGENCY_FIELDS, 'male'), [])
})

test('migration refuses to remove source columns when copied data fails verification', async () => {
  const queries = []
  const connection = { async query(sql) {
    queries.push(sql)
    if (sql === 'SHOW COLUMNS FROM patients') return [[{ Field: 'allergies' }, { Field: 'emergency_contact_name' }]]
    if (sql.startsWith('SELECT COUNT')) return [[{ count: 1 }]]
    return [[]]
  } }
  await assert.rejects(up(connection), /data verification failed/)
  assert.ok(!queries.some(sql => sql.includes('DROP COLUMN')))
})

test('migration verifies both child groups before dropping any legacy column', async () => {
  const queries = []
  const connection = { async query(sql) {
    queries.push(sql)
    if (sql === 'SHOW COLUMNS FROM patients') return [[{ Field: 'allergies' }, { Field: 'emergency_contact_name' }]]
    if (sql.startsWith('SELECT COUNT')) return [[{ count: 0 }]]
    return [[]]
  } }
  await up(connection)
  const drop = queries.findIndex(sql => sql.startsWith('ALTER TABLE patients'))
  assert.ok(drop > queries.map((sql, i) => sql.startsWith('SELECT COUNT') ? i : -1).reduce((a,b) => Math.max(a,b)))
  assert.match(queries[drop], /DROP COLUMN allergies/)
  assert.match(queries[drop], /DROP COLUMN emergency_contact_name/)
})
