import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ReportsService } from './reports.service.js';

@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('sales-summary')
  salesSummary(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.salesSummary(user.storeId, { from, to });
  }

  @Get('sales-by-employee')
  salesByEmployee(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.salesByEmployee(user.storeId, { from, to });
  }

  @Get('sales-by-hour')
  salesByHour(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.salesByHour(user.storeId, { from, to });
  }

  @Get('sales-by-weekday')
  salesByWeekday(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.salesByWeekday(user.storeId, { from, to });
  }

  @Get('abc-curve')
  abcCurve(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.abcCurve(user.storeId, { from, to });
  }

  @Get('sales-of-day')
  salesOfDay(@CurrentUser() user: AuthenticatedUser, @Query('date') date?: string) {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Informe o dia (AAAA-MM-DD).');
    return this.reports.salesOfDay(user.storeId, date);
  }

  @Get('sales/:id')
  saleDetail(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.saleDetail(user.storeId, id);
  }

  @Get('surcharge-check')
  surchargeCheck(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('productId') productId?: string,
    @Query('categoryIds') categoryIds?: string,
    @Query('excluded') excluded?: string,
  ) {
    const uuid = /^[0-9a-f-]{36}$/i;
    const ids = (v?: string) => (v ?? '').split(',').filter((c) => uuid.test(c));
    return this.reports.surchargeCheck(
      user.storeId,
      { from, to },
      productId && uuid.test(productId) ? productId : undefined,
      ids(categoryIds),
      // "excluded" ausente = usa o padrão (Eight, San Marino, soltos); vazio = nenhum excluído.
      excluded === undefined ? undefined : ids(excluded),
    );
  }

  @Get('payment-methods')
  paymentMethods(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.paymentMethods(user.storeId, { from, to });
  }

  @Get('acquirer-fees')
  acquirerFees(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.acquirerFees(user.storeId, { from, to });
  }

  @Get('supplier-payments')
  supplierPayments(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('supplierId') supplierId?: string,
  ) {
    return this.reports.supplierPayments(user.storeId, { from, to }, supplierId);
  }

  @Get('cash-closing-history')
  cashClosingHistory(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.cashClosingHistory(user.storeId, { from, to });
  }

  @Get('sales-by-category')
  salesByCategory(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.salesByCategory(user.storeId, { from, to });
  }

  @Get('purchase-suggestions')
  purchaseSuggestions(
    @CurrentUser() user: AuthenticatedUser,
    @Query('days') days?: string,
    @Query('supplierId') supplierId?: string,
    @Query('productId') productId?: string,
    @Query('categoryId') categoryId?: string,
  ) {
    return this.reports.purchaseSuggestions(user.storeId, Number(days) || 30, { supplierId, productId, categoryId });
  }

  /** Ciclo de compra da loja (de quantos em quantos dias repõe). */
  @Get('purchase-cycle')
  async purchaseCycle(@CurrentUser() user: AuthenticatedUser) {
    return { cycleDays: await this.reports.purchaseCycleDays(user.storeId) };
  }

  @Put('purchase-cycle')
  async setPurchaseCycle(@CurrentUser() user: AuthenticatedUser, @Body() body: { cycleDays?: unknown }) {
    return { cycleDays: await this.reports.setPurchaseCycleDays(user.storeId, Number(body?.cycleDays)) };
  }

  @Get('turnover-margin')
  turnoverMargin(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.turnoverMargin(user.storeId, { from, to });
  }

  @Get('dre')
  dre(@CurrentUser() user: AuthenticatedUser, @Query('month') month?: string) {
    return this.reports.dre(user.storeId, month);
  }

  @Get('by-chart-of-account')
  byChartOfAccount(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.byChartOfAccount(user.storeId, { from, to });
  }

  @Get('purchases-by-supplier')
  purchasesBySupplier(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.purchasesBySupplier(user.storeId, { from, to });
  }

  @Get('cost-margins')
  costMargins(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.costMargins(user.storeId, { from, to });
  }

  @Get('cost-margins/:productId')
  costDetail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reports.costDetail(user.storeId, productId, { from, to });
  }

  @Get('stale-costs')
  staleCosts(@CurrentUser() user: AuthenticatedUser) {
    return this.reports.staleCosts(user.storeId);
  }

  @Post('stale-costs/refresh')
  refreshCosts(@CurrentUser() user: AuthenticatedUser) {
    return this.reports.refreshCosts(user.storeId, user.sub);
  }

  @Get('stock-value')
  stockValue(@CurrentUser() user: AuthenticatedUser) {
    return this.reports.stockValue(user.storeId);
  }
}
