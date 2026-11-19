import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

export interface BarcodeProductInfo {
  name: string;
  brand: string | null;
  quantity: string | null;
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Resposta da Open Food Facts (base pública e gratuita) → nome/marca/quantidade. */
export function parseOpenFoodFacts(body: unknown): BarcodeProductInfo | null {
  const b = body as { status?: number; product?: Record<string, unknown> };
  if (b?.status !== 1 || !b.product) return null;
  const name = text(b.product.product_name_pt) ?? text(b.product.product_name);
  if (!name) return null;
  return { name, brand: text(b.product.brands)?.split(',')[0].trim() ?? null, quantity: text(b.product.quantity) };
}

/** Resposta da Cosmos (Bluesoft — base brasileira paga, exige token) → nome/marca. */
export function parseCosmos(body: unknown): BarcodeProductInfo | null {
  const b = body as { description?: unknown; brand?: { name?: unknown } };
  const name = text(b?.description);
  if (!name) return null;
  return { name, brand: text(b.brand?.name), quantity: null };
}

const TIMEOUT_MS = 5000;

/**
 * Busca os dados de um produto pelo código de barras pra pré-preencher o
 * cadastro (item #7). Ordem: catálogo da própria loja (avisa duplicado) →
 * Cosmos, se COSMOS_TOKEN estiver no .env → Open Food Facts. Só o código de
 * barras sai da loja nessa consulta. Falha/timeout de serviço externo nunca
 * trava o cadastro: devolve "não encontrado".
 */
@Injectable()
export class BarcodeLookupService {
  private readonly logger = new Logger(BarcodeLookupService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly config: ConfigService,
  ) {}

  async lookup(storeId: string, raw: string) {
    const ean = raw.replace(/\D/g, '');
    if (!/^\d{8,14}$/.test(ean)) throw new BadRequestException('Código de barras inválido (8 a 14 dígitos)');

    const { rows } = await this.pool.query<{ id: string; name: string }>(
      `SELECT p.id, p.name FROM product p JOIN product_barcode b ON b.product_id = p.id
       WHERE p.store_id = $1 AND ltrim(b.barcode, '0') = ltrim($2, '0') AND p.deleted_at IS NULL LIMIT 1`,
      [storeId, ean],
    );
    if (rows[0]) return { barcode: ean, existing: rows[0], found: null, source: null };

    const token = this.config.get<string>('COSMOS_TOKEN');
    if (token) {
      const cosmos = await this.fetchJson(`https://api.cosmos.bluesoft.com.br/gtins/${ean}.json`, { 'X-Cosmos-Token': token });
      const info = cosmos ? parseCosmos(cosmos) : null;
      if (info) return { barcode: ean, existing: null, found: info, source: 'Cosmos' };
    }

    const off = await this.fetchJson(
      `https://world.openfoodfacts.org/api/v2/product/${ean}.json?fields=product_name,product_name_pt,brands,quantity`,
    );
    const info = off ? parseOpenFoodFacts(off) : null;
    return { barcode: ean, existing: null, found: info, source: info ? 'Open Food Facts' : null };
  }

  private async fetchJson(url: string, headers: Record<string, string> = {}): Promise<unknown | null> {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'pdv-erp/1.0', Accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      this.logger.warn(`Consulta de código de barras falhou: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }
}
