"use client";

import { ArrowRight, Check } from "lucide-react";
import { useState } from "react";

export const WHATSAPP = "5514998957109";

const TIPOS = ["Adega", "Mercearia", "Empório", "Conveniência", "Distribuidora", "Outro"];
const CAIXAS = ["1", "2", "3 ou mais"];
const NOTA = ["Não emito", "Emito às vezes", "Emito sempre"];

/**
 * Formulário que qualifica o contato: manda uma cópia por e-mail (/api/lead)
 * e abre o WhatsApp com a mensagem já escrita. Se o e-mail falhar, o
 * WhatsApp abre do mesmo jeito.
 */
export function LeadForm() {
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (data.whatsapp.replace(/\D/g, "").length < 10) {
      setError("Confira o WhatsApp com DDD.");
      return;
    }
    setSending(true);
    try {
      await fetch("/api/lead", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    } catch {
      /* o WhatsApp abre mesmo assim */
    }
    const msg =
      `Olá! Quero conhecer o Balcão Certo.\n` +
      `Sou ${data.nome}, da ${data.loja || "minha loja"} (${data.tipo}) em ${data.cidade || "—"}.\n` +
      `Caixas: ${data.caixas} · Sistema hoje: ${data.sistema || "nenhum"} · Nota fiscal: ${data.nota}.`;
    window.open(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
    setSending(false);
    setDone(true);
  }

  if (done) {
    return (
      <div className="rounded-2xl border bg-card p-6 sm:p-8" role="status">
        <p className="flex items-center gap-2 font-display text-2xl font-semibold">
          <Check className="text-bottle" aria-hidden /> Recebido!
        </p>
        <p className="mt-2 text-ink-2">
          Abrimos o WhatsApp com a sua mensagem pronta, é só enviar. Se a janela não abriu,{" "}
          <a className="font-semibold underline" href={`https://wa.me/${WHATSAPP}`} target="_blank" rel="noopener">
            fale com a gente por aqui
          </a>
          .
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border bg-card p-6 shadow-[var(--shadow)] sm:p-8" noValidate={false}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Seu nome" name="nome" autoComplete="name" required />
        <Field label="WhatsApp com DDD" name="whatsapp" type="tel" inputMode="tel" autoComplete="tel" placeholder="(14) 99999-9999" required />
        <Field label="Nome da loja" name="loja" autoComplete="organization" />
        <Field label="Cidade / UF" name="cidade" autoComplete="address-level2" placeholder="Ex.: Bauru / SP" />
        <Select label="Tipo de loja" name="tipo" options={TIPOS} />
        <Select label="Quantos caixas" name="caixas" options={CAIXAS} />
        <Field label="Usa algum sistema hoje? Qual?" name="sistema" placeholder="Ex.: caderno, planilha, outro sistema" />
        <Select label="Emite nota fiscal?" name="nota" options={NOTA} />
      </div>
      {/* Campo-isca contra robô: escondido de pessoas e leitores de tela. */}
      <input type="text" name="empresa_site" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      {error && (
        <p className="mt-4 text-sm font-medium text-danger" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={sending} className="btn btn-primary mt-6 w-full sm:w-auto">
        {sending ? "Enviando..." : "Quero conhecer o Balcão Certo"} <ArrowRight size={18} aria-hidden />
      </button>
      <p className="mt-3 text-xs text-muted">
        Ao enviar, abrimos o WhatsApp com a sua mensagem pronta. Usamos seus dados só para falar com você sobre o sistema.
      </p>
    </form>
  );
}

function Field({ label, name, ...rest }: { label: string; name: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm font-medium">
      {label}
      {rest.required && <span className="text-danger"> *</span>}
      <input name={name} className="field mt-1.5" {...rest} />
    </label>
  );
}

function Select({ label, name, options }: { label: string; name: string; options: string[] }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <select name={name} className="field mt-1.5" defaultValue={options[0]}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}
