import { useEffect, useState } from 'react'
import { UsersRound, Plus, KeyRound, Power } from 'lucide-react'
import { listAccounts, setAccountStatus } from '../services/accounts'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { formatDateTime } from '../utils/formatDate'
import AccountEditor from '../components/common/AccountEditor'
import Modal from '../components/common/Modal'
import PageLoader from '../components/common/PageLoader'

const field = 'min-h-11 rounded-md border border-slate-300 bg-white px-3'
export default function AccountsPage() {
  const { user } = useAuth()
  const { showToast } = useToast()
  const [search, setSearch] = useState(''), [role, setRole] = useState(''), [status, setStatus] = useState('')
  const [page, setPage] = useState(1), [reload, setReload] = useState(0)
  const [data, setData] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true)
  const [editor, setEditor] = useState(null), [confirm, setConfirm] = useState(null), [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    const timer = setTimeout(() => {
      listAccounts({ search, role, status, page }).then((result) => { if (active) setData(result) })
        .catch((err) => { if (active) { setData(null); setError(err.response?.data?.error || 'Could not load accounts.') } })
        .finally(() => { if (active) setLoading(false) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [search, role, status, page, reload])
  const refresh = () => { setEditor(null); setReload((v) => v + 1) }
  async function changeStatus() {
    if (busy) return
    setBusy(true); setActionError('')
    try { await setAccountStatus(confirm.id, !confirm.is_active); setConfirm(null); setPage(1); setReload((v) => v + 1); showToast('Account status updated.', { type: 'success' }) }
    catch (err) { setActionError(err.response?.data?.error || 'Could not change account status.') }
    finally { setBusy(false) }
  }
  return <div>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h1 className="flex items-center gap-2 text-2xl font-semibold"><UsersRound className="h-6 w-6 text-sky-600" />Accounts</h1><p className="text-slate-600">Manage sign-in access for administrators, dentists, and patients.</p></div>
      <button onClick={() => setEditor({ mode: 'create' })} className="flex min-h-11 items-center gap-2 rounded-md bg-sky-600 px-4 font-semibold text-white"><Plus className="h-4 w-4" />Create account</button></div>
    <div className="mb-4 grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_auto_auto]">
      <input aria-label="Search accounts" type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} className={field} placeholder="Search name or email" />
      <select aria-label="Filter account role" value={role} onChange={(e) => { setRole(e.target.value); setPage(1) }} className={field}><option value="">All roles</option><option value="admin">Administrator</option><option value="dentist">Dentist</option><option value="patient">Patient</option></select>
      <select aria-label="Filter account status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }} className={field}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
    </div>
    {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-red-700">{error} <button className="underline" onClick={() => setReload((v) => v + 1)}>Retry</button></p>}
    {loading ? <PageLoader label="Loading accounts..." /> : data && <>
      <p className="mb-2 text-sm text-slate-600">{data.total} account{data.total === 1 ? '' : 's'}</p>
      <div className="space-y-2">{data.accounts.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-slate-600">No matching accounts.</p> : data.accounts.map((account) => <article key={account.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0"><p className="break-words font-semibold">{account.full_name}{account.id === user.id && <span className="ml-2 text-xs font-normal text-slate-500">You</span>}</p>
          <p className="break-all text-sm text-slate-600">{account.email}</p>
          <p className="text-sm text-slate-600">{account.role === 'admin' ? 'Administrator' : account.role === 'dentist' ? 'Dentist' : 'Patient'} · {account.is_active ? 'Active' : 'Inactive'}{account.must_change_password ? ' · Password change required' : ''}</p>
          {account.contact_number && <p className="text-sm text-slate-600">{account.contact_number}</p>}
          <p className="text-xs text-slate-500">Updated {formatDateTime(account.updated_at)}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2"><button disabled={account.id === user.id || !account.is_active || Boolean(account.patient_deleted_at)} onClick={() => setEditor({ mode: 'reset', target: account })} className="flex min-h-11 items-center gap-1.5 rounded-md border border-slate-300 px-3 text-sm disabled:opacity-40"><KeyRound className="h-4 w-4" />Reset password</button>
          <button disabled={account.id === user.id || Boolean(account.patient_deleted_at)} onClick={() => { setConfirm(account); setActionError('') }} className="flex min-h-11 items-center gap-1.5 rounded-md border border-slate-300 px-3 text-sm disabled:opacity-40"><Power className="h-4 w-4" />{account.is_active ? 'Deactivate' : 'Activate'}</button></div>
      </article>)}</div>
      <div className="mt-4 flex items-center justify-between gap-2"><button className={field} disabled={page <= 1} onClick={() => setPage((v) => v - 1)}>Previous</button><span className="text-sm">Page {page} of {Math.max(1, Math.ceil(data.total / 20))}</span><button className={field} disabled={page * 20 >= data.total} onClick={() => setPage((v) => v + 1)}>Next</button></div>
    </>}
    {editor && <AccountEditor {...editor} onClose={() => setEditor(null)} onSaved={refresh} />}
    {confirm && <Modal title={confirm.is_active ? 'Deactivate account?' : 'Activate account?'} onClose={() => { if (!busy) setConfirm(null) }}>
      <p className="mb-4 text-slate-700">{confirm.is_active ? 'End existing sessions and prevent sign-in for' : 'Allow sign-in again for'} <strong>{confirm.full_name}</strong>? Patient and clinical records will be retained.</p>
      {actionError && <p role="alert" className="mb-3 text-sm text-red-700">{actionError}</p>}
      <div className="flex gap-2"><button disabled={busy} className={field + ' flex-1'} onClick={() => setConfirm(null)}>Cancel</button><button disabled={busy} onClick={changeStatus} className="min-h-11 flex-1 rounded-md bg-sky-600 px-3 font-medium text-white">{busy ? 'Saving...' : 'Confirm'}</button></div>
    </Modal>}
  </div>
}
