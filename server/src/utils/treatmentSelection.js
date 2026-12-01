// These rules prevent contradictory entries in one save, not clinical diagnosis.
const restoration = new Set(['Composite Restoration / Filling', 'Amalgam Filling', 'Inlay / Onlay', 'Pit & Fissure Sealant'])
const wholeMark = new Set(['Root Canal Treatment', 'Crown', 'Denture'])
export function treatmentSelectionProblem(entries) {
  for (let i = 0; i < entries.length; i++) for (const other of entries.slice(i + 1)) {
    const a = entries[i], b = other
    if (!a.toothNumber || !b.toothNumber || a.toothNumber !== b.toothNumber || a.treatmentDate !== b.treatmentDate) continue
    const sameSurfaces = [...(a.surfaces || [])].sort().join() === [...(b.surfaces || [])].sort().join()
    if (a.procedureName === b.procedureName && sameSurfaces) return `Duplicate selection: ${a.procedureName} on ${a.toothNumber === 'ALL' ? 'the full mouth' : `tooth ${a.toothNumber}`}.`
    if (a.toothNumber === 'ALL') continue
    if ([a.procedureName, b.procedureName].includes('Tooth Extraction')) return `Tooth ${a.toothNumber}: record extraction separately from another procedure on this tooth. You can select procedures on other teeth in this save.`
    if (restoration.has(a.procedureName) && restoration.has(b.procedureName) && (a.surfaces || []).some((s) => (b.surfaces || []).includes(s))) return `Tooth ${a.toothNumber}: choose one restoration per surface in this save, or select different surfaces.`
    if (wholeMark.has(a.procedureName) && wholeMark.has(b.procedureName) && ![a.procedureName, b.procedureName].every((p) => ['Root Canal Treatment', 'Crown'].includes(p))) return `Tooth ${a.toothNumber}: these procedures assign different whole-tooth chart marks. Record them separately with their actual dates.`
  }
  return null
}
// A same-visit root canal is recorded before the crown, independent of click order.
export function orderVisitTreatments(entries) {
  const priority = (name) => name === 'Root Canal Treatment' ? 0 : name === 'Crown' ? 2 : 1
  return [...entries].sort((a,b) => a.treatmentDate.localeCompare(b.treatmentDate) || priority(a.procedureName) - priority(b.procedureName))
}
