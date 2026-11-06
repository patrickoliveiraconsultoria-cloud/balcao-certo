import { describe, expect, it } from "vitest";
import { detectCostIncrease, expandComboSale, recalculateCostAvg, stockOnHand } from "./stock";

describe("stockOnHand", () => {
  it("sums signed movements regardless of order", () => {
    const a = stockOnHand([{ quantity: 10 }, { quantity: -3 }, { quantity: 5 }]);
    const b = stockOnHand([{ quantity: 5 }, { quantity: 10 }, { quantity: -3 }]);
    expect(a).toBe(12);
    expect(b).toBe(12);
  });
});

describe("recalculateCostAvg", () => {
  it("weights the new cost by existing stock", () => {
    const result = recalculateCostAvg({
      currentStockQty: 10,
      currentCostAvg: 5,
      incomingQty: 10,
      incomingUnitCost: 7,
    });
    expect(result).toBe(6);
  });

  it("uses the incoming cost outright when there is no stock on hand", () => {
    const result = recalculateCostAvg({
      currentStockQty: 0,
      currentCostAvg: 0,
      incomingQty: 5,
      incomingUnitCost: 9,
    });
    expect(result).toBe(9);
  });
});

describe("detectCostIncrease", () => {
  it("flags an increase above the threshold", () => {
    expect(detectCostIncrease({ previousCost: 10, newCost: 12, thresholdPercent: 10 })).toBeCloseTo(20);
  });

  it("returns null when within the threshold", () => {
    expect(detectCostIncrease({ previousCost: 10, newCost: 10.5, thresholdPercent: 10 })).toBeNull();
  });
});

describe("expandComboSale", () => {
  it("multiplies each component by the combo quantity sold, as a negative delta", () => {
    const result = expandComboSale(
      [
        { componentProductId: "beer", quantityPerCombo: 1 },
        { componentProductId: "cup", quantityPerCombo: 1 },
        { componentProductId: "lime", quantityPerCombo: 2 },
      ],
      3,
    );
    expect(result).toEqual([
      { productId: "beer", quantity: -3 },
      { productId: "cup", quantity: -3 },
      { productId: "lime", quantity: -6 },
    ]);
  });
});
