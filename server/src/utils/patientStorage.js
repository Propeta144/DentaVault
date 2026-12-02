// Patient Information Record storage. API field names stay unchanged.
import { EXTRA_PATIENT_FIELDS, toDbValue } from './patientFields.js'
export const CORE_FIELDS = [
  ['firstName','first_name'],['lastName','last_name'],['sex','sex'],['dateOfBirth','date_of_birth'],
  ['contactNumber','contact_number'],['email','email'],['address','address'],
  ...EXTRA_PATIENT_FIELDS.filter(f=>['middleName','occupation','nationality','religion','guardianName'].includes(f.key)).map(f=>[f.key,f.column]),
]
export const HEALTH_FIELDS = [
  ['medicalHistory','medical_history'],['allergies','allergies'],
  ...EXTRA_PATIENT_FIELDS.filter(f=>!CORE_FIELDS.some(([key])=>key===f.key)&&!f.key.startsWith('emergencyContact')).map(f=>[f.key,f.column]),
]
export const EMERGENCY_FIELDS = [
  ['emergencyContactName','emergency_contact_name'],['emergencyContactPhone','emergency_contact_phone'],
  ...EXTRA_PATIENT_FIELDS.filter(f=>f.key.startsWith('emergencyContact')).map(f=>[f.key,f.column]),
]
export const PATIENT_JOINS = `LEFT JOIN patient_health_records h ON h.patient_id = p.id
  LEFT JOIN patient_emergency_contacts e ON e.patient_id = p.id`
export const PATIENT_COLUMNS = `p.*, ${HEALTH_FIELDS.map(([,c])=>`h.${c}`).join(', ')}, ${EMERGENCY_FIELDS.map(([,c])=>`e.${c}`).join(', ')}`
export function storageValues(data, fields, sex) {
  return fields.filter(([key])=>data[key]!==undefined || (sex==='male'&&EXTRA_PATIENT_FIELDS.some(f=>f.key===key&&f.womenOnly))).map(([key,column])=>{
    const field=EXTRA_PATIENT_FIELDS.find(f=>f.key===key)
    const value=field ? field.womenOnly&&sex==='male' ? null : toDbValue(field,data[key]) : data[key]??null
    return {key,column,value}
  })
}
