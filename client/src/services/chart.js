import api from './api'

export function getCurrentChart(patientId) {
  return api.get(`/patients/${patientId}/chart`).then((r) => r.data.entries)
}

export function getToothHistory(patientId, toothNumber) {
  return api.get(`/patients/${patientId}/chart/${toothNumber}/history`).then((r) => r.data.history)
}

export function createChartEntry(patientId, payload) {
  return api.post(`/patients/${patientId}/chart`, payload).then((r) => r.data.entry)
}

export function deleteChartEntry(patientId, entryId) {
  return api.delete(`/patients/${patientId}/chart/${entryId}`).then((r) => r.data)
}

// Intraoral Examination (Periodontal, Occlusion, Appliances, TMD)
export function getIntraoralExam(patientCode) {
  return api.get(`/patients/${patientCode}/intraoral`).then((r) => r.data.exam)
}

export function saveIntraoralExam(patientCode, findings) {
  return api.put(`/patients/${patientCode}/intraoral`, findings).then((r) => r.data.exam)
}

export function getChartHistory(patientId) {
  return api.get(`/patients/${patientId}/chart/history`).then((r) => r.data.history)
}
