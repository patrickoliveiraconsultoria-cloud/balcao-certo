export interface ParsedSettlementLine {
  externalId: string | null;
  saleDate: string; // yyyy-mm-dd
  saleTime: string | null; // "11:35"
  cardBrand: string | null; // visa | mastercard | elo | ...
  paymentType: 'debit' | 'credit';
  grossAmount: number;
  netAmount: number;
  depositDate: string | null; // yyyy-mm-dd
  settlementDays: number | null;
}

function normalizeHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}

function parseAmount(value: string): number {
  const s = value.trim();
  // O arquivo da InfinitePay usa ponto decimal ("12.0", "10.99") — mas
  // trata também o padrão brasileiro (vírgula), caso outro adquirente
  // venha a usar este mesmo parser no futuro.
  const normalized = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normalized.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/** "16/11/2026" -> "2026-11-16" */
function parseBrDate(value: string): string | null {
  const m = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** "16/11/2026 11h35" -> { date: "2026-11-16", time: "11:35" } */
function parseBrDateTime(value: string): { date: string | null; time: string | null } {
  const [datePart, timePart] = value.trim().split(/\s+/);
  const date = datePart ? parseBrDate(datePart) : null;
  const timeMatch = timePart?.match(/^(\d{2})h(\d{2})/);
  const time = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : null;
  return { date, time };
}

function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000);
}

/**
 * Extrato de vendas/recebimentos da InfinitePay (CSV, separado por ";").
 * Colunas identificadas pelo cabeçalho (não pela posição), pra tolerar
 * pequenas mudanças de ordem no arquivo que o lojista baixa do app.
 */
export function parseAcquirerSettlementCsv(text: string): ParsedSettlementLine[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const delimiter = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const headers = lines[0].split(delimiter).map(normalizeHeader);

  const colIndex = (...needles: string[]) => headers.findIndex((h) => needles.every((n) => h.includes(n)));
  const idxExternalId = colIndex('infinite');
  const idxSaleDate = colIndex('data', 'venda');
  const idxBrand = colIndex('bandeira');
  const idxType = colIndex('tipo');
  const idxGross = colIndex('valor', 'r$');
  const idxNet = colIndex('liquido');
  const idxDeposit = colIndex('data', 'dep');

  const result: ParsedSettlementLine[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(delimiter).map((c) => c.trim());
    if (cells.length < headers.length) continue;

    const { date: saleDate, time: saleTime } = idxSaleDate >= 0 ? parseBrDateTime(cells[idxSaleDate]) : { date: null, time: null };
    if (!saleDate) continue;

    const typeRaw = idxType >= 0 ? normalizeHeader(cells[idxType]) : '';
    const paymentType: 'debit' | 'credit' = typeRaw.includes('cred') ? 'credit' : 'debit';

    const depositDate = idxDeposit >= 0 ? parseBrDate(cells[idxDeposit]) : null;

    result.push({
      externalId: idxExternalId >= 0 ? cells[idxExternalId] || null : null,
      saleDate,
      saleTime,
      cardBrand: idxBrand >= 0 ? cells[idxBrand].toLowerCase() || null : null,
      paymentType,
      grossAmount: idxGross >= 0 ? parseAmount(cells[idxGross]) : 0,
      netAmount: idxNet >= 0 ? parseAmount(cells[idxNet]) : 0,
      depositDate,
      settlementDays: depositDate ? daysBetween(saleDate, depositDate) : null,
    });
  }

  return result;
}
