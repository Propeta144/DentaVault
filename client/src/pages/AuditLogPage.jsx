import { useEffect, useId, useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ScrollText, Search, X, Layers, SlidersHorizontal } from 'lucide-react'
import { listAuditLogs, listAuditLogActions } from '../services/auditLogs'
import StatusBadge from '../components/common/StatusBadge'
import EmptyState from '../components/common/EmptyState'
import { SkeletonRows } from '../components/common/Skeleton'
import AuditEntityFilter from '../components/audit/AuditEntityFilter'
import AuditEventDetails, { AuditDetailBody } from '../components/audit/AuditEventDetails'
import {
  actionVariant,
  actionLabel,
  auditPatientName,
  formatAuditDetails,
  groupAuditLogs,
} from '../utils/auditAction'
import { format, isToday, isYesterday } from 'date-fns'
import { formatDate, formatDateTime } from '../utils/formatDate'

// 365 → "1 year", 1825 → "5 years", 90 → "90 days" — mas madaling basahin.
function formatDays(days) {
  if (days % 365 === 0) {
    const years = days / 365
    return `${years} year${years === 1 ? '' : 's'}`
  }
  return `${days} days`
}

// Readable na label sa badge; nasa tooltip pa rin ang eksaktong action
// code (hal. VIEW_XRAY) para sa nag-a-audit na kailangan ang eksaktong tala.
function ActionBadge({ group }) {
  return (
    <span title={group.count > 1 ? `${group.action} ×${group.count}` : group.action}>
      <StatusBadge variant={actionVariant(group.action)} icon={group.count > 1 ? Layers : undefined}>
        {actionLabel(group.action, group.count)}
      </StatusBadge>
    </span>
  )
}

// Oras lang (nasa heading ng araw ang petsa). Pinagsamang grupo (hal. 6 na
// VIEW_XRAY): buong saklaw ng oras sa tooltip.
function GroupTime({ group }) {
  const oldest = group.logs[group.logs.length - 1]
  return (
    <span
      title={
        group.count > 1
          ? `${formatDateTime(oldest.created_at)} to ${formatDateTime(group.created_at)}`
          : formatDateTime(group.created_at)
      }
    >
      {format(new Date(group.created_at), 'h:mm a')}
    </span>
  )
}

// "Today, Oct 25, 2026" / "Yesterday, ..." / "Monday, Oct 20, 2026"
function dayLabel(date) {
  if (isToday(date)) return `Today, ${formatDate(date)}`
  if (isYesterday(date)) return `Yesterday, ${formatDate(date)}`
  return `${format(date, 'EEEE')}, ${formatDate(date)}`
}

// Role: "Patient" lang ang ipinapakita (iisa ang dentist account, kaya dati
// "DENTIST" sa bawat row). inline: para sa "By ..." sa cards.
function UserCell({ log, inline = false }) {
  if (!log.user_name) {
    // hal. lumang Mailgun inbound email (bago ang #32), o ang retention job: walang logged-in user
    return <span className="italic text-slate-600">{log.user_id ? 'Former account' : 'System / no account'}</span>
  }
  const role = { patient: 'Patient', admin: 'Administrator', dentist: 'Dentist' }[log.user_role] || null
  if (inline) {
    return (
      <span className="text-slate-700">
        {log.user_name}
        {role && ` (${role})`}
      </span>
    )
  }
  return (
    <>
      <span className="block text-slate-700">{log.user_name}</span>
      {role && <span className="block text-xs text-slate-600">{role}</span>}
    </>
  )
}

