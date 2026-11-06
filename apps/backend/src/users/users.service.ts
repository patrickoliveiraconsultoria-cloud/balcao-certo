import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateUserInput } from '@pata-beer/shared-types';
import bcrypt from 'bcryptjs';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

@Injectable()
export class UsersService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findAll(storeId: string) {
    const { rows } = await this.pool.query(
      `SELECT u.id, u.name, u.login, r.name AS "roleName", u.active
       FROM app_user u JOIN role r ON r.id = u.role_id
       WHERE u.store_id = $1 ORDER BY u.name`,
      [storeId],
    );
    return rows;
  }

  async create(storeId: string, dto: CreateUserInput) {
    const { rows: roleRows } = await this.pool.query<{ id: string }>(
      `SELECT id FROM role WHERE store_id = $1 AND name = $2`,
      [storeId, dto.roleName],
    );
    if (!roleRows[0]) throw new NotFoundException(`Papel "${dto.roleName}" não encontrado`);

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const pinHash = dto.pin ? await bcrypt.hash(dto.pin, 10) : null;

    const { rows } = await this.pool.query(
      `INSERT INTO app_user (store_id, name, login, password_hash, pin_hash, role_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, login`,
      [storeId, dto.name, dto.login, passwordHash, pinHash, roleRows[0].id],
    );
    return rows[0];
  }
}
