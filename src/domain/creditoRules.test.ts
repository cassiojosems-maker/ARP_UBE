import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aplicarCreditoEmAnuidadeDomain,
  classificarOrigemCredito,
  criarCreditoAssociado,
  gerarIdCredito,
  obterSaldoCreditoPendente,
  reclassificarCreditoComoDoacaoDomain,
  registrarDevolucaoCreditoDomain,
  resumirCreditosPendentes,
} from './creditoRules';
import { MOTIVO_ISENCAO_1O_ANO } from './anuidadeRules';
import { Anuidade, Associado, CreditoAssociado, Lancamento } from './types';

function makeAssociado(overrides: Partial<Associado> = {}): Associado {
  return {
    matricula: 'UBE-0099',
    nomeCivil: 'Autora Estreante',
    nomeLiterario: 'Autora Estreante',
    aniversarioDDMM: '10/05',
    dataFiliacao: '2026-03-01',
    anoFiliacao: 2026,
    regraAnuidade: 'NOVO_2024',
    categoria: 'Efetivo',
    status: 'Ativo',
    email: 'autora@exemplo.com',
    telefone: '67999990000',
    endereco: 'Campo Grande/MS',
    aliases: [],
    observacoes: '',
    criadoEm: '2026-03-01T00:00:00Z',
    atualizadoEm: '2026-03-01T00:00:00Z',
    ...overrides,
  };
}

