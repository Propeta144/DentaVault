-- Unknown entry times on existing records remain NULL. New writes supply NOW(6).
-- recorded_at remains the effective finding/treatment date used by the chart.
ALTER TABLE chart_entries ADD COLUMN entered_at DATETIME(6) NULL DEFAULT NULL;
ALTER TABLE chart_entry_revisions ADD COLUMN entered_at DATETIME(6) NULL DEFAULT NULL;
