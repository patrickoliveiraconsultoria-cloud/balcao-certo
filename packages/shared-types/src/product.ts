import { z } from "zod";

export const ProductSchema = z.object({
  id: z.string().uuid(),
  sku: z.string().nullable(),
  name: z.string().min(1),
  categoryId: z.string().uuid().nullable(),
  unit: z.string(),
  costLast: z.number().nonnegative(),
  costAvg: z.number().nonnegative(),
  priceSale: z.number().nonnegative(),
  stockMin: z.number().nonnegative().default(0),
  isCombo: z.boolean().default(false),
  active: z.boolean().default(true),
  version: z.number().int().nonnegative(),
  updatedAt: z.string().datetime(),
  deletedAt: z.string().datetime().nullable(),
});

export type Product = z.infer<typeof ProductSchema>;

export const ProductBarcodeSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  barcode: z.string().min(1),
  isPrimary: z.boolean().default(false),
});

export type ProductBarcode = z.infer<typeof ProductBarcodeSchema>;
