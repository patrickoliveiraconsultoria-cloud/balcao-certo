import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

declare module 'express' {
  interface Request {
    terminalId?: string;
  }
}

/**
 * Terminals sync unattended in the background, so they can't carry a
 * short-lived user JWT — they authenticate with their own long-lived
 * api_key (header X-Terminal-Id / X-Terminal-Key), issued once when the
 * terminal is registered (see TerminalsService.create).
 */
@Injectable()
export class TerminalAuthGuard implements CanActivate {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const terminalId = request.headers['x-terminal-id'];
    const terminalKey = request.headers['x-terminal-key'];

    if (typeof terminalId !== 'string' || typeof terminalKey !== 'string') {
      throw new UnauthorizedException('Credenciais do terminal ausentes');
    }

    const { rows } = await this.pool.query<{ api_key: string | null }>(
      `SELECT api_key FROM terminal WHERE id = $1`,
      [terminalId],
    );

    if (!rows[0] || rows[0].api_key !== terminalKey) {
      throw new UnauthorizedException('Credenciais do terminal inválidas');
    }

    request.terminalId = terminalId;
    return true;
  }
}
