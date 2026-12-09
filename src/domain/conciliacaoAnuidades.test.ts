import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classificarConfianca,
  encontrarBaixasSemLancamento,
  extrairPagadorDoHistorico,
  lancamentoJaVinculado,
  planejarAplicacao,
  pontuarCandidatos,
  scorePrefixoTruncado,
  similaridadeDice,
  sugerirConciliacaoAnuidades,
} from './conciliacaoAnuidades';
import { MOTIVO_ISENCAO_1O_ANO } from './anuidadeRules';
import { Anuidade, Associado, CreditoAssociado, Lancamento, Parcela } from './types';

function makeAssociado(overrides: Partial<Associado>): Associado {
  return {
    matricula: 'UBE-0001',
    nomeCivil: 'Associado Padrão',
    nomeLiterario: 'Associado Padrão',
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

function makeAnuidade(overrides: Partial<Anuidade>): Anuidade {
  return {
    id: 'UBE-0001_2026',
    matricula: 'UBE-0001',
    nomeLiterario: 'Associado Padrão',
    exercicio: 2026,
    valorIntegral: 30000,
    percentualDesconto: 0,
    motivoDesconto: '',
    valorDevido: 30000,
    valorPago: 0,
    saldo: 30000,
    dataVencimento: '2026-03-31',
    status: 'Em aberto',
    ...overrides,
  };
}

function makeLancamento(overrides: Partial<Lancamento>): Lancamento {
  return {
    id: 'lanc_1',
    data: '2026-10-22',
    tipo: 'Entrada',
    conta: 'Conta Corrente BB',
    categoria: 'Anuidade',
    centroCusto: 'Institucional',
    historico: '821 Pix - Recebido — 22/10 16:48 99322846100 CRISTIANE DE O',
    documento: '102201',
    valor: 30000,
    conciliado: true,
    origem: 'Import extrato',
    ...overrides,
  };
}

test('extrairPagadorDoHistorico extrai CPF (11 dígitos) e nome removendo reticências', () => {
  const r1 = extrairPagadorDoHistorico(
    '821 Pix - Recebido — 22/10 16:48 99322846100 CRISTIANE DE O'
  );
  assert.equal(r1.cpfCnpj, '99322846100');
  assert.equal(r1.nomePagador, 'CRISTIANE DE O');

  const r2 = extrairPagadorDoHistorico(
    '821 Pix - Recebido — 04/03 11:20 00012345678901 OLEGARIO D...'
  );
  assert.equal(r2.cpfCnpj, '12345678901');
  assert.equal(r2.nomePagador, 'OLEGARIO D');

  const r3 = extrairPagadorDoHistorico(
    '821 Pix - Recebido — 04/03 11:20 00099322846100 OLEGARIO D…'
  );
  assert.equal(r3.cpfCnpj, '99322846100');
  assert.equal(r3.nomePagador, 'OLEGARIO D');
});

test('scorePrefixoTruncado pontua prefixos truncados, iniciais abreviadas e tokens em ordem', () => {
  assert.equal(scorePrefixoTruncado('CRISTIANE DE O', 'Cristiane de Oliveira Souza'), 1);
  assert.equal(scorePrefixoTruncado('ELIAS BORGES D', 'Elias Borges da Silva'), 1);
  assert.equal(scorePrefixoTruncado('LENILDE DA', 'Lenilde da Silva'), 0.8);
  assert.equal(scorePrefixoTruncado('ATHAYDE NERY F', 'Athayde Nery de Freitas Júnior'), 0.85);
  assert.equal(scorePrefixoTruncado('James Jorge B. Flores', 'James Jorge Barbosa Flores'), 0.85);
  assert.equal(scorePrefixoTruncado('CRISTIANE DE O', 'Cristina de Oliveira'), 0);
});

test('similaridadeDice retorna 1 para strings iguais e valor proporcional para bigramas', () => {
  assert.equal(similaridadeDice('Cristiane', 'cristiane'), 1);
  assert.ok(similaridadeDice('CRISTIANE DE O', 'CRISTIANA DE O') >= 0.75);
});

test('CPF idêntico gera confiança alta e dois nomes empatados geram ambigua', () => {
  const cristiane = makeAssociado({
    matricula: 'UBE-0010',
    nomeCivil: 'Cristiane de Oliveira Souza',
    nomeLiterario: 'Cristiane Oliveira',
    cpf: '993.228.461-00',
  });
  const candsCpf = pontuarCandidatos('TERCEIRO QUALQUER', '99322846100', [cristiane]);
  assert.equal(candsCpf.length, 1);
  assert.equal(candsCpf[0].score, 1);
  assert.equal(classificarConfianca(candsCpf), 'alta');

  const maria1 = makeAssociado({
    matricula: 'UBE-0021',
    nomeCivil: 'Maria Aparecida Ferreira',
    nomeLiterario: 'Maria Aparecida Ferreira',
  });
  const maria2 = makeAssociado({
    matricula: 'UBE-0022',
    nomeCivil: 'Maria Aparecida da Silva',
    nomeLiterario: 'Maria Aparecida Silva',
  });
  const candsMaria = pontuarCandidatos('MARIA APARECIDA', '', [maria1, maria2]);
  assert.equal(candsMaria.length, 2);
  assert.equal(classificarConfianca(candsMaria), 'ambigua');
});

test('sugerirConciliacaoAnuidades aloca FIFO no exercício mais antigo primeiro e ignora Baixa de parcela', () => {
  const assoc = makeAssociado({
    matricula: 'UBE-0010',
    nomeCivil: 'Cristiane de Oliveira Souza',
    nomeLiterario: 'Cristiane Oliveira',
  });
  const anuidades: Anuidade[] = [
    makeAnuidade({ id: 'UBE-0010_2025', matricula: 'UBE-0010', exercicio: 2025, saldo: 30000 }),
    makeAnuidade({ id: 'UBE-0010_2026', matricula: 'UBE-0010', exercicio: 2026, saldo: 30000 }),
  ];

  const lancExtrato = makeLancamento({
    id: 'ext_1',
    data: '2026-10-22',
    historico: '821 Pix - Recebido — 22/10 16:48 99322846100 CRISTIANE DE O',
    valor: 30000,
    origem: 'Import extrato',
  });
  const lancBaixaManual = makeLancamento({
    id: 'baixa_1',
    data: '2026-05-10',
    historico: 'Anuidade UBE-MS — exercício 2025',
    valor: 30000,
    origem: 'Baixa de parcela',
  });

  assert.equal(lancamentoJaVinculado(lancBaixaManual, []), true);

  const res = sugerirConciliacaoAnuidades(
    [lancExtrato, lancBaixaManual],
    [assoc],
    anuidades,
    []
  );
  assert.equal(res.jaVinculados, 1);
  assert.equal(res.sugestoes.length, 1);
  assert.equal(res.sugestoes[0].confianca, 'alta');
  assert.equal(res.sugestoes[0].plano?.acao, 'baixar_fifo');
  assert.equal(res.sugestoes[0].plano?.alocacoes.length, 1);
  assert.equal(res.sugestoes[0].plano?.alocacoes[0].exercicio, 2025);
});

test('Pagamento já baixado pela planilha no mesmo mês e valor resulta em vincular_existente', () => {
  const lanc = makeLancamento({
    id: 'ext_plan_1',
    data: '2026-04-15',
    valor: 30000,
  });
  const parcelaPlanilha: Parcela = {
    id: 'hist_UBE-0010_2026_1',
    anuidadeId: 'UBE-0010_2026',
    matricula: 'UBE-0010',
    exercicio: 2026,
    numero: 1,
    totalParcelas: 1,
    vencimento: '2026-03-31',
    valor: 30000,
    valorPago: 30000,
    dataPagamento: '2026-04-28',
    formaPagamento: 'PIX',
    status: 'Paga',
  };

  const encontradas = encontrarBaixasSemLancamento('UBE-0010', lanc, [parcelaPlanilha]);
  assert.equal(encontradas.length, 1);

  const plano = planejarAplicacao(lanc, 'UBE-0010', [], [parcelaPlanilha]);
  assert.equal(plano.acao, 'vincular_existente');
  assert.equal(plano.parcelasExistentes.length, 1);
  assert.equal(plano.alocacoes.length, 0);
  assert.equal(plano.excedenteCentavos, 0);
});

test('Pagamento no 1º ano (isento, valorDevido 0) vira crédito pagamento_1o_ano sem alterar valorDevido', () => {
  const assocNovo = makeAssociado({
    matricula: 'UBE-0099',
    dataFiliacao: '2026-03-01',
    anoFiliacao: 2026,
    regraAnuidade: 'NOVO_2024',
  });
  const anIsenta2026: Anuidade = makeAnuidade({
    id: 'UBE-0099_2026',
    matricula: 'UBE-0099',
    exercicio: 2026,
    valorIntegral: 30000,
    percentualDesconto: 100,
    motivoDesconto: MOTIVO_ISENCAO_1O_ANO,
    valorDevido: 0,
    valorPago: 0,
    saldo: 0,
    status: 'Isento',
  });

  const plano150 = planejarAplicacao(
    makeLancamento({ id: 'ext_150', data: '2026-06-15', valor: 15000 }),
    'UBE-0099',
    [anIsenta2026],
    [],
    new Set(),
    [assocNovo]
  );
  assert.equal(plano150.acao, 'baixar_fifo');
  assert.equal(plano150.alocacoes.length, 0);
  assert.equal(plano150.excedenteCentavos, 15000);
  assert.deepEqual(plano150.credito, { valor: 15000, origem: 'pagamento_1o_ano' });
  assert.equal(anIsenta2026.valorDevido, 0);
});

test('Pagamento de R$ 300 quando há só R$ 150 devido quita R$ 150 e gera crédito excedente_pagamento de R$ 150', () => {
  const assoc = makeAssociado({ matricula: 'UBE-0050', anoFiliacao: 2020 });
  const an2026 = makeAnuidade({
    id: 'UBE-0050_2026',
    matricula: 'UBE-0050',
    exercicio: 2026,
    valorDevido: 15000,
    valorPago: 0,
    saldo: 15000,
    status: 'Em aberto',
  });

  const plano = planejarAplicacao(
    makeLancamento({ id: 'ext_300_exc', data: '2026-07-01', valor: 30000 }),
    'UBE-0050',
    [an2026],
    [],
    new Set(),
    [assoc]
  );
  assert.equal(plano.acao, 'baixar_fifo');
  assert.equal(plano.alocacoes.length, 1);
  assert.equal(plano.alocacoes[0].valorAlocado, 15000);
  assert.equal(plano.alocacoes[0].novoSaldo, 0);
  assert.equal(plano.excedenteCentavos, 15000);
  assert.deepEqual(plano.credito, { valor: 15000, origem: 'excedente_pagamento' });
});

test('lancamentoJaVinculado reconhece lançamento já convertido em crédito do associado', () => {
  const lanc = makeLancamento({ id: 'ext_cred_1', valor: 15000 });
  const cred: CreditoAssociado = {
    id: 'cred_ext_cred_1',
    matricula: 'UBE-0099',
    data: '2026-10-22',
    valor: 15000,
    origem: 'pagamento_1o_ano',
    lancamentoId: 'ext_cred_1',
    status: 'pendente',
    criadoEm: '2026-10-22T12:00:00Z',
  };
  assert.equal(lancamentoJaVinculado(lanc, [], []), false);
  assert.equal(lancamentoJaVinculado(lanc, [], [cred]), true);
});
