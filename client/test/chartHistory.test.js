import test from 'node:test'
import assert from 'node:assert/strict'
import { chartHistoryFindings } from '../src/utils/chartHistory.js'
import { chartInputProblem as clientRule } from '../src/utils/chartInput.js'
import { chartInputProblem as serverRule } from '../../server/src/utils/chartInput.js'

test('print history retains old findings, later changes and removals in ascending date order', () => {
  const data = [
    { id: 9, tooth_number: '11', surface: 'facial', condition_code: 'filling', recorded_at: '2026-03-02', is_cleared: 1 },
    { id: 1, tooth_number: '11', surface: 'facial', condition_code: 'caries', recorded_at: '2026-01-01' },
    { id: 5, tooth_number: '11', surface: 'facial', condition_code: 'filling', recorded_at: '2026-03-01' },
  ]
  assert.deepEqual(chartHistoryFindings(data).map((row) => row.id), [1, 5, 9])
  assert.equal(data[0].id, 9)
})

test('only exact whole-tooth copies collapse, including independent corrected versions', () => {
  const whole = { id: 10, tooth_number: '26', surface: 'whole', condition_code: 'crown', notes: 'Original', recorded_at: '2026-01-01', recorded_by: 1 }
  const copy = { ...whole, id: 11, surface: 'facial' }
  const corrected = { ...copy, revision_id: 2, history_action: 'corrected', changed_at: '2026-02-01' }
  const wholeCorrection = { ...whole, revision_id: 1, history_action: 'corrected', changed_at: '2026-02-01' }
  const distinct = { ...copy, id: 12, notes: 'Different note' }
  assert.deepEqual(chartHistoryFindings([copy, whole, corrected, wholeCorrection, distinct]).map((r) => [r.id, r.revision_id]), [[10, undefined], [10, 1], [12, undefined]])
})

test('client and server agree on absent-tooth and whole/surface rules without age-based prohibition', () => {
  for (const absent of ['extracted', 'extraction_other', 'missing_caries', 'missing_other', 'congenitally_missing']) {
    const rows = [{ surface: 'whole', condition_code: absent }]
    for (const conditionCode of ['extracted', 'extraction_other', 'caries', 'filling', 'healthy', 'crown', 'root_canal']) {
      const input = { conditionCode, surfaces: ['facial'] }
      assert.ok(serverRule(rows, input))
      assert.equal(clientRule(rows, input), serverRule(rows, input))
    }
    assert.equal(serverRule(rows, { conditionCode: 'pontic', surfaces: ['whole'] }), null)
    assert.equal(serverRule([{ ...rows[0], is_cleared: 1 }], { conditionCode: 'extracted', surfaces: ['whole'] }), null)
  }
  assert.ok(serverRule([], { conditionCode: 'caries', surfaces: ['whole'] }))
  assert.equal(serverRule([], { conditionCode: 'caries', surfaces: ['facial'] }), null)
})

test('corrections sharing a finding date retain their encoding order', () => {
  const base = { id: 10, tooth_number: '14', surface: 'facial', condition_code: 'filling', recorded_at: '2019-01-01' }
  const current = { ...base, entered_at: '2026-12-01T10:00:00Z', notes: 'Corrected' }
  const original = { ...base, revision_id: 7, entered_at: '2026-12-01T09:00:00Z', notes: 'Original' }
  assert.deepEqual(chartHistoryFindings([current, original]).map((row) => row.notes), ['Original', 'Corrected'])
})
