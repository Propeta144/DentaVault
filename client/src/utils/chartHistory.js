// Keep every historical event. Collapse only replicated surfaces belonging to
// the same whole-tooth write (matching author, notes, action, and timestamp).
export function chartHistoryFindings(entries) {
  const eventKey = (e) => JSON.stringify([e.tooth_number, e.condition_code, e.recorded_at,
    e.recorded_by, e.notes || '', Boolean(e.is_cleared), e.history_action || 'recorded', e.changed_at || null])
  const whole = new Set(entries.filter((e) => e.surface === 'whole').map(eventKey))
  return entries.filter((e) => e.surface === 'whole' || !whole.has(eventKey(e)))
    .sort((a, b) => String(a.recorded_at).localeCompare(String(b.recorded_at))
      || new Date(a.entered_at || a.recorded_at) - new Date(b.entered_at || b.recorded_at)
      || Number(a.id) - Number(b.id) || Number(a.revision_id || 0) - Number(b.revision_id || 0))
}
