/**
 * Conta da sugestão de pedido, isolada pra testar. O período analisado
 * (`days`) mede o giro; o ciclo de compra (`cycleDays`, configurável — ex.:
 * a loja repõe a cada 7 dias) define quanto comprar: o suficiente pra um
 * ciclo. `perCycle` é a "média ponderada" pedida no item #12: total do
 * período dividido pelo número de ciclos que cabem nele.
 */
export function suggestionMath(input: { quantitySold: number; days: number; cycleDays: number; currentStock: number }) {
  const { quantitySold, days, cycleDays } = input;
  const dailyVelocity = days > 0 ? quantitySold / days : 0;
  const perCycle = Math.round(dailyVelocity * cycleDays * 100) / 100;
  // Estoque negativo é erro de cadastro/contagem: não infla a compra (vira 0 na conta).
  const stock = Math.max(0, input.currentStock);
  const daysOfStockRemaining = dailyVelocity > 0 ? stock / dailyVelocity : null;
  const suggestedOrderQty = Math.max(0, Math.round(dailyVelocity * cycleDays - stock));
  return { dailyVelocity, perCycle, daysOfStockRemaining, suggestedOrderQty };
}
