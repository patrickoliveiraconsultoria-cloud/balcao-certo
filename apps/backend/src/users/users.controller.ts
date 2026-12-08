import { Body, Controller, Get, Param, Patch, Post, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { CreateUserSchema } from '@pata-beer/shared-types';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { z } from 'zod';
import { UsersService } from './users.service.js';

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

const UpdateUserSchema = z.object({
  name: z.string().min(1).optional(),
  login: z.string().min(1).optional(),
  roleName: z.string().min(1).optional(),
  active: z.boolean().optional(),
  password: z.string().min(6).optional(),
  pin: z
    .string()
    .regex(/^\d{4,6}$/)
    .nullable()
    .optional(),
});

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.users.findAll(user.storeId);
  }

  @Get('roles')
  roles(@CurrentUser() user: AuthenticatedUser) {
    return this.users.roles(user.storeId);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = UpdateUserSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.users.update(user.storeId, id, parsed.data, user.sub);
  }

  @Post('me/password')
  changeOwnPassword(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = ChangePasswordSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.users.changeOwnPassword(user.storeId, user.sub, parsed.data.currentPassword, parsed.data.newPassword);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = CreateUserSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.users.create(user.storeId, parsed.data, user.sub);
  }
}
