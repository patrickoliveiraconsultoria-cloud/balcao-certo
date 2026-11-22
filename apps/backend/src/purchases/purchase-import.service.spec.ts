import { describe, expect, it } from 'vitest';
import { cleanNoteDescription } from './purchase-import.service.js';

describe('cleanNoteDescription', () => {
  it('tira o texto de embalagem da descrição da nota', () => {
    expect(cleanNoteDescription('PALHEIROS JC TRADICIONAL C/10CIG C/ 10MCS')).toBe('PALHEIROS JC TRADICIONAL');
    expect(cleanNoteDescription('CHARUTO TALVIS CORONA BROWN C/ 05UNID')).toBe('CHARUTO TALVIS CORONA BROWN');
    expect(cleanNoteDescription('ISQUEIRO BIC MAXI J6 CARTELA C/12UNID')).toBe('ISQUEIRO BIC MAXI J6 CARTELA');
    expect(cleanNoteDescription('Piteira bem bolado c/ 24livr')).toBe('PITEIRA BEM BOLADO');
  });

  it('mantém medidas que fazem parte do nome do produto', () => {
    expect(cleanNoteDescription('COCA COLA 2LTRS RETORNAVEL ZERO')).toBe('COCA COLA 2LTRS RETORNAVEL ZERO');
    expect(cleanNoteDescription('CERVEJA LATA 350ML')).toBe('CERVEJA LATA 350ML');
  });
});
