import test from 'node:test'
import assert from 'node:assert/strict'
import pool from '../src/config/db.js'
import { updateAnnotations } from '../src/models/xrayModel.js'

function database(annotations, version) {
  const db = { row: { id: 1, annotations, annotation_version: version, annotations_updated_at: '2026-12-01 10:00:00' }, writes: [], commits: 0, rollbacks: 0 }
  db.conn = {
    async beginTransaction() {},
    async commit() { db.commits++ },
    async rollback() { db.rollbacks++ },
    release() {},
    async execute(sql, values) {
      if (sql.startsWith('SELECT')) return [[structuredClone(db.row)]]
      db.writes.push({ sql, values })
      if (sql.startsWith('UPDATE xray_images')) Object.assign(db.row, { annotations: values.annotations, annotation_version: values.version })
      return [{ insertId: db.writes.length }]
    },
  }
  return db
}
async function using(db, action) {
  const original = pool.getConnection
  pool.getConnection = async () => db.conn
  try { return await action() } finally { pool.getConnection = original }
}

test('unchanged annotations do not insert revisions or update save metadata', async () => {
  const db = database(JSON.stringify([{ type: 'text', text: 'Note', x: .2, y: .3, color: '#EF4444' }]), 4)
  await using(db, async () => {
    const result = await updateAnnotations(1, [{ y: .3, x: .2, color: '#ef4444', text: 'Note', type: 'text' }], 9, 4)
    assert.equal(result.annotations_unchanged, true)
    assert.equal(result.annotation_version, 4)
    assert.equal(result.annotations_updated_at, '2026-12-01 10:00:00')
    assert.equal(db.writes.length, 0)
    assert.equal(db.commits, 1)
  })
})

test('unchanged empty and legacy drawings do not create baseline revisions', async () => {
  for (const annotations of [null, '[]', JSON.stringify([{ type: 'line', points: [[.2, .3]], color: '#ff0000' }])]) {
    const db = database(annotations, 0)
    await using(db, async () => {
      await updateAnnotations(1, annotations ? JSON.parse(annotations) : [], 9, 0)
      assert.equal(db.writes.length, 0)
    })
  }
})

test('clearing marks remains a change and a stale no-op cannot bypass version protection', async () => {
  const marks = [{ type: 'line', points: [[.2, .3]], color: '#ff0000' }]
  const db = database(JSON.stringify(marks), 2)
  await using(db, async () => {
    await assert.rejects(updateAnnotations(1, marks, 9, 1), (error) => error.status === 409)
    assert.equal(db.writes.length, 0)
    assert.equal(db.rollbacks, 1)
    const saved = await updateAnnotations(1, [], 9, 2)
    assert.equal(saved.annotation_version, 3)
    assert.equal(db.writes.filter((write) => write.sql.startsWith('INSERT INTO xray_annotation_revisions')).length, 1)
  })
})
