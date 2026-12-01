import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Painel web e PDV rodam em origens diferentes do backend. Na nuvem,
  // CORS_ORIGINS lista quem pode chamar a API pelo navegador (o endereço do
  // painel, separado por vírgula); sem ela (dev local) fica aberto.
  const origins = process.env.CORS_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors(origins?.length ? { origin: origins } : undefined);
  // Planilha de produtos em lote e fotos de nota passam fácil do limite
  // padrão do body-parser (~100kb) — sem isso, upload dá "request entity too large".
  app.useBodyParser('json', { limit: '20mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '20mb' });
  // Serves apps/backend/public/branding/<logo>.jpg at /static/branding/<logo>.jpg
  // — store.logo_url stores that /static/... path (see BrandingService).
  // Not using @nestjs/serve-static: its bundled express.static import breaks
  // under this project's ESM/NodeNext setup ("express.static is not a
  // function") — Nest's own Express instance already has it, so we use that.
  app.useStaticAssets(join(process.cwd(), 'public'), { prefix: '/static' });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
