import nodemailer from "nodemailer";

/**
 * Recebe o contato do formulário e manda uma cópia por e-mail (SMTP_* no
 * .env). O formulário abre o WhatsApp de qualquer jeito — o e-mail é a
 * garantia de que nenhum contato se perde se a pessoa fechar o WhatsApp.
 */

const FIELDS = ["nome", "loja", "cidade", "tipo", "caixas", "sistema", "nota", "whatsapp"] as const;
type Lead = Record<(typeof FIELDS)[number], string>;

const LABEL: Record<keyof Lead, string> = {
  nome: "Nome",
  loja: "Loja",
  cidade: "Cidade/UF",
  tipo: "Tipo de loja",
  caixas: "Caixas",
  sistema: "Usa hoje",
  nota: "Emite nota fiscal",
  whatsapp: "WhatsApp",
};

const clean = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Dados inválidos" }, { status: 400 });
  }
  // Campo-isca: robô preenche, pessoa não vê.
  if (clean(body.empresa_site)) return Response.json({ ok: true });

  const lead = Object.fromEntries(FIELDS.map((f) => [f, clean(body[f])])) as Lead;
  if (!lead.nome || !lead.whatsapp.replace(/\D/g, "")) {
    return Response.json({ ok: false, error: "Preencha nome e WhatsApp" }, { status: 400 });
  }

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, LEAD_TO, MAIL_FROM } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    console.warn("[lead] SMTP não configurado — contato não enviado por e-mail:", lead.nome, lead.loja);
    return Response.json({ ok: true, emailed: false });
  }

  try {
    const port = Number(SMTP_PORT || 465);
    const transport = nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, auth: { user: SMTP_USER, pass: SMTP_PASS } });
    const rows = FIELDS.map((f) => `<tr><td style="padding:4px 12px 4px 0;color:#6f6a62">${LABEL[f]}</td><td style="padding:4px 0"><b>${escapeHtml(lead[f] || "—")}</b></td></tr>`).join("");
    await transport.sendMail({
      from: MAIL_FROM || SMTP_USER,
      to: LEAD_TO || SMTP_USER,
      subject: `Novo contato Balcão Certo: ${lead.loja || lead.nome} (${lead.cidade || "cidade não informada"})`,
      text: FIELDS.map((f) => `${LABEL[f]}: ${lead[f] || "—"}`).join("\n"),
      html: `<p>Novo contato pelo site:</p><table>${rows}</table>`,
    });
    return Response.json({ ok: true, emailed: true });
  } catch (err) {
    console.error("[lead] falha ao enviar e-mail:", err instanceof Error ? err.message : err);
    return Response.json({ ok: true, emailed: false });
  }
}
