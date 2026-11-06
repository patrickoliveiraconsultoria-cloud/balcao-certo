import { Body, Controller, Post, UnprocessableEntityException } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { LoginDtoSchema } from './dto/login.dto.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  async login(@Body() body: unknown) {
    const parsed = LoginDtoSchema.safeParse(body);
    if (!parsed.success) {
      throw new UnprocessableEntityException(parsed.error.flatten());
    }
    return this.auth.login(parsed.data.login, parsed.data.password);
  }
}
