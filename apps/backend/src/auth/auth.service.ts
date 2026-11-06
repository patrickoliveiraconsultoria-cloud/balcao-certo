import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

export interface AuthenticatedUser {
  sub: string;
  storeId: string;
  role: string;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly jwt: JwtService,
  ) {}

  async login(login: string, password: string): Promise<{ accessToken: string }> {
    const { rows } = await this.pool.query<{
      id: string;
      store_id: string;
      password_hash: string;
      role_name: string;
      active: boolean;
    }>(
      `SELECT u.id, u.store_id, u.password_hash, r.name AS role_name, u.active
       FROM app_user u
       JOIN role r ON r.id = u.role_id
       WHERE u.login = $1`,
      [login],
    );

    const user = rows[0];
    if (!user || !user.active) {
      throw new UnauthorizedException('Credenciais inválidas');
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      throw new UnauthorizedException('Credenciais inválidas');
    }

    const payload: AuthenticatedUser = {
      sub: user.id,
      storeId: user.store_id,
      role: user.role_name,
    };

    return { accessToken: await this.jwt.signAsync(payload) };
  }
}