function makeAnuidade(overrides: Partial<Anuidade> = {}): Anuidade {
  return {
    id: 'UBE-0099_2026',
    matricula: 'UBE-0099',
    nomeLiterario: 'Autora Estreante',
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

test('Pagamento no 1º ano (isento, valorDevido 0) gera crédito pagamento_1o_ano sem alterar valorDevido', () => {
  const assoc = makeAssociado({ matricula: 'UBE-0099', anoFiliacao: 2026 });
  const anIsenta = makeAnuidade({
    id: 'UBE-0099_2026',
    exercicio: 2026,
    percentualDesconto: 100,
    motivoDesconto: MOTIVO_ISENCAO_1O_ANO,
    valorDevido: 0,
    valorPago: 0,
    saldo: 0,
    status: 'Isento',
  });

  const origem = classificarOrigemCredito({
    associado: assoc,
    anuidadesAssociado: [anIsenta],
    dataPagamento: '2026-06-10',
  });
  assert.equal(origem, 'pagamento_1o_ano');

  const cred = criarCreditoAssociado({
    chaveId: 'ext_150',
    matricula: 'UBE-0099',
    data: '2026-06-10',
    valorCentavos: 15000,
    origem,
    lancamentoId: 'ext_150',
    documento: 'DOC150',
    exercicioReferencia: 2026,
    criadoEm: '2026-06-10T12:00:00Z',
  });

  assert.equal(cred.id, 'cred_ext_150');
  assert.equal(cred.status, 'pendente');
  assert.equal(cred.valor, 15000);
  // Valor devido da anuidade isenta permanece 0
  assert.equal(anIsenta.valorDevido, 0);
  assert.equal(obterSaldoCreditoPendente('UBE-0099', [cred]), 15000);
});

test('Associado sem data de filiação e sem anuidade gerada gera crédito sem_anuidade_gerada', () => {
  const assocSemFiliacao = makeAssociado({
    matricula: 'UBE-0040',
    dataFiliacao: '',
    anoFiliacao: null,
    regraAnuidade: '',
  });
  const origem = classificarOrigemCredito({
    associado: assocSemFiliacao,
    anuidadesAssociado: [],
    dataPagamento: '2026-11-10',
  });
  assert.equal(origem, 'sem_anuidade_gerada');
  assert.equal(gerarIdCredito('pag_0040_1'), 'cred_pag_0040_1');
});

test('Aplicar crédito em anuidade aberta cria parcela paga, atualiza saldo e marca crédito aplicado', () => {
  const cred: CreditoAssociado = criarCreditoAssociado({
    chaveId: 'lanc_300',
    matricula: 'UBE-0010',
    data: '2026-05-10',
    valorCentavos: 15000,
    origem: 'excedente_pagamento',
    lancamentoId: 'lanc_300',
    criadoEm: '2026-05-10T10:00:00Z',
  });

  const an2027 = makeAnuidade({
    id: 'UBE-0010_2027',
    matricula: 'UBE-0010',
    exercicio: 2027,
    valorDevido: 30000,
    valorPago: 0,
    saldo: 30000,
    dataVencimento: '2027-03-31',
    status: 'Em aberto',
  });

  const res = aplicarCreditoEmAnuidadeDomain({
    credito: cred,
    anuidade: an2027,
    decisao: 'Aprovado pela tesouraria aplicar saldo credor na anuidade 2027',
    usuario: 'Tesouraria',
    nowISO: '2027-01-15T14:00:00Z',
    hojeISO: '2027-01-15',
  });

  assert.equal(res.creditoAtualizado.status, 'aplicado');
  assert.equal(res.creditoAtualizado.anuidadeAplicadaId, 'UBE-0010_2027');
  assert.equal(res.creditoResidual, undefined);
  assert.equal(res.parcelaCriada.status, 'Paga');
  assert.equal(res.parcelaCriada.valorPago, 15000);
  assert.equal(res.anuidadeAtualizada.valorPago, 15000);
  assert.equal(res.anuidadeAtualizada.saldo, 15000);
  assert.equal(res.anuidadeAtualizada.status, 'Parcial');
});

test('Reclassificar crédito como contribuição/doação muda categoria do lançamento e encerra crédito', () => {
  const cred: CreditoAssociado = criarCreditoAssociado({
    chaveId: 'lanc_doacao',
    matricula: 'UBE-0010',
    data: '2026-06-01',
    valorCentavos: 15000,
    origem: 'pagamento_1o_ano',
    lancamentoId: 'lanc_doacao',
    criadoEm: '2026-06-01T10:00:00Z',
  });

  const lancOriginal: Lancamento = {
    id: 'lanc_doacao',
    data: '2026-06-01',
    tipo: 'Entrada',
    conta: 'Conta Corrente BB',
    categoria: 'Anuidade',
    centroCusto: 'Institucional',
    historico: 'Pix 1º ano',
    documento: '999',
    valor: 15000,
    conciliado: true,
    origem: 'Import extrato',
  };

  const { creditoAtualizado, lancamentoAtualizado } = reclassificarCreditoComoDoacaoDomain({
    credito: cred,
    lancamento: lancOriginal,
    decisao: 'Associado confirmou que valor é doação espontânea',
    usuario: 'Tesouraria',
    nowISO: '2026-06-05T10:00:00Z',
  });

  assert.equal(creditoAtualizado.status, 'reclassificado');
  assert.equal(lancamentoAtualizado?.categoria, 'Contribuições e Doações');
});

test('Registrar devolução exige lançamento de saída compatível e atualiza resumo pendente', () => {
  const cred1 = criarCreditoAssociado({
    chaveId: 'c1',
    matricula: 'UBE-0010',
    data: '2026-06-01',
    valorCentavos: 15000,
    origem: 'excedente_pagamento',
    criadoEm: '2026-06-01T10:00:00Z',
  });
  const cred2 = criarCreditoAssociado({
    chaveId: 'c2',
    matricula: 'UBE-0020',
    data: '2026-06-02',
    valorCentavos: 30000,
    origem: 'sem_anuidade_gerada',
    criadoEm: '2026-06-02T10:00:00Z',
  });

  const lancEntrada: Lancamento = {
    id: 'l_in',
    data: '2026-06-10',
    tipo: 'Entrada',
    conta: 'Conta Corrente BB',
    categoria: 'Anuidade',
    centroCusto: 'Institucional',
    historico: 'Entrada',
    documento: '1',
    valor: 15000,
    conciliado: true,
    origem: 'Manual',
  };
  assert.throws(() =>
    registrarDevolucaoCreditoDomain({
      credito: cred1,
      lancamentoSaida: lancEntrada,
      decisao: 'Devolução',
      usuario: 'Tesouraria',
      nowISO: '2026-06-10T10:00:00Z',
    })
  );

  const lancSaida: Lancamento = { ...lancEntrada, id: 'l_out', tipo: 'Saída' };
  const { creditoAtualizado: cred1Devolvido } = registrarDevolucaoCreditoDomain({
    credito: cred1,
    lancamentoSaida: lancSaida,
    decisao: 'Pix devolvido ao associado conforme comprovante #1',
    usuario: 'Tesouraria',
    nowISO: '2026-06-10T10:00:00Z',
  });
  assert.equal(cred1Devolvido.status, 'devolvido');

  const resumo = resumirCreditosPendentes([cred1Devolvido, cred2]);
  assert.equal(resumo.quantidadeCreditos, 1);
  assert.equal(resumo.quantidadeAssociados, 1);
  assert.equal(resumo.totalCentavos, 30000);
});
