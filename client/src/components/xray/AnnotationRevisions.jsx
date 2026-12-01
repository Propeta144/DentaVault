import { useEffect, useRef, useState } from 'react'
import Modal from '../common/Modal'
import { getAnnotationHistory } from '../../services/xrays'
import { drawShapes } from './drawAnnotations'
import { formatDateTime } from '../../utils/formatDate'

export default function AnnotationRevisions({ xrayId, imageUrl, onClose }) {
  const [rows, setRows] = useState(null)
  const [selected, setSelected] = useState(0)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const canvas = useRef(null)
  useEffect(() => {
    let active = true
    setError('')
    getAnnotationHistory(xrayId).then((data) => { if (active) setRows(data) })
      .catch((err) => { if (active) setError(err.response?.data?.error || 'Could not load annotation history.') })
    return () => { active = false }
  }, [xrayId, attempt])
  const revision = rows?.[selected]
  useEffect(() => {
    if (!revision || !canvas.current) return
    const context = canvas.current.getContext('2d')
    context.clearRect(0, 0, 1000, 1000)
    drawShapes(context, revision.annotations, 1000, 1000)
  }, [revision])
  return <Modal title="Annotation history" onClose={onClose}>
    <p className="mb-3 text-sm text-slate-600">Saved revisions, newest first. Viewing a revision does not change your current marks.</p>
    {error ? <div role="alert" className="text-red-700">{error} <button type="button" className="min-h-11 underline" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>
      : rows === null ? <p role="status">Loading history...</p>
        : rows.length === 0 ? <p>No saved revisions yet. History starts with the next annotation save.</p>
          : <>
            <label className="mb-1 block text-sm font-medium" htmlFor="annotation-revision">Saved revision</label>
            <select id="annotation-revision" className="mb-3 min-h-11 w-full rounded-md border border-slate-300 p-2" value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
              {rows.map((row, index) => <option key={row.id} value={index}>
                {row.version === 0 ? 'Previous annotations — date unavailable' : `Revision ${row.version} · ${formatDateTime(row.saved_at)} · ${row.saved_by_name || 'Recorded user'}`}
              </option>)}
            </select>
            <div className="relative overflow-hidden rounded-md bg-black">
              <img src={imageUrl} alt="X-ray with the selected saved annotation revision" className="block w-full" />
              <canvas ref={canvas} width={1000} height={1000} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
            </div>
            <p className="mt-2 text-sm text-slate-600">{revision?.annotations?.length || 0} saved marks</p>
          </>}
  </Modal>
}
