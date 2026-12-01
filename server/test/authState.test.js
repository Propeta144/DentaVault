import test from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'
import pool from '../src/config/db.js'
import { authenticate } from '../src/middleware/auth.js'

async function authorize(t, state, claims, url = '/api/accounts') {
  t.mock.method(pool, 'execute', async () => [[{ isActive: 1, tokenVersion: 3, patientDeleted: 0, mustChangePassword: 0, ...state }]])
  const previous = process.env.JWT_SECRET
  process.env.JWT_SECRET = 'fixture-test-secret-only'
  try {
    let error
    const token = jwt.sign({ userId: 1, tv: 3, ...claims }, process.env.JWT_SECRET)
    await authenticate({ headers: { authorization: `Bearer ${token}` }, originalUrl: url }, {}, (result) => { error = result })
    return error
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previous
  }
}

test('JWT role must still match the current database role', async (t) => {
  assert.equal((await authorize(t, { role: 'dentist' }, { role: 'admin' })).status, 401)
})
test('patient token cannot keep access after its record link changes', async (t) => {
  assert.equal((await authorize(t, { role: 'patient', patientId: 2 }, { role: 'patient', patientId: 1 })).status, 401)
})
test('database password-change requirement applies even without a token flag', async (t) => {
  assert.equal((await authorize(t, { role: 'admin', mustChangePassword: 1 }, { role: 'admin' })).status, 403)
  assert.equal(await authorize(t, { role: 'admin', mustChangePassword: 1 }, { role: 'admin' }, '/api/auth/me'), undefined)
})
