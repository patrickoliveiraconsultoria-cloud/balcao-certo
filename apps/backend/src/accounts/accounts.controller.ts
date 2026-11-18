import { Body, Controller, Delete, Get, Param, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { CreateAccountSchema, PayAccountSchema } from '@pata-beer/shared-types';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { AccountsService } from './accounts.service.js';

@Controller('accounts')
@UseGuards(JwtAuthGuard)
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('counterpartyId') counterpartyId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.accounts.findAll(user.storeId, { type, status, counterpartyId, from, to });
  }

  @Get('summary')
  summary(@CurrentUser() user: AuthenticatedUser) {
    return this.accounts.summary(user.storeId);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = CreateAccountSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.accounts.create(user.storeId, parsed.data, user.sub);
  }

  @Post(':id/pay')
  pay(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = PayAccountSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.accounts.pay(user.storeId, id, parsed.data, user.sub);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.accounts.remove(user.storeId, id, user.sub);
  }

  @Get(':id/transactions')
  listTransactions(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.accounts.listTransactions(user.storeId, id);
  }

  @Post('transactions/:transactionId/reverse')
  reverseTransaction(@CurrentUser() user: AuthenticatedUser, @Param('transactionId') transactionId: string) {
    return this.accounts.reversePayment(user.storeId, transactionId, user.sub);
  }
}
