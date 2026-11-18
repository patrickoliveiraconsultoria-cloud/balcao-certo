import { Body, Controller, Delete, Get, Param, Post, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { CreateRecurringExpenseSchema } from '@pata-beer/shared-types';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RecurringExpensesService } from './recurring-expenses.service.js';

@Controller('recurring-expenses')
@UseGuards(JwtAuthGuard)
export class RecurringExpensesController {
  constructor(private readonly recurringExpenses: RecurringExpensesService) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.recurringExpenses.findAll(user.storeId);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = CreateRecurringExpenseSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.recurringExpenses.create(user.storeId, parsed.data, user.sub);
  }

  @Delete(':id')
  deactivate(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.recurringExpenses.deactivate(user.storeId, id, user.sub);
  }
}
