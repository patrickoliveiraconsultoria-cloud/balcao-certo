import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateUserInput } from '@pata-beer/shared-types';
import bcrypt from 'bcryptjs';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service.js';
import { PG_POOL } from '../database/database.module.js';
import { isManagerRole } from './roles.js';

@Injectable()
export class UsersService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly audit: AuditService,
  ) {}

  async findAll(storeId: string) {
    const { rows } = await this.pool.query(
      `SELECT u.id, u.name, u.login, r.name AS "roleName", u.active,
              u.must_change_password AS "mustChangePassword", (u.pin_hash IS NOT NULL) AS "hasPin"
       FROM app_user u JOIN role r ON r.id = u.role_id
       WHERE u.store_id = $1 ORDER BY u.active DESC, u.name`,
      [storeId],
    );
    return rows;
  }

  async roles(storeId: string) {
    const { rows } = await this.pool.query<{ name: string }>(`SELECT name FROM role WHERE store_id = $1 ORDER BY name`, [storeId]);
    return rows.map((r) => r.name);
  }

  /**
   * Editar funcionário: nome, login, cargo, ativo, senha provisória (obriga a
   * trocar no próximo acesso) e PIN do caixa. "Excluir" = desativar: as vendas
   * antigas continuam ligadas a ele.
   */
  async update(
    storeId: string,
    id: string,
    dto: { name?: string; login?: string; roleName?: string; active?: boolean; password?: string; pin?: string | null },
    byUserId?: string,
  ) {
    const { rows: cur } = await this.pool.query<{ id: string }>(`SELECT id FROM app_user WHERE id = $1 AND store_id = $2`, [
      id,
      storeId,
    ]);
    if (!cur[0]) throw new NotFoundException('Usuário não encontrado');
    if (id === byUserId && (dto.active === false || (dto.roleName && !isManagerRole(dto.roleName)))) {
      throw new BadRequestException('Você não pode desativar nem tirar o acesso de gestão do seu próprio usuário.');
    }
    const sets: string[] = [];
    const vals: unknown[] = [id];
    const set = (col: string, v: unknown) => {
      vals.push(v);
      sets.push(col + ' = $' + vals.length);
    };
    if (dto.name !== undefined) set('name', dto.name.trim());
    if (dto.login !== undefined) set('login', dto.login.trim());
    if (dto.active !== undefined) set('active', dto.active);
    if (dto.roleName !== undefined) {
      const { rows: r } = await this.pool.query<{ id: string }>(`SELECT id FROM role WHERE store_id = $1 AND name = $2`, [
        storeId,
        dto.roleName,
      ]);
      if (!r[0]) throw new NotFoundException(`Cargo "${dto.roleName}" não encontrado`);
      set('role_id', r[0].id);
    }
    if (dto.password) {
      set('password_hash', await bcrypt.hash(dto.password, 10));
      set('must_change_password', true);
    }
    if (dto.pin !== undefined) set('pin_hash', dto.pin ? await bcrypt.hash(dto.pin, 10) : null);
    if (sets.length === 0) return { ok: true };
    try {
      await this.pool.query(`UPDATE app_user SET ${sets.join(', ')} WHERE id = $1`, vals);
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new BadRequestException('Já existe um usuário com esse login.');
      throw err;
    }
    // nunca senha/PIN no audit: só o que mudou.
    await this.audit.log({
      storeId,
      userId: byUserId,
      entityType: 'app_user',
      entityId: id,
      action: 'update',
      after: {
        name: dto.name,
        login: dto.login,
        roleName: dto.roleName,
        active: dto.active,
        password: dto.password ? 'redefinida' : undefined,
        pin: dto.pin === undefined ? undefined : dto.pin ? 'definido' : 'removido',
      },
    });
    return { ok: true };
  }

  /** Troca de senha feita no caixa (primeiro acesso): confere a atual e devolve o hash novo pro PDV. */
  async changePasswordFromTerminal(terminalId: string, userId: string, currentPassword: string, newPassword: string) {
    const { rows } = await this.pool.query<{ password_hash: string; store_id: string }>(
      `SELECT u.password_hash, u.store_id FROM app_user u JOIN terminal t ON t.store_id = u.store_id
       WHERE u.id = $1 AND t.id = $2 AND u.active`,
      [userId, terminalId],
    );
    if (!rows[0]) throw new NotFoundException('Usuário não encontrado');
    if (!(await bcrypt.compare(currentPassword, rows[0].password_hash))) throw new BadRequestException('A senha atual está errada');
    if (currentPassword === newPassword) throw new BadRequestException('A senha nova precisa ser diferente da provisória');
    const hash = await bcrypt.hash(newPassword, 10);
    await this.pool.query(`UPDATE app_user SET password_hash = $1, must_change_password = false WHERE id = $2`, [hash, userId]);
    await this.audit.log({
      storeId: rows[0].store_id,
      userId,
      entityType: 'app_user',
      entityId: userId,
      action: 'update',
      after: { field: 'password', via: 'caixa' },
    });
    return { passwordHash: hash };
  }

  /** O próprio usuário troca a senha do painel, confirmando a atual. */
  async changeOwnPassword(storeId: string, userId: string, currentPassword: string, newPassword: string) {
    const { rows } = await this.pool.query<{ password_hash: string; login: string }>(
      `SELECT password_hash, login FROM app_user WHERE id = $1 AND store_id = $2 AND active`,
      [userId, storeId],
    );
    if (!rows[0]) throw new NotFoundException('Usuário não encontrado');
    if (!(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
      throw new BadRequestException('A senha atual está errada');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException('A senha nova precisa ser diferente da atual');
    }
    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.pool.query(`UPDATE app_user SET password_hash = $1, must_change_password = false WHERE id = $2`, [passwordHash, userId]);
    // só registra que trocou — nunca a senha nem o hash.
    await this.audit.log({
      storeId,
      userId,
      entityType: 'app_user',
      entityId: userId,
      action: 'update',
      after: { login: rows[0].login, field: 'password' },
    });
    return { ok: true };
  }

  async create(storeId: string, dto: CreateUserInput, createdByUserId?: string) {
    const { rows: roleRows } = await this.pool.query<{ id: string }>(
      `SELECT id FROM role WHERE store_id = $1 AND name = $2`,
      [storeId, dto.roleName],
    );
    if (!roleRows[0]) throw new NotFoundException(`Papel "${dto.roleName}" não encontrado`);

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const pinHash = dto.pin ? await bcrypt.hash(dto.pin, 10) : null;

    const { rows } = await this.pool.query(
      `INSERT INTO app_user (store_id, name, login, password_hash, pin_hash, role_id, must_change_password)
       VALUES ($1, $2, $3, $4, $5, $6, true)
       RETURNING id, name, login`,
      [storeId, dto.name, dto.login, passwordHash, pinHash, roleRows[0].id],
    );
    // never put password_hash/pin_hash in the audit payload — only the identifying fields already returned.
    await this.audit.log({
      storeId,
      userId: createdByUserId,
      entityType: 'app_user',
      entityId: rows[0].id,
      action: 'create',
      after: { name: rows[0].name, login: rows[0].login, roleName: dto.roleName },
    });
    return rows[0];
  }
}
