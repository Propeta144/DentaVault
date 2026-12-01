import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { treatmentSelectionProblem, orderVisitTreatments } from '../src/utils/treatmentSelection.js'
import { annotationFingerprint } from '../src/utils/annotationContent.js'
import { clinicalCautions } from '../../client/src/utils/clinicalCautions.js'

const entry = (procedureName, toothNumber = '14', surfaces = []) => ({ procedureName, toothNumber, surfaces, treatmentDate: '2026-12-01' })

test('procedure combinations prevent same-tooth extraction and overlapping restorations', () => {
  assert.match(treatmentSelectionProblem([entry('Tooth Extraction'), entry('Root Canal Treatment')]), /record extraction separately/)
  assert.equal(treatmentSelectionProblem([entry('Tooth Extraction'), entry('Root Canal Treatment', '15')]), null)
  assert.match(treatmentSelectionProblem([entry('Amalgam Filling', '14', ['mesial']), entry('Composite Restoration / Filling', '14', ['mesial'])]), /one restoration per surface/)
  assert.equal(treatmentSelectionProblem([entry('Amalgam Filling', '14', ['mesial']), entry('Composite Restoration / Filling', '14', ['distal'])]), null)
  assert.match(treatmentSelectionProblem([entry('Crown'), entry('Denture')]), /whole-tooth chart marks/)
})

test('compatible procedures stay independent and root canal is recorded before its crown', () => {
  const selected = [entry('Crown'), entry('Root Canal Treatment'), entry('Oral Prophylaxis / Cleaning', 'ALL')]
  assert.equal(treatmentSelectionProblem(selected), null)
  assert.equal(orderVisitTreatments(selected)[0].procedureName, 'Root Canal Treatment')
  assert.equal(orderVisitTreatments(selected).at(-1).procedureName, 'Crown')
  assert.match(treatmentSelectionProblem([entry('Crown'), entry('Crown')]), /Duplicate/)
})

test('annotation content ignores property order and hex case, but preserves drawing changes', () => {
  const a = [{ type: 'line', points: [[0.2, 0.3]], color: '#EF4444' }]
  const b = [{ color: '#ef4444', points: [[0.2, 0.3]], type: 'line' }]
  assert.equal(annotationFingerprint(a), annotationFingerprint(b))
  assert.equal(annotationFingerprint(null), annotationFingerprint([]))
  assert.notEqual(annotationFingerprint(a), annotationFingerprint([{ ...a[0], points: [[0.3, 0.3]] }]))
  assert.notEqual(annotationFingerprint(a), annotationFingerprint([]))
})

test('medical prompts use documented risks without treating findings as contraindications', () => {
  assert.deepEqual(clinicalCautions({ allergies: 'None', medicalHistory: 'None' }, { procedures: ['Crown'] }), [])
  assert.deepEqual(clinicalCautions({ allergies: 'Latex', medicalHistory: 'Diabetes' }, { conditionCode: 'caries' }), [])
  const messages = clinicalCautions({ allergies: 'Penicillin, Latex', medicalHistory: 'Diabetes, Hypertension' }, { procedures: ['Tooth Extraction'] }).join(' ')
  assert.match(messages, /avoid natural rubber latex/)
  assert.match(messages, /current control/)
  assert.match(messages, /current blood pressure/)
  assert.doesNotMatch(messages, /cannot|not allowed|contraindicated/)
  assert.match(clinicalCautions({ allergies: 'Mercury', medicalHistory: 'None' }, { procedures: ['Amalgam Filling'] }).join(), /Amalgam material alert/)
})

test('independently deployed client and server use identical selection and content rules', async () => {
  for (const file of ['treatmentSelection', 'annotationContent']) {
    const server = await readFile(new URL(`../src/utils/${file}.js`, import.meta.url), 'utf8')
    const client = await readFile(new URL(`../../client/src/utils/${file}.js`, import.meta.url), 'utf8')
    assert.equal(client, server)
  }
})
