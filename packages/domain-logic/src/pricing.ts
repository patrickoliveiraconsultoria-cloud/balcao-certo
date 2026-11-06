/**
 * Margin and net-revenue math — mirrored by the Rust side for offline use.
 * See stock.ts header for the parity-testing rationale.
 */

export interface MarginInput {
  priceSale: number;
  costAtSaleTime: number;
}

/** Margin as a fraction of the sale price (e.g. 0.25 = 25%). */
export function marginPercent(input: MarginInput): number {
  const { priceSale, costAtSaleTime } = input;
  if (priceSale <= 0) return 0;
  return (priceSale - costAtSaleTime) / priceSale;
}

export function marginAbsolute(input: MarginInput): number {
  return input.priceSale - input.costAtSaleTime;
}

export interface AcquirerFeeInput {
  grossAmount: number;
  feePercent: number; // e.g. 2.5 = 2.5%
}

/** Net amount actually received after the acquirer's fee is deducted. */
export function netAmountAfterFee(input: AcquirerFeeInput): number {
  const { grossAmount, feePercent } = input;
  return grossAmount * (1 - feePercent / 100);
}

export function feeAmount(input: AcquirerFeeInput): number {
  const { grossAmount, feePercent } = input;
  return grossAmount * (feePercent / 100);
}
