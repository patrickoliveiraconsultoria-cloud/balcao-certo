import { Body, Controller, Get, Post, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { CreateTerminalSchema } from './dto/create-terminal.dto.js';
import { TerminalsService } from './terminals.service.js';

@Controller('terminals')
@UseGuards(JwtAuthGuard)
export class TerminalsController {
  constructor(private readonly terminals: TerminalsService) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.terminals.findAll(user.storeId);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = CreateTerminalSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.terminals.create(user.storeId, parsed.data.label);
  }
}
