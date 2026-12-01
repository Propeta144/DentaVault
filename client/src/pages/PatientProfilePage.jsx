import { useEffect, useRef, useState, useCallback, lazy, Suspense } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import {
  Printer,
  Pencil,
  Trash2,
  ClipboardList,
  ClipboardPlus,
  ScanLine,
  Grid3x3,
  Phone,
  Mail,
  MapPin,
  KeyRound,
  RotateCcw,
  Box,
  LayoutGrid,
  AlertTriangle,
  Contact,
  FileCheck2,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { getPatient, listTreatments, addVisitTreatments, updateTreatment, getPortalAccount } from '../services/patients'
import AddTreatmentForm from '../components/patients/AddTreatmentForm'
import DeleteTreatmentModal from '../components/patients/DeleteTreatmentModal'
import IntraoralExam from '../components/chart/IntraoralExam'
import PatientInfoRecord, { healthAlerts } from '../components/patients/PatientInfoRecord'
import PatientXraysSection from '../components/xray/PatientXraysSection'
import EditPatientModal from '../components/patients/EditPatientModal'
import MissingPatientInfo from '../components/patients/MissingPatientInfo'
import DeletePatientModal from '../components/patients/DeletePatientModal'
import CreatePortalAccountModal from '../components/patients/CreatePortalAccountModal'
import ResetPortalPasswordModal from '../components/patients/ResetPortalPasswordModal'
import Modal from '../components/common/Modal'
import Avatar from '../components/common/Avatar'
import ProfilePhotoButton from '../components/common/ProfilePhotoButton'
import DropdownMenu from '../components/common/DropdownMenu'
import EmptyState from '../components/common/EmptyState'
import StatusBadge from '../components/common/StatusBadge'
import Odontogram2D from '../components/chart/Odontogram2D'
import DentitionSelector from '../components/chart/DentitionSelector'
import Chart3DErrorBoundary from '../components/chart/Chart3DErrorBoundary'
import { ALL_TEETH, isPrimaryTooth, surfaceLetters } from '../constants/dental'
import MedicalAlertBadge, { PatientAlertStrip } from '../components/common/MedicalAlertBadge'
import PageLoader from '../components/common/PageLoader'
import { useSelectedPatientCode, openPrintTab, profileState, PROFILE_PATH } from '../utils/selectedPatient'
import { fullName, sexLabel } from '../utils/patientName'
import { calculateAge, formatDate } from '../utils/formatDate'
import useDiscardGuard from '../hooks/useDiscardGuard'
import { emergencyRelationshipLabel } from '../constants/emergencyRelationship'

const loadOdontogram3D = () => import('../components/chart/Odontogram3D')
const Odontogram3D = lazy(loadOdontogram3D)

// Tahimik na preload ng 3D chart (dentist lang): ~300 KB gzip na JS + teeth.glb
// (kusang dina-download ng useGLTF.preload sa Tooth3D.jsx pagka-load ng module).
// Sinisimulan kapag walang ginagawa ang browser, kaya hindi nito pinababagal ang
// pagbukas ng profile; pagpindot sa "3D", nandiyan na. Hindi ginagawa kapag
// naka-on ang Data Saver. Iisang beses lang ina-import ng browser ang module,
// kaya walang dobleng download kahit ilang profile ang buksan.
function preloadOdontogram3D() {
  if (navigator.connection?.saveData) return () => {}
  const load = () => loadOdontogram3D().catch(() => {})
  if ('requestIdleCallback' in window) {
    const handle = window.requestIdleCallback(load, { timeout: 4000 })
    return () => window.cancelIdleCallback(handle)
  }
  const timer = setTimeout(load, 1500)
  return () => clearTimeout(timer)
}

// Contact at iba pang detalye. Dalawang beses ito nire-render sa page:
// sa loob ng header card sa desktop (lg), at sa ilalim ng tabs sa phone —
// para sa phone, ang tabs agad ang kasunod ng allergies (tignan #12 sa
// CLAUDE.md), hindi mahabang listahan ng contact details.
function PatientDetails({ patient, portalAccount, showPortal }) {
  const items = [
    { icon: Phone, label: 'Contact', value: patient.contact_number },
    { icon: Mail, label: 'Email', value: patient.email, truncate: true },
    { icon: MapPin, label: 'Address', value: patient.address },
    {
      icon: Contact,
      label: 'Emergency contact',
      value: patient.emergency_contact_name
        ? `${patient.emergency_contact_name}${emergencyRelationshipLabel(patient) ? ` (${emergencyRelationshipLabel(patient)})` : ''}${patient.emergency_contact_phone ? ` · ${patient.emergency_contact_phone}` : ''}`
        : null,
    },
  ]
  if (showPortal) {
    items.push({
      icon: KeyRound,
      label: 'Patient portal',
      value: portalAccount === undefined ? '…' : portalAccount ? portalAccount.email : 'No account yet',
      truncate: true,
    })
  }

  // Buong pangalan ng class (hindi `xl:grid-cols-${n}`): binabasa ng
  // Tailwind ang source code, kaya hindi nito makikita ang binuong string.
  const xlCols = items.length === 5 ? 'xl:grid-cols-5' : 'xl:grid-cols-4'

  return (
    <dl className={`grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3 ${xlCols}`}>
      {/* Email: truncate (+ buong value sa tooltip), dahil hinahati ng
          break-words ang email sa gitna ng salita sa makitid na column */}
      {/* Iisang <div> lang ang puwedeng bumalot sa <dt>/<dd> (HTML rule), kaya
          nasa loob ng <dt> ang icon at padding ang nagbibigay ng puwang sa <dd>.
          Dati may <div> sa loob ng <div>, kaya hindi napapares ng screen reader
          ang label at value (audit 2026-10-26). */}
      {items.map(({ icon: Icon, label, value, truncate }) => (
        <div key={label} className="min-w-0">
          {/* Sentence case at mas madilim (dati maliit na uppercase sa
              slate-400, 2.7:1 lang ang contrast) */}
          <dt className="flex items-center gap-2.5 text-sm text-slate-600">
            <Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            {label}
          </dt>
          <dd
            className={`pl-[1.625rem] text-base ${value ? 'text-slate-900' : 'text-slate-500'} ${truncate ? 'truncate' : 'break-words'}`}
            title={truncate && value ? value : undefined}
          >
            {value || 'Not provided'}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export default function PatientProfilePage() {
  // Patient Code galing sa history state, hindi sa URL (tignan utils/selectedPatient.js)
  const id = useSelectedPatientCode()
  const navigate = useNavigate()
  const { user, updatePhotoVersion } = useAuth()
  const isDentist = user.role === 'dentist'
  const [patient, setPatient] = useState(null)
  const [treatments, setTreatments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const location = useLocation()
  // Puwedeng may kasamang tab ang link (hal. X-ray inbox → 'xrays')
  const [tab, setTab] = useState(() =>
    ['history', 'chart', 'xrays'].includes(location.state?.tab) ? location.state.tab : 'history',
  )
  const [chartView, setChartView] = useState('2d')
  // Per-patient choice/default, shared by the toolbar, 2D/3D and print handoff.
  const [chartDentitionSelection, setChartDentitionSelection] = useState(null)
  const chartDentition = chartDentitionSelection?.patientId === id ? chartDentitionSelection.value : null
  const changeChartDentition = useCallback((value) => setChartDentitionSelection({ patientId: id, value }), [id])
  // Selection lang ang shared, hindi ang bukas na editor. Paglipat ng view,
  // naka-highlight pa rin ang ngipin nang walang kusang pagbukas ng modal.
  const [chartToothSelection, setChartToothSelection] = useState(null)
  const selectedTooth = chartToothSelection?.patientId === id
    && (!chartDentition || isPrimaryTooth(chartToothSelection.toothNumber) === (chartDentition === 'primary'))
    ? chartToothSelection.toothNumber : null
  const selectChartTooth = useCallback((toothNumber) => setChartToothSelection({ patientId: id, toothNumber }), [id])
  // Pagkabukas ng profile, ihanda na ang 3D chart (tingnan ang preloadOdontogram3D)
  useEffect(() => (isDentist ? preloadOdontogram3D() : undefined), [isDentist])

  const [has3DPendingDrawing, setHas3DPendingDrawing] = useState(false)
  const [confirmLeave3D, setConfirmLeave3D] = useState(false)
  const [addingTreatment, setAddingTreatment] = useState(false)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [portalAccount, setPortalAccount] = useState(undefined)
  const [creatingAccount, setCreatingAccount] = useState(false)
  const [resettingPassword, setResettingPassword] = useState(false)
  // X / Escape / Cancel sa Add Treatment: magtatanong muna kapag may na-type
  const closeAddTreatment = useCallback(() => setAddingTreatment(false), [])
  const addTreatmentGuard = useDiscardGuard(closeAddTreatment)
  // Edit at Delete ng treatment (Feature #30)
  const [editingTreatment, setEditingTreatment] = useState(null)
  const [deletingTreatment, setDeletingTreatment] = useState(null)
  const closeEditTreatment = useCallback(() => setEditingTreatment(null), [])
  const editTreatmentGuard = useDiscardGuard(closeEditTreatment)

  const load = useCallback(() => {
    if (!id) return
    setLoading(true)
    Promise.all([getPatient(id), listTreatments(id)])
      .then(([p, t]) => {
        setPatient(p)
        setTreatments(t)
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load patient'))
      .finally(() => setLoading(false))
  }, [id])

  // Treatments lang ang nire-reload pagka-add (hindi ang buong page), para
  // hindi bumalik sa loader at hindi mawala ang scroll position.
  const reloadTreatments = useCallback(() => listTreatments(id).then(setTreatments), [id])

  useEffect(() => {
    if (!isDentist || !id) return
    getPortalAccount(id)
      .then(setPortalAccount)
      .catch(() => setPortalAccount(null))
  }, [id, isDentist])

  useEffect(() => {
    load()
  }, [load])

  // Sync (Feature #30): ang treatment na idinagdag mula sa Dental Chart ("Also
  // add to Treatment History") ay lalabas pagbalik sa tab na ito. Ang chart
  // naman ay laging binabasa ulit pagbukas ng Dental Chart tab.
  // (Ang unang pagbukas ay galing na sa load() sa itaas.)
  const previousTab = useRef(tab)
  useEffect(() => {
    const from = previousTab.current
    previousTab.current = tab
    if (tab !== 'history' || from === 'history') return
    reloadTreatments().catch(() => {})
  }, [tab, reloadTreatments])

  async function handleAddTreatment(payload, { keepOpen }) {
    await addVisitTreatments(id, payload.treatments)
    await reloadTreatments()
    setTab('history') // para makita agad ang bagong entry
    if (!keepOpen) setAddingTreatment(false) // "Add another" = manatiling bukas
  }

  // Ang chart ay binabasa ulit pagbukas ng Dental Chart tab, kaya kusang
  // lumalabas doon ang pagbabago (naka-sync, Feature #30)
  async function handleEditTreatment(payload) {
    await updateTreatment(id, editingTreatment.id, payload)
    await reloadTreatments()
    setEditingTreatment(null)
  }

  // Kinopya/tinype lang yung URL, o nag-expire yung history state — walang
  // patient na alam, kaya balik sa listahan.
  if (!id) return <Navigate to="/patients" replace />
  if (loading) return <PageLoader label="Loading patient record..." />
  if (error) return <p className="text-red-600">{error}</p>
  if (!patient) return null

  const age = calculateAge(patient.date_of_birth)

  const tabClass = (name) =>
    `flex min-h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-1 pb-2 text-sm font-medium transition-colors sm:flex-none sm:text-base ${
      tab === name ? 'border-sky-600 text-sky-700' : 'border-transparent text-slate-600 hover:text-slate-900'
    }`

  // Tabs (WAI-ARIA): ←/→ (at Home/End) para lumipat, isang Tab stop lang
  // ang buong tablist (critique 2026-10-25: dati bawat tab ay hiwalay na stop).
  const TAB_ORDER = ['history', 'chart', 'xrays']
  function handleTabKeyDown(e) {
    const i = TAB_ORDER.indexOf(tab)
    let next = null
    if (e.key === 'ArrowRight') next = TAB_ORDER[(i + 1) % TAB_ORDER.length]
    else if (e.key === 'ArrowLeft') next = TAB_ORDER[(i - 1 + TAB_ORDER.length) % TAB_ORDER.length]
    else if (e.key === 'Home') next = TAB_ORDER[0]
    else if (e.key === 'End') next = TAB_ORDER[TAB_ORDER.length - 1]
    if (!next) return
    e.preventDefault()
    setTab(next)
    document.getElementById(`profile-tab-${next}`)?.focus()
  }
  const tabProps = (name) => ({
    id: `profile-tab-${name}`,
    type: 'button',
    role: 'tab',
    'aria-selected': tab === name,
    'aria-controls': 'profile-tabpanel',
    tabIndex: tab === name ? 0 : -1,
    className: tabClass(name),
    onClick: () => setTab(name),
  })
  const alerts = { allergies: patient.allergies, medicalHistory: patient.medical_history }

  const ownsPatientPhoto = user.role === 'patient' && user.patientCode === id
  const photoVersion = ownsPatientPhoto ? user.photoVersion : patient.photo_version
  const photoEndpoint = ownsPatientPhoto ? '/settings/photo' : `/patients/${id}/photo`
  const patientAvatar = (size) => {
    const avatar = <Avatar firstName={patient.first_name} lastName={patient.last_name} size={size} photoUrl={photoEndpoint} photoVersion={photoVersion} />
    return isDentist || ownsPatientPhoto ? (
      <ProfilePhotoButton endpoint={photoEndpoint} version={photoVersion} onSaved={(version) => {
        setPatient(current => ({ ...current, photo_version: version }))
        if (ownsPatientPhoto) updatePhotoVersion(version)
      }}>{avatar}</ProfilePhotoButton>
    ) : avatar
  }

  const moreActions = [
    portalAccount && {
      label: 'Reset portal password',
      icon: RotateCcw,
      onClick: () => setResettingPassword(true),
    },
    { label: 'Delete patient', icon: Trash2, danger: true, onClick: () => setDeleting(true) },
  ].filter(Boolean)

  const addTreatmentButton = (extraClass = '') => (
    <button
      type="button"
      onClick={() => setAddingTreatment(true)}
      className={`flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-sky-600 px-4 text-base font-semibold text-white transition-colors hover:bg-sky-700 ${extraClass}`}
    >
      <ClipboardPlus className="h-4 w-4" />
      Add Treatment
    </button>
  )

  // Parehong portal action sa full at compact header. Phone: sariling row
  // para laging mabasa ang label, habang magkatabi pa rin sa mas maluwag na screen.
  const patientActions = (compact = false) => (
    <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:flex sm:w-auto sm:flex-wrap">
      {addTreatmentButton()}
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label="Edit patient details"
        className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-base font-medium text-slate-700 transition-colors hover:bg-slate-50"
      >
        <Pencil className="h-4 w-4" />
        {!compact && <span className="hidden sm:inline">Edit</span>}
      </button>
      {portalAccount !== undefined && (
        <div className="col-span-3 row-start-2 flex min-h-11 items-center">
          {portalAccount ? (
            <span role="status">
              <StatusBadge variant={portalAccount.isActive === false || portalAccount.isActive === 0 ? 'amber' : 'emerald'} icon={KeyRound}>
                {portalAccount.isActive === false || portalAccount.isActive === 0 ? 'Portal inactive' : 'Portal active'}
              </StatusBadge>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setCreatingAccount(true)}
              className="flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-md border border-slate-300 bg-white px-4 text-base font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:w-auto"
            >
              <KeyRound className="h-4 w-4" />
              Create portal account
            </button>
          )}
        </div>
      )}
      <DropdownMenu label="More patient actions" items={moreActions} />
    </div>
  )

  // Chart at X-rays tab: maikling header (critique 2026-10-25). Dati ~310px
  // ang buong header (allergies + 5 contact) sa bawat tab, kaya nasa ilalim
  // ng fold ang mga ngipin sa 1366×768. Ang contact details ay nasa ibaba.
  const compactHeader = tab !== 'history'
  const healthNotes = healthAlerts(patient)

  return (
    <div className="w-full space-y-6">
      {compactHeader ? (
        // Sticky (tablet pataas): laging kita ang pangalan at allergies habang
        // nag-chart. Tablet: nasa ilalim ng top bar (h-16). Phone: hindi
        // sticky, dahil kakainin nito ang maliit na screen.
        <section
          aria-label="Patient summary"
          className="z-20 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur md:sticky md:top-[4.5rem] lg:top-4"
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="flex min-w-0 items-center gap-3">
              {patientAvatar('sm')}
              <div className="min-w-0">
                <h1 className="truncate text-lg font-semibold text-slate-900">{fullName(patient)}</h1>
                <p className="text-sm text-slate-600">
                  {age !== null && `${age} yrs · `}
                  {sexLabel(patient.sex)}
                </p>
              </div>
            </div>
            <div className="min-w-0 flex-1 basis-60">
              <PatientAlertStrip {...alerts} />
              {healthNotes.length > 0 && (
                <p className="mt-1 text-sm text-amber-900">
                  <span className="font-semibold">Health:</span> {healthNotes.join(' · ')}
                </p>
              )}
            </div>
            {isDentist && patientActions(true)}
          </div>
        </section>
      ) : (
      /* ================= HEADER: buod ng patient + actions =================
          Dati pangalan lang ang header; nasa kaliwang kahon ang edad,
          kasarian, at allergies, at nasa ilalim pa ang mga action. Ngayon
          isang tingin lang: sino, ilang taon, may allergy ba, at ano ang
          puwedeng gawin. (Treatment History tab lang; tingnan compactHeader) */
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            {patientAvatar('lg')}
            <div className="min-w-0">
              {!isDentist && (
                <p className="text-pretty text-sm font-medium text-sky-700">Hi, {patient.first_name}! This is your dental record.</p>
              )}
              <h1 className="break-words text-2xl font-semibold text-slate-900">{fullName(patient)}</h1>
              <p className="mt-0.5 text-base text-slate-500">
                {age !== null && `${age} yrs · `}
                {sexLabel(patient.sex)} · Born {formatDate(patient.date_of_birth)}
              </p>
              {isDentist && !!patient.is_legacy_migrated && (
                <div className="mt-1.5">
                  <StatusBadge variant="slate" icon={FileCheck2}>
                    Imported record
                  </StatusBadge>
                </div>
              )}
            </div>
          </div>

          {isDentist && patientActions()}
        </div>

        {/* Allergies at Medical History: laging kita, bago ang kahit anong
            treatment (pula kapag may laman). */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <MedicalAlertBadge label="Allergies" value={patient.allergies} />
          <MedicalAlertBadge label="Medical history" value={patient.medical_history} tone="caution" />
        </div>
        {/* Mahahalagang sagot sa Health Questions (hal. buntis, umiinom ng
            gamot), para kita bago mag-treatment kahit nakatiklop ang record */}
        {healthNotes.length > 0 && (
          <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <span className="font-semibold">Health questions:</span> {healthNotes.join(' · ')}
            </span>
          </p>
        )}

        <div className="mt-5 hidden border-t border-slate-100 pt-5 lg:block">
          <PatientDetails patient={patient} portalAccount={portalAccount} showPortal={isDentist} />
        </div>
      </section>
      )}

      <MissingPatientInfo patient={patient} forPatient={!isDentist} onEdit={isDentist ? () => setEditing(true) : undefined} />

      {/* ================= TABS: buong lapad =================
          Dati 8/12 lang ng lapad (may Patient Details sa kaliwa), kaya
          maliit ang Dental Chart sa laptop. */}
      <section className="min-h-[420px] rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        {/* Tatlong tab: text-only sa phone, icons sa sm pataas para kasya. */}
        <div
          className="mb-6 flex gap-2 overflow-x-auto border-b border-slate-200 min-[360px]:gap-3 sm:gap-6"
          role="tablist"
          aria-label="Patient record"
          onKeyDown={handleTabKeyDown}
        >
          <button {...tabProps('history')}>
            <ClipboardList className="hidden h-4 w-4 sm:block" aria-hidden="true" />
            {/* Maikling label sa phone para kasya ang lahat ng tab. */}
            <span className="sm:hidden">History</span>
            <span className="hidden sm:inline">Treatment History</span>
          </button>
          <button {...tabProps('chart')}>
            <Grid3x3 className="hidden h-4 w-4 sm:block" aria-hidden="true" />
            <span className="sm:hidden">Chart</span>
            <span className="hidden sm:inline">Dental Chart</span>
          </button>
          <button {...tabProps('xrays')}>
            <ScanLine className="hidden h-4 w-4 sm:block" aria-hidden="true" />
            X-rays
          </button>
        </div>

        <div id="profile-tabpanel" role="tabpanel" aria-labelledby={`profile-tab-${tab}`}>
        {/* Heading ng bawat tab (para sa screen reader; ang tab mismo ang
            nakikitang pamagat). Dati h1 → h3 agad (walang h2). */}
        <h2 className="sr-only">
          {tab === 'history' ? 'Treatment History' : tab === 'chart' ? 'Dental Chart' : 'X-rays'}
        </h2>

        {/* Tab 1: Treatment History */}
        {tab === 'history' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-slate-600">
                {treatments.length} treatment{treatments.length === 1 ? '' : 's'} on record
              </p>
              {treatments.length > 0 && (
                <button
                  type="button"
                  onClick={() => openPrintTab(`${PROFILE_PATH}/summary`, profileState(id))}
                  className="flex min-h-11 items-center gap-1.5 rounded-md px-2 text-base font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-sky-700"
                >
                  <Printer className="h-4 w-4" />
                  Print Summary
                </button>
              )}
            </div>

            {treatments.length === 0 ? (
              <EmptyState
                compact
                icon={ClipboardList}
                title="No treatments recorded yet"
                description={
                  isDentist
                    ? 'Record the first procedure for this patient. It will show up here and on the dashboard.'
                    : 'Treatments done at the clinic will appear here.'
                }
                action={isDentist && addTreatmentButton()}
              />
            ) : (
              // Timeline: petsa sa kaliwa (desktop), pinakabago sa itaas.
              // Guhit sa pagitan, hindi card bawat isa (card-in-card dati).
              <ol className="divide-y divide-slate-100 border-y border-slate-100">
                {treatments.map((t) => (
                  <li key={t.id} className="flex flex-col gap-1 py-4 sm:flex-row sm:gap-5">
                    <time
                      dateTime={t.treatment_date}
                      className="shrink-0 text-sm font-medium tabular-nums text-slate-600 sm:w-28 sm:pt-0.5"
                    >
                      {formatDate(t.treatment_date)}
                    </time>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-slate-900">{t.procedure_name}</span>
                        {t.tooth_number && (
                          <StatusBadge variant="sky">
                            {t.tooth_number === ALL_TEETH ? 'Full mouth' : `Tooth ${t.tooth_number}`}
                            {t.surfaces ? ` · ${surfaceLetters(t.surfaces)}` : ''}
                          </StatusBadge>
                        )}
                        {/* Naka-sync sa 2D/3D chart (Feature #30). Sa patient, buong
                            salita ("On chart" ay jargon para sa kanya, critique 2026-10-25) */}
                        {Number(t.chart_entry_count) > 0 && (
                          <StatusBadge variant="slate" icon={Grid3x3}>
                            {isDentist ? 'On chart' : 'Shown on your dental chart'}
                          </StatusBadge>
                        )}
                      </div>
                      {t.notes && <p className="mt-1 text-base text-slate-700">{t.notes}</p>}
                      {/* Walang "by Dr. ...": iisa lang ang dentist account, kaya
                          paulit-ulit lang ito sa bawat entry (critique 2026-10-25) */}
                    </div>
                    {isDentist && (
                      <div className="-mr-2 -mt-2 self-end sm:self-start">
                        <DropdownMenu
                          label={`Actions for ${t.procedure_name} on ${formatDate(t.treatment_date)}`}
                          items={[
                            { label: 'Edit treatment', icon: Pencil, onClick: () => setEditingTreatment(t) },
                            { label: 'Delete treatment', icon: Trash2, danger: true, onClick: () => setDeletingTreatment(t) },
                          ]}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        {/* Tab 2: Dental Chart */}
        {tab === 'chart' && (
          <div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex gap-1.5 rounded-lg border border-slate-200 bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (chartView === '3d' && has3DPendingDrawing) {
                        setConfirmLeave3D(true)
                        return
                      }
                      setChartView('2d')
                    }}
                    aria-pressed={chartView === '2d'}
                    className={`flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors ${
                      chartView === '2d' ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4" />
                    2D Chart
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartView('3d')}
                    aria-pressed={chartView === '3d'}
                    className={`flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors ${
                      chartView === '3d' ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Box className="h-4 w-4" />
                    3D Chart
                  </button>
                </div>
                <DentitionSelector value={chartDentition} onChange={changeChartDentition} />
                {selectedTooth && <span role="status" className="text-sm font-medium text-sky-700">Selected tooth: {selectedTooth}</span>}
              </div>
              <button
                type="button"
                // Sumusunod sa bukas na view: 2D → 2D print, 3D → 3D print (Feature #22)
                onClick={() =>
                  openPrintTab(`${PROFILE_PATH}/chart/${chartView === '3d' ? 'print-3d' : 'print'}`, { ...profileState(id), dentition: chartDentition })
                }
                className="flex min-h-11 items-center gap-1.5 rounded-md px-2 text-base font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-sky-700"
              >
                <Printer className="h-4 w-4" />
                Print Chart
              </button>
            </div>

            <div className="overflow-x-auto">
              {chartView === '2d' ? (
                <Odontogram2D key={id} patientId={id} canEdit={isDentist} alerts={alerts} dateOfBirth={patient.date_of_birth} dentition={chartDentition} onDentitionChange={changeChartDentition} selectedTooth={selectedTooth} onToothSelect={selectChartTooth} />
              ) : (
                <Chart3DErrorBoundary onSwitchTo2D={() => setChartView('2d')}>
                  <Suspense fallback={<PageLoader label="Loading 3D chart..." />}>
                    <Odontogram3D key={id} patientId={id} canEdit={isDentist} onPendingChange={setHas3DPendingDrawing} alerts={alerts} dateOfBirth={patient.date_of_birth} dentition={chartDentition} onDentitionChange={changeChartDentition} selectedTooth={selectedTooth} onToothSelect={selectChartTooth} />
                  </Suspense>
                </Chart3DErrorBoundary>
              )}
            </div>
            {/* Periodontal, Occlusion, Appliances, TMD (buong bibig; papel ng clinic) */}
            <IntraoralExam patientId={id} canEdit={isDentist} />
          </div>
        )}

        {/* Tab 3: X-rays */}
        {tab === 'xrays' && <PatientXraysSection patientId={id} />}
        </div>
      </section>

      {/* Contact details sa ilalim ng tabs: sa phone/tablet palagi, at sa
          laptop kapag maikli ang header (Chart / X-rays tab) */}
      <section className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${compactHeader ? '' : 'lg:hidden'}`}>
        <h2 className="mb-4 text-base font-semibold text-slate-900">Contact Details</h2>
        <PatientDetails patient={patient} portalAccount={portalAccount} showPortal={isDentist} />
      </section>

      {/* Buong Patient Information Record (papel na form ng clinic): nakatiklop */}
      <PatientInfoRecord patient={patient} forPatient={!isDentist} />

      {/* MODALS */}
      {addingTreatment && (
        // max-w-4xl: 5 column ng procedure buttons (17 procedures), kaya kasya
        // ang buong form (pati Save) sa 768px na taas ng laptop
        // notice: allergies/medical history laging kita habang nagre-record
        // (dati natatakpan ng modal ang header ng profile)
        <Modal
          title={`Add Treatment for ${fullName(patient)}`}
          onClose={addTreatmentGuard.requestClose}
          maxWidth="max-w-4xl"
          notice={<PatientAlertStrip {...alerts} />}
        >
          <AddTreatmentForm alerts={alerts} onSubmit={handleAddTreatment} guard={addTreatmentGuard} />
        </Modal>
      )}

      {editingTreatment && (
        <Modal
          title={`Edit Treatment for ${fullName(patient)}`}
          onClose={editTreatmentGuard.requestClose}
          maxWidth="max-w-4xl"
          notice={<PatientAlertStrip {...alerts} />}
        >
          <AddTreatmentForm alerts={alerts} treatment={editingTreatment} onSubmit={handleEditTreatment} guard={editTreatmentGuard} />
        </Modal>
      )}

      {deletingTreatment && (
        <DeleteTreatmentModal
          patientCode={id}
          treatment={deletingTreatment}
          onClose={() => setDeletingTreatment(null)}
          onDeleted={reloadTreatments}
        />
      )}

      {confirmLeave3D && (
        <Modal title="Discard unsaved 3D mark?" onClose={() => setConfirmLeave3D(false)}>
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <p className="text-base text-amber-800">
                You have an unsaved freehand mark on the 3D chart. Switching to the 2D chart now will discard it.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmLeave3D(false)}
                className="flex-1 rounded-md border border-slate-300 bg-white px-4 py-3 text-base font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                Keep Drawing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmLeave3D(false)
                  setHas3DPendingDrawing(false)
                  setChartView('2d')
                }}
                className="flex-1 rounded-md bg-red-600 px-4 py-3 text-base font-semibold text-white transition-colors hover:bg-red-700"
              >
                Discard & Switch
              </button>
            </div>
          </div>
        </Modal>
      )}

      {editing && (
        <EditPatientModal
          patient={patient}
          portalEmail={portalAccount?.email}
          onClose={() => setEditing(false)}
          onSaved={(updated, account) => {
            setPatient((prev) => ({ ...prev, ...updated }))
            if (account) setPortalAccount(account) // sumusunod ang sign-in email
          }}
        />
      )}

      {deleting && (
        <DeletePatientModal
          patient={patient}
          onClose={() => setDeleting(false)}
          onDeleted={() => navigate('/patients', { replace: true })}
        />
      )}

      {creatingAccount && (
        <CreatePortalAccountModal
          patient={patient}
          onClose={() => setCreatingAccount(false)}
          onCreated={setPortalAccount}
        />
      )}

      {resettingPassword && (
        <ResetPortalPasswordModal
          patient={patient}
          email={portalAccount.email}
          onClose={() => setResettingPassword(false)}
        />
      )}
    </div>
  )
}
