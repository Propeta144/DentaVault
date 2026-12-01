import { useState } from 'react'
import { Phone } from 'lucide-react'
import { updateContact } from '../../services/settings'
import { sanitizePhoneInput } from '../../utils/phone'

export default function AccountContactForm({ account, onSaved }) {
  const [phone, setPhone] = useState(account.contactNumber || '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  async function save(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setMessage('')
    try { await updateContact(phone); onSaved(phone); setMessage('Contact information saved.') }
    catch (err) { setError(err.response?.data?.error || 'Could not save contact information.') }
    finally { setBusy(false) }
  }
  return <form onSubmit={save} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
    <h2 className="mb-3 flex items-center gap-2 text-base font-semibold"><Phone className="h-5 w-5 text-sky-600" />My contact information</h2>
    <p className="mb-3 text-sm text-slate-600">{account.email}{account.role === 'patient' ? ' · Your mobile number is shared with your patient record.' : ''}</p>
    <label htmlFor="own-contact" className="mb-1 block text-sm font-medium">Mobile number</label>
    <div className="flex flex-col gap-2 sm:flex-row">
      <input id="own-contact" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
        required={account.role === 'patient'} placeholder="09XXXXXXXXX" maxLength={13} disabled={busy}
        className="min-h-11 flex-1 rounded-md border border-slate-300 px-3" />
      <button disabled={busy || phone === (account.contactNumber || '')} className="min-h-11 rounded-md bg-sky-600 px-4 font-medium text-white disabled:opacity-50">{busy ? 'Saving...' : 'Save contact'}</button>
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="mt-2 text-sm text-emerald-700">{message}</p>}
  </form>
}
