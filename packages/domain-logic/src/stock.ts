/**
 * Core stock math — this is the source of truth mirrored by the Rust side
 * (apps/pdv-desktop/src-tauri) for offline use. Keep both in sync; any
 * change here needs a matching change (and parity test) on the Rust side.
 */

export interface StockMovement {
  quantity: number; // signed: positive = in, negative = out
}

/**
 * Stock on hand is always the sum of signed ledger movements — never a
 * mutable counter. Summing is commutative/associative, so movements from
 * offline terminals can arrive in any order and still converge correctly.
 */
export function stockOnHand(movements: StockMovement[]): number {
  return movements.reduce((total, m) => total + m.quantity, 0);
}

export interface WeightedAverageCostInput {
  currentStockQty: number;
  currentCostAvg: number;
  incomingQty: number;
  incomingUnitCost: number;
}

/**
 * Recomputes the weighted-average purchase cost after a new purchase lot
 * is confirmed. When there is no stock on hand yet, the new cost becomes
 * the average outright.
 */
export function recalculateCostAvg(input: WeightedAverageCostInput): number {
  const { currentStockQty, currentCostAvg, incomingQty, incomingUnitCost } = input;

  if (incomingQty <= 0) {
    throw new Error("incomingQty must be positive");
  }

  const totalQty = currentStockQty + incomingQty;
  if (totalQty <= 0 || currentStockQty <= 0) {
    return incomingUnitCost;
  }

  return (currentStockQty * currentCostAvg + incomingQty * incomingUnitCost) / totalQty;
}

export interface CostIncreaseAlertInput {
  previousCost: number;
  newCost: number;
  thresholdPercent: number; // e.g. 10 = alert when cost rises more than 10%
}

/** Returns the percent increase when it crosses the alert threshold, else null. */
export function detectCostIncrease(input: CostIncreaseAlertInput): number | null {
  const { previousCost, newCost, thresholdPercent } = input;
  if (previousCost <= 0) return null;

  const increasePercent = ((newCost - previousCost) / previousCost) * 100;
  return increasePercent > thresholdPercent ? increasePercent : null;
}

export interface ComboComponent {
  componentProductId: string;
  quantityPerCombo: number;
}

/**
 * Expands a combo sale into the stock_movement rows for its components.
 * Called once per combo sale_item at the moment of sale (virtual combo —
 * no stock of its own).
 */
export function expandComboSale(
  components: ComboComponent[],
  comboQuantitySold: number,
): Array<{ productId: string; quantity: number }> {
  return components.map((c) => ({
    productId: c.componentProductId,
    quantity: -(c.quantityPerCombo * comboQuantitySold),
  }));
}
