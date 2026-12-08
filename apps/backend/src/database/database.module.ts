import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';

export const PG_POOL = 'PG_POOL';
export const STORE_TIME_ZONE = process.env.STORE_TIME_ZONE ?? 'America/Sao_Paulo';

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new Pool({
          connectionString: config.get<string>('DATABASE_URL'),
          // "Hoje", "ontem" e datas dos relatórios no horário da loja. Sem isso o
          // servidor (em UTC) virava o dia às 21h de Brasília e o painel zerava.
          options: `-c TimeZone=${STORE_TIME_ZONE}`,
        }),
    },
  ],
  exports: [PG_POOL],
})
export class DatabaseModule {}
