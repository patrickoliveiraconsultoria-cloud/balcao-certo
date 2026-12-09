import { describe, expect, it } from 'vitest';
import { parseAcquirerSettlementCsv } from './acquirer-settlement-parser.js';

describe('parseAcquirerSettlementCsv', () => {
  it('lê o relatório novo da InfinitePay (vírgula, aspas, Pix junto)', () => {
    const csv = [
      'Data e hora,Meio - Meio,Meio - Bandeira,Meio - Parcelas,Tipo - Origem,Tipo - Dados adicionais,Identificador,Status,Valor (R$),Líquido (R$),Taxa Aplicada - Valor(R$),Taxa Aplicada - Aplicada(%),Plano,NSU,Origem - Nome',
      '08/12/2026 22:35,Pix,Pix,À Vista,Maquininha,NS: 1,E003,Aprovada,"25,25","25,25","0,00",0,Outro,506,FULANA',
      '08/12/2026 22:21,Débito,elo,À Vista,Maquininha,NS: 1,abc,Aprovada,"12,00","11,89","0,11","0,89",1 Dia Útil,507,',
      '08/12/2026 21:10,Crédito,visa,À Vista,Maquininha,NS: 1,def,Aprovada,"1.250,00","1.215,00","35,00","2,8",1 Dia Útil,508,',
      '08/12/2026 20:00,Crédito,visa,À Vista,Maquininha,NS: 1,ghi,Cancelada,"9,00","8,70","0,30",3,1 Dia Útil,509,',
    ].join('\n');
    const lines = parseAcquirerSettlementCsv(csv);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ saleDate: '2026-12-08', saleTime: '22:35', paymentType: 'pix', cardBrand: null, grossAmount: 25.25, externalId: 'E003' });
    expect(lines[1]).toMatchObject({ paymentType: 'debit', cardBrand: 'elo', grossAmount: 12, netAmount: 11.89 });
    expect(lines[2]).toMatchObject({ paymentType: 'credit', cardBrand: 'visa', grossAmount: 1250, netAmount: 1215 });
  });

  it('continua lendo o formato antigo (";", Data da venda, Tipo)', () => {
    const csv = [
      'ID InfinitePay;Data da venda;Bandeira;Tipo;Valor (R$);Valor líquido (R$);Data do depósito',
      'X1;16/11/2026 11h35;mastercard;Crédito;12.0;11.6;17/11/2026',
      'X2;16/11/2026 12h00;visa;Débito;10.99;10.9;17/11/2026',
    ].join('\n');
    const lines = parseAcquirerSettlementCsv(csv);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ externalId: 'X1', saleTime: '11:35', paymentType: 'credit', grossAmount: 12, netAmount: 11.6, settlementDays: 1 });
    expect(lines[1]).toMatchObject({ paymentType: 'debit', cardBrand: 'visa', grossAmount: 10.99 });
  });
});
