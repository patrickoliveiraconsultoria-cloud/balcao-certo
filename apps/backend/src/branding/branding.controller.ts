import { Controller, Get } from '@nestjs/common';
import { BrandingService } from './branding.service.js';

// Deliberately public (no JwtAuthGuard) — the login page itself needs the
// logo/colors before anyone has a token.
@Controller('branding')
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  @Get()
  get() {
    return this.branding.getBranding();
  }
}
