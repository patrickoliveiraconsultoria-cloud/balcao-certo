import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UnprocessableEntityException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ConfirmImportSchema,
  CreateProductSchema,
  SetComboItemsSchema,
  SetComboSchema,
  StockAdjustmentSchema,
  UpdateProductSchema,
} from '@pata-beer/shared-types';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { BarcodeLookupService } from './barcode-lookup.js';
import { ImportService } from './import.service.js';
import { ProductsService } from './products.service.js';

@Controller('products')
@UseGuards(JwtAuthGuard)
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly importService: ImportService,
    private readonly barcodeLookup: BarcodeLookupService,
  ) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('search') search?: string) {
    return this.products.findAll(user.storeId, search);
  }

  /** Dados do produto pelo código de barras (catálogo → Cosmos → Open Food Facts) pra pré-preencher o cadastro. */
  @Get('barcode-lookup/:barcode')
  lookupBarcode(@CurrentUser() user: AuthenticatedUser, @Param('barcode') barcode: string) {
    return this.barcodeLookup.lookup(user.storeId, barcode);
  }

  @Get('by-barcode/:barcode')
  findByBarcode(@CurrentUser() user: AuthenticatedUser, @Param('barcode') barcode: string) {
    return this.products.findByBarcode(user.storeId, barcode);
  }

  /**
   * Cadastro em lote (planilha .xlsx/.csv ou PDF de lista de preços) —
   * sempre devolve uma prévia pro usuário conferir; nada é gravado aqui.
   * Confirmação real é em POST /products/import/confirm.
   */
  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  async import(@CurrentUser() user: AuthenticatedUser, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Nenhum arquivo enviado.');

    const extension = file.originalname.split('.').pop()?.toLowerCase();
    const rows =
      extension === 'pdf'
        ? await this.importService.parsePdf(file.buffer)
        : this.importService.parseSpreadsheet(file.buffer);

    return { rows: await this.importService.matchExisting(user.storeId, rows) };
  }

  @Post('import/confirm')
  confirmImport(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = ConfirmImportSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.importService.confirm(user.storeId, parsed.data);
  }

  @Get(':id/price-history')
  priceHistory(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.products.priceHistory(user.storeId, id);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.products.findOne(user.storeId, id);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = CreateProductSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.products.create(user.storeId, parsed.data, user.sub);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = UpdateProductSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.products.update(user.storeId, id, parsed.data, user.sub);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.products.remove(user.storeId, id, user.sub);
  }

  @Post(':id/stock-adjustment')
  adjustStock(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = StockAdjustmentSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.products.adjustStock(user.storeId, id, parsed.data, user.sub);
  }

  @Post('zero-negative-stock')
  zeroNegativeStock(@CurrentUser() user: AuthenticatedUser) {
    return this.products.zeroNegativeStock(user.storeId, user.sub);
  }

  @Post('zero-all-stock')
  zeroAllStock(@CurrentUser() user: AuthenticatedUser) {
    return this.products.zeroAllStock(user.storeId, user.sub);
  }

  @Get(':id/combo')
  getCombo(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.products.getCombo(user.storeId, id);
  }

  @Put(':id/combo')
  setCombo(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = SetComboSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.issues[0]?.message ?? 'Montagem inválida');
    return this.products.setCombo(user.storeId, id, parsed.data, user.sub);
  }

  @Get(':id/combo-items')
  getComboItems(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.products.getComboItems(user.storeId, id);
  }

  @Post(':id/combo-items')
  setComboItems(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = SetComboItemsSchema.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException(parsed.error.flatten());
    return this.products.setComboItems(user.storeId, id, parsed.data.items);
  }
}
