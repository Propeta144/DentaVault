import api from './api'

export function getSettings() {
  return api.get('/settings').then((r) => r.data)
}

export function updateContact(contactNumber) {
  return api.put('/settings/contact', { contactNumber }).then((r) => r.data)
}
