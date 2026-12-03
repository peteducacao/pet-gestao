-- Diagnóstico por canal; registros antigos ficam sem detalhamento.
ALTER TABLE admin_reminders ADD COLUMN channel_details TEXT;
