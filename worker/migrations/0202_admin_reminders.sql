-- Fila de lembretes administrativos, independente dos lembretes pessoais.
CREATE TABLE IF NOT EXISTS admin_reminders (
 id TEXT PRIMARY KEY,
 creator_id TEXT REFERENCES users(id) ON DELETE SET NULL,
 audience TEXT NOT NULL CHECK(audience IN ('todos','comissoes','usuarios')),
 target_ids TEXT NOT NULL DEFAULT '[]',
 recipients TEXT NOT NULL DEFAULT '[]',
 title TEXT NOT NULL,
 message TEXT NOT NULL,
 scheduled_at TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pendente','processando','enviado','parcial','falhou','cancelado','sem_dispositivos')),
 mobile_count INTEGER NOT NULL DEFAULT 0,
 pc_count INTEGER NOT NULL DEFAULT 0,
 expected_count INTEGER NOT NULL DEFAULT 0,
 eligible_count INTEGER NOT NULL DEFAULT 0,
 error_message TEXT,
 sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_reminders_due ON admin_reminders(status,scheduled_at);
