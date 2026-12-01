import { useEffect, useRef, useState } from 'react'
import { usePrintState } from '../utils/selectedPatient'
import { getPatient } from '../services/patients'
import { listXrays, fetchXrayObjectUrl } from '../services/xrays'
import { drawShapes } from '../components/xray/drawAnnotations'
import PageLoader from '../components/common/PageLoader'
import PrintHeader from '../components/common/PrintHeader'
import { formatDate, formatDateTime } from '../utils/formatDate'

export default function XrayPrintPage() {
  const printState = usePrintState()
  const patientId = printState?.patientCode
  const xrayId = printState?.xrayId
  const [patient, setPatient] = useState(null)
  const [xray, setXray] = useState(null)
  const [imageUrl, setImageUrl] = useState(null)
  const [error, setError] = useState('')
  const canvasRef = useRef(null)
  const imgRef = useRef(null)

  useEffect(() => {
    if (!patientId || !xrayId) return
    let objectUrl
    Promise.all([getPatient(patientId), listXrays(patientId), fetchXrayObjectUrl(xrayId)])
      .then(([p, xrays, url]) => {
        const match = xrays.find((x) => String(x.id) === String(xrayId))
        if (!match) {
          setError('X-ray not found')
          return
        }
        setPatient(p)
        setXray(match)
        objectUrl = url
        setImageUrl(url)
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load X-ray'))
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [patientId, xrayId])

  function handleImageLoad() {
    const img = imgRef.current
    const canvas = canvasRef.current
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    drawShapes(canvas.getContext('2d'), xray?.annotations || [], canvas.width, canvas.height)
  }

  if (!patientId || !xrayId) return <p className="p-6 text-slate-500">Open this page from the X-ray viewer's Print button.</p>
  if (error) return <p className="p-6 text-red-600">{error}</p>
  if (!patient || !xray || !imageUrl) return <PageLoader fullScreen />

  return (
    <div className="mx-auto max-w-3xl bg-white p-8 text-slate-900">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <span className="text-sm text-slate-500">Print preview</span>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Print
        </button>
      </div>

      <PrintHeader title="X-ray Image" />

      <div className="mb-6 grid grid-cols-2 gap-2 border-b border-slate-200 pb-4 text-sm">
        <div>
          <strong>Name:</strong> {patient.last_name}, {patient.first_name}
        </div>
        <div>
          <strong>Taken:</strong> {formatDate(xray.taken_date || xray.created_at)}
        </div>
        <div>
          <strong>File:</strong> {xray.original_filename}
        </div>
        {xray.notes && (
          <div className="col-span-2">
            <strong>Notes:</strong> {xray.notes}
          </div>
        )}
      </div>

      {xray.annotations_updated_at && <p className="mb-3 text-xs text-slate-600">
        Annotations last saved {formatDateTime(xray.annotations_updated_at)} by {xray.annotations_updated_by_name || 'Recorded user'}
      </p>}

      <div className="relative mx-auto inline-block max-w-full">
        <img
          ref={imgRef}
          src={imageUrl}
          onLoad={handleImageLoad}
          alt={xray.original_filename}
          className="block max-w-full"
        />
        <canvas ref={canvasRef} className="absolute left-0 top-0 h-full w-full" />
      </div>

      <p className="mt-8 text-xs text-slate-400">
        Generated {formatDateTime(new Date())} · DentaVault
      </p>
    </div>
  )
}