function AuditTableRow({ group }) {
  const [expanded, setExpanded] = useState(false)
  const detailId = useId()
  const patientName = auditPatientName(group)
  const summary = formatAuditDetails(group.details)
  return (
    <>
      <tr className="hover:bg-slate-50">
        <td className="whitespace-nowrap px-4 py-3 align-top tabular-nums text-slate-600"><GroupTime group={group} /></td>
        <td className="px-4 py-3 align-top font-semibold text-slate-900">{patientName || <span className="font-normal text-slate-500">—</span>}</td>
        <td className="px-4 py-3 align-top"><ActionBadge group={group} /></td>
        <td className="min-w-48 max-w-sm px-4 py-3 align-top text-slate-600">
          {summary && <p className="line-clamp-2 break-words text-sm">{summary}</p>}
          <button type="button" aria-expanded={expanded} aria-controls={detailId} onClick={() => setExpanded((value) => !value)} className="mt-1 flex min-h-11 items-center gap-1 rounded-md px-1 text-sm font-medium text-sky-700 hover:bg-sky-50">
            <ChevronDown className={`h-4 w-4 shrink-0 ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />{expanded ? 'Hide details' : 'View details'}{group.count > 1 ? ` (${group.count} events)` : ''}
          </button>
        </td>
        <td className="px-4 py-3 align-top"><UserCell log={group} /></td>
        <td className="whitespace-nowrap px-4 py-3 align-top text-slate-600">{group.ip_address || '—'}</td>
      </tr>
      {expanded && <tr><td colSpan={6} className="bg-slate-50 p-4"><div id={detailId} role="region" aria-label={`Details: ${actionLabel(group.action)}`}><AuditDetailBody group={group} /></div></td></tr>}
    </>
  )
}

export default function AuditLogPage() {
  const [data, setData] = useState({ logs: [], page: 1, totalPages: 1, total: 0 })
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [action, setAction] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [availableActions, setAvailableActions] = useState([])
  const [selectedUser, setSelectedUser] = useState(null)
  const [selectedPatient, setSelectedPatient] = useState(null)
  const [attempt, setAttempt] = useState(0)
  // Default: mga ginawa sa records lang (critique 2026-10-25). Ang pagbukas
  // ng page at matagumpay na sign-in/out ay lumalabas kapag naka-check.
  const [showRoutine, setShowRoutine] = useState(false)
  const hasFilters = Boolean(search || action || dateFrom || dateTo || selectedUser || selectedPatient || showRoutine)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const activeFilterCount = [action, dateFrom, dateTo, showRoutine, selectedUser, selectedPatient].filter(Boolean).length
  const dateError = dateFrom && dateTo && dateFrom > dateTo ? 'Start date must be on or before end date.' : ''

  useEffect(() => {
    listAuditLogActions()
      .then(setAvailableActions)
      .catch(() => {}) // non-critical lang naman 'to: babalik lang na walang laman yung dropdown
  }, [])

  useEffect(() => {
    if (dateError) { setLoading(false); return }
    let active = true
    setLoading(true)
    setError('')
    const timeout = setTimeout(() => {
      listAuditLogs({ page, search, action, dateFrom, dateTo, showRoutine, userId: selectedUser?.value, patientCode: selectedPatient?.value })
        .then((result) => { if (active) setData(result) })
        .catch((err) => { if (active) setError(err.response?.data?.error || 'Failed to load audit log') })
        .finally(() => { if (active) setLoading(false) })
    }, 300)
    return () => { active = false; clearTimeout(timeout) }
  }, [page, search, action, dateFrom, dateTo, showRoutine, selectedUser, selectedPatient, dateError, attempt])

  // Display lang ang pagsasama (hal. 6 na VIEW_XRAY → isang row); buo pa
  // rin ang bawat entry sa database at sa bilang na "events total".
  const groups = useMemo(() => groupAuditLogs(data.logs), [data.logs])
  // Mga grupo bawat araw (pinakabago muna, parehong ayos ng server)
  const days = useMemo(() => {
    const out = []
    for (const g of groups) {
      const d = new Date(g.created_at)
      const key = format(d, 'yyyy-MM-dd')
      let day = out[out.length - 1]
      if (!day || day.key !== key) {
        day = { key, label: dayLabel(d), groups: [] }
        out.push(day)
      }
      day.groups.push(g)
    }
    return out
  }, [groups])

  // Naka-sort ayon sa label (hindi sa code) para madaling hanapin sa dropdown
  const actionOptions = useMemo(
    () => [...availableActions].sort((a, b) => actionLabel(a).localeCompare(actionLabel(b))),
    [availableActions],
  )

  // Dapat bumalik sa page 1 tuwing may magbabagong filter — kasi kung
  // naiwan sa page 4 ng unfiltered list habang isang page lang naman yung
  // filtered result set, "no results" ang ipapakita kahit may match naman
  // talaga.
  function updateFilter(setter) {
    return (value) => {
      setter(value)
      setPage(1)
      setLoading(true)
    }
  }
  const onSearchChange = updateFilter(setSearch)
  const onActionChange = updateFilter(setAction)
  const onDateFromChange = updateFilter(setDateFrom)
  const onDateToChange = updateFilter(setDateTo)
  const onShowRoutineChange = updateFilter(setShowRoutine)

  function clearFilters() {
    setSearch('')
    setAction('')
    setDateFrom('')
    setDateTo('')
    setSelectedUser(null)
    setSelectedPatient(null)
    setShowRoutine(false)
    setPage(1)
    setLoading(true)
  }

  const inputClass =
    'min-h-11 rounded-md border border-slate-300 bg-white px-3 text-base text-slate-700 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100'

  return (
    <div>
      <div className="mb-6">
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900">
          <ScrollText className="h-6 w-6 text-sky-600" />
          Audit Log
        </h1>
        <p className="text-base text-slate-500">
          Who did what, on which patient's record, and when, as required under the Data Privacy Act (RA 10173).
        </p>
        {data.retention?.enabled && (
          <p className="mt-1 text-sm text-slate-500">
            Views are kept here for {formatDays(data.retention.viewDays)}; changes, exports, and logins for{' '}
            {formatDays(data.retention.changeDays)}. Older entries are moved to a secure archive on the server, not
            lost.
          </p>
        )}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
        <div className="relative sm:col-span-2 lg:basis-full">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            placeholder="Search by user, patient, or action..."
            aria-label="Search audit log"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className={`${inputClass} w-full pl-9`}
          />
        </div>

        {/* Phone: nakatiklop ang ibang filter (dati sinasakop ang buong unang
            screen); sm pataas laging kita (display: contents) */}
        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
          className="flex min-h-11 items-center justify-between rounded-md border border-slate-300 px-3 text-base font-medium text-slate-700 sm:hidden"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            Filters
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-sky-100 px-2 text-sm text-sky-800">{activeFilterCount} on</span>
            )}
          </span>
          <ChevronDown className={`h-4 w-4 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>

        <div className={`${filtersOpen ? 'grid' : 'hidden'} grid-cols-1 gap-3 sm:contents`}>
        <AuditEntityFilter kind="users" selection={selectedUser} onChange={updateFilter(setSelectedUser)} />
        <AuditEntityFilter kind="patients" selection={selectedPatient} onChange={updateFilter(setSelectedPatient)} />
        <select
          value={action}
          aria-label="Filter by action"
          onChange={(e) => onActionChange(e.target.value)}
          className={`${inputClass} pr-8 sm:col-span-2 lg:w-56`}
        >
          <option value="">All actions</option>
          {actionOptions.map((a) => (
            <option key={a} value={a}>
              {actionLabel(a)}
            </option>
          ))}
        </select>

        <div className="grid min-w-0 grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2 lg:flex">
        <div className="flex min-w-0 items-center gap-2">
          <label className="w-10 text-sm text-slate-500 lg:w-auto" htmlFor="audit-date-from">
            From
          </label>
          <input
            id="audit-date-from"
            type="date"
            value={dateFrom}
            onChange={(e) => onDateFromChange(e.target.value)}
            className={`${inputClass} min-w-0 flex-1`}
            aria-invalid={Boolean(dateError)}
            aria-describedby={dateError ? 'audit-date-error' : undefined}
          />
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <label className="w-10 text-sm text-slate-500 lg:w-auto" htmlFor="audit-date-to">
            To
          </label>
          <input
            id="audit-date-to"
            type="date"
            value={dateTo}
            onChange={(e) => onDateToChange(e.target.value)}
            className={`${inputClass} min-w-0 flex-1`}
            aria-invalid={Boolean(dateError)}
            aria-describedby={dateError ? 'audit-date-error' : undefined}
          />
        </div>

        </div>

        {/* Hindi applicable kapag may napiling Action (ipinapakita na iyon mismo) */}
        <label
          className={`flex min-h-11 cursor-pointer items-start gap-2.5 py-1 text-base text-slate-700 sm:col-span-2 lg:col-span-1 ${
            action ? 'opacity-50' : ''
          }`}
        >
          <input
            type="checkbox"
            checked={showRoutine}
            disabled={Boolean(action)}
            onChange={(e) => onShowRoutineChange(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-sky-600"
          />
          {/* Mas malinaw kung ano ang nakatago: ang pagbukas ng patient record o
              X-ray ay laging kita (critique 2026-10-25: nakalilito dati) */}
          <span>
            Show sign-ins and page opens
            <span className="block text-sm text-slate-600">
              Dashboard, Audit Log, X-ray Inbox. Patient records and X-rays opened are always shown.
            </span>
          </span>
        </label>

        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-md px-3 text-base font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-800 sm:col-span-2"
          >
            <X className="h-4 w-4" />
            Clear filters
          </button>
        )}
        </div>
      </div>

      {dateError && <p id="audit-date-error" role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-base text-red-700">{dateError}</p>}
      {error && !dateError && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-base text-red-700">{error}<button type="button" onClick={() => { setLoading(true); setAttempt((value) => value + 1) }} className="ml-3 min-h-11 rounded-md border border-red-300 px-3 font-medium">Retry audit log</button></div>
      )}
      {loading && <SkeletonRows rows={8} label="Loading audit log..." />}

      {!loading && !error && !dateError && groups.length === 0 && (
        <EmptyState
          icon={ScrollText}
          title={hasFilters ? 'No activity matches these filters' : 'No activity recorded yet'}
          description={hasFilters ? 'Try a wider date range or clear the filters.' : undefined}
        />
      )}

      {!loading && !error && !dateError && groups.length > 0 && (
        // Naka-grupo ayon sa ARAW (bolder, critique 2026-10-25): binabasa ang
        // audit trail na parang talaan ng clinic ("Today", "Yesterday", petsa),
        // at oras na lang sa bawat row. Pasyente ang nauuna, hindi ang user:
        // iisa lang ang dentist account, kaya ang tanong ay "kaninong record?".
        <div className="space-y-6">
          {days.map((day) => (
            <section key={day.key} aria-labelledby={`audit-day-${day.key}`}>
              <h2
                id={`audit-day-${day.key}`}
                className="mb-2 flex items-baseline gap-2 border-b border-slate-200 pb-1.5 text-base font-semibold text-slate-900"
              >
                {day.label}
                <span className="text-sm font-normal text-slate-600">
                  {day.groups.length} event{day.groups.length === 1 ? '' : 's'}
                </span>
              </h2>

              {/* Cards hanggang xl (phone, tablet, laptop na may sidebar) */}
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:hidden">
                {day.groups.map((g) => {
                  const patientName = auditPatientName(g)
                  return (
                    <li key={g.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                        <p className="min-w-0 text-base font-semibold text-slate-900">
                          {patientName || <span className="font-normal text-slate-600">No patient record</span>}
                        </p>
                        <span className="shrink-0 text-sm tabular-nums text-slate-600">
                          <GroupTime group={g} />
                        </span>
                      </div>
                      <div className="mt-1.5">
                        <ActionBadge group={g} />
                      </div>
                      <AuditEventDetails group={g} />
                      <p className="mt-2 text-sm text-slate-600">
                        By <UserCell log={g} inline /> · IP {g.ip_address || 'not recorded'}
                      </p>
                    </li>
                  )
                })}
              </ul>

              {/* Table: xl pataas */}
              <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm xl:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="w-24 px-4 py-3">Time</th>
                      <th className="px-4 py-3">Patient</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Details</th>
                      <th className="px-4 py-3">By</th>
                      <th className="px-4 py-3">IP Address</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {day.groups.map((group) => <AuditTableRow key={group.id} group={group} />)}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      {data.total > 0 && !loading && !error && !dateError && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
          <p>
            {data.total} event{data.total === 1 ? '' : 's'}
            {!showRoutine && !action ? ' (not counting sign-ins and page views)' : ''} · Page {data.page} of{' '}
            {data.totalPages}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => { setLoading(true); setPage((p) => Math.max(1, p - 1)) }}
              disabled={page <= 1}
              className="flex min-h-11 items-center gap-1 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </button>
            <button
              type="button"
              onClick={() => { setLoading(true); setPage((p) => Math.min(data.totalPages, p + 1)) }}
              disabled={page >= data.totalPages}
              className="flex min-h-11 items-center gap-1 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
