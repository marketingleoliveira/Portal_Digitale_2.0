-- Dados anteriores ficam com NULL e não serão tocados pelo novo registrador.
ALTER TABLE user_activity_sessions
  ADD COLUMN IF NOT EXISTS portal_pulse_at DATETIME(6) NULL DEFAULT NULL,
  ADD INDEX IF NOT EXISTS idx_activity_user_pulse (user_id, session_end, portal_pulse_at);
