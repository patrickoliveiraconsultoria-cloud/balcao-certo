import Anthropic from '@anthropic-ai/sdk';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ConfirmImportInput, ImportedProductRow } from '@pata-beer/shared-types';
// pdf-parse has no ESM/CJS default-export issue (unlike bcryptjs/express —
// see auth.service.ts and main.ts) because we only call the named function.
import pdfParse from 'pdf-parse';
import type { Pool } from 'pg';
import * as XLSX from 'xlsx';
import { PG_POOL } from '../database/database.module.js';

const HEADER_ALIASES: Record<string, keyof ImportedProductRow | 'skip'> = {
  nome: 'name',
  produto: 'name',
  descricao: 'name',
  name: 'name',
  sku: 'sku',
  codigo: 'sku',
  'codigo de barras': 'barcode',
  ean: 'barcode',
  barcode: 'barcode',
  custo: 'costLast',
  'preco de custo': 'costLast',
  'custo unitario': 'costLast',
  cost: 'costLast',
  venda: 'priceSale',
  'preco de venda': 'priceSale',
  'preco venda': 'priceSale',
  preco: 'priceSale',
  price: 'priceSale',
  unidade: 'unit',
  un: 'unit',
  unit: 'unit',
};

function normalizeHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // remove accents
    .trim()
    .toLowerCase();
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[^\d,.-]/g, '').replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

