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
  'cod. barras': 'barcode',
  'cod barras': 'barcode',
  ean: 'barcode',
  gtin: 'barcode',
  barcode: 'barcode',
  custo: 'costLast',
  'preco de custo': 'costLast',
  'custo unitario': 'costLast',
  'valor de custo': 'costLast',
  'valor custo': 'costLast',
  'preco custo': 'costLast',
  cost: 'costLast',
  venda: 'priceSale',
  'preco de venda': 'priceSale',
  'preco venda': 'priceSale',
  'valor de venda': 'priceSale',
  'valor venda': 'priceSale',
  preco: 'priceSale',
  price: 'priceSale',
  unidade: 'unit',
  un: 'unit',
  unit: 'unit',
  categoria: 'categoryName',
  category: 'categoryName',
  grupo: 'categoryName',
};

function normalizeHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // remove accents
    .trim()
    .toLowerCase();
}

/**
 * Accepts numbers from .xlsx cells as-is and Brazilian-formatted text from
 * CSVs ("4,29", "1.015,50", "R$ 7,00"). When a comma is present it is the
 * decimal separator and dots are thousands separators.
 */
function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return null;
  let cleaned = value.replace(/[^\d,.-]/g, '');
  if (!cleaned) return null;
  if (cleaned.includes(',')) cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Only real EAN/GTIN codes (8-14 digits); placeholders like "SEM GTIN" become null. */
function toBarcode(value: unknown): string | null {
  if (value == null) return null;
  const digits = String(value).trim();
  return /^\d{8,14}$/.test(digits) ? digits : null;
}

