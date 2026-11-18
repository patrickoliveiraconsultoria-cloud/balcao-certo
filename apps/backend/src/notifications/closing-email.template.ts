/** Dados de um fechamento, já resolvidos (nomes, linhas, movimentos), pra montar o e-mail. */
export interface ClosingEmailData {
  storeName: string;
  terminalLabel: string;
  openedBy: string | null;
  openedAt: Date | null;
  openingAmount: number | null;
  closedBy: string | null;
  periodStart: Date;
  closedAt: Date;
  note: string | null;
  lines: { method: string; cardBrand: string | null; expectedAmount: number; countedAmount: number; difference: number }[];
  movements: { type: 'deposit' | 'withdrawal'; amount: number; description: string | null; createdAt: Date; employeeName: string | null }[];
}

const TZ = 'America/Sao_Paulo';
const METHOD: Record<string, string> = { cash: 'Dinheiro', pix: 'Pix', debit: 'Débito', credit: 'Crédito', on_account: 'Fiado' };
const BRAND: Record<string, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  elo: 'Elo',
  amex: 'Amex',
  hipercard: 'Hipercard',
  outra: 'Outra',
};

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dateTime = (d: Date) => d.toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const hour = (d: Date) => d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const lineLabel = (l: { method: string; cardBrand: string | null }) =>
  [METHOD[l.method] ?? l.method, l.cardBrand ? (BRAND[l.cardBrand] ?? l.cardBrand) : null].filter(Boolean).join(' · ');
const diffText = (d: number) => (Math.abs(d) < 0.005 ? 'bateu' : d < 0 ? `falta ${brl(-d)}` : `sobra ${brl(d)}`);

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function closingTotalDifference(data: ClosingEmailData) {
  return data.lines.reduce((sum, l) => sum + l.difference, 0);
}

/**
 * Assunto já diz o essencial (qual caixa, quando, quem, bateu ou não) —
 * dá pra ler a situação de cada turno pela caixa de entrada sem abrir.
 */
export function closingEmailSubject(data: ClosingEmailData) {
  const hasDiff = data.lines.some((l) => Math.abs(l.difference) >= 0.005);
  const status = hasDiff ? `⚠ ${diffText(closingTotalDifference(data))}` : '✓ bateu';
  return `Fechamento ${data.terminalLabel} · ${dateTime(data.closedAt)} · ${data.closedBy ?? 'sem funcionário'} · ${status}`;
}

export function closingEmailText(data: ClosingEmailData) {
  const out: string[] = [];
  out.push(`${data.storeName} — fechamento de caixa (${data.terminalLabel})`);
  out.push('');
  if (data.openedAt) {
    out.push(`Abertura: ${dateTime(data.openedAt)} por ${data.openedBy ?? '—'} · troco inicial ${brl(data.openingAmount ?? 0)}`);
  }
  out.push(`Fechamento: ${dateTime(data.closedAt)} por ${data.closedBy ?? '—'}`);
  out.push('');
  out.push('Conferência (esperado / contado / diferença):');
  for (const l of data.lines) {
    out.push(`- ${lineLabel(l)}: ${brl(l.expectedAmount)} / ${brl(l.countedAmount)} / ${diffText(l.difference)}`);
  }
  out.push(`Total: ${diffText(closingTotalDifference(data))}`);
  if (data.note) out.push('', `Justificativa: ${data.note}`);
  if (data.movements.length > 0) {
    out.push('', 'Aportes e retiradas:');
    for (const m of data.movements) {
      out.push(
        `- ${hour(m.createdAt)} ${m.type === 'deposit' ? 'Aporte' : 'Retirada'} ${brl(m.amount)} — ${m.description ?? 'sem descrição'}${m.employeeName ? ` (${m.employeeName})` : ''}`,
      );
    }
  }
  return out.join('\n');
}

export function closingEmailHtml(data: ClosingEmailData) {
  const total = closingTotalDifference(data);
  const hasDiff = data.lines.some((l) => Math.abs(l.difference) >= 0.005);
  const td = 'padding:6px 10px;border-bottom:1px solid #eee;';
  const num = `${td}text-align:right;font-variant-numeric:tabular-nums;`;
  const diffStyle = (d: number) => (Math.abs(d) < 0.005 ? 'color:#2e7d32;' : 'color:#c0392b;font-weight:600;');

  const rows = data.lines
    .map(
      (l) => `<tr>
        <td style="${td}">${escapeHtml(lineLabel(l))}</td>
        <td style="${num}">${brl(l.expectedAmount)}</td>
        <td style="${num}">${brl(l.countedAmount)}</td>
        <td style="${num}${diffStyle(l.difference)}">${diffText(l.difference)}</td>
      </tr>`,
    )
    .join('');

  const movements = data.movements.length
    ? `<h3 style="font-size:14px;margin:20px 0 6px;">Aportes e retiradas</h3>
       <table style="border-collapse:collapse;width:100%;font-size:13px;">${data.movements
         .map(
           (m) => `<tr>
             <td style="${td}">${hour(m.createdAt)}</td>
             <td style="${td}">${m.type === 'deposit' ? 'Aporte' : 'Retirada'}</td>
             <td style="${td}">${escapeHtml(m.description ?? 'sem descrição')}${m.employeeName ? ` <span style="color:#888">(${escapeHtml(m.employeeName)})</span>` : ''}</td>
             <td style="${num}">${m.type === 'deposit' ? '+' : '−'} ${brl(m.amount)}</td>
           </tr>`,
         )
         .join('')}</table>`
    : '';

  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#141414;max-width:600px;">
  <h2 style="font-size:18px;margin:0 0 4px;">Fechamento de caixa — ${escapeHtml(data.terminalLabel)}</h2>
  <p style="margin:0 0 16px;color:#6b6b6b;font-size:13px;">${escapeHtml(data.storeName)}</p>
  <div style="padding:12px 14px;border-radius:8px;margin-bottom:16px;background:${hasDiff ? '#fdecea' : '#e8f5e9'};font-weight:600;">
    ${hasDiff ? `⚠ Caixa com diferença: ${diffText(total)}` : '✓ Caixa bateu'}
  </div>
  <table style="font-size:13px;margin-bottom:16px;">
    ${data.openedAt ? `<tr><td style="color:#6b6b6b;padding-right:12px;">Abertura</td><td>${dateTime(data.openedAt)} por <b>${escapeHtml(data.openedBy ?? '—')}</b> · troco inicial ${brl(data.openingAmount ?? 0)}</td></tr>` : ''}
    <tr><td style="color:#6b6b6b;padding-right:12px;">Fechamento</td><td>${dateTime(data.closedAt)} por <b>${escapeHtml(data.closedBy ?? '—')}</b></td></tr>
  </table>
  <table style="border-collapse:collapse;width:100%;font-size:13px;">
    <thead><tr style="text-align:left;color:#6b6b6b;">
      <th style="${td}">Forma</th><th style="${num}">Esperado</th><th style="${num}">Contado</th><th style="${num}">Diferença</th>
    </tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr style="font-weight:700;"><td style="${td}">Total</td><td style="${num}"></td><td style="${num}"></td><td style="${num}${diffStyle(total)}">${diffText(total)}</td></tr></tfoot>
  </table>
  ${data.note ? `<p style="margin:16px 0 0;font-size:13px;"><b>Justificativa:</b> <i>${escapeHtml(data.note)}</i></p>` : ''}
  ${movements}
  <p style="margin-top:24px;color:#9e9e9e;font-size:11px;">Enviado automaticamente pelo sistema ao sincronizar o fechamento do PDV.</p>
</div>`;
}
