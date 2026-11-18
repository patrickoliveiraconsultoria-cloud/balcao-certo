-- Envio automático do fechamento de caixa por e-mail.
-- Destinatários ficam na loja (configurados no painel, sem reiniciar nada);
-- credenciais SMTP ficam no .env do backend (SMTP_HOST/PORT/USER/PASS, MAIL_FROM).
ALTER TABLE store ADD COLUMN closing_report_emails text[] NOT NULL DEFAULT '{}';

-- Fila de envio: o backend procura fechamentos com email_sent_at nulo e
-- envia fora da sincronização (uma falha de SMTP não pode travar o sync do
-- PDV). Tenta de novo até 5 vezes, guardando o último erro.
ALTER TABLE cash_closing ADD COLUMN email_sent_at timestamptz;
ALTER TABLE cash_closing ADD COLUMN email_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE cash_closing ADD COLUMN email_error text;

-- Fechamentos anteriores a esta migration não são enviados retroativamente.
UPDATE cash_closing SET email_sent_at = now() WHERE email_sent_at IS NULL;
