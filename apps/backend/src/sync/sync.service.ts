import { Injectable } from '@nestjs/common';
import type { SyncPullRequest, SyncPushRequest, SyncPushResult } from '@pata-beer/shared-types';

/**
 * Fase 0: module scaffold only. The real push/pull implementation —
 * idempotency via sync_processed_event, per-aggregate apply logic, stock
 * ledger insert, cost_avg recalculation — lands in Fase 1 alongside the
 * first synced entities (sale, sale_item, sale_payment, stock_movement).
 * See plan §"Estratégia de sincronização offline-first".
 */
@Injectable()
export class SyncService {
  async push(_request: SyncPushRequest): Promise<SyncPushResult[]> {
    throw new Error('Not implemented yet — Fase 1');
  }

  async pull(_request: SyncPullRequest): Promise<unknown> {
    throw new Error('Not implemented yet — Fase 1');
  }
}
