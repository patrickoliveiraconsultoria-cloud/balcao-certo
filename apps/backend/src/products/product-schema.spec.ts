import { CreateProductSchema, UpdateProductSchema } from '@pata-beer/shared-types';

const base = { name: 'Dose de cachaça', costLast: 2, priceSale: 8 };

describe('CreateProductSchema — produto sem código de barras', () => {
  it('continua exigindo código de barras por padrão', () => {
    expect(CreateProductSchema.safeParse({ ...base, barcodes: [] }).success).toBe(false);
  });

  it('aceita sem código quando marcado como "não tem código de barras"', () => {
    expect(CreateProductSchema.safeParse({ ...base, barcodes: [], noBarcode: true }).success).toBe(true);
  });
});

describe('UpdateProductSchema', () => {
  it('permite marcar/desmarcar "não tem código de barras" sozinho', () => {
    const parsed = UpdateProductSchema.safeParse({ noBarcode: true });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.noBarcode).toBe(true);
  });
});
