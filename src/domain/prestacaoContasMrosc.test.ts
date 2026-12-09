import test from 'node:test';
import assert from 'node:assert/strict';
import { gerarRelatorioExecucaoFomento } from './prestacaoContasMrosc';
import { CentroCustoConfig, Lancamento } from './types';

function makeCentroFomento(): CentroCustoConfig {
  return {
    id: 'cc_fomento_01',
    nome: 'Termo de Fomento 012/2026 — Feira Literária',
    tipo: 'Termo de Fomento',
    contaSegregada: 'Conta Específica BB Fomento 012',
    ativo: true,
    numeroTermo: 'TF-012/2026',
    orgaoConcedente: 'SECTUR Campo Grande',
    objeto: 'Realização de feira literária e publicação de antologia',
    vigenciaInicio: '2026-03-01',
    vigenciaFim: '2026-10-31',
    valorTotal: 5_000_000, // R$ 50.000,00
    contrapartida: 0,
    rubricas: [
      { id: 'rub_grafica', nome: 'Serviços Gráficos', valorPrevisto: 2_000_000 }, // R$ 20.000,00
      { id: 'rub_palestras', nome: 'Cachês e Palestras', valorPrevisto: 1_000_000 }, // R$ 10.000,00
    ],
    metas: [
      {
        id: 'meta_1',
        descricao: 'Publicar antologia literária',
        indicador: 'Exemplares impressos',
        previsto: '500 exemplares',
        realizado: '500 exemplares',
      },
    ],
  };
}

function makeLancamento(partial: Partial<Lancamento>): Lancamento {
  return {
    id: partial.id || `lanc_${Math.random().toString(36).slice(2, 6)}`,
    data: partial.data || '2026-05-10',
    tipo: partial.tipo || 'Saída',
    conta: partial.conta || 'Conta Específica BB Fomento 012',
    categoria: partial.categoria || 'Despesas de Projeto',
    centroCusto: partial.centroCusto || 'Termo de Fomento 012/2026 — Feira Literária',
    historico: partial.historico || 'Pagamento fornecedor',
    documento: partial.documento ?? 'NF-100',
    valor: partial.valor ?? 100_000,
    conciliado: true,
    origem: 'Manual',
    ...partial,
  };
}

test('gerarRelatorioExecucaoFomento calcula execução por rubrica, saldos e conciliação zerada', () => {
  const centro = makeCentroFomento();
  const lancamentos: Lancamento[] = [
    makeLancamento({
      id: 'rep_1',
      data: '2026-03-10',
      tipo: 'Entrada',
      categoria: 'Repasse de Fomento',
      historico: '1ª Parcela Termo de Fomento',
      valor: 3_000_000, // R$ 30.000,00
    }),
    makeLancamento({
      id: 'rend_1',
      data: '2026-04-30',
      tipo: 'Entrada',
      categoria: 'Rendimentos de Aplicação',
      historico: 'Rendimento poupança vinculada',
      valor: 50_000, // R$ 500,00
    }),
    makeLancamento({
      id: 'pag_1',
      data: '2026-05-15',
      tipo: 'Saída',
      rubricaId: 'rub_grafica',
      numeroDocumentoFiscal: 'NF-e 4501',
      nomeContraparte: 'Gráfica Pantanal Ltda',
      fornecedorCnpjCpf: '12.345.678/0001-90',
      historico: 'Impressão de 500 antologias',
      valor: 1_500_000, // R$ 15.000,00
    }),
    makeLancamento({
      id: 'pag_2',
      data: '2026-06-20',
      tipo: 'Saída',
      rubricaId: 'rub_palestras',
      numeroDocumentoFiscal: 'RPA 08/2026',
      nomeContraparte: 'Escritora Convidada',
      fornecedorCnpjCpf: '123.456.789-00',
      historico: 'Palestra abertura',
      valor: 400_000, // R$ 4.000,00
    }),
  ];

  // Saldo esperado: 0 + 3.050.000 - 1.900.000 = 1.150.000 (R$ 11.500,00)
  const rel = gerarRelatorioExecucaoFomento(centro, lancamentos, {
    inicio: '2026-03-01',
    fim: '2026-10-31',
    saldoInicialCentavos: 0,
    saldoExtratoInformadoCentavos: 1_150_000,
  });

  assert.equal(rel.resumo.repassesRecebidos, 3_000_000);
  assert.equal(rel.resumo.rendimentosAplicacao, 50_000);
  assert.equal(rel.resumo.despesasPagas, 1_900_000);
  assert.equal(rel.resumo.saldoAtual, 1_150_000);
  assert.equal(rel.resumo.saldoADevolver, 1_150_000);

  const rubGrafica = rel.execucaoRubricas.find((r) => r.id === 'rub_grafica')!;
  assert.equal(rubGrafica.executado, 1_500_000);
  assert.equal(rubGrafica.saldo, 500_000);
  assert.equal(rubGrafica.percentualExecutado, 75);
  assert.equal(rubGrafica.estourada, false);

  assert.equal(rel.conciliacaoConta.saldoFinalCalculado, 1_150_000);
  assert.equal(rel.conciliacaoConta.diferenca, 0);
  assert.equal(rel.conciliacaoConta.conciliada, true);
  assert.equal(rel.alertas.length, 0);
});

