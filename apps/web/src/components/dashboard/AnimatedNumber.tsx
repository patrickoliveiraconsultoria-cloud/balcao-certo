/**
 * Mostra o número já formatado. Antes contava de 0 até o valor a cada
 * visita: numa tela de dinheiro isso exibia, por meio segundo, um valor
 * errado — e é a marca de painel genérico. O nome fica pra não mexer nos
 * lugares que usam.
 */
export function AnimatedNumber({ value, format }: { value: number; format: (n: number) => string }) {
  return <>{format(value)}</>;
}
