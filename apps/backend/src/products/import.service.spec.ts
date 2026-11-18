import { ImportService } from './import.service.js';

/**
 * Fixture mirrors the real "estoque pata beer.csv" exported by the previous
 * POS: Latin-1 encoded, ";" separated, decimal comma, "SEM GTIN" for items
 * without a barcode, and headers like "Valor de Custo" / "Categoria".
 */
const CSV = [
  'Código;Nome;Código de Barras;Categoria;Código do Produto;Valor de Custo;Valor de Venda;Estoque;Tipo;Pesável;Composição',
  '1;51 ICE BALADA LN;7896002111034;BEBIDAS MISTAS;1;4,29;7,00;217,00;00;Não;Não',
  '3;51 ICE KIWI LN;SEM GTIN;BEBIDAS MISTAS;3;4,29;7,00;-9,00;00;Não;Não',
  '11;AGUA + GALÃO;SEM GTIN;ÁGUA;2431;1.015,50;35,00;-3,00;00;Não;Não',
].join('\r\n');

function service() {
  return new ImportService({} as never, {} as never);
}

describe('ImportService.parseSpreadsheet', () => {
  const rows = service().parseSpreadsheet(Buffer.from(CSV, 'latin1'));

  it('reads every row', () => {
    expect(rows.map((r) => r.name)).toEqual(['51 ICE BALADA LN', '51 ICE KIWI LN', 'AGUA + GALÃO']);
  });

  it('maps "Valor de Custo"/"Valor de Venda" with decimal comma', () => {
    expect(rows[0]).toMatchObject({ costLast: 4.29, priceSale: 7 });
    expect(rows[2]).toMatchObject({ costLast: 1015.5, priceSale: 35 });
  });

  it('keeps real barcodes and drops placeholders like "SEM GTIN"', () => {
    expect(rows[0].barcode).toBe('7896002111034');
    expect(rows[1].barcode).toBeNull();
  });

  it('reads the category name', () => {
    expect(rows[0].categoryName).toBe('BEBIDAS MISTAS');
    expect(rows[2].categoryName).toBe('ÁGUA');
  });
});

describe('ImportService.parseSpreadsheet — barcodes', () => {
  it('keeps leading zeros of UPC-A codes from CSV', () => {
    const csv = 'Nome;Código de Barras\r\nRED BULL 250ML;001126999100';
    const [row] = service().parseSpreadsheet(Buffer.from(csv, 'latin1'));
    expect(row.barcode).toBe('001126999100');
  });
});
