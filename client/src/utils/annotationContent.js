// Compare content without treating JSON object key order as a drawing change.
export function annotationFingerprint(value) {
  const normalize = (item) => {
    if (Array.isArray(item)) return item.map(normalize)
    if (item && typeof item === 'object') return Object.fromEntries(Object.keys(item).sort().map((key) => [key, key === 'color' && typeof item[key] === 'string' ? item[key].toLowerCase() : normalize(item[key])]))
    return item
  }
  return JSON.stringify(normalize(value ?? []))
}
