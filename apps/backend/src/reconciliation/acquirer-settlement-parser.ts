export type SettlementPaymentType = 'debit' | 'credit' | 'pix';

export interface ParsedSettlementLine {
  externalId: string | null;
  saleDate: string; // yyyy-mm-dd
  saleTime: string | null; // "11:35"
  cardBrand: string | null; // visa | mastercard | elo | ... (null no Pix)
  paymentType: SettlementPaymentType;
  grossAmount: number;
  netAmount: number;
  depositDate: string | null; // yyyy-mm-dd
  settlementDays: number | null;
  /** Parcelas do crédito (1 = à vista); null quando o arquivo não diz. */
  installments?: number | null;
}

function normalizeHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/^﻿/, '')
    .trim()
    .toLowerCase();
}

function parseAmount(value: string): number {
  const s = (value ?? '').trim();
  // InfinitePay antigo usava ponto decimal ("12.0"); o relatório novo usa
  // vírgula entre aspas ("25,25"). Trata os dois.
  const normalized = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normalized.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/** "16/11/2026" -> "2026-11-16" */
function parseBrDate(value: string): string | null {
  const m = (value ?? '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** "16/11/2026 11h35" ou "16/11/2026 11:35" -> { date: "2026-11-16", time: "11:35" } */
function parseBrDateTime(value: string): { date: string | null; time: string | null } {
  const [datePart, timePart] = (value ?? '').trim().split(/\s+/);
  const date = datePart ? parseBrDate(datePart) : null;
  const timeMatch = timePart?.match(/^(\d{2})[h:](\d{2})/);
  const time = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : null;
  return { date, time };
}

function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000);
}

/** Divide uma linha de CSV respeitando aspas ("25,25" é um valor só). */
function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

function paymentTypeOf(raw: string): SettlementPaymentType | null {
  const t = normalizeHeader(raw);
  if (t.includes('pix')) return 'pix';
  if (t.includes('cred')) return 'credit';
  if (t.includes('deb')) return 'debit';
  return null;
}

/** Vendas canceladas/estornadas/recusadas não entram na conciliação. */
const REJECTED_STATUS = /cancel|estorn|recus|negad|nao aprov|falh|chargeback|contest/;

/**
 * Extrato de vendas da maquininha (InfinitePay) em CSV. Aceita o formato
 * antigo (";", "Data da venda", "Tipo") e o relatório novo (",", valores
 * entre aspas, "Data e hora", "Meio - Meio", Pix junto). Colunas achadas
 * pelo nome do cabeçalho, não pela posição.
 */
export function parseAcquirerSettlementCsv(text: string): ParsedSettlementLine[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const delimiter = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const headers = splitCsvLine(lines[0], delimiter).map(normalizeHeader);

  const colIndex = (needles: string[], exclude: string[] = []) =>
    headers.findIndex((h) => needles.every((n) => h.includes(n)) && !exclude.some((x) => h.includes(x)));
  const firstOf = (...indexes: number[]) => indexes.find((i) => i >= 0) ?? -1;

  const idxExternalId = firstOf(colIndex(['infinite']), colIndex(['identificador']), colIndex(['nsu']));
  const idxSaleDate = firstOf(colIndex(['data', 'venda']), colIndex(['data', 'hora']), colIndex(['data'], ['dep', 'receb', 'pagamento']));
  const idxBrand = colIndex(['bandeira']);
  const idxInstallments = colIndex(['parcela']);
  // Formato novo: "Meio - Meio" = Pix/Débito/Crédito ("Tipo - Origem" ali é
  // só "Maquininha"). Formato antigo: a coluna "Tipo" trazia crédito/débito.
  const idxMethod = firstOf(
    headers.findIndex((h) => h === 'meio - meio' || h === 'meio' || h === 'forma de pagamento' || h === 'modalidade'),
    colIndex(['tipo'], ['origem', 'adicionais']),
  );
  const idxStatus = colIndex(['status']);
  const idxGross = firstOf(colIndex(['valor', 'bruto']), colIndex(['valor', 'r$'], ['liquido', 'taxa']), colIndex(['valor'], ['liquido', 'taxa']));
  const idxNet = colIndex(['liquido']);
  const idxDeposit = firstOf(colIndex(['data', 'dep']), colIndex(['data', 'receb']));

  if (idxSaleDate < 0 || idxGross < 0) return [];

  const result: ParsedSettlementLine[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line, delimiter);
    const cell = (i: number) => (i >= 0 ? (cells[i] ?? '') : '');

    const { date: saleDate, time: saleTime } = parseBrDateTime(cell(idxSaleDate));
    if (!saleDate) continue;
    if (idxStatus >= 0 && REJECTED_STATUS.test(normalizeHeader(cell(idxStatus)))) continue;

    // Sem coluna de forma (arquivo antigo só de cartão): trata como débito,
    // como antes. Com coluna e valor desconhecido: pula a linha.
    const paymentType = idxMethod >= 0 ? paymentTypeOf(cell(idxMethod)) : 'debit';
    if (!paymentType) continue;

    const grossAmount = parseAmount(cell(idxGross));
    if (!(grossAmount > 0)) continue;

    const brandRaw = cell(idxBrand).toLowerCase();
    const depositDate = parseBrDate(cell(idxDeposit));

    result.push({
      externalId: cell(idxExternalId) || null,
      saleDate,
      saleTime,
      cardBrand: paymentType === 'pix' || !brandRaw || brandRaw === 'pix' ? null : brandRaw,
      paymentType,
      grossAmount,
      netAmount: idxNet >= 0 ? parseAmount(cell(idxNet)) : grossAmount,
      depositDate,
      settlementDays: depositDate ? daysBetween(saleDate, depositDate) : null,
      installments: (() => {
        const raw = cell(idxInstallments);
        if (/vista/i.test(raw)) return 1;
        const n = parseInt(raw.replace(/\D/g, ''), 10);
        return Number.isFinite(n) && n > 0 ? n : null;
      })(),
    });
  }

  return result;
}
