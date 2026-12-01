export async function archiveLinkedChartEntries(connection, treatmentId, changedBy, action) {
  await connection.execute(
    `INSERT INTO chart_entry_revisions
     (id, patient_id, treatment_id, tooth_number, surface, condition_code, notes,
      recorded_by, recorded_at, entered_at, is_cleared, history_action, changed_by)
     SELECT id, patient_id, treatment_id, tooth_number, surface, condition_code, notes,
      recorded_by, recorded_at, entered_at, is_cleared, :action, :changedBy
     FROM chart_entries WHERE treatment_id = :treatmentId`,
    { treatmentId, changedBy, action },
  )
}
