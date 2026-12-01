import { useEffect, useState } from 'react'
import { Copy, RefreshCw } from 'lucide-react'
import Modal from './Modal'
import PasswordChecklist from './PasswordChecklist'
import { createAccount, patientAccountOptions, resetAccountPassword } from '../../services/accounts'
import { generatePassword } from '../../utils/generatePassword'
import { passwordProblems } from '../../utils/passwordPolicy'
import { formatDate } from '../../utils/formatDate'

const input = 'min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 py-2'

export default function AccountEditor({ mode = 'create', target, onClose, onSaved }) {
  const [role, setRole] = useState(mode === 'bootstrap' ? 'admin' : 'dentist')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState(target?.email || '')
  const [contactNumber, setContactNumber] = useState('')
  const [password, setPassword] = useState(() => generatePassword())
  const [showPassword, setShowPassword] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [search, setSearch] = useState('')
  const [patients, setPatients] = useState([])
  const [selected, setSelected] = useState(null)
  const [loadingPatients, setLoadingPatients] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (role !== 'patient' || mode === 'reset') return
    let active = true
    setLoadingPatients(true); setPatients([])
    const timer = setTimeout(() => {
      patientAccountOptions(search).then((rows) => { if (active) setPatients(rows) })
        .catch((err) => { if (active) setError(err.response?.data?.error || 'Could not find patients.') })
        .finally(() => { if (active) setLoadingPatients(false) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [search, role, mode])
  const name = target?.full_name || (role === 'patient' && selected ? `${selected.first_name} ${selected.last_name}` : fullName)
  async function save(e) {
    e.preventDefault()
    if (busy) return
    const problems = passwordProblems(password, { email, fullName: name })
    if (problems.length) { setError(problems[0]); return }
    if (role === 'patient' && !selected && mode !== 'reset') { setError('Choose a patient without a portal account.'); return }
    setBusy(true); setError('')
    try {
      if (mode === 'reset') await resetAccountPassword(target.id, password)
      else await createAccount({ role, fullName, email, password, contactNumber, currentPassword,
        ...(selected ? { patientCode: selected.patient_code } : {}) }, mode === 'bootstrap')
      setDone(true)
    } catch (err) { setError(err.response?.data?.error || 'Could not save the account.') }
    finally { setBusy(false) }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(`Email: ${email}\nTemporary password: ${password}`); setCopied(true) }
    catch { setError('Copy is unavailable. Select and copy the credentials manually.') }
  }
  const close = () => { if (!busy) { if (done) onSaved(); else onClose() } }
  return <Modal title={mode === 'reset' ? 'Reset account password' : mode === 'bootstrap' ? 'Set up administrator' : 'Create account'} onClose={close}>
    {done ? <div className="space-y-4">
      <p className="text-sm text-emerald-800">{mode === 'reset' ? 'Password reset.' : 'Account created.'} Give these credentials privately to {name}. The user must change the temporary password at sign-in.</p>
      <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
        <p className="break-all text-sm">Email: <strong>{email}</strong></p>
        <p className="text-sm">Temporary password</p><input aria-label="Created temporary password" readOnly value={password} className={input} />
      </div>
      {mode === 'bootstrap' && <p className="text-sm text-slate-600">Sign out, then sign in using this administrator account to manage accounts and audit logs.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2"><button type="button" onClick={copy} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-slate-300"><Copy className="h-4 w-4" />{copied ? 'Copied' : 'Copy credentials'}</button>
        <button type="button" onClick={close} className="min-h-11 flex-1 rounded-md bg-sky-600 text-white">Done</button></div>
    </div> : <form onSubmit={save} className="space-y-4">
      <p className="text-sm text-slate-600">{mode === 'reset' ? `Reset access for ${target.full_name}. Existing sessions will end.` : 'Admins manage accounts and audit logs. Dentists manage clinical records. Patients access their own record.'}</p>
      {mode === 'create' && <label className="block text-sm font-medium">Account role<select value={role} onChange={(e) => { setRole(e.target.value); setSelected(null); setFullName(''); setEmail(''); setError('') }} className={input} disabled={busy}>
        <option value="dentist">Dentist</option><option value="patient">Patient</option><option value="admin">Administrator</option>
      </select></label>}
      {mode !== 'reset' && role === 'patient' ? <div className="space-y-2">
        <label className="block text-sm font-medium">Find existing patient<input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setSelected(null); setEmail('') }} className={input} placeholder="Patient name" disabled={busy} /></label>
        {loadingPatients ? <p role="status" className="text-sm text-slate-600">Searching patients...</p> : <label className="block text-sm font-medium">Patient without a portal account<select value={selected?.patient_code || ''} disabled={busy} className={input} onChange={(e) => {
          const p = patients.find((row) => row.patient_code === e.target.value); setSelected(p || null); setEmail(p?.email || '')
        }} required><option value="">Choose patient...</option>{patients.map((p) => <option key={p.patient_code} value={p.patient_code}>{p.last_name}, {p.first_name} · {formatDate(p.date_of_birth)}</option>)}</select></label>}
        {selected && <p className="text-sm text-sky-700">Selected: {selected.last_name}, {selected.first_name} · {formatDate(selected.date_of_birth)}</p>}
      </div> : mode !== 'reset' && <label className="block text-sm font-medium">Full name<input required maxLength={150} value={fullName} onChange={(e) => setFullName(e.target.value)} className={input} disabled={busy} /></label>}
      <label className="block text-sm font-medium">Account email<input type="email" required maxLength={255} value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy || mode === 'reset'} className={input} /></label>
      {mode !== 'reset' && role !== 'patient' && <label className="block text-sm font-medium">Mobile number (optional)<input type="tel" value={contactNumber} maxLength={13} onChange={(e) => setContactNumber(e.target.value)} placeholder="09XXXXXXXXX" className={input} disabled={busy} /></label>}
      <div className="space-y-2">
        <label className="block text-sm font-medium" htmlFor="account-temp-password">Temporary password</label>
        <div className="flex gap-2"><input id="account-temp-password" type={showPassword ? 'text' : 'password'} required minLength={12} maxLength={72} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={input} disabled={busy} />
          <button type="button" disabled={busy} aria-label="Generate temporary password" onClick={() => setPassword(generatePassword())} className="min-h-11 rounded-md border border-slate-300 px-3"><RefreshCw className="h-4 w-4" /></button></div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />Show temporary password</label>
        <PasswordChecklist password={password} context={{ email, fullName: name }} />
      </div>
      {mode === 'bootstrap' && <label className="block text-sm font-medium">Confirm your current dentist password<input required type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={input} disabled={busy} /></label>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2"><button type="button" disabled={busy} onClick={onClose} className="min-h-11 flex-1 rounded-md border border-slate-300">Cancel</button>
        <button disabled={busy} className="min-h-11 flex-1 rounded-md bg-sky-600 px-3 font-medium text-white disabled:opacity-50">{busy ? 'Saving...' : mode === 'reset' ? 'Reset password' : 'Create account'}</button></div>
    </form>}
  </Modal>
}
