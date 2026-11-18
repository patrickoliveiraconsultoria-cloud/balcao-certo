import Anthropic from '@anthropic-ai/sdk';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ImportedPurchaseRow, PurchaseImportPreview } from '@pata-beer/shared-types';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

const IMAGE_MEDIA_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * Extracts a purchase invoice (cupom fiscal / nota em sulfite — the common
 * case here has no XML, just a photo or a scanned PDF) via Claude vision.
 * Always returned as a preview: the review screen (web) shows each row next
 * to the original image before anything is written — see
 * docs/ARCHITECTURE.md "fluxo de importação de nota por foto".
 */
@Injectable()
export class PurchaseImportService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly config: ConfigService,
  ) {}

  async extract(fileName: string, buffer: Buffer): Promise<{
    supplierNameGuess: string | null;
    invoiceNumber: string | null;
    totalValue: number | null;
    rows: Array<{ rawDescription: string; quantity: number; unitCost: number }>;
  }> {
    const apiKey = this.config.get<string>('ANTHROPIC_API_KEY');
    if (!apiKey) {
      throw new BadRequestException(
        'Importação de nota por foto/PDF precisa de ANTHROPIC_API_KEY configurada no .env do backend.',
      );
    }

    const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
    const client = new Anthropic({ apiKey });
    const model = this.config.get<string>('ANTHROPIC_MODEL') ?? 'claude-sonnet-5-5';

    // PDF input needs the beta document block (BetaBase64PDFBlock) + the
    // pdfs-2024-09-25 beta header; plain photos use the stable image block
    // shape, which the beta namespace also accepts.
    const documentBlock =
      extension === 'pdf'
        ? { type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: buffer.toString('base64') } }
        : {
            type: 'image' as const,
            source: {
              type: 'base64' as const,
              media_type: (IMAGE_MEDIA_TYPES[extension] ?? 'image/jpeg') as 'image/jpeg' | 'image/png' | 'image/webp',
              data: buffer.toString('base64'),
            },
          };

    const response = await client.beta.messages.create({
      model,
      max_tokens: 4096,
      betas: extension === 'pdf' ? ['pdfs-2024-09-25'] : undefined,
      messages: [
        {
          role: 'user',
          content: [
            documentBlock,
            {
              type: 'text',
              text:
                'Esta é uma nota de compra de mercadoria (cupom fiscal ou nota impressa de fornecedor, geralmente sem XML). Extraia o fornecedor, número da nota, cada item comprado (descrição exatamente como está escrita, quantidade, custo unitário) e o valor total da nota.',
            },
          ],
        },
      ],
      tools: [
        {
          name: 'extract_purchase',
          description: 'Registra os dados extraídos da nota de compra.',
          input_schema: {
            type: 'object',
            properties: {
              supplierName: { type: ['string', 'null'] },
              invoiceNumber: { type: ['string', 'null'] },
              totalValue: { type: ['number', 'null'] },
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    rawDescription: { type: 'string' },
                    quantity: { type: 'number' },
                    unitCost: { type: 'number' },
                  },
                  required: ['rawDescription', 'quantity', 'unitCost'],
                },
              },
            },
            required: ['items'],
          },
        },
      ],
      tool_choice: { type: 'tool', name: 'extract_purchase' },
    });

    const toolUse = response.content.find((block) => block.type === 'tool_use');
    if (!toolUse || toolUse.type !== 'tool_use') {
      throw new BadRequestException('A IA não conseguiu reconhecer itens nessa nota.');
    }

    const input = toolUse.input as {
      supplierName: string | null;
      invoiceNumber: string | null;
      totalValue: number | null;
      items: Array<{ rawDescription: string; quantity: number; unitCost: number }>;
    };

    return {
      supplierNameGuess: input.supplierName ?? null,
      invoiceNumber: input.invoiceNumber ?? null,
      totalValue: input.totalValue ?? null,
      rows: input.items.filter((i) => i.rawDescription?.trim()),
    };
  }

  async matchSupplier(storeId: string, nameGuess: string | null): Promise<string | null> {
    if (!nameGuess) return null;
    const { rows } = await this.pool.query<{ id: string }>(
      `SELECT id FROM supplier WHERE store_id = $1 AND similarity(name, $2) > 0.5 ORDER BY similarity(name, $2) DESC LIMIT 1`,
      [storeId, nameGuess],
    );
    return rows[0]?.id ?? null;
  }

  /**
   * Matches each extracted row to a product: first the per-supplier learned
   * alias (exact raw_description previously confirmed for this supplier),
   * then fuzzy name match against the catalog. Never auto-creates a
   * product — unmatched rows stay null for the review screen to resolve.
   */
  async matchItems(
    storeId: string,
    supplierId: string | null,
    rows: Array<{ rawDescription: string; quantity: number; unitCost: number }>,
  ): Promise<ImportedPurchaseRow[]> {
    const result: ImportedPurchaseRow[] = [];

    for (const row of rows) {
      let match: { id: string; name: string; confidence: number } | undefined;

      if (supplierId) {
        const { rows: aliasRows } = await this.pool.query<{ id: string; name: string }>(
          `SELECT p.id, p.name FROM supplier_product_alias a
           JOIN product p ON p.id = a.product_id
           WHERE a.supplier_id = $1 AND a.raw_description = $2`,
          [supplierId, row.rawDescription],
        );
        if (aliasRows[0]) match = { ...aliasRows[0], confidence: 1 };
      }

      if (!match) {
        const { rows: fuzzyRows } = await this.pool.query<{ id: string; name: string; similarity: number }>(
          `SELECT id, name, similarity(name, $2) AS similarity FROM product
           WHERE store_id = $1 AND similarity(name, $2) > 0.4
           ORDER BY similarity DESC LIMIT 1`,
          [storeId, row.rawDescription],
        );
        if (fuzzyRows[0]) match = { id: fuzzyRows[0].id, name: fuzzyRows[0].name, confidence: fuzzyRows[0].similarity };
      }

      result.push({
        rawDescription: row.rawDescription,
        quantity: row.quantity,
        unitCost: row.unitCost,
        matchedProductId: match?.id ?? null,
        matchedProductName: match?.name ?? null,
        matchConfidence: match?.confidence ?? null,
      });
    }

    return result;
  }

  async preview(fileName: string, buffer: Buffer, storeId: string): Promise<PurchaseImportPreview> {
    const extracted = await this.extract(fileName, buffer);
    const matchedSupplierId = await this.matchSupplier(storeId, extracted.supplierNameGuess);
    const rows = await this.matchItems(storeId, matchedSupplierId, extracted.rows);

    const sumRows = rows.reduce((sum, r) => sum + r.quantity * r.unitCost, 0);
    const warning =
      extracted.totalValue != null && Math.abs(sumRows - extracted.totalValue) / extracted.totalValue > 0.02
        ? `A soma dos itens (${sumRows.toFixed(2)}) não bate com o total da nota (${extracted.totalValue.toFixed(2)}) — confira antes de confirmar.`
        : null;

    return {
      supplierNameGuess: extracted.supplierNameGuess,
      matchedSupplierId,
      invoiceNumber: extracted.invoiceNumber,
      totalValue: extracted.totalValue,
      rows,
      warning,
    };
  }
}
