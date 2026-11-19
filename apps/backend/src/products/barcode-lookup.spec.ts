import { parseCosmos, parseOpenFoodFacts } from './barcode-lookup.js';

describe('parseOpenFoodFacts', () => {
  it('monta nome com marca e quantidade, sem repetir a marca', () => {
    const r = parseOpenFoodFacts({
      status: 1,
      product: { product_name_pt: 'Refrigerante Coca-Cola 2Lt', brands: 'Coca-Cola', quantity: '2l', categories_tags: ['pt:Bebida'] },
    });
    expect(r).toEqual({ name: 'Refrigerante Coca-Cola 2Lt', brand: 'Coca-Cola', quantity: '2l' });
  });

  it('usa product_name quando não há nome em português', () => {
    expect(parseOpenFoodFacts({ status: 1, product: { product_name: '51 Ice balada' } })?.name).toBe('51 Ice balada');
  });

  it('não encontrado ou sem nome → null', () => {
    expect(parseOpenFoodFacts({ status: 0 })).toBeNull();
    expect(parseOpenFoodFacts({ status: 1, product: { product_name: '  ' } })).toBeNull();
  });
});

describe('parseCosmos', () => {
  it('lê descrição e marca da Cosmos (Bluesoft)', () => {
    expect(parseCosmos({ description: 'CERVEJA HEINEKEN LONG NECK 330ML', brand: { name: 'HEINEKEN' } })).toEqual({
      name: 'CERVEJA HEINEKEN LONG NECK 330ML',
      brand: 'HEINEKEN',
      quantity: null,
    });
  });

  it('sem descrição → null', () => {
    expect(parseCosmos({})).toBeNull();
  });
});
