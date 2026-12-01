import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ClipboardPlus, Save, X } from 'lucide-react'
import { PROCEDURES, PROCEDURE_CATEGORIES, ALL_TEETH, TOOTH_SELECT_GROUPS, SURFACES, PROCEDURE_CHART, isWholeMouthProcedure, conditionLabel } from '../../constants/dental'
import { useToast } from '../../context/ToastContext'
import DiscardChangesBar from '../common/DiscardChangesBar'
import CategoryPicker from '../common/CategoryPicker'
import ClinicalCautions from '../common/ClinicalCautions'
import { clinicalCautions } from '../../utils/clinicalCautions'
import { treatmentSelectionProblem } from '../../utils/treatmentSelection'
import { FIELD_LIMITS } from '../../constants/fieldLimits'
import { todayISO } from '../../utils/formatDate'

const choices = PROCEDURES.map((p) => ({ value: p.value, label: p.short || p.value, group: p.category }))
const inputClass = 'min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-200 disabled:bg-slate-100'
const blankRow = (name) => ({ procedureName: name, toothNumber: isWholeMouthProcedure(name) ? ALL_TEETH : '', surfaces: [], chartCondition: '' })

export default function AddTreatmentForm({ onSubmit, guard, treatment, alerts }) {
  const { showToast } = useToast()
  const formId = useId()
  const isEdit = Boolean(treatment)
  const [initial] = useState(() => ({
    entries: treatment ? [{ procedureName: treatment.procedure_name, toothNumber: treatment.tooth_number || '', surfaces: treatment.surfaces?.split(',') || [], chartCondition: treatment.chart_condition || '' }] : [],
    notes: treatment?.notes || '', date: treatment?.treatment_date || todayISO(),
  }))
  const [entries, setEntries] = useState(initial.entries)
  const [notes, setNotes] = useState(initial.notes)
  const [date, setDate] = useState(initial.date)
  const [addAnother, setAddAnother] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [reviewedKey, setReviewedKey] = useState('')
  const errorRef = useRef(null)
  const dirty = JSON.stringify(entries) !== JSON.stringify(initial.entries) || notes !== initial.notes || date !== initial.date
  const setDirty = guard?.setDirty
  useLayoutEffect(() => { setDirty?.(dirty) }, [dirty, setDirty])
  const procedures = entries.map((entry) => entry.procedureName)
  const reviewKey = JSON.stringify({ entries, date, allergies: alerts?.allergies, medicalHistory: alerts?.medicalHistory })
  const needsReview = clinicalCautions(alerts, { procedures }).length > 0
  const reviewed = reviewedKey === reviewKey

  function reportError(message) {
    setError(message)
    requestAnimationFrame(() => {
      errorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      errorRef.current?.focus({ preventScroll: true })
    })
  }
  function toggleProcedure(name) {
    if (isEdit && entries[0]?.procedureName === name) return
    setError('')
    setEntries((rows) => isEdit ? [blankRow(name)] : rows.some((row) => row.procedureName === name) ? rows.filter((row) => row.procedureName !== name) : [...rows, blankRow(name)])
  }
  function updateRow(index, patch) {
    setError('')
    setEntries((rows) => rows.map((row, i) => i === index ? { ...row, ...patch } : row))
  }
  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return
    if (!entries.length) return reportError('Choose at least one procedure from a category.')
    if (!date || date > todayISO()) return reportError('Enter a valid treatment date that is not in the future.')
    for (const entry of entries) {
      if (!entry.toothNumber && !(isEdit && !initial.entries[0].toothNumber)) return reportError(`${entry.procedureName}: choose a tooth.`)
      if (PROCEDURE_CHART[entry.procedureName]?.scope === 'surface' && entry.toothNumber !== ALL_TEETH && !entry.surfaces.length && !(isEdit && !initial.entries[0].surfaces.length && entry.procedureName === initial.entries[0].procedureName)) return reportError(`${entry.procedureName}: select the treated surfaces.`)
    }
    const payload = entries.map((entry) => ({ ...entry, treatmentDate: date, notes, surfaces: PROCEDURE_CHART[entry.procedureName]?.scope === 'surface' && entry.toothNumber !== ALL_TEETH ? entry.surfaces : null, chartCondition: entry.chartCondition || null }))
    const problem = treatmentSelectionProblem(payload)
    if (problem) return reportError(problem)
    if (needsReview && !reviewed) return reportError('Review the allergy and medical-history cautions, then confirm the review before saving.')
    setError('')
    setSubmitting(true)
    try {
      await onSubmit(isEdit ? payload[0] : { treatments: payload }, { keepOpen: addAnother })
      showToast(isEdit ? 'Treatment updated.' : `${payload.length} treatment${payload.length === 1 ? '' : 's'} saved.`, { type: 'success' })
      if (!isEdit) { setEntries([]); setNotes(''); setReviewedKey('') }
      setDirty?.(false)
    } catch (err) {
      reportError(err.response?.data?.error || 'Failed to save treatments. No entries were saved.')
    } finally { setSubmitting(false) }
  }

  return <form onSubmit={handleSubmit} className="space-y-4" noValidate>
    <fieldset disabled={submitting} className="space-y-4">
      <legend className="mb-2 text-base font-medium text-slate-700">{isEdit ? 'Procedure' : 'Procedures'} <span className="text-red-600">*</span></legend>
      <CategoryPicker groups={PROCEDURE_CATEGORIES} items={choices} selected={procedures} multiple={!isEdit} onToggle={toggleProcedure} label="Procedure categories" />
      {!isEdit && <p className="text-sm text-slate-500">Select procedures from any category. Each selected procedure has its own tooth and surfaces. All entries save together.</p>}
      {entries.map((entry, index) => {
        const map = PROCEDURE_CHART[entry.procedureName]
        const needsSurfaces = map?.scope === 'surface' && entry.toothNumber !== ALL_TEETH
        return <section key={entry.procedureName} className="space-y-3 rounded-lg border border-slate-200 p-3" aria-label={entry.procedureName}>
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">{entry.procedureName}</h3>{!isEdit && <button type="button" onClick={() => toggleProcedure(entry.procedureName)} aria-label={`Remove ${entry.procedureName}`} className="flex h-9 w-9 items-center justify-center rounded text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>}</div>
          <label className="block text-sm font-medium text-slate-700">Tooth <span className="text-red-600">*</span>
            <select className={`${inputClass} mt-1`} value={entry.toothNumber} disabled={isWholeMouthProcedure(entry.procedureName)} onChange={(e) => updateRow(index, { toothNumber: e.target.value })}>
              <option value="">Select tooth...</option>
              {(!map || isWholeMouthProcedure(entry.procedureName)) && <option value={ALL_TEETH}>All Teeth / Full Mouth</option>}
              {TOOTH_SELECT_GROUPS.map((group) => <optgroup key={group.label} label={group.label}>{group.teeth.map((tooth) => <option key={tooth} value={tooth}>Tooth {tooth}</option>)}</optgroup>)}
            </select>
          </label>
          {needsSurfaces && <fieldset><legend className="mb-1 text-sm font-medium text-slate-700">Treated surfaces <span className="text-red-600">*</span></legend><div className="flex flex-wrap gap-2">{SURFACES.filter((s) => s.code !== 'whole').map((s) => <label key={s.code} className="flex min-h-11 cursor-pointer items-center gap-2 rounded border border-slate-200 px-2.5 text-sm text-slate-700"><input type="checkbox" checked={entry.surfaces.includes(s.code)} onChange={(e) => updateRow(index, { surfaces: e.target.checked ? [...entry.surfaces, s.code] : entry.surfaces.filter((v) => v !== s.code) })} className="accent-sky-600" />{s.label}</label>)}</div></fieldset>}
          {map?.conditions.length > 1 && map.scope === 'whole' && <label className="block text-sm font-medium text-slate-700">Reason<select className={`${inputClass} mt-1`} value={entry.chartCondition || map.conditions[0]} onChange={(e) => updateRow(index, { chartCondition: e.target.value })}>{map.conditions.map((code) => <option key={code} value={code}>{conditionLabel(code)}</option>)}</select></label>}
          <p className="text-xs text-slate-500">{map && entry.toothNumber && entry.toothNumber !== ALL_TEETH ? 'Also recorded on the 2D and 3D chart.' : 'Recorded in Treatment History.'}</p>
        </section>
      })}
      <label htmlFor={`${formId}-date`} className="block text-base font-medium text-slate-700">Date <span className="text-red-600">*</span><input id={`${formId}-date`} type="date" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} mt-1`} /></label>
      {entries.length > 0 && <ClinicalCautions alerts={alerts} procedures={procedures} reviewed={reviewed} onReview={(checked) => setReviewedKey(checked ? reviewKey : '')} />}
      <label htmlFor={`${formId}-notes`} className="block text-base font-medium text-slate-700">Notes <span className="font-normal text-slate-500">(optional{entries.length > 1 ? ', applies to all selected procedures' : ''})</span><textarea id={`${formId}-notes`} rows={2} maxLength={FIELD_LIMITS.notes} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${inputClass} mt-1`} /></label>
      {!isEdit && <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base text-slate-700"><input type="checkbox" checked={addAnother} onChange={(e) => setAddAnother(e.target.checked)} className="h-5 w-5 accent-sky-600" />Add another treatment after saving</label>}
    </fieldset>
    {error && <div ref={errorRef} tabIndex={-1} role="alert" className="scroll-m-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-base text-red-700 outline-none">{error}</div>}
    <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 border-t border-slate-200 bg-white px-4 py-3 sm:-bottom-5 sm:-mx-6 sm:-mb-5 sm:px-6">
      {guard?.confirming ? <DiscardChangesBar guard={guard} /> : <div className="flex gap-2">
        <button type="button" disabled={submitting} onClick={guard?.requestClose} className="min-h-11 flex-1 rounded-md border border-slate-300 px-4 py-3 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
        <button type="submit" disabled={submitting || (isEdit && !dirty)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-sky-600 px-4 py-3 font-semibold text-white hover:bg-sky-700 disabled:opacity-50">{isEdit ? <Save className="h-4 w-4" /> : <ClipboardPlus className="h-4 w-4" />}{submitting ? 'Saving...' : isEdit ? 'Save Changes' : entries.length > 1 ? `Save ${entries.length} Treatments` : 'Save Treatment'}</button>
      </div>}
    </div>
  </form>
}