@Injectable()
export class ImportService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly config: ConfigService,
  ) {}

  /** Parses .xlsx/.xls/.csv — the file's exact column order doesn't matter, only the header names do. */
  parseSpreadsheet(buffer: Buffer): ImportedProductRow[] {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });

    if (raw.length === 0) {
      throw new BadRequestException('A planilha está vazia ou não pôde ser lida.');
    }

    return raw
      .map((row): ImportedProductRow | null => {
        const mapped: Partial<Record<keyof ImportedProductRow, unknown>> = {};
        for (const [header, value] of Object.entries(row)) {
          const field = HEADER_ALIASES[normalizeHeader(header)];
          if (field && field !== 'skip') mapped[field] = value;
        }
        if (!mapped.name || typeof mapped.name !== 'string') return null;

        return {
          name: mapped.name,
          sku: mapped.sku != null ? String(mapped.sku) : null,
          barcode: mapped.barcode != null ? String(mapped.barcode) : null,
          costLast: toNumber(mapped.costLast),
          priceSale: toNumber(mapped.priceSale),
          unit: mapped.unit != null ? String(mapped.unit) : 'un',
        };
      })
      .filter((row): row is ImportedProductRow => row !== null);
  }

  /**
   * PDFs (price lists, catalogs) rarely have clean tabular text — extracts
   * the raw text and asks Claude to structure it. Always returned as a
   * preview, never auto-committed (see products.controller.ts /import vs
   * /import/confirm — same "human review required" rule as the planned
   * photo-invoice OCR flow in docs/ARCHITECTURE.md).
   */
  async parsePdf(buffer: Buffer): Promise<ImportedProductRow[]> {
    const apiKey = this.config.get<string>('ANTHROPIC_API_KEY');
    if (!apiKey) {
      throw new BadRequestException(
        'Importação de PDF precisa de ANTHROPIC_API_KEY configurada no .env do backend.',
      );
    }

    const { text } = await pdfParse(buffer);
    if (!text.trim()) {
      throw new BadRequestException('Não foi possível extrair texto do PDF (pode ser um PDF escaneado/imagem).');
    }

    const client = new Anthropic({ apiKey });
    const model = this.config.get<string>('ANTHROPIC_MODEL') ?? 'claude-sonnet-5-5';

    const response = await client.messages.create({
      model,
      max_tokens: 4096,
      messages: [
        {
          role: 'user',
          content: `Texto extraído de uma lista de preços / catálogo de produtos em PDF. Extraia cada produto listado.\n\n${text.slice(0, 15000)}`,
        },
      ],
      tools: [
        {
          name: 'extract_products',
          description: 'Registra a lista de produtos extraídos do texto.',
          input_schema: {
            type: 'object',
            properties: {
              products: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    sku: { type: ['string', 'null'] },
                    barcode: { type: ['string', 'null'] },
                    costLast: { type: ['number', 'null'] },
                    priceSale: { type: ['number', 'null'] },
                    unit: { type: ['string', 'null'] },
                  },
                  required: ['name'],
                },
              },
            },
            required: ['products'],
          },
        },
      ],
      tool_choice: { type: 'tool', name: 'extract_products' },
    });

    const toolUse = response.content.find((block) => block.type === 'tool_use');
    if (!toolUse || toolUse.type !== 'tool_use') {
      throw new BadRequestException('A IA não retornou produtos reconhecíveis desse PDF.');
    }

    const input = toolUse.input as { products: ImportedProductRow[] };
    return input.products.filter((p) => p.name?.trim());
  }

  /**
   * Enriches parsed rows with a match against the existing catalog.
   * Barcode is the authoritative identifier: a row that HAS a barcode but
   * doesn't match anything is a different/new product, full stop — it
   * never falls through to fuzzy name matching (that previously merged
   * "Guaraná Lata 350ml" into an existing "Coca-Cola Lata 350ml" just
   * because both share "Lata 350ml"). Fuzzy name matching only runs for
   * rows that never had a barcode to begin with (plain spreadsheets with
   * no EAN/SKU column), and only above a conservative similarity bar.
   */
  async matchExisting(storeId: string, rows: ImportedProductRow[]): Promise<ImportedProductRow[]> {
    const result: ImportedProductRow[] = [];
    for (const row of rows) {
      let match: { id: string; name: string } | undefined;

      if (row.barcode) {
        const { rows: byBarcode } = await this.pool.query<{ id: string; name: string }>(
          `SELECT p.id, p.name FROM product p JOIN product_barcode b ON b.product_id = p.id
           WHERE p.store_id = $1 AND b.barcode = $2`,
          [storeId, row.barcode],
        );
        match = byBarcode[0];
      } else {
        const { rows: byName } = await this.pool.query<{ id: string; name: string }>(
          `SELECT id, name FROM product WHERE store_id = $1 AND similarity(name, $2) > 0.7
           ORDER BY similarity(name, $2) DESC LIMIT 1`,
          [storeId, row.name],
        );
        match = byName[0];
      }

      result.push({ ...row, matchedProductId: match?.id ?? null, matchedProductName: match?.name ?? null });
    }
    return result;
  }

  /** Creates new products or updates cost/price on matched ones. Never touches barcodes already on another product. */
  async confirm(storeId: string, input: ConfirmImportInput) {
    let created = 0;
    let updated = 0;

    for (const row of input.rows) {
      if (row.matchedProductId) {
        await this.pool.query(
          `UPDATE product SET
             cost_last = COALESCE($3, cost_last),
             price_sale = COALESCE($4, price_sale),
             version = version + 1, updated_at = now()
           WHERE store_id = $1 AND id = $2`,
          [storeId, row.matchedProductId, row.costLast, row.priceSale],
        );
        updated++;
      } else {
        const { rows: inserted } = await this.pool.query<{ id: string }>(
          `INSERT INTO product (store_id, sku, name, unit, cost_last, cost_avg, price_sale)
           VALUES ($1, $2, $3, $4, $5, $5, $6) RETURNING id`,
          [storeId, row.sku ?? null, row.name, row.unit ?? 'un', row.costLast ?? 0, row.priceSale ?? 0],
        );
        if (row.barcode) {
          await this.pool.query(
            `INSERT INTO product_barcode (product_id, barcode, is_primary) VALUES ($1, $2, true)
             ON CONFLICT (barcode) DO NOTHING`,
            [inserted[0].id, row.barcode],
          );
        }
        created++;
      }
    }

    return { created, updated };
  }
}
