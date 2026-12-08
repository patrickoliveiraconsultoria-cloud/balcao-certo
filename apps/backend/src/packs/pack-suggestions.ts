// Sugestões automáticas para a tela "Abrir e doses": a partir só dos nomes,
// adivinha qual maço/pacote vira qual produto solto e de qual garrafa sai cada
// dose. O lojista confere e aplica — nada aqui grava no banco.

export interface CatalogItem {
  id: string;
  name: string;
  categoryName: string | null;
  isCombo: boolean;
  pdvHidden: boolean;
}

export interface LooseSuggestion {
  looseId: string;
  looseName: string;
  candidates: { productId: string; name: string; qty: number; checked: boolean }[];
}

export interface DoseSuggestion {
  doseId: string;
  doseName: string;
  ml: number;
  bottle: { id: string; name: string; volumeMl: number } | null;
}

const LOOSE_WORDS = new Set(['solto', 'solta', 'soltos', 'soltas']);
// Palavras que não identificam o produto (tipo de embalagem, quantidade, "sabor"...).
const NOISE = new Set(['sabor', 'c', 'com', 'box', 'maco', 'un', 'unidade', 'e', 'de', 'lt', 'lata', 'ml', 'l']);
const SKIP_CATEGORIES = new Set(['excluir', 'combos', 'copao', 'doses', 'acrescimo']);

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

function stem(w: string) {
  // "palheiros" ~ "palheiro"
  return w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w;
}

function words(name: string): string[] {
  return normalize(name)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map(stem);
}

function identityWords(name: string): string[] {
  return words(name).filter((w) => !NOISE.has(w) && !LOOSE_WORDS.has(stem(w)) && !/^\d/.test(w) && w !== 'dose');
}

/** "OLD STAR 1L" → 1000, "VODKA ASKOV 900ML" → 900, "ENERGETICO 2LT NOS" → 2000; sem volume no nome → 1000. */
export function volumeFromName(name: string): number {
  const n = normalize(name);
  const ml = n.match(/(\d+(?:[.,]\d+)?)\s*ml\b/);
  if (ml) return Math.round(Number(ml[1].replace(',', '.')));
  const l = n.match(/(\d+(?:[.,]\d+)?)\s*(?:l|lt|lts|litro|litros)\b/);
  if (l) return Math.round(Number(l[1].replace(',', '.')) * 1000);
  return 1000;
}

/** Quantas unidades soltas vêm no fechado: "C/ 10" no nome, palheiro 10, seda 33, cigarro 20. */
export function unitsFromName(closedName: string, categoryName: string | null): number {
  const n = normalize(closedName);
  const explicit = n.match(/c\s*\/\s*(\d+)/) ?? n.match(/com\s+(\d+)/);
  if (explicit) return Number(explicit[1]);
  if (/\bpalheiro/.test(n)) return 10;
  if (/\bseda\b/.test(n)) return 33;
  void categoryName;
  return 20;
}

function isLoose(name: string) {
  return words(name).some((w) => LOOSE_WORDS.has(w) || LOOSE_WORDS.has(`${w}s`));
}

function isDose(name: string) {
  return normalize(name).startsWith('dose ');
}

function usable(p: CatalogItem) {
  return !p.isCombo && !p.pdvHidden && !SKIP_CATEGORIES.has(normalize(p.categoryName ?? ''));
}

export function suggestLoose(catalog: CatalogItem[]): LooseSuggestion[] {
  const loose = catalog.filter((p) => isLoose(p.name) && usable(p));
  const closed = catalog.filter((p) => !isLoose(p.name) && !isDose(p.name) && usable(p));

  // Cada fechado vai para o solto mais específico (que bate mais palavras).
  const best = new Map<string, { looseId: string; score: number }>();
  for (const l of loose) {
    const lw = identityWords(l.name);
    if (lw.length === 0) continue;
    for (const c of closed) {
      const cw = new Set(words(c.name));
      if (!lw.every((w) => cw.has(w))) continue;
      const prev = best.get(c.id);
      if (!prev || lw.length > prev.score) best.set(c.id, { looseId: l.id, score: lw.length });
    }
  }

  return loose
    .map((l) => {
      const generic = identityWords(l.name).length <= 1; // ex.: "SEDA SOLTA" bate em toda seda
      const matched = closed.filter((c) => best.get(c.id)?.looseId === l.id);
      // Nome genérico com muitos candidatos: deixa desmarcado para o lojista escolher.
      const checked = !generic || matched.length <= 2;
      const candidates = matched
        .map((c) => ({ productId: c.id, name: c.name, qty: unitsFromName(c.name, c.categoryName), checked }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return { looseId: l.id, looseName: l.name, candidates };
    })
    .filter((s) => s.candidates.length > 0);
}

export function suggestDoses(catalog: CatalogItem[]): DoseSuggestion[] {
  const doses = catalog.filter((p) => isDose(p.name) && !p.pdvHidden && normalize(p.categoryName ?? '') !== 'excluir');
  const bottles = catalog.filter((p) => !isDose(p.name) && !isLoose(p.name) && usable(p));

  return doses.map((d) => {
    const ml = volumeFromName(d.name.replace(/^dose\s+/i, ''));
    const dw = identityWords(d.name);
    let bottle: CatalogItem | null = null;
    let extra = Infinity;
    for (const b of bottles) {
      const bw = identityWords(b.name);
      const set = new Set(bw);
      if (dw.length === 0 || !dw.every((w) => set.has(w))) continue;
      const e = bw.length - dw.length; // menos palavras sobrando = mais parecido
      if (e < extra) {
        extra = e;
        bottle = b;
      }
    }
    return {
      doseId: d.id,
      doseName: d.name,
      ml,
      bottle: bottle ? { id: bottle.id, name: bottle.name, volumeMl: volumeFromName(bottle.name) } : null,
    };
  });
}
