import { Body, Controller, Get, Param, Post, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { CreateAcquirerFeeRuleSchema, CreateAcquirerSchema } from '@pata-beer/shared-types';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { AcquirersService } from './acquirers.service.js';

@Controller('acquirers')
@UseGuards(JwtAuthGuard)
export class AcquirersController {
  constructor(private readonly acquirers: AcquirersService) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.acquirers.findAll(user.storeId);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = CreateAcquirerSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.acquirers.create(user.storeId, parsed.data);
  }

  @Get(':id/fee-rules')
  listFeeRules(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.acquirers.listFeeRules(user.storeId, id);
  }

  @Post(':id/fee-rules')
  createFeeRule(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = CreateAcquirerFeeRuleSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.acquirers.createFeeRule(user.storeId, id, parsed.data);
  }
}
