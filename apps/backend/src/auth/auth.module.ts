import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

const jwtModule = JwtModule.registerAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    secret: config.get<string>('JWT_SECRET'),
    signOptions: { expiresIn: '12h' },
  }),
});

@Module({
  imports: [jwtModule],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard],
  // JwtAuthGuard is instantiated inside whichever module declares the
  // controller that uses it (e.g. ProductsModule), so JwtModule itself —
  // not just the guard — must be re-exported for JwtService to resolve there.
  exports: [JwtAuthGuard, jwtModule],
})
export class AuthModule {}