test('gerarRelatorioExecucaoFomento detecta alertas MROSC e divergência na conciliação', () => {
  const centro = makeCentroFomento();
  const lancamentos: Lancamento[] = [
    makeLancamento({
      id: 'rep_1',
      data: '2026-03-05',
      tipo: 'Entrada',
      categoria: 'Repasse de Fomento',
      historico: 'Repasse único',
      valor: 3_000_000,
    }),
    // Fora de vigência + sem rubrica + sem doc fiscal + em espécie
    makeLancamento({
      id: 'desp_irregular',
      data: '2026-11-15',
      tipo: 'Saída',
      conta: 'Caixa em Espécie',
      documento: '',
      numeroDocumentoFiscal: '',
      rubricaId: undefined,
      historico: 'Pagamento em dinheiro fora do prazo',
      valor: 200_000,
    }),
    // Estoura rubrica de palestras (> 100%)
    makeLancamento({
      id: 'desp_estouro',
      data: '2026-06-10',
      tipo: 'Saída',
      rubricaId: 'rub_palestras',
      numeroDocumentoFiscal: 'NF 99',
      historico: 'Palestra acima do previsto',
      valor: 1_200_000, // previsto 1.000.000 -> 120%
    }),
    // Mistura de recursos: despesa institucional usando a conta específica do termo
    makeLancamento({
      id: 'desp_mistura',
      data: '2026-07-01',
      tipo: 'Saída',
      centroCusto: 'Institucional',
      conta: 'Conta Específica BB Fomento 012',
      historico: 'Tarifa institucional paga na conta do termo',
      valor: 10_000,
    }),
  ];

  // Sem restringir período para capturar a despesa fora da vigência (novembro)
  const rel = gerarRelatorioExecucaoFomento(centro, lancamentos, {
    inicio: '2026-01-01',
    fim: '2026-12-31',
    saldoInicialCentavos: 0,
    saldoExtratoInformadoCentavos: 1_500_000, // calculado na conta específica: 3.000.000 - 1.200.000 - 10.000 = 1.790.000
  });

  const tiposAlertas = new Set(rel.alertas.map((a) => a.tipo));
  assert.ok(tiposAlertas.has('fora_vigencia'), 'Deve alertar fora_vigencia');
  assert.ok(tiposAlertas.has('sem_rubrica'), 'Deve alertar sem_rubrica');
  assert.ok(tiposAlertas.has('sem_documento_fiscal'), 'Deve alertar sem_documento_fiscal');
  assert.ok(tiposAlertas.has('pagamento_especie'), 'Deve alertar pagamento_especie');
  assert.ok(tiposAlertas.has('conta_incorreta'), 'Deve alertar conta_incorreta');
  assert.ok(tiposAlertas.has('rubrica_estourada'), 'Deve alertar rubrica_estourada');
  assert.ok(tiposAlertas.has('mistura_recursos'), 'Deve alertar mistura_recursos');

  const rubPalestras = rel.execucaoRubricas.find((r) => r.id === 'rub_palestras')!;
  assert.equal(rubPalestras.estourada, true);
  assert.equal(rubPalestras.percentualExecutado, 120);

  // Diferença de conciliação não-zero: 1.790.000 - 1.500.000 = 290.000
  assert.equal(rel.conciliacaoConta.saldoFinalCalculado, 1_790_000);
  assert.equal(rel.conciliacaoConta.diferenca, 290_000);
  assert.equal(rel.conciliacaoConta.conciliada, false);
});
