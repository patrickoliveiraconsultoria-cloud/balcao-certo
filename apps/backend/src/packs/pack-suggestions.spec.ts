import { describe, expect, it } from 'vitest';
import { suggestDoses, suggestLoose, volumeFromName, type CatalogItem } from './pack-suggestions.js';

let n = 0;
const item = (name: string, categoryName: string | null = null): CatalogItem => ({
  id: `id${++n}`,
  name,
  categoryName,
  isCombo: false,
  pdvHidden: false,
});

const catalog = [
  item('CHESTERFIELD SABOR SOLTO', 'CIGARRO'),
  item('CHESTERFIELD MELANCIA', 'CIGARRO'),
  item('CHESTERFIELD FRESH MINT', 'CIGARRO'),
  item('CHESTERFIELD BLUE BOX', 'CIGARRO'),
  item('EIGHT BOX', 'CIGARRO'),
  item('EIGHT SOLTO', 'CIGARRO'),
  item('PALHEIRO JC SOLTO', 'Tabacaria'),
  item('PALHEIROS JC MENTA SOLTO', 'Tabacaria'),
  item('PALHEIROS JC MENTA C/ 10', 'Tabacaria'),
  item('PALHEIROS JC TRADICIONAL C/ 10', 'Tabacaria'),
  item('PALHEIROS JC UVA', 'Tabacaria'),
  item('PALHEIROS JC UVA SOLTO', 'Tabacaria'),
  item('SEDA SOLTA', 'Tabacaria'),
  item('SEDA ZOMO HEMP', 'Tabacaria'),
  item('OLD STAR 1L', 'DESTILADO'),
  item('OLD STAR MACA VERDE 1L', 'DESTILADO'),
  item('DOSE OLD STAR 125ML', 'DOSES'),
  item('DOSE OLD STAR MAÇA VERDE 125ML', 'DOSES'),
  item('ENERGETICO 2LT NOS', null),
  item('DOSE ENERGETICO 2LT NOS 400ML', 'DOSES'),
  item('VODKA ASKOV 900ML', 'DESTILADO'),
  item('DOSE VODKA ASKOV 100ML', 'DOSES'),
  item('DOSE CATUABA 100ML', 'DOSES'),
];
const byName = (name: string) => catalog.find((c) => c.name === name)!.id;

describe('suggestLoose', () => {
  const s = suggestLoose(catalog);
  const of = (loose: string) => s.find((x) => x.looseName === loose)?.candidates.map((c) => `${c.name}:${c.qty}:${c.checked}`);

  it('maço vai para o solto mais específico, com a quantidade certa', () => {
    expect(of('PALHEIROS JC MENTA SOLTO')).toEqual(['PALHEIROS JC MENTA C/ 10:10:true']);
    expect(of('PALHEIRO JC SOLTO')).toEqual(['PALHEIROS JC TRADICIONAL C/ 10:10:true']);
    expect(of('PALHEIROS JC UVA SOLTO')).toEqual(['PALHEIROS JC UVA:10:true']);
    expect(of('EIGHT SOLTO')).toEqual(['EIGHT BOX:20:true']);
  });
  it('solto genérico com muitos candidatos vem desmarcado', () => {
    expect(of('CHESTERFIELD SABOR SOLTO')).toEqual([
      'CHESTERFIELD BLUE BOX:20:false',
      'CHESTERFIELD FRESH MINT:20:false',
      'CHESTERFIELD MELANCIA:20:false',
    ]);
    expect(of('SEDA SOLTA')).toEqual(['SEDA ZOMO HEMP:33:true']);
  });
});

describe('suggestDoses', () => {
  const s = suggestDoses(catalog);
  const of = (dose: string) => s.find((x) => x.doseName === dose)!;
  it('acha a garrafa e os ml', () => {
    expect(of('DOSE OLD STAR 125ML')).toMatchObject({ ml: 125, bottle: { id: byName('OLD STAR 1L'), volumeMl: 1000 } });
    expect(of('DOSE OLD STAR MAÇA VERDE 125ML').bottle?.id).toBe(byName('OLD STAR MACA VERDE 1L'));
    expect(of('DOSE ENERGETICO 2LT NOS 400ML')).toMatchObject({ ml: 400, bottle: { volumeMl: 2000 } });
    expect(of('DOSE VODKA ASKOV 100ML').bottle?.volumeMl).toBe(900);
    expect(of('DOSE CATUABA 100ML').bottle).toBeNull();
  });
  it('volume pelo nome', () => {
    expect(volumeFromName('GIN QN MACA VERDE')).toBe(1000);
    expect(volumeFromName('BALLY 2L')).toBe(2000);
  });
});
