import test from 'node:test'
import assert from 'node:assert/strict'
import pool from '../src/config/db.js'
import { importPatients } from '../src/services/patientImportService.js'

const profile = {
  first_name: 'Sample', last_name: 'Record', sex: 'female', date_of_birth: '1990-01-01',
  contact_number: '09123456789', address: 'Sample address', allergies: 'None',
  emergency_contact_name: 'Sample Guardian', emergency_contact_phone: '09123456780', emergency_contact_relationship: 'Sibling',
}
const first = { ...profile, procedure_name: 'Filling', treatment_date: '2019-01-01', tooth_number: '16', treatment_surfaces: 'M,O' }
const identity = { first_name: profile.first_name, last_name: profile.last_name, date_of_birth: profile.date_of_birth }
const run = (rows) => importPatients(Buffer.from(JSON.stringify(rows)), 'fixture.json', 1, { dryRun: true })
function readsOnly(t, patients = []) {
  t.mock.method(pool, 'execute', async (sql) => {
    assert.match(sql, /^SELECT/, 'validation must not write records')
    return [sql.includes('FROM patients') ? patients : []]
  })
}

test('abbreviated repeated rows reuse only the same identified patient; exact visits are skipped', async (t) => {
  readsOnly(t)
  const result = await run([first, { ...identity, procedure_name: 'Crown', treatment_date: '2020-01-01', tooth_number: '16' }, first])
  assert.equal(result.createdCount, 1)
  assert.equal(result.treatmentsAddedCount, 2)
  assert.equal(result.duplicateCount, 1)
  assert.equal(result.errorCount, 0)
})

test('existing complete profiles supply blank details without inventing a missing relationship', async (t) => {
  const existing = { ...profile, id: 99 }
  readsOnly(t, [existing])
  assert.equal((await run([{ ...identity, procedure_name: 'Cleaning', treatment_date: '2020-01-01' }])).treatmentsAddedCount, 1)
  existing.emergency_contact_relationship = null
  const incomplete = await run([{ ...identity, procedure_name: 'Cleaning', treatment_date: '2020-01-01' }])
  assert.equal(incomplete.errorCount, 1)
  assert.ok(incomplete.errors[0].errors.some((message) => message.includes('relationship')))
})

test('ambiguous name and birth-date matches require manual selection', async (t) => {
  readsOnly(t, [{ ...profile, id: 98 }, { ...profile, id: 99 }])
  const result = await run([first])
  assert.equal(result.errorCount, 1)
  assert.match(result.errors[0].errors[0], /More than one patient/)
})

test('validation catches invalid surfaces and repeated extraction before import', async (t) => {
  readsOnly(t)
  assert.equal((await run([{ ...first, treatment_surfaces: 'M,wrong' }])).errorCount, 1)
  const result = await run([
    { ...profile, procedure_name: 'Tooth Extraction', treatment_date: '2019-01-01', tooth_number: '18' },
    { ...identity, procedure_name: 'Tooth Extraction', treatment_date: '2020-01-01', tooth_number: '18' },
  ])
  assert.equal(result.treatmentsAddedCount, 1)
  assert.equal(result.errorCount, 1)
  assert.match(result.errors[0].errors[0], /already recorded as extracted/)
})