function toText(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

@Injectable()
export class ImportService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly config: ConfigService,
  ) {}

  /** Parses .xlsx/.xls/.csv — the file's exact column order doesn't matter, only the header names do. */
  parseSpreadsheet(buffer: Buffer): ImportedProductRow[] {
    // raw: true keeps CSV cells as text — otherwise SheetJS reads the
    // decimal comma in "4,29" as a thousands separator (→ 429). Real
    // .xlsx numeric cells are unaffected and still arrive as numbers.
    const workbook = XLSX.read(buffer, { type: 'buffer', raw: true });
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
        const name = toText(mapped.name);
        if (!name) return null;

        return {
          name,
          sku: toText(mapped.sku),
          barcode: toBarcode(mapped.barcode),
          costLast: toNumber(mapped.costLast),
          priceSale: toNumber(mapped.priceSale),
          unit: toText(mapped.unit) ?? 'un',
          categoryName: toText(mapped.categoryName),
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

    // Saída estruturada em vez de tool_choice forçado (recusado com 400 pelos
    // modelos atuais). O SDK instalado ainda não tipa output_config — cast.
    const nullable = (type: 'string' | 'number') => ({ anyOf: [{ type }, { type: 'null' }] });
    const schema = {
      type: 'object',
      properties: {
        products: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              sku: nullable('string'),
              barcode: nullable('string'),
              costLast: nullable('number'),
              priceSale: nullable('number'),
              unit: nullable('string'),
            },
            required: ['name', 'sku', 'barcode', 'costLast', 'priceSale', 'unit'],
            additionalProperties: false,
          },
        },
      },
      required: ['products'],
      additionalProperties: false,
    };
    const request = {
      model,
      max_tokens: 16000,
      output_config: { format: { type: 'json_schema', schema } },
      messages: [
        {
          role: 'user',
          content: `Texto extraído de uma lista de preços / catálogo de produtos em PDF. Extraia cada produto listado.\n\n${text.slice(0, 15000)}`,
        },
      ],
    };
    const response = (await client.messages.create(
      request as unknown as Parameters<typeof client.messages.create>[0],
    )) as unknown as { stop_reason: string; content: Array<{ type: string; text?: string }> };

    if (response.stop_reason === 'refusal') {
      throw new BadRequestException('A IA recusou ler esse PDF.');
    }
    let input: { products: ImportedProductRow[] };
    try {
      input = JSON.parse(response.content.find((b) => b.type === 'text')?.text ?? '');
    } catch {
      throw new BadRequestException('A IA não retornou produtos reconhecíveis desse PDF.');
    }
    return (input.products ?? []).filter((p) => p.name?.trim());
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
          // Leading zeros are GTIN padding: "070330909229" (UPC-A) and the
          // "70330909229" stored by older imports are the same code.
          `SELECT p.id, p.name FROM product p JOIN product_barcode b ON b.product_id = p.id
           WHERE p.store_id = $1 AND ltrim(b.barcode, '0') = ltrim($2, '0')
           ORDER BY (b.barcode = $2) DESC LIMIT 1`,
          [storeId, row.barcode],
        );
        match = byBarcode[0];
      } else {
        // Exact (case-insensitive) name first: near-identical names like
        // "51 ICE KIWI LN" / "51 ICE MELANCIA LN" can clear the fuzzy bar
        // and would otherwise be merged into the wrong product.
        const { rows: byName } = await this.pool.query<{ id: string; name: string }>(
          `SELECT id, name FROM product WHERE store_id = $1
             AND (lower(name) = lower($2) OR similarity(name, $2) > 0.7)
           ORDER BY (lower(name) = lower($2)) DESC, similarity(name, $2) DESC LIMIT 1`,
          [storeId, row.name],
        );
        match = byName[0];
      }

      result.push({ ...row, matchedProductId: match?.id ?? null, matchedProductName: match?.name ?? null });
    }
    return result;
  }

  /**
   * Creates new products or updates matched ones (cost/price/category, plus
   * the barcode when the product has none yet). Never moves a barcode that
   * already belongs to another product. Categories are matched by name
   * (case-insensitive) and created when missing.
   */
  async confirm(storeId: string, input: ConfirmImportInput) {
    let created = 0;
    let updated = 0;
    const categoryIds = new Map<string, string>();

    const resolveCategory = async (name: string | null | undefined): Promise<string | null> => {
      const trimmed = name?.trim();
      if (!trimmed) return null;
      const key = trimmed.toLowerCase();
      const cached = categoryIds.get(key);
      if (cached) return cached;

      const { rows: existing } = await this.pool.query<{ id: string }>(
        `SELECT id FROM product_category WHERE store_id = $1 AND lower(name) = $2 ORDER BY id LIMIT 1`,
        [storeId, key],
      );
      const id =
        existing[0]?.id ??
        (
          await this.pool.query<{ id: string }>(
            `INSERT INTO product_category (store_id, name) VALUES ($1, $2) RETURNING id`,
            [storeId, trimmed],
          )
        ).rows[0].id;
      categoryIds.set(key, id);
      return id;
    };

    for (const row of input.rows) {
      const categoryId = await resolveCategory(row.categoryName);
      let productId: string;

      if (row.matchedProductId) {
        await this.pool.query(
          `UPDATE product SET
             cost_last = COALESCE($3, cost_last),
             price_sale = COALESCE($4, price_sale),
             category_id = COALESCE($5, category_id),
             version = version + 1, updated_at = now()
           WHERE store_id = $1 AND id = $2`,
          [storeId, row.matchedProductId, row.costLast, row.priceSale, categoryId],
        );
        productId = row.matchedProductId;
        updated++;
      } else {
        const { rows: inserted } = await this.pool.query<{ id: string }>(
          `INSERT INTO product (store_id, sku, name, category_id, unit, cost_last, cost_avg, price_sale)
           VALUES ($1, $2, $3, $4, $5, $6, $6, $7) RETURNING id`,
          [storeId, row.sku ?? null, row.name, categoryId, row.unit ?? 'un', row.costLast ?? 0, row.priceSale ?? 0],
        );
        productId = inserted[0].id;
        created++;
      }

      if (row.barcode) {
        // Repairs barcodes saved without their leading zeros by older imports,
        // so the scanner (which sends the full code) finds the product again.
        await this.pool.query(
          `UPDATE product_barcode SET barcode = $2
           WHERE product_id = $1 AND barcode <> $2 AND ltrim(barcode, '0') = ltrim($2, '0')
             AND NOT EXISTS (SELECT 1 FROM product_barcode WHERE barcode = $2)`,
          [productId, row.barcode],
        );
        await this.pool.query(
          `INSERT INTO product_barcode (product_id, barcode, is_primary)
           SELECT $1, $2, NOT EXISTS (SELECT 1 FROM product_barcode WHERE product_id = $1)
           ON CONFLICT (barcode) DO NOTHING`,
          [productId, row.barcode],
        );
      }
    }

    return { created, updated };
  }
}
