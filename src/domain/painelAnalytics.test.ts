import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularEvolucaoMensalAnuidades,
  calcularProporcaoAdimplencia,
  calcularResumoExecutivoInadimplencia,
} from './painelAnalytics';
import { Anuidade, Associado, CreditoAssociado, Lancamento, Parcela } from './types';

function makeLanc(overrides: Partial<Lancamento>): Lancamento {
  return {
    id: 'l1',
    data: '2026-01-10',
    tipo: 'Entrada',
    conta: 'Conta Corrente BB',
    categoria: 'Anuidade',
    centroCusto: 'Institucional',
    historico: 'Pix anuidade',
    documento: '100',
    valor: 30000,
    conciliado: true,
    origem: 'Import extrato',
    ...overrides,
  };
}

function makeParcela(overrides: Partial<Parcela>): Parcela {
  return {
    id: 'p1',
    anuidadeId: 'UBE-0001_2024',
    matricula: 'UBE-0001',
    exercicio: 2024,
    numero: 1,
    totalParcelas: 1,
    vencimento: '2024-03-31',
    valor: 30000,
    valorPago: 30000,
    dataPagamento: '2024-02-15',
    formaPagamento: 'PIX',
    status: 'Paga',
    ...overrides,
  };
}

function makeAnuidade(overrides: Partial<Anuidade>): Anuidade {
  return {
    id: 'UBE-0001_2026',
    matricula: 'UBE-0001',
    nomeLiterario: 'Escritor Teste',
    exercicio: 2026,
    valorIntegral: 30000,
    percentualDesconto: 0,
    motivoDesconto: '',
    valorDevido: 30000,
    valorPago: 30000,
    saldo: 0,
    dataVencimento: '2026-03-31',
    status: 'Quitada',
    ...overrides,
  };
}

test('Agrega arrecadação mensal de anuidades pelo livro caixa, desconta estornos e ignora outras categorias', () => {
  const lancamentos: Lancamento[] = [
    makeLanc({ id: 'l1', data: '2026-01-10', valor: 30000 }),
    makeLanc({ id: 'l2', data: '2026-01-20', valor: 15000 }),
    // Estorno no mesmo mês reduz o valor líquido e a contagem
    makeLanc({
      id: 'l3',
      data: '2026-01-25',
      tipo: 'Saída',
      origem: 'Estorno',
      valor: 15000,
    }),
    // Outra receita que não é anuidade deve ser ignorada
    makeLanc({ id: 'l4', data: '2026-02-10', categoria: 'Livros', valor: 50000 }),
    // Transferência deve ser ignorada
    makeLanc({ id: 'l5', data: '2026-02-12', tipo: 'Transferência', valor: 10000 }),
    // Março com 2 pagamentos (pico do ano)
    makeLanc({ id: 'l6', data: '2026-03-05', valor: 30000 }),
    makeLanc({ id: 'l7', data: '2026-03-18', valor: 30000 }),
    // Ano anterior (2025) para comparativo YoY
    makeLanc({ id: 'l8', data: '2025-01-15', valor: 60000 }),
    makeLanc({ id: 'l9', data: '2025-03-10', valor: 30000 }),
  ];

  const anuidades: Anuidade[] = [
    makeAnuidade({ id: 'a1', exercicio: 2026, valorDevido: 180000 }),
  ];

  const res = calcularEvolucaoMensalAnuidades({
    exercicio: 2026,
    lancamentos,
    parcelas: [],
    anuidades,
  });

  assert.equal(res.fonteDados, 'livro_caixa');
  assert.equal(res.fonteDadosAnterior, 'livro_caixa');
  assert.equal(res.possuiDados, true);
  assert.equal(res.possuiDadosAnterior, true);

  // Jan: 300 + 150 - 150 = 300 (R$ 300,00 -> 30000 centavos)
  assert.equal(res.meses[0].arrecadadoCentavos, 30000);
  assert.equal(res.meses[0].quantidadePagamentos, 1);
  assert.equal(res.meses[0].acumuladoCentavos, 30000);

  // Fev: 0 (Livros e Transferência ignorados)
  assert.equal(res.meses[1].arrecadadoCentavos, 0);
  assert.equal(res.meses[1].acumuladoCentavos, 30000);

  // Mar: 600 (acumulado 900)
  assert.equal(res.meses[2].arrecadadoCentavos, 60000);
  assert.equal(res.meses[2].quantidadePagamentos, 2);
  assert.equal(res.meses[2].acumuladoCentavos, 90000);
  assert.equal(res.meses[2].percentualPrevistoAcumulado, 50);

  assert.equal(res.totalArrecadadoCentavos, 90000);
  assert.equal(res.totalAnteriorCentavos, 90000);
  assert.equal(res.variacaoAnualPct, 0);
  assert.equal(res.percentualRealizado, 50);
  // Média até março (3 meses): 90000 / 3 = 30000
  assert.equal(res.mediaMensalCentavos, 30000);
  assert.equal(res.melhorMes?.mes, 'Mar');
  assert.equal(res.melhorMes?.valorCentavos, 60000);
});

