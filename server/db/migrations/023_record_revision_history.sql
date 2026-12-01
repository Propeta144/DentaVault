-- Preserve future corrections/removals without changing current chart semantics.
CREATE TABLE IF NOT EXISTS chart_entry_revisions (
  revision_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  id INT UNSIGNED NOT NULL,
  patient_id INT UNSIGNED NOT NULL,
  treatment_id INT UNSIGNED NULL,
  tooth_number VARCHAR(10) NOT NULL,
  surface VARCHAR(16) NOT NULL,
  condition_code VARCHAR(50) NOT NULL,
  notes TEXT NULL,
  recorded_by INT UNSIGNED NOT NULL,
  recorded_at DATETIME NOT NULL,
  is_cleared TINYINT(1) NOT NULL DEFAULT 0,
  history_action VARCHAR(16) NOT NULL,
  changed_by INT UNSIGNED NOT NULL,
  changed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  INDEX idx_chart_revisions_patient (patient_id, recorded_at)
);

CREATE TABLE IF NOT EXISTS xray_annotation_revisions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  xray_id INT UNSIGNED NOT NULL,
  annotations JSON NOT NULL,
  saved_by INT UNSIGNED NULL,
  saved_at DATETIME(6) NULL,
  version INT UNSIGNED NOT NULL,
  UNIQUE KEY idx_xray_revision (xray_id, version)
);

ALTER TABLE xray_images
  ADD COLUMN annotation_version INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN annotations_updated_at DATETIME(6) NULL,
  ADD COLUMN annotations_updated_by INT UNSIGNED NULL;
