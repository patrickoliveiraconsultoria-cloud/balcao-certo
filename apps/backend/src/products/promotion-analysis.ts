/**
 * Análise de resultado de uma promoção (item #10): compara a janela da
 * promoção com o mesmo número de dias logo antes dela, por dia (as janelas
 * podem ter tamanhos diferentes enquanto a promoção está rolando). Regra
 * pura, sem banco, pra testar isolada.
 */
export interface PromotionWindow {
  days: number;
  qty: number;
  revenue: number;
  profit: number;
}

export type PromotionVerdict = 'too_early' | 'up' | 'flat' | 'down';

const MIN_DAYS = 3;
const SHORT_DAYS = 7;
const THRESHOLD_PCT = 10;

const perDay = (w: PromotionWindow, key: 'qty' | 'revenue' | 'profit') => (w.days > 0 ? w[key] / w.days : 0);

function changePct(before: number, during: number): number | null {
  if (before <= 0) return null;
  return Math.round(((during - before) / before) * 100);
}

export function analyzePromotion({ before, during }: { before: PromotionWindow; during: PromotionWindow }) {
  const qtyChangePct = changePct(perDay(before, 'qty'), perDay(during, 'qty'));
  const revenueChangePct = changePct(perDay(before, 'revenue'), perDay(during, 'revenue'));
  const profitChangePct = changePct(perDay(before, 'profit'), perDay(during, 'profit'));
  const messages: string[] = [];

  if (during.days < MIN_DAYS) {
    messages.push(`A promoção está há ${during.days} dia(s) — ainda é cedo pra concluir. Volte a olhar em alguns dias.`);
    return { verdict: 'too_early' as PromotionVerdict, qtyChangePct, revenueChangePct, profitChangePct, messages };
  }

  let verdict: PromotionVerdict;
  if (qtyChangePct === null) {
    verdict = during.qty > 0 ? 'up' : 'flat';
  } else if (qtyChangePct >= THRESHOLD_PCT) {
    verdict = 'up';
  } else if (qtyChangePct <= -THRESHOLD_PCT) {
    verdict = 'down';
  } else {
    verdict = 'flat';
  }

  if (verdict === 'up') {
    messages.push(
      qtyChangePct === null
        ? `O produto não vendia antes e vendeu ${during.qty} durante a promoção — ela puxou venda.`
        : `A venda por dia subiu ${qtyChangePct}% durante a promoção — ela está funcionando.`,
    );
    if (profitChangePct !== null && profitChangePct < 0) {
      messages.push(
        `Mas o lucro por dia caiu ${Math.abs(profitChangePct)}%: vendeu mais, ganhou menos. O desconto pode estar alto — teste um desconto menor.`,
      );
    }
  } else {
    messages.push(
      verdict === 'down'
        ? `A venda por dia caiu ${Math.abs(qtyChangePct ?? 0)}% durante a promoção.`
        : 'A venda por dia praticamente não mudou com a promoção.',
    );
    if (during.days < SHORT_DAYS) messages.push(`Pode ser pouco tempo de promoção (${during.days} dias) — o cliente ainda não percebeu.`);
    messages.push('Pode ser pouca divulgação: a promoção está visível no balcão, na geladeira e nas redes?');
    messages.push('Pode ser um produto que não é gatilho de saída — vale testar a promoção em outro item que o cliente compara preço.');
  }

  return { verdict, qtyChangePct, revenueChangePct, profitChangePct, messages };
}
