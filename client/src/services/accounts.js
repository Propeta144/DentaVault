import api from './api'
export const listAccounts = (params) => api.get('/accounts', { params }).then((r) => r.data)
export const patientAccountOptions = (search) => api.get('/accounts/patient-options', { params: { search } }).then((r) => r.data.patients)
export const bootstrapStatus = () => api.get('/accounts/bootstrap-status').then((r) => r.data.available)
export const createAccount = (payload, bootstrap = false) => api.post(bootstrap ? '/accounts/bootstrap' : '/accounts', payload).then((r) => r.data)
export const setAccountStatus = (id, active) => api.put(`/accounts/${id}/status`, { active })
export const resetAccountPassword = (id, password) => api.put(`/accounts/${id}/password`, { password })
