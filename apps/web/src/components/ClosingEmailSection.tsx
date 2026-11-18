"use client";

import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Mail, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  getClosingEmailSettings,
  retryFailedClosingEmails,
  sendClosingEmailTest,
  updateClosingEmailRecipients,
  type ClosingEmailSettings,
} from "@/lib/api";
import { STATUS } from "@/lib/chartColors";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Destinatários do e-mail automático de cada fechamento de caixa. As
 * credenciais SMTP ficam no .env do backend (nunca no painel) — aqui só
 * os endereços, o teste e o reenvio do que falhou.
 */
export function ClosingEmailSection() {
  const [settings, setSettings] = useState<ClosingEmailSettings | null>(null);
  const [recipients, setRecipients] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | "retry" | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    getClosingEmailSettings()
      .then((s) => {
        setSettings(s);
        setRecipients(s.recipients);
      })
      .catch((err) => setMessage({ kind: "error", text: err instanceof Error ? err.message : "Erro ao carregar" }));
  }, []);

  const dirty = settings != null && recipients.join(",") !== settings.recipients.join(",");

  function addDraft() {
    const value = draft.trim().toLowerCase();
    if (!value) return;
    if (!EMAIL_RE.test(value)) {
      setMessage({ kind: "error", text: `"${value}" não parece um e-mail válido.` });
      return;
    }
    if (!recipients.includes(value)) setRecipients([...recipients, value]);
    setDraft("");
    setMessage(null);
  }

  async function run<T>(kind: "save" | "test" | "retry", fn: () => Promise<T>, ok: (r: T) => string) {
    setBusy(kind);
    setMessage(null);
    try {
      const r = await fn();
      setMessage({ kind: "ok", text: ok(r) });
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : "Erro" });
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    run("save", () => updateClosingEmailRecipients(recipients), (s) => {
      setSettings(s);
      setRecipients(s.recipients);
      return s.recipients.length ? "Destinatários salvos." : "Envio desligado (nenhum destinatário).";
    });

  return (
    <motion.div className="space-y-4" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
      <p className="text-sm text-zinc-500">
        Cada fechamento de caixa feito no PDV chega por e-mail assim que sincroniza: quem abriu e fechou o turno, troco
        inicial, conferência por forma e bandeira, aportes/retiradas e a justificativa, se houve diferença.
      </p>

      {settings && !settings.smtpConfigured && (
        <div className="card flex gap-3 p-4 text-sm" style={{ borderColor: STATUS.warning }}>
          <AlertTriangle size={18} color={STATUS.warning} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">Envio ainda não configurado no servidor</p>
            <p className="mt-1 text-zinc-600">
              Falta a conta que envia os e-mails. No arquivo <code>apps/backend/.env</code>, adicione <code>SMTP_HOST</code>,{" "}
              <code>SMTP_PORT</code>, <code>SMTP_USER</code> e <code>SMTP_PASS</code> e reinicie o backend. Com Gmail:{" "}
              <code>smtp.gmail.com</code>, porta <code>465</code> e uma <b>senha de app</b> (Conta Google → Segurança → Senhas
              de app) — não a senha normal.
            </p>
          </div>
        </div>
      )}

      <div className="card space-y-3 p-5">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Mail size={15} /> Quem recebe
        </h2>

        <div className="flex flex-wrap gap-2">
          {recipients.length === 0 && <span className="text-sm text-zinc-500">Nenhum destinatário — envio desligado.</span>}
          {recipients.map((r) => (
            <span key={r} className="flex items-center gap-1 rounded-full border px-3 py-1 text-sm">
              {r}
              <button
                type="button"
                aria-label={`Remover ${r}`}
                onClick={() => setRecipients(recipients.filter((x) => x !== r))}
                className="text-zinc-400 hover:text-zinc-700"
              >
                <X size={14} />
              </button>
            </span>
          ))}
        </div>

        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addDraft();
          }}
        >
          <input
            type="email"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="email@exemplo.com"
            className="min-w-56 flex-1 rounded border px-3 py-1.5 text-sm"
          />
          <button type="submit" className="rounded border px-3 py-1.5 text-sm hover:bg-zinc-50">
            Adicionar
          </button>
        </form>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={save}
            disabled={!dirty || busy !== null}
            className="btn-brand rounded px-4 py-1.5 text-sm disabled:opacity-50"
          >
            {busy === "save" ? "Salvando..." : "Salvar"}
          </button>
          <button
            type="button"
            onClick={() => run("test", sendClosingEmailTest, (r) => `E-mail de teste enviado para ${r.sentTo.join(", ")}.`)}
            disabled={dirty || busy !== null || !settings?.smtpConfigured || recipients.length === 0}
            title={dirty ? "Salve antes de testar" : undefined}
            className="rounded border px-4 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-50"
          >
            {busy === "test" ? "Enviando..." : "Enviar e-mail de teste"}
          </button>
        </div>

        {message && (
          <p className="flex items-center gap-1.5 text-sm" style={{ color: message.kind === "ok" ? STATUS.good : STATUS.critical }}>
            {message.kind === "ok" ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />} {message.text}
          </p>
        )}
      </div>

      {settings && settings.failedCount > 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm" style={{ borderColor: STATUS.critical }}>
          <span>
            <b>{settings.failedCount}</b> fechamento(s) não foram enviados depois de 5 tentativas.
            {settings.lastError && <span className="block text-xs text-zinc-500">Último erro: {settings.lastError}</span>}
          </span>
          <button
            type="button"
            onClick={() =>
              run("retry", retryFailedClosingEmails, (r) => {
                setSettings({ ...settings, failedCount: 0, lastError: null });
                return `${r.requeued} fechamento(s) voltaram pra fila de envio.`;
              })
            }
            disabled={busy !== null}
            className="rounded border px-3 py-1.5 hover:bg-zinc-50"
          >
            Tentar enviar de novo
          </button>
        </div>
      )}
    </motion.div>
  );
}
