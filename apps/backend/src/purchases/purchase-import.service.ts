import Anthropic from '@anthropic-ai/sdk';
import { BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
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

interface ExtractedRow {
  rawDescription: string;
  quantity: number;
  unitCost: number;
  unit?: string | null;
  barcode?: string | null;
  unitsPerPack?: number | null;
  lineTotal?: number | null;
}

interface ExtractedPurchase {
  supplierName: string | null;
  supplierDocument: string | null;
  supplierPhone: string | null;
  purchaseDate: string | null;
  paymentMethod: string | null;
  invoiceNumber: string | null;
  totalValue: number | null;
  items: ExtractedRow[];
}

const nullable = (type: 'string' | 'number') => ({ anyOf: [{ type }, { type: 'null' }] });

/** Schema da saída estruturada — a API garante JSON nesse formato. */
const PURCHASE_SCHEMA = {
  type: 'object',
  properties: {
    supplierName: nullable('string'),
    supplierDocument: nullable('string'),
    supplierPhone: nullable('string'),
    purchaseDate: nullable('string'),
    paymentMethod: nullable('string'),
    invoiceNumber: nullable('string'),
    totalValue: nullable('number'),
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          rawDescription: { type: 'string' },
          quantity: { type: 'number' },
          unitCost: { type: 'number' },
          unit: nullable('string'),
          barcode: nullable('string'),
          unitsPerPack: nullable('number'),
          lineTotal: nullable('number'),
        },
        required: ['rawDescription', 'quantity', 'unitCost', 'unit', 'barcode', 'unitsPerPack', 'lineTotal'],
        additionalProperties: false,
      },
    },
  },
  required: ['supplierName', 'supplierDocument', 'supplierPhone', 'purchaseDate', 'paymentMethod', 'invoiceNumber', 'totalValue', 'items'],
  additionalProperties: false,
} as const;

const EXTRACTION_PROMPT = `Esta é uma nota ou recibo de compra de mercadoria de uma adega/mercearia (cupom, DANFE, pedido ou comprovante impresso de fornecedor; geralmente sem XML, muitas vezes foto torta ou com dedos na frente).

Extraia:
- supplierName: o FORNECEDOR que vendeu (quem emitiu a nota). Não confunda com o cliente/comprador (a loja que recebeu a mercadoria). Se não der para saber, null.
- supplierDocument: CNPJ ou CPF do FORNECEDOR (só dígitos), se aparecer. Nunca o do cliente/comprador. Senão null.
- supplierPhone: telefone do fornecedor, se aparecer. Senão null.
- purchaseDate: data da nota no formato AAAA-MM-DD, se legível. Senão null.
- paymentMethod: forma de pagamento escrita na nota (ex.: "dinheiro", "pix", "cartão", "a prazo", "boleto"), ou null.
- invoiceNumber: número da nota, pedido, orçamento ou documento.
- totalValue: valor total da nota.
- items: cada linha de produto comprado, na ordem da nota:
  - rawDescription: descrição exatamente como está escrita (sem o código interno do fornecedor que vem antes do hífen, ex. "243-CHARUTO X" vira "CHARUTO X").
  - quantity: quantidade como está na nota (pode ser fracionada, ex. 0,50).
  - unitCost: valor unitário da nota (na mesma unidade da quantidade).
  - unit: unidade como está na nota (UN, CX, CAIX, PCTE, DISP, CART...) ou null.
  - barcode: código de barras (EAN, 8 a 14 dígitos) se a linha trouxer, senão null.
  - unitsPerPack: quantas unidades de VENDA NO BALCÃO vêm em 1 unidade da nota, lendo a descrição. A loja vende a menor embalagem fechada (maço, unidade, lata, garrafa, livreto, cartela...). Ex.: "C/10MCS" = 10; "C/10CIG C/10MCS" = caixa com 10 maços = 10 (não 100 cigarros); "C/ 05UNID" = 5; "C/12UNID" = 12; "C/ 24LIVR" = 24; "FARDO C/6" = 6. Se a nota já está por unidade (UN, sem "C/..."), 1. Se não der para saber, null.
  - lineTotal: valor total da linha como está na nota (quantidade x unitário), ou null se a nota não traz.
NÚMEROS: a nota é brasileira. Vírgula separa os centavos e ponto separa milhar: "58,00" = 58.00 (cinquenta e oito), "1.250,50" = 1250.50, "5,8" = 5.80. Nunca leia a vírgula como se não existisse ("58,00" NÃO é 5800 nem 580). Em recibo escrito à mão, confira: quantidade x unitário deve dar o total da linha, e a soma das linhas deve dar o total da nota.
TABELA EM GRADE (muito comum em recibo de distribuidora de bebidas/sucos/refrigerantes): as LINHAS são o produto/tamanho (ex.: "GARRAFA 900ML", "LATA 350ML", "PET 2L") e as COLUNAS, no cabeçalho, são os SABORES ou variações (ex.: LARANJA, UVA, MORANGO, LIMÃO). Cada célula preenchida é a quantidade daquele sabor naquele tamanho.
  - Gere UM item para CADA célula com quantidade (cada combinação tamanho + sabor), NUNCA some os sabores numa linha só.
  - rawDescription = tamanho + sabor (ex.: "GARRAFA 900ML LARANJA"), quantity = número da célula, unitCost = preço unitário daquela linha/tamanho (se a nota só trouxer o total da linha, divida pela soma das quantidades da linha).
  - Células vazias, com traço ou zero: ignore.
Ignore linhas de forma de pagamento, troco, descontos e totais. Não invente itens que não consegue ler.`;

