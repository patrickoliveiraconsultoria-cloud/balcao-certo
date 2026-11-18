import { Body, Controller, Get, Param, Patch, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { CreateChartOfAccountSchema, UpdateChartOfAccountSchema } from '@pata-beer/shared-types';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ChartOfAccountsService } from './chart-of-accounts.service.js';

@Controller('chart-of-accounts')
@UseGuards(JwtAuthGuard)
export class ChartOfAccountsController {
  constructor(private readonly chartOfAccounts: ChartOfAccountsService) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('includeInactive') includeInactive?: string) {
    return this.chartOfAccounts.findAll(user.storeId, includeInactive === 'true');
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = CreateChartOfAccountSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.chartOfAccounts.create(user.storeId, parsed.data);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = UpdateChartOfAccountSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.chartOfAccounts.update(user.storeId, id, parsed.data);
  }
}
