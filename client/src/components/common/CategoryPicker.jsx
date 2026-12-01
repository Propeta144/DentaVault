import { ChevronDown, X } from 'lucide-react'

// Each category expands only its own choices. Selected items remain visible.
export default function CategoryPicker({ groups, items, selected, onToggle, multiple = false, label = 'Choices' }) {
  return (
    <div aria-label={label} className="space-y-3">
      <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-2">
        {groups.map((group) => {
          const choices = items.filter((item) => item.group === group.code)
          if (!choices.length) return null
          const count = choices.filter((item) => selected.includes(item.value)).length
          return (
            <details key={group.code} className="rounded-md border border-slate-200 bg-white">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                <span>{group.label}{count > 0 && <span className="ml-2 text-sky-700">({count})</span>}</span>
                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
              </summary>
              <div className="space-y-1 border-t border-slate-100 p-2" role="group" aria-label={group.label}>
                {choices.map((item) => (
                  <button key={item.value} type="button" aria-pressed={selected.includes(item.value)} onClick={(e) => {
                    onToggle(item.value)
                    if (!multiple) e.currentTarget.closest('details').open = false
                  }} className={`flex min-h-11 w-full items-center gap-2 rounded px-2 py-2 text-left text-sm ${selected.includes(item.value) ? 'bg-sky-50 font-semibold text-sky-800' : 'text-slate-700 hover:bg-slate-50'}`}>
                    {multiple && <span aria-hidden="true" className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${selected.includes(item.value) ? 'border-sky-600 bg-sky-600 text-white' : 'border-slate-300'}`}>{selected.includes(item.value) ? '✓' : ''}</span>}
                    {item.color && <span className="h-3 w-3 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: item.color }} />}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </details>
          )
        })}
      </div>
      {selected.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Selected choices">{selected.map((value) => {
        const item = items.find((choice) => choice.value === value)
        return <span key={value} className="inline-flex items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-sm font-medium text-sky-900">{item?.label || value}{multiple && <button type="button" onClick={() => onToggle(value)} aria-label={`Remove ${item?.label || value}`} className="flex h-8 w-8 items-center justify-center rounded hover:bg-sky-100"><X className="h-4 w-4" /></button>}</span>
      })}</div>}
    </div>
  )
}
