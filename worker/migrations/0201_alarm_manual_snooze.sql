-- Alarmes passam a aguardar uma ação manual após o primeiro aviso.
-- Preservar adiamentos antigos identificáveis: o botão gravava agora + 5 minutos.
ALTER TABLE personal_reminder_times ADD COLUMN alarm_snoozed INTEGER NOT NULL DEFAULT 0 CHECK(alarm_snoozed IN (0,1));
UPDATE personal_reminder_times
 SET alarm_snoozed=1
 WHERE alarm_token IS NOT NULL AND notified_at IS NOT NULL AND next_at IS NOT NULL
 AND status='pendente' AND abs((julianday(next_at)-julianday(updated_at))*86400-300)<2;
UPDATE personal_reminder_times
 SET next_at=NULL,retry_after=NULL
 WHERE alarm_token IS NOT NULL AND notified_at IS NOT NULL AND alarm_snoozed=0;
