import { BadRequestException, Controller, Get, Param, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { AcquirerReconciliationService } from './acquirer-reconciliation.service.js';

@Controller('acquirer-reconciliation')
@UseGuards(JwtAuthGuard)
export class AcquirerReconciliationController {
  constructor(private readonly reconciliation: AcquirerReconciliationService) {}

  @Get('imports')
  listImports(@CurrentUser() user: AuthenticatedUser) {
    return this.reconciliation.listImports(user.storeId);
  }

  @Get('imports/:id')
  getImport(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.reconciliation.getImport(user.storeId, id);
  }

  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  async importFile(@CurrentUser() user: AuthenticatedUser, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Nenhum arquivo enviado.');
    return this.reconciliation.import(user.storeId, file.originalname, file.buffer, user.sub);
  }
}
