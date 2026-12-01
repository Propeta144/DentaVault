import test from 'node:test'
import assert from 'node:assert/strict'
import { requireRole, canAccessPatientRecord } from '../src/middleware/rbac.js'
import auditRoutes from '../src/routes/auditLog.routes.js'

test('account administration is separate from clinical record permissions', () => {
  for (const role of ['patient', 'dentist', 'unknown']) {
    let error
    requireRole('admin')({ user: { role } }, {}, (e) => { error = e })
    assert.equal(error.status, 403)
  }
  let called = false
  requireRole('admin')({ user: { role: 'admin' } }, {}, (e) => { assert.equal(e, undefined); called = true })
  assert.ok(called)
  assert.equal(canAccessPatientRecord({ role: 'admin', patientId: 1 }, 1), false)
  assert.equal(canAccessPatientRecord({ role: 'dentist' }, 1), true)
  assert.equal(canAccessPatientRecord({ role: 'patient', patientId: 2 }, 1), false)
})

test('administrator and dentist can read audit routes; patient cannot', () => {
  for (const layer of auditRoutes.stack.filter((entry) => entry.route)) {
    const authorize = layer.route.stack[0].handle
    for (const role of ['admin', 'dentist']) {
      let error
      authorize({ user: { role } }, {}, (e) => { error = e })
      assert.equal(error, undefined)
    }
    let error
    authorize({ user: { role: 'patient' } }, {}, (e) => { error = e })
    assert.equal(error.status, 403)
  }
})