test('Usa fallback de parcelas pagas quando o exercício não tem extrato bancário (ex.: 2024)', () => {
  const parcelas: Parcela[] = [
    makeParcela({ id: 'p1', dataPagamento: '2024-02-15', valorPago: 30000, status: 'Paga' }),
    makeParcela({ id: 'p2', dataPagamento: '2024-02-20', valorPago: 15000, status: 'Paga' }),
    makeParcela({ id: 'p3', dataPagamento: '2024-05-10', valorPago: 30000, status: 'Paga' }),
    // Parcela cancelada não deve entrar
    makeParcela({ id: 'p4', dataPagamento: '2024-05-11', valorPago: 30000, status: 'Cancelada' }),
  ];

  const res = calcularEvolucaoMensalAnuidades({
    exercicio: 2024,
    lancamentos: [],
    parcelas,
    anuidades: [makeAnuidade({ id: 'a2024', exercicio: 2024, valorDevido: 150000 })],
  });

  assert.equal(res.fonteDados, 'parcelas');
  assert.equal(res.possuiDados, true);
  assert.equal(res.possuiDadosAnterior, false);
  assert.equal(res.variacaoAnualPct, null);
  assert.equal(res.meses[1].arrecadadoCentavos, 45000);
  assert.equal(res.meses[1].quantidadePagamentos, 2);
  assert.equal(res.meses[4].arrecadadoCentavos, 30000);
  assert.equal(res.totalArrecadadoCentavos, 75000);
  assert.equal(res.melhorMes?.mes, 'Fev');
});

test('Retorna estado vazio coerente para exercício sem arrecadação registrada', () => {
  const res = calcularEvolucaoMensalAnuidades({
    exercicio: 2027,
    lancamentos: [],
    parcelas: [],
    anuidades: [],
  });

  assert.equal(res.fonteDados, 'vazio');
  assert.equal(res.possuiDados, false);
  assert.equal(res.totalArrecadadoCentavos, 0);
  assert.equal(res.mediaMensalCentavos, 0);
  assert.equal(res.melhorMes, null);
  assert.equal(res.meses.length, 12);
});

