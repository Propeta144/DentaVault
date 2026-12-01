// Review prompts only. Free-text history cannot determine treatment eligibility.
const known = (value) => Boolean(value?.trim()) && !/^(none|n\/a)$/i.test(value.trim())
export function clinicalCautions(alerts = {}, { procedures = [], conditionCode, performed = false } = {}) {
  const allergies = alerts?.allergies || ''
  const history = alerts?.medicalHistory || ''
  const messages = []
  const relevant = performed || procedures.length > 0
  if (!relevant) return [] // A recorded finding is not a treatment recommendation.
  if (!allergies.trim() || !history.trim()) messages.push('Confirm any unrecorded allergies or medical history with the patient before treatment.')
  if (known(allergies)) {
    messages.push(`Recorded allergies: ${allergies.trim()}. Review medicines and materials for the selected treatment.`)
    if (/\blatex\b/i.test(allergies)) messages.push('Latex allergy: check gloves, dental dams and other products; avoid natural rubber latex exposure.')
    if ((procedures.includes('Amalgam Filling') || conditionCode === 'amalgam') && /\b(mercury|amalgam|silver|tin|copper)\b/i.test(allergies)) messages.push('Amalgam material alert: check the documented allergy and restoration materials before proceeding.')
  }
  if (known(history)) {
    messages.push(`Recorded medical history: ${history.trim()}. Review its relevance to the selected treatment.`)
    if (/\bdiabet(?:es|ic)\b/i.test(history)) messages.push('Diabetes: review current control and the treatment plan. Unstable diabetes may require postponement of elective care after clinical assessment.')
    if (/\b(hypertension|high blood pressure)\b/i.test(history)) messages.push('Hypertension: review current blood pressure and medicines before deciding whether to proceed.')
  }
  return messages
}
