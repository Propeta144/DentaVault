import { AlertTriangle } from 'lucide-react'
import { clinicalCautions } from '../../utils/clinicalCautions'

export default function ClinicalCautions({ alerts, procedures, conditionCode, performed, requireReview = true, reviewed, onReview }) {
  const messages = clinicalCautions(alerts, { procedures, conditionCode, performed })
  if (!messages.length) return null
  return <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
    <p className="mb-2 flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4 shrink-0" />Review before treatment</p>
    <ul className="list-disc space-y-1 pl-5">{messages.map((message) => <li key={message}>{message}</li>)}</ul>
    <p className="mt-2 text-xs">These are review reminders. Eligibility depends on the dentist's assessment; findings and past treatments must remain accurately recorded.</p>
    {requireReview && <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 font-medium"><input type="checkbox" checked={reviewed} onChange={(e) => onReview(e.target.checked)} className="h-5 w-5 shrink-0 accent-sky-600" />I reviewed these alerts for the treatment being recorded.</label>}
  </div>
}