function makeAssoc(overrides: Partial<Associado>): Associado {
  return {
    matricula: 'UBE-0001',
    nomeCivil: 'Associado Teste',
    nomeLiterario: 'Associado Teste',
    aniversarioDDMM: '01/01',
    dataFiliacao: '2020-01-01',
    anoFiliacao: 2020,
    regraAnuidade: 'ANTERIOR_2024',
    categoria: 'Efetivo',
    status: 'Ativo',
    email: 'assoc@ubems.org.br',
    telefone: '67999990000',
    endereco: 'Campo Grande/MS',
    aliases: [],
    observacoes: '',
    criadoEm: '2024-01-01T00:00:00Z',
    atualizadoEm: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

test('Calcula proporção de associados em dia vs inadimplentes no escopo geral e por exercício', () => {
  const associados: Associado[] = [
    makeAssoc({ matricula: 'UBE-0001', status: 'Ativo' }), // Em dia em todos os anos
    makeAssoc({ matricula: 'UBE-0002', status: 'Ativo' }), // Inadimplente em 2025, quitado em 2026
    makeAssoc({ matricula: 'UBE-0003', status: 'Ativo' }), // Inadimplente em 2026
    makeAssoc({ matricula: 'UBE-0004', status: 'Ativo' }), // Isento em 2026 (em dia)
    makeAssoc({ matricula: 'UBE-0005', status: 'Licenciado' }), // Fora da base de ativos
  ];

  const anuidades: Anuidade[] = [
    makeAnuidade({
      id: 'UBE-0001_2026',
      matricula: 'UBE-0001',
      exercicio: 2026,
      valorDevido: 30000,
      valorPago: 30000,
      saldo: 0,
      status: 'Quitada',
    }),
    makeAnuidade({
      id: 'UBE-0002_2025',
      matricula: 'UBE-0002',
      exercicio: 2025,
      valorDevido: 30000,
      valorPago: 0,
      saldo: 30000,
      dataVencimento: '2025-03-31',
      status: 'Vencida',
    }),
    makeAnuidade({
      id: 'UBE-0002_2026',
      matricula: 'UBE-0002',
      exercicio: 2026,
      valorDevido: 30000,
      valorPago: 30000,
      saldo: 0,
      dataVencimento: '2026-03-31',
      status: 'Quitada',
    }),
    makeAnuidade({
      id: 'UBE-0003_2026',
      matricula: 'UBE-0003',
      exercicio: 2026,
      valorDevido: 30000,
      valorPago: 10000,
      saldo: 20000,
      dataVencimento: '2026-03-31',
      status: 'Vencida',
    }),
    makeAnuidade({
      id: 'UBE-0004_2026',
      matricula: 'UBE-0004',
      exercicio: 2026,
      valorDevido: 0,
      valorPago: 0,
      saldo: 0,
      status: 'Isento',
    }),
  ];

  const geral = calcularProporcaoAdimplencia({
    associados,
    anuidades,
    hojeISO: '2026-12-09',
  });

  assert.equal(geral.possuiDados, true);
  assert.equal(geral.ativosTotal, 4);
  assert.equal(geral.naoAtivosCount, 1);
  assert.equal(geral.emDiaCount, 2);
  assert.equal(geral.inadimplentesCount, 2);
  assert.equal(geral.emDiaPct, 50);
  assert.equal(geral.inadimplentesPct, 50);
  assert.equal(geral.saldoVencidoTotalCentavos, 50000);
  assert.equal(geral.fatias.length, 2);

  const somente2026 = calcularProporcaoAdimplencia({
    associados,
    anuidades,
    hojeISO: '2026-12-09',
    exercicio: 2026,
  });

  assert.equal(somente2026.emDiaCount, 3);
  assert.equal(somente2026.inadimplentesCount, 1);
  assert.equal(somente2026.emDiaPct, 75);
  assert.equal(somente2026.inadimplentesPct, 25);
  assert.equal(somente2026.saldoVencidoTotalCentavos, 20000);

  const vazio = calcularProporcaoAdimplencia({
    associados: [],
    anuidades: [],
    hojeISO: '2026-12-09',
  });
  assert.equal(vazio.possuiDados, false);
  assert.equal(vazio.fatias.length, 0);
});

test('calcularResumoExecutivoInadimplencia consolida KPIs, histórico por exercício, aging e não abate crédito pendente', () => {
  const associados: Associado[] = [
    makeAssoc({ matricula: 'UBE-0001', nomeLiterario: 'Quite', status: 'Ativo' }),
    makeAssoc({ matricula: 'UBE-0002', nomeLiterario: 'Atraso 1 Ano', status: 'Ativo', email: '' }),
    makeAssoc({ matricula: 'UBE-0003', nomeLiterario: 'Atraso 3 Anos', status: 'Ativo' }),
    makeAssoc({ matricula: 'UBE-0004', nomeLiterario: 'Licenciado Devedor', status: 'Licenciado' }),
  ];

  const anuidades: Anuidade[] = [
    makeAnuidade({
      id: 'UBE-0001_2026',
      matricula: 'UBE-0001',
      exercicio: 2026,
      valorDevido: 30000,
      valorPago: 30000,
      saldo: 0,
      status: 'Quitada',
    }),
    makeAnuidade({
      id: 'UBE-0002_2026',
      matricula: 'UBE-0002',
      exercicio: 2026,
      valorDevido: 30000,
      valorPago: 0,
      saldo: 30000,
      dataVencimento: '2026-03-31',
      status: 'Vencida',
    }),
    makeAnuidade({
      id: 'UBE-0003_2024',
      matricula: 'UBE-0003',
      exercicio: 2024,
      valorDevido: 30000,
      valorPago: 0,
      saldo: 30000,
      dataVencimento: '2024-03-31',
      status: 'Vencida',
    }),
    makeAnuidade({
      id: 'UBE-0003_2025',
      matricula: 'UBE-0003',
      exercicio: 2025,
      valorDevido: 30000,
      valorPago: 0,
      saldo: 30000,
      dataVencimento: '2025-03-31',
      status: 'Vencida',
    }),
    makeAnuidade({
      id: 'UBE-0003_2026',
      matricula: 'UBE-0003',
      exercicio: 2026,
      valorDevido: 30000,
      valorPago: 10000,
      saldo: 20000,
      dataVencimento: '2026-03-31',
      status: 'Vencida',
    }),
    // Licenciado não deve aparecer na lista de inadimplentes ativos
    makeAnuidade({
      id: 'UBE-0004_2026',
      matricula: 'UBE-0004',
      exercicio: 2026,
      valorDevido: 30000,
      valorPago: 0,
      saldo: 30000,
      dataVencimento: '2026-03-31',
      status: 'Vencida',
    }),
  ];

  const creditos: CreditoAssociado[] = [
    {
      id: 'cred_3',
      matricula: 'UBE-0003',
      data: '2026-06-01',
      valor: 15000,
      origem: 'excedente_pagamento',
      status: 'pendente',
      criadoEm: '2026-06-01T00:00:00Z',
    },
  ];

  const resumo = calcularResumoExecutivoInadimplencia({
    associados,
    anuidades,
    exercicioReferencia: 2026,
    hojeISO: '2026-12-09',
    creditos,
  });

  assert.equal(resumo.ativosTotal, 3);
  assert.equal(resumo.inadimplentesTotal, 2);
  assert.equal(resumo.emDiaTotal, 1);
  assert.equal(resumo.taxaInadimplenciaPct, 67);
  assert.equal(resumo.taxaAdimplenciaPct, 33);
  assert.equal(resumo.creditosPendentesCentavos, 15000);
  // Créditos pendentes NÃO abatem o saldo devido do UBE-0003 (80000)
  assert.equal(resumo.inadimplentesLista.length, 2);
  assert.equal(resumo.inadimplentesLista[0].matricula, 'UBE-0003');
  assert.equal(resumo.inadimplentesLista[0].saldoTotalCentavos, 80000);
  assert.deepEqual(resumo.inadimplentesLista[0].exercicios, [2024, 2025, 2026]);
  assert.equal(resumo.inadimplentesLista[1].matricula, 'UBE-0002');
  assert.equal(resumo.inadimplentesLista[1].possuiEmail, false);

  assert.equal(resumo.faixasAging[0].associadosCount, 1);
  assert.equal(resumo.faixasAging[0].saldoTotalCentavos, 30000);
  assert.equal(resumo.faixasAging[2].associadosCount, 1);
  assert.equal(resumo.faixasAging[2].saldoTotalCentavos, 80000);
  assert.equal(resumo.porExercicio.length, 3);
});