/**
 * Tira da descrição da nota o texto de embalagem ("C/10MCS", "05UNID",
 * "C/ 24LIVR") antes de comparar com o cadastro — ele não existe no nome do
 * produto e só derrubava a semelhança.
 */
export function cleanNoteDescription(d: string): string {
  return d
    .toUpperCase()
    .replace(/\bC\/\s*\d+\s*[A-Z]*\b/g, ' ')
    .replace(/\b\d+(UNID|UN|MCS|BOX|LIVR|CIG|PCT|CX)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Vírgula lida errado ("58,00" virando 580): quando quantidade x unitário não
 * bate com o total da linha, confia no total da linha — mas só se isso deixa
 * a soma mais perto do total da nota (ou se a nota não tem total legível).
 */
export function fixMisreadValues<T extends { quantity: number; unitCost: number; lineTotal?: number | null }>(rows: T[], noteTotal: number | null): T[] {
  const fixed = rows.map((r) => {
    if (!r.lineTotal || !(r.lineTotal > 0) || !(r.quantity > 0)) return r;
    const product = r.quantity * r.unitCost;
    if (Math.abs(product - r.lineTotal) <= Math.max(0.05, r.lineTotal * 0.01)) return r;
    return { ...r, unitCost: Math.round((r.lineTotal / r.quantity) * 10000) / 10000 };
  });
  if (noteTotal == null || !(noteTotal > 0)) return fixed;
  const sum = (list: T[]) => list.reduce((s, r) => s + r.quantity * r.unitCost, 0);
  return Math.abs(sum(fixed) - noteTotal) <= Math.abs(sum(rows) - noteTotal) ? fixed : rows;
}

/** Abaixo disso o produto não é pré-selecionado; entre isso e CONFIDENT a tela pede "confira". */
const MIN_SIMILARITY = 0.45;

const normalizeBarcode = (v: string | null | undefined) => {
  const digits = (v ?? '').replace(/\D/g, '');
  return /^\d{8,14}$/.test(digits) ? digits : null;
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
  private readonly logger = new Logger(PurchaseImportService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly config: ConfigService,
  ) {}

  async extract(fileName: string, buffer: Buffer): Promise<{
    supplierNameGuess: string | null;
    supplierDocumentGuess: string | null;
    supplierPhoneGuess: string | null;
    purchaseDateGuess: string | null;
    paymentHint: string | null;
    invoiceNumber: string | null;
    totalValue: number | null;
    rows: ExtractedRow[];
  }> {
    // Tolera variável colada com sujeira: espaço/quebra de linha ou outra
    // variável grudada na mesma linha ("sk-ant-... ANTHROPIC_MODEL=...").
    const apiKey = this.config
      .get<string>('ANTHROPIC_API_KEY')
      ?.replace(/\s+[A-Z][A-Z0-9_]*=[\s\S]*$/, '')
      .replace(/\s+/g, '');
    if (!apiKey) {
      throw new BadRequestException(
        'Importação de nota por foto/PDF precisa de ANTHROPIC_API_KEY configurada no .env do backend.',
      );
    }

    const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
    const client = new Anthropic({ apiKey });
    const model = this.config.get<string>('ANTHROPIC_MODEL')?.trim() || 'claude-sonnet-5-5';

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

    // Saída estruturada (output_config.format): os modelos atuais (Sonnet 5.5,
    // Opus 5.5...) recusam tool_choice forçado com 400 — era isso que fazia a
    // leitura de nota falhar sempre. O SDK instalado (0.32) ainda não tipa
    // output_config, por isso o cast; a API valida o JSON contra o schema.
    const request = {
      model,
      max_tokens: 16000,
      betas: extension === 'pdf' ? ['pdfs-2024-09-25'] : undefined,
      output_config: { format: { type: 'json_schema', schema: PURCHASE_SCHEMA } },
      messages: [
        {
          role: 'user',
          content: [documentBlock, { type: 'text', text: EXTRACTION_PROMPT }],
        },
      ],
    };
    let response: unknown;
    try {
      response = await client.beta.messages.create(request as unknown as Parameters<typeof client.beta.messages.create>[0]);
    } catch (err) {
      throw this.friendlyAiError(err, buffer.length);
    }
    const message = response as unknown as { stop_reason: string; content: Array<{ type: string; text?: string }> };

    if (message.stop_reason === 'refusal') {
      throw new BadRequestException('A IA recusou ler essa imagem. Tente outra foto da nota.');
    }
    if (message.stop_reason === 'max_tokens') {
      throw new BadRequestException('A nota tem itens demais para ler de uma vez. Envie em partes (uma foto por página).');
    }
    const text = message.content.find((b) => b.type === 'text')?.text;
    let input: ExtractedPurchase;
    try {
      input = JSON.parse(text ?? '');
    } catch {
      throw new BadRequestException('A IA não conseguiu reconhecer itens nessa nota.');
    }

    const doc = (input.supplierDocument ?? '').replace(/\D/g, '');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(input.purchaseDate ?? '') ? input.purchaseDate : null;
    return {
      supplierNameGuess: input.supplierName ?? null,
      supplierDocumentGuess: doc.length === 11 || doc.length === 14 ? doc : null,
      supplierPhoneGuess: input.supplierPhone ?? null,
      purchaseDateGuess: date,
      paymentHint: input.paymentMethod ?? null,
      invoiceNumber: input.invoiceNumber ?? null,
      totalValue: input.totalValue ?? null,
      rows: fixMisreadValues(
        (input.items ?? []).filter((i) => i.rawDescription?.trim() && i.quantity > 0),
        input.totalValue ?? null,
      ).map(({ lineTotal: _lineTotal, ...i }) => ({ ...i, barcode: normalizeBarcode(i.barcode) })),
    };
  }

  /**
   * Erro da IA vira mensagem que o lojista entende (antes chegava como
   * "Internal server error"). O detalhe técnico vai para o log do servidor.
   */
  private friendlyAiError(err: unknown, bytes: number): Error {
    const status = (err as { status?: number })?.status;
    const cause = (err as { cause?: unknown })?.cause;
    const causeMsg = cause instanceof Error ? `${cause.name}: ${cause.message}` : cause ? String(cause) : '';
    // Nunca deixar a chave aparecer em mensagem ou log (o erro do fetch repete o valor do cabeçalho).
    const detail = [err instanceof Error ? `${err.name}: ${err.message}` : String(err), causeMsg]
      .filter(Boolean)
      .join(' | ')
      .replace(/sk-ant-[\w-]+/g, 'sk-ant-***')
      .replace(/ANTHROPIC_[A-Z_]+=\S*/g, '***');
    const headerProblem = /header/i.test(causeMsg);
    this.logger.error(`Leitura de nota falhou (status ${status ?? '-'}, ${Math.round(bytes / 1024)} KB): ${detail}`);
    const lower = detail.toLowerCase();
    if (lower.includes('credit balance') || lower.includes('billing')) {
      return new ServiceUnavailableException('Os créditos da IA que lê as notas acabaram. Avise o suporte para recarregar.');
    }
    if (status === 401 || status === 403) {
      return new ServiceUnavailableException('A chave da IA que lê as notas está inválida no servidor. Avise o suporte.');
    }
    if (status === 429 || status === 529 || (status ?? 0) >= 500) {
      return new ServiceUnavailableException('A IA que lê as notas está ocupada agora. Tente de novo em 1 minuto.');
    }
    if (status === 413 || lower.includes('image') || lower.includes('too large') || lower.includes('exceeds')) {
      return new BadRequestException('A foto não pôde ser lida (grande demais ou formato diferente). Tire outra foto ou envie em JPG/PDF.');
    }
    if (!status && headerProblem) {
      return new ServiceUnavailableException(
        'A chave da IA que lê as notas está mal configurada no servidor (variável ANTHROPIC_API_KEY com texto a mais). Avise o suporte.',
      );
    }
    if (!status) {
      return new ServiceUnavailableException('Não foi possível falar com a IA que lê as notas. Tente de novo em 1 minuto; se repetir, avise o suporte.');
    }
    return new BadRequestException(`Não foi possível ler a nota (erro ${status}). Tente outra foto; se continuar, avise o suporte.`);
  }

  async matchSupplier(storeId: string, nameGuess: string | null, documentGuess?: string | null): Promise<string | null> {
    // CNPJ/CPF identifica o fornecedor com certeza; o nome é só aproximação.
    if (documentGuess) {
      const { rows } = await this.pool.query<{ id: string }>(
        `SELECT id FROM supplier WHERE store_id = $1 AND regexp_replace(coalesce(document, ''), '\\D', '', 'g') = $2 LIMIT 1`,
        [storeId, documentGuess],
      );
      if (rows[0]) return rows[0].id;
    }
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
    rows: ExtractedRow[],
  ): Promise<ImportedPurchaseRow[]> {
    const result: ImportedPurchaseRow[] = [];

    for (const row of rows) {
      let match: { id: string; name: string; confidence: number } | undefined;
      let remembered: { units_per_pack: string | null } | undefined;

      // Código de barras na nota é a identificação mais segura (zeros à esquerda são só preenchimento).
      if (row.barcode) {
        const { rows: byBarcode } = await this.pool.query<{ id: string; name: string }>(
          `SELECT p.id, p.name FROM product p JOIN product_barcode b ON b.product_id = p.id
           WHERE p.store_id = $1 AND p.deleted_at IS NULL AND ltrim(b.barcode, '0') = ltrim($2, '0') LIMIT 1`,
          [storeId, row.barcode],
        );
        if (byBarcode[0]) match = { ...byBarcode[0], confidence: 1 };
      }

      // Já lançado antes deste fornecedor: mesma descrição (ignorando maiúsculas/espaços)
      // ou quase igual (a IA às vezes escreve um pouco diferente de uma nota para outra).
      if (supplierId) {
        const { rows: aliasRows } = await this.pool.query<{ id: string; name: string; units_per_pack: string | null; sim: number }>(
          `SELECT p.id, p.name, a.units_per_pack,
                  CASE WHEN regexp_replace(upper(a.raw_description), '[^[:alnum:]]', '', 'g') = regexp_replace(upper($2), '[^[:alnum:]]', '', 'g')
                       THEN 1 ELSE similarity(upper(a.raw_description), upper($2)) END AS sim
           FROM supplier_product_alias a
           JOIN product p ON p.id = a.product_id AND p.deleted_at IS NULL
           WHERE a.supplier_id = $1
           ORDER BY sim DESC LIMIT 1`,
          [supplierId, row.rawDescription],
        );
        const a = aliasRows[0];
        if (a && Number(a.sim) >= 0.9) {
          if (!match) match = { id: a.id, name: a.name, confidence: 1 };
          if (match.id === a.id) remembered = a;
        }
      }

      if (!match) {
        const { rows: fuzzyRows } = await this.pool.query<{ id: string; name: string; similarity: number }>(
          `SELECT id, name, similarity(name, $2) AS similarity FROM product
           WHERE store_id = $1 AND deleted_at IS NULL AND active AND similarity(name, $2) > $3
           ORDER BY similarity DESC LIMIT 1`,
          [storeId, cleanNoteDescription(row.rawDescription), MIN_SIMILARITY],
        );
        if (fuzzyRows[0]) match = { id: fuzzyRows[0].id, name: fuzzyRows[0].name, confidence: Number(fuzzyRows[0].similarity) };
      }

      // Custo atual do produto no cadastro: a tela compara com o custo da nota
      // já convertido por embalagem e avisa quando destoa (produto ou embalagem errados).
      let catalogUnitCost: number | null = null;
      if (match) {
        const { rows: costRows } = await this.pool.query<{ cost_last: string }>(`SELECT cost_last FROM product WHERE id = $1`, [match.id]);
        const c = Number(costRows[0]?.cost_last);
        catalogUnitCost = c > 0 ? c : null;
      }
      // Embalagem: a que foi confirmada da última vez para este fornecedor vale mais que a lida agora.
      const rememberedPack = Number(remembered?.units_per_pack);
      const unitsPerPack = rememberedPack > 0 ? rememberedPack : row.unitsPerPack && row.unitsPerPack > 0 ? row.unitsPerPack : null;

      result.push({
        rawDescription: row.rawDescription,
        quantity: row.quantity,
        unitCost: row.unitCost,
        unit: row.unit ?? null,
        barcode: row.barcode ?? null,
        unitsPerPack,
        catalogUnitCost,
        matchedProductId: match?.id ?? null,
        matchedProductName: match?.name ?? null,
        matchConfidence: match?.confidence ?? null,
        rememberedFromSupplier: !!remembered,
      });
    }

    return result;
  }

  async preview(fileName: string, buffer: Buffer, storeId: string): Promise<PurchaseImportPreview> {
    const extracted = await this.extract(fileName, buffer);
    const matchedSupplierId = await this.matchSupplier(storeId, extracted.supplierNameGuess, extracted.supplierDocumentGuess);
    const rows = await this.matchItems(storeId, matchedSupplierId, extracted.rows);

    const sumRows = rows.reduce((sum, r) => sum + r.quantity * r.unitCost, 0);
    const warning =
      extracted.totalValue != null && Math.abs(sumRows - extracted.totalValue) / extracted.totalValue > 0.02
        ? `A soma dos itens (${sumRows.toFixed(2)}) não bate com o total da nota (${extracted.totalValue.toFixed(2)}) — confira antes de confirmar.`
        : null;

    return {
      supplierNameGuess: extracted.supplierNameGuess,
      supplierDocumentGuess: extracted.supplierDocumentGuess,
      supplierPhoneGuess: extracted.supplierPhoneGuess,
      purchaseDateGuess: extracted.purchaseDateGuess,
      paymentHint: extracted.paymentHint,
      matchedSupplierId,
      invoiceNumber: extracted.invoiceNumber,
      totalValue: extracted.totalValue,
      rows,
      warning,
    };
  }
}
