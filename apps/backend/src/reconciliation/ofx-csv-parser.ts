import * as XLSX from 'xlsx';

export interface ParsedBankLine {
  postedAt: string; // yyyy-mm-dd
  description: string | null;
  amount: number; // signed: negativo = saída (pagamento), positivo = entrada
  fitId: string | null;
}

/**
 * Parser mínimo de OFX — o formato não é XML bem-formado de verdade (tags
 * sem fechamento é comum), então extração por regex em cada bloco
 * <STMTTRN> é mais robusta que tentar usar um parser XML de verdade.
 */
export function parseOfx(text: string): ParsedBankLine[] {
  const lines: ParsedBankLine[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);

  for (const block of blocks) {
    const endIndex = block.search(/<\/STMTTRN>/i);
    const chunk = endIndex >= 0 ? block.slice(0, endIndex) : block;

    const get = (tag: string): string | null => {
      const m = chunk.match(new RegExp(`<${tag}>([^<\r\n]*)`, 'i'));
      return m ? m[1].trim() : null;
    };

    const dtPosted = get('DTPOSTED');
    const trnAmt = get('TRNAMT');
    if (!dtPosted || !trnAmt) continue;

    const year = dtPosted.slice(0, 4);
    const month = dtPosted.slice(4, 6);
    const day = dtPosted.slice(6, 8);

    lines.push({
      postedAt: `${year}-${month}-${day}`,
      description: [get('NAME'), get('MEMO')].filter(Boolean).join(' · ') || null,
      amount: Number(trnAmt),
      fitId: get('FITID'),
    });
  }

  return lines;
}

const CSV_HEADER_ALIASES: Record<string, 'date' | 'description' | 'amount'> = {
  data: 'date',
  date: 'date',
  descricao: 'description',
  historico: 'description',
  description: 'description',
  memo: 'description',
  lancamento: 'description',
  nome: 'description',
  detalhe: 'description',
  'tipo de transacao': 'description',
  valor: 'amount',
  amount: 'amount',
};

function normalizeHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}

function normalizeDate(value: unknown): string | null {
  if (typeof value === 'string') {
    const s = value.trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

function toAmount(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return null;
  let s = value.trim();
  const isBrazilianDecimal = /,\d{1,2}$/.test(s);
  if (isBrazilianDecimal) s = s.replace(/\./g, '').replace(',', '.');
  s = s.replace(/[^\d.-]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Planilha .xlsx/.xls de extrato (formato de célula real — datas aqui não são ambíguas). */
export function parseXlsx(buffer: Buffer): ParsedBankLine[] {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
  return rowsToLines(raw);
}

function rowsToLines(raw: Record<string, unknown>[]): ParsedBankLine[] {
  const result: ParsedBankLine[] = [];
  for (const row of raw) {
    let date: string | null = null;
    let description: string | null = null;
    let amount: number | null = null;

    for (const [header, value] of Object.entries(row)) {
      const field = CSV_HEADER_ALIASES[normalizeHeader(header)];
      if (field === 'date') {
        if (value instanceof Date) {
          date = `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
        } else {
          date = normalizeDate(value);
        }
      } else if (field === 'description') {
        // Extrato InfinitePay: "Tipo de transação", "Nome" e "Detalhe" juntos.
        const part = value != null ? String(value).trim() : '';
        if (part) description = description ? `${description} · ${part}` : part;
      } else if (field === 'amount') {
        amount = toAmount(value);
      }
    }

    if (date && amount != null) result.push({ postedAt: date, description, amount, fitId: null });
  }
  return result;
}

/**
 * CSV lido linha a linha, sem passar pelo sniffer de tipo do XLSX — um CSV
 * não carrega formato de célula, então "10/11/2026" é ambíguo (dia/mês ou
 * mês/dia?) e a biblioteca já chegou a "adivinhar" errado e reformatar a
 * data sozinha. Aqui a data é só texto, interpretada uma vez só pela
 * convenção brasileira dd/mm/aaaa.
 */
export function parseCsvText(text: string): ParsedBankLine[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const delimiter = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const splitLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (const char of line) {
      if (char === '"') inQuotes = !inQuotes;
      else if (char === delimiter && !inQuotes) {
        cells.push(current);
        current = '';
      } else {
        current += char;
      }
    }
    cells.push(current);
    return cells.map((c) => c.trim().replace(/^"|"$/g, ''));
  };

  const headers = splitLine(lines[0]).map(normalizeHeader);
  const rows: Record<string, unknown>[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitLine(line);
    const row: Record<string, unknown> = {};
    headers.forEach((h, i) => (row[h] = cells[i] ?? null));
    rows.push(row);
  }

  return rowsToLines(rows);
}
