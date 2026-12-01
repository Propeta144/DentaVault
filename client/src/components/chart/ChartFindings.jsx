import { useMemo } from 'react'
import { SURFACES, conditionColor, conditionLabel, conditionLetter } from '../../constants/dental'
import { formatDate, formatDateTime } from '../../utils/formatDate'

// Listahan ng findings sa ilalim ng 2D at 3D Print Chart (Feature #22):
// buong history bawat ngipin + surface, kasama
// ang notes at petsa na hindi nakikita sa mismong chart. Nakasulat din ang
// pangalan ng kondisyon, kaya nababasa kahit black-and-white ang printer.

import { chartHistoryFindings } from '../../utils/chartHistory'

// SVG na bilog (hindi div na may background): kusang tinatanggal ng browser
// ang background colors kapag nagpi-print, pero hindi ang SVG fill. Gamit
// din ng legend ng 2D chart (Odontogram2D).
export function ColorDot({ color, className = 'h-3.5 w-3.5' }) {
  return (
    <svg viewBox="0 0 14 14" className={`${className} shrink-0`} aria-hidden="true">
      <circle cx="7" cy="7" r="6" fill={color} stroke="rgba(0,0,0,0.15)" />
    </svg>
  )
}

export default function ChartFindings({ entries }) {
  const findings = useMemo(() => chartHistoryFindings(entries), [entries])

  return (
    <div className="mt-6">
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Findings history</h2>
      <p className="mb-3 text-xs text-slate-600">All recorded findings for this tooth set, oldest first. The chart above shows the current conditions.</p>
      {findings.length === 0 ? (
        <p className="text-sm text-slate-500">No findings recorded on the chart yet.</p>
      ) : (
        <table className="w-full table-fixed text-left text-sm print:text-xs">
          <thead style={{ display: 'table-header-group' }} className="border-b border-slate-300 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="w-[8%] py-2 pr-3">Tooth</th>
              <th className="w-[18%] py-2 pr-3">Surface</th>
              <th className="w-[26%] py-2 pr-3">Condition</th>
              <th className="w-[25%] py-2 pr-3">Notes</th>
              <th className="py-2">Finding date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {findings.map((f) => (
              <tr key={`${f.id}-${f.revision_id || 0}`} className="break-inside-avoid align-top">
                <td className="py-1.5 pr-3 font-medium">{f.tooth_number}</td>
                <td className="py-1.5 pr-3 break-words">
                  {SURFACES.find((s) => s.code === f.surface)?.label || f.surface}
                </td>
                <td className="py-1.5 pr-3">
                  <span className="flex items-center gap-1.5 break-words">
                    <ColorDot color={f.is_cleared ? '#94a3b8' : conditionColor(f.condition_code)} />
                    {/* Letter code ng clinic (hal. "D") + buong pangalan */}
                    <span className="w-6 font-semibold">{conditionLetter(f.condition_code)}</span>
                    {f.is_cleared ? 'Removed: ' : ''}{conditionLabel(f.condition_code)}
                  </span>
                </td>
                <td className="py-1.5 pr-3 text-slate-600">{f.notes || '—'}
                  {f.history_action !== 'recorded' && f.history_action && <p className="mt-1 text-xs">Previous version · {f.history_action} {formatDateTime(f.changed_at)} by {f.changed_by_name || 'Recorded user'}</p>}
                </td>
                <td className="py-1.5 break-words text-slate-600">{formatDate(f.recorded_at)}<p className="text-xs">{f.dentist_name || 'Recorded user'}</p>{f.entered_at && formatDate(f.entered_at) !== formatDate(f.recorded_at) && <p className="mt-1 text-xs">Entered {formatDateTime(f.entered_at)}</p>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
