import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UnprocessableEntityException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { ClassifyBankLineSchema, CreateExpenseFromLineSchema } from '@pata-beer/shared-types';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { BankLedgerService } from './bank-ledger.service.js';
import { ReconciliationService } from './reconciliation.service.js';

const LinkSchema = z
  .object({ accountId: z.string().uuid().optional(), transactionId: z.string().uuid().optional() })
  .refine((v) => !!v.accountId !== !!v.transactionId, { message: 'Escolha a conta ou o pagamento.' });

@Controller('reconciliation')
@UseGuards(JwtAuthGuard)
export class ReconciliationController {
  constructor(
    private readonly reconciliation: ReconciliationService,
    private readonly ledger: BankLedgerService,
  ) {}

  @Get('imports')
  listImports(@CurrentUser() user: AuthenticatedUser) {
    return this.reconciliation.listImports(user.storeId);
  }

  @Get('imports/:id')
  getImport(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.reconciliation.getImport(user.storeId, id);
  }

  /** Procura de novo o par das linhas pendentes (compra/conta lançada depois do extrato). */
  @Post('imports/:id/rematch')
  async rematch(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return { matched: await this.reconciliation.rematchPending(user.storeId, id) };
  }

  /** Exclui a importação (ex.: arquivo repetido) desfazendo o que ela lançou; as outras procuram par de novo. */
  @Delete('imports/:id')
  async deleteImport(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.ledger.deleteImport(user.storeId, id, user.sub);
    return { matched: await this.reconciliation.rematchPending(user.storeId) };
  }

  @Get('lines/:id/candidates')
  candidates(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.ledger.lineCandidates(user.storeId, id);
  }

  @Post('lines/:id/link')
  async link(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const parsed = LinkSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    await this.ledger.linkLine(user.storeId, id, parsed.data, user.sub);
    return { ok: true };
  }

  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  async importFile(@CurrentUser() user: AuthenticatedUser, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Nenhum arquivo enviado.');
    return this.reconciliation.import(user.storeId, file.originalname, file.buffer, user.sub);
  }

  @Post('lines/:id/create-expense')
  createExpenseFromLine(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = CreateExpenseFromLineSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.reconciliation.createExpenseFromLine(user.storeId, id, parsed.data, user.sub);
  }

  @Post('lines/:id/classify')
  async classify(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = ClassifyBankLineSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    await this.ledger.classify(user.storeId, id, parsed.data, user.sub);
    return { ok: true };
  }

  @Post('lines/:id/unclassify')
  async unclassify(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    await this.ledger.unclassify(user.storeId, id, user.sub);
    return { ok: true };
  }

  @Get('rules')
  listRules(@CurrentUser() user: AuthenticatedUser) {
    return this.ledger.listRules(user.storeId);
  }

  @Delete('rules/:id')
  async deleteRule(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    await this.ledger.deleteRule(user.storeId, id, user.sub);
    return { ok: true };
  }
}
