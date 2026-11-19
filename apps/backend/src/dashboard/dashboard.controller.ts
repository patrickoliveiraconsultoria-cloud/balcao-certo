import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { DashboardService } from './dashboard.service.js';

@Controller('dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('today-sales')
  todaySales(@CurrentUser() user: AuthenticatedUser) {
    return this.dashboard.todaySales(user.storeId);
  }

  @Get('summary')
  summary(@CurrentUser() user: AuthenticatedUser) {
    return this.dashboard.summary(user.storeId);
  }

  @Get('sales-by-day')
  salesByDay(@CurrentUser() user: AuthenticatedUser, @Query('days') days?: string) {
    return this.dashboard.salesByDay(user.storeId, Number(days) || 14);
  }

  @Get('top-products')
  topProducts(@CurrentUser() user: AuthenticatedUser, @Query('days') days?: string, @Query('limit') limit?: string) {
    return this.dashboard.topProducts(user.storeId, Number(days) || 30, Number(limit) || 6);
  }

  @Get('sales-by-method')
  salesByMethod(@CurrentUser() user: AuthenticatedUser, @Query('days') days?: string) {
    return this.dashboard.salesByMethod(user.storeId, Number(days) || 30);
  }

  @Get('cash-discrepancies')
  cashDiscrepancies(@CurrentUser() user: AuthenticatedUser, @Query('days') days?: string) {
    return this.dashboard.cashDiscrepancies(user.storeId, Number(days) || 30);
  }

  @Get('negative-stock')
  negativeStock(@CurrentUser() user: AuthenticatedUser, @Query('days') days?: string) {
    return this.dashboard.negativeStock(user.storeId, Number(days) || 30);
  }

  @Get('incomplete-products')
  incompleteProducts(@CurrentUser() user: AuthenticatedUser, @Query('limit') limit?: string) {
    return this.dashboard.incompleteProducts(user.storeId, Number(limit) || 12);
  }

  @Get('low-stock')
  lowStock(@CurrentUser() user: AuthenticatedUser, @Query('limit') limit?: string) {
    return this.dashboard.lowStock(user.storeId, Number(limit) || 10);
  }
}
