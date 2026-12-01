import { useEffect, useState } from 'react'
import { usePrintState } from '../utils/selectedPatient'
import { getPatient } from '../services/patients'
import { getCurrentChart, getChartHistory, getIntraoralExam } from '../services/chart'
import Odontogram2D from '../components/chart/Odontogram2D'
import ChartFindings from '../components/chart/ChartFindings'
import IntraoralExam from '../components/chart/IntraoralExam'
import PageLoader from '../components/common/PageLoader'
import PrintHeader from '../components/common/PrintHeader'
import { formatDate, formatDateTime } from '../utils/formatDate'
import { defaultDentition, dentitionEntries, isDentition } from '../utils/dentition'

export default function ChartPrintPage() {
  const printState = usePrintState()
  const id = printState?.patientCode
  const [patient, setPatient] = useState(null)
  // Current geometry and complete historical findings are fetched separately.
  const [entries, setEntries] = useState(null)
  const [exam, setExam] = useState(undefined)
  const [history, setHistory] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!id) return
    Promise.all([getPatient(id), getCurrentChart(id), getChartHistory(id), getIntraoralExam(id)])
      .then(([p, e, h, intraoral]) => {
        setPatient(p)
        setEntries(e)
        setHistory(h)
        setExam(intraoral)
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load patient'))
  }, [id])

  if (!id) return <p className="p-6 text-slate-500">Open this page from the patient profile's Print button.</p>
  if (error) return <p className="p-6 text-red-600">{error}</p>
  if (!patient || !entries || !history || exam === undefined) return <PageLoader fullScreen />
  const dentition = isDentition(printState?.dentition) ? printState.dentition : defaultDentition(patient.date_of_birth, entries)

  return (
    <div className="mx-auto max-w-3xl bg-white p-8 text-slate-900 print:p-0">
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

      <PrintHeader title="Dental Chart" />

      <div className="mb-6 grid grid-cols-2 gap-2 border-b border-slate-200 pb-4 text-sm">
        <div>
          <strong>Name:</strong> {patient.last_name}, {patient.first_name}
        </div>
        <div>
          <strong>Sex:</strong> <span className="capitalize">{patient.sex}</span>
        </div>
        <div>
          <strong>Date of Birth:</strong> {formatDate(patient.date_of_birth)}
        </div>
      </div>

      <Odontogram2D patientId={id} canEdit={false} printMode printEntries={entries} dateOfBirth={patient.date_of_birth} dentition={dentition} />

      <IntraoralExam patientId={id} printMode printExam={exam} />

      <ChartFindings entries={dentitionEntries(history, dentition)} />

      <p className="mt-8 text-xs text-slate-400 print:mt-4">
        Generated {formatDateTime(new Date())} · DentaVault
      </p>
    </div>
  )
}
