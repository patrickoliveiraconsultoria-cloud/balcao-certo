import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UnprocessableEntityException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CreatePurchaseSchema, UpdatePurchaseSchema, purchasePaymentError } from '@pata-beer/shared-types';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { PurchaseImportService } from './purchase-import.service.js';
import { PurchasesService } from './purchases.service.js';

@Controller('purchases')
@UseGuards(JwtAuthGuard)
export class PurchasesController {
  constructor(
    private readonly purchases: PurchasesService,
    private readonly importService: PurchaseImportService,
  ) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query('supplierId') supplierId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: string,
  ) {
    return this.purchases.findAll(user.storeId, { supplierId, from, to, status });
  }

  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  async importFile(@CurrentUser() user: AuthenticatedUser, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Nenhum arquivo enviado.');
    return this.importService.preview(file.originalname, file.buffer, user.storeId);
  }

  @Get('cash-withdrawals')
  cashWithdrawals(
    @CurrentUser() user: AuthenticatedUser,
    @Query('date') date?: string,
    @Query('purchaseId', new ParseUUIDPipe({ optional: true })) purchaseId?: string,
  ) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date! : new Date().toISOString().slice(0, 10);
    return this.purchases.cashWithdrawals(user.storeId, day, purchaseId);
  }

  @Post('cash-withdrawals/:id/close')
  async closeWithdrawal(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    await this.purchases.closeWithdrawalBalance(user.storeId, id, user.sub);
    return { ok: true };
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.purchases.findOne(user.storeId, id);
  }

  @Put(':id')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const parsed = UpdatePurchaseSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    const paymentError = purchasePaymentError(parsed.data);
    if (paymentError) throw new UnprocessableEntityException(paymentError);
    return this.purchases.update(user.storeId, user.sub, id, parsed.data);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.purchases.remove(user.storeId, user.sub, id);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = CreatePurchaseSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    const paymentError = purchasePaymentError(parsed.data);
    if (paymentError) throw new UnprocessableEntityException(paymentError);
    return this.purchases.confirm(user.storeId, user.sub, parsed.data);
  }
}
