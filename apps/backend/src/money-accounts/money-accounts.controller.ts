import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  AdjustMoneySchema,
  CreateMoneyAccountSchema,
  OwnerDrawSchema,
  OwnerPayExpenseSchema,
  TransferMoneySchema,
  UpdateMoneyAccountSchema,
} from '@pata-beer/shared-types';
import type { ZodTypeAny, z } from 'zod';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { MoneyAccountsService } from './money-accounts.service.js';

function parse<S extends ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Dados inválidos');
  return parsed.data;
}

/** Contas financeiras (gaveta, cofre, banco, dinheiro com o dono): saldos, extrato, transferências e acertos. */
@Controller('money-accounts')
@UseGuards(JwtAuthGuard)
export class MoneyAccountsController {
  constructor(private readonly money: MoneyAccountsService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.money.list(user.storeId);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.money.create(user.storeId, user.sub, parse(CreateMoneyAccountSchema, body));
  }

  @Get('owner-summary')
  ownerSummary(@CurrentUser() user: AuthenticatedUser) {
    return this.money.ownerSummary(user.storeId);
  }

  @Post('transfer')
  transfer(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.money.transfer(user.storeId, user.sub, parse(TransferMoneySchema, body));
  }

  @Post('owner/draw')
  ownerDraw(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.money.ownerDraw(user.storeId, user.sub, parse(OwnerDrawSchema, body));
  }

  @Post('owner/pay-expense')
  ownerPayExpense(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.money.ownerPayExpense(user.storeId, user.sub, parse(OwnerPayExpenseSchema, body));
  }

  @Post('adjust')
  adjust(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.money.adjust(user.storeId, user.sub, parse(AdjustMoneySchema, body));
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    return this.money.update(user.storeId, user.sub, id, parse(UpdateMoneyAccountSchema, body));
  }

  @Get(':id/statement')
  statement(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.money.statement(user.storeId, id, { from, to });
  }
}
