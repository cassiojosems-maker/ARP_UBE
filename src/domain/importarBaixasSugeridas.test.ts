import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  avaliarLoteBaixasSugeridas,
  decodeTextBufferAuto,
  gerarIdParcelaImportada,
  gerarProximaMatricula,
  montarAssociadoDePagamento,
  parseNovosAssociadosCandidatosCSV,
  parsePagamentosIdentificadosCSV,
} from './importarBaixasSugeridas';
import { parseAssociadosLimpoCSV } from '../data/csvParsers';
import { calcularAnuidadeParaAssociado } from './anuidadeRules';
import { CONFIG_EXERCICIOS_INICIAL } from '../data/defaults';
import { Anuidade, Associado, CreditoAssociado, Parcela } from './types';

const baseDir = path.resolve(process.cwd(), 'public/assets/aistudio');

function criarAssociadoFixture(partial: Partial<Associado> & { matricula: string; nomeCivil: string }): Associado {
  return {
    matricula: partial.matricula,
    nomeCivil: partial.nomeCivil,
    nomeLiterario: partial.nomeLiterario || partial.nomeCivil,
    aniversarioDDMM: '',
    dataFiliacao: partial.dataFiliacao || `${partial.anoFiliacao || 2020}-01-01`,
    anoFiliacao: partial.anoFiliacao ?? 2020,
    regraAnuidade: partial.regraAnuidade ?? 'ANTERIOR_2024',
    categoria: partial.categoria || 'Efetivo',
    status: partial.status || 'Ativo',
    email: '',
    telefone: '',
    endereco: '',
    cpf: '',
    aliases: partial.aliases || [],
    observacoes: '',
    oposicaoComunicacao: false,
    criadoEm: '2026-01-01T00:00:00Z',
    atualizadoEm: '2026-01-01T00:00:00Z',
  };
}

test('parsePagamentosIdentificadosCSV lê o CSV de pagamentos identificados com BOM e ";"', () => {
  const csvPath = path.join(baseDir, 'pagamentos_anuidade_identificados_033848bf.csv');
  const sampleCsv =
    '\uFEFFid_pagamento;data;valor;documento;origem;tipo_receita;nome_pagador;matricula;nome_associado;confianca;criterio;candidatos;alocacao_sugerida;excedente;acao\n' +
    'pag_001;2026-03-10;300,00;DOC123;planilha;Anuidade;MARIA SILVA;UBE-0001;Maria Silva;alta;nome_exato;;2025: 300,00;0,00;BAIXAR\n' +
    'pag_002;2026-03-15;150,00;DOC124;extrato;Anuidade;JOAO SOUZA;UBE-0002;João Souza;media;similaridade;;2026: 150,00;0,00;REVISAR\n' +
    'pag_003;2026-04-01;300,00;DOC125;extrato;Anuidade;FULANO NOVO;;;baixa;nao_encontrado;;;0,00;CADASTRAR/IDENTIFICAR\n' +
    'pag_004;2026-04-02;80,00;DOC126;extrato;A classificar;CICLANO;;;baixa;;;;0,00;CLASSIFICAR\n' +
    'pag_005;2026-04-05;300,00;DOC127;planilha;Anuidade;ANA NOVATA;UBE-0003;Ana Novata;alta;nome_exato;;;300,00;CREDITO (1º ano isento)\n';

  const text = fs.existsSync(csvPath)
    ? decodeTextBufferAuto(fs.readFileSync(csvPath))
    : sampleCsv;
  const rows = parsePagamentosIdentificadosCSV(text);

  assert.ok(rows.length >= 5);
  assert.ok(rows.some((r) => r.grupoAcao === 'BAIXAR'));
  assert.ok(rows.some((r) => r.grupoAcao === 'REVISAR'));
  assert.ok(rows.some((r) => r.grupoAcao === 'CADASTRAR/IDENTIFICAR'));
  assert.ok(rows.some((r) => r.grupoAcao === 'CLASSIFICAR'));
  assert.ok(rows.every((r) => r.idPagamento && r.valorCentavos > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.data)));
});

test('avaliarLoteBaixasSugeridas aplica apenas BAIXAR alta e CREDITO em lote, mantendo idempotência', () => {
  const associados: Associado[] = [
    criarAssociadoFixture({
      matricula: 'UBE-0001',
      nomeCivil: 'Maria Silva',
      anoFiliacao: 2020,
      regraAnuidade: 'ANTERIOR_2024',
    }),
    criarAssociadoFixture({
      matricula: 'UBE-0002',
      nomeCivil: 'João Souza',
      anoFiliacao: 2020,
      regraAnuidade: 'ANTERIOR_2024',
    }),
    criarAssociadoFixture({
      matricula: 'UBE-0003',
      nomeCivil: 'Ana Novata',
      anoFiliacao: 2026,
      regraAnuidade: 'NOVO_2024',
    }),
  ];

  const anuidades: Anuidade[] = [];
  for (const ano of [2024, 2025, 2026]) {
    const cfg = CONFIG_EXERCICIOS_INICIAL[ano];
    for (const a of associados) {
      const calc = calcularAnuidadeParaAssociado(a, cfg, '2026-12-09');
      if (calc.elegivel && calc.anuidade) anuidades.push(calc.anuidade);
    }
  }

  const sampleCsv =
    '\uFEFFid_pagamento;data;valor;documento;origem;tipo_receita;nome_pagador;matricula;nome_associado;confianca;criterio;candidatos;alocacao_sugerida;excedente;acao\n' +
    'pag_001;2026-03-10;300,00;DOC123;planilha;Anuidade;MARIA SILVA;UBE-0001;Maria Silva;alta;nome_exato;;2024: 300,00;0,00;BAIXAR\n' +
    'pag_002;2026-03-15;150,00;DOC124;extrato;Anuidade;JOAO SOUZA;UBE-0002;João Souza;media;similaridade;;2024: 150,00;0,00;REVISAR\n' +
    'pag_005;2026-04-05;300,00;DOC127;planilha;Anuidade;ANA NOVATA;UBE-0003;Ana Novata;alta;nome_exato;;;300,00;CREDITO (1º ano isento)\n';

  const rows = parsePagamentosIdentificadosCSV(sampleCsv);

  const avaliacao1 = avaliarLoteBaixasSugeridas({
    linhas: rows,
    associados,
    anuidades,
    parcelas: [],
    lancamentos: [],
    creditos: [],
  });

  for (const item of avaliacao1.itens) {
    if (item.podeAplicarEmLote) {
      assert.ok(
        (item.linha.grupoAcao === 'BAIXAR' && item.linha.confianca === 'alta') ||
          item.linha.grupoAcao === 'CREDITO',
        `Item ${item.linha.idPagamento} não deveria poder aplicar em lote`
      );
    }
  }
  assert.ok(avaliacao1.totalAplicaveisBaixa > 0);

  const primeiroAplicavel = avaliacao1.itens.find(
    (i) => i.podeAplicarEmLote && i.plano && i.plano.alocacoes.length > 0
  )!;
  const aloc0 = primeiroAplicavel.plano!.alocacoes[0];
  const parcelaJaExistente: Parcela = {
    id: gerarIdParcelaImportada(primeiroAplicavel.linha.idPagamento, aloc0.exercicio),
    anuidadeId: aloc0.anuidadeId,
    matricula: primeiroAplicavel.linha.matricula,
    exercicio: aloc0.exercicio,
    numero: 1,
    totalParcelas: 1,
    vencimento: '2026-03-31',
    valor: aloc0.valorAlocado,
    valorPago: aloc0.valorAlocado,
    dataPagamento: primeiroAplicavel.linha.data,
    formaPagamento: 'PIX',
    status: 'Paga',
  };

  const avaliacao2 = avaliarLoteBaixasSugeridas({
    linhas: [primeiroAplicavel.linha],
    associados,
    anuidades,
    parcelas: [parcelaJaExistente],
    lancamentos: [],
    creditos: [] as CreditoAssociado[],
  });
  assert.equal(avaliacao2.itens[0].status, 'ja_aplicado');
  assert.equal(avaliacao2.itens[0].podeAplicarEmLote, false);
});

test('parseNovosAssociadosCandidatosCSV decodifica TAB + CR e detecta possível duplicidade antes de criar ficha', () => {
  const associados: Associado[] = [
    criarAssociadoFixture({
      matricula: 'UBE-0017',
      nomeCivil: 'Carmen Conceição Eugênio',
      nomeLiterario: 'Carmen Eugênio',
      anoFiliacao: 2021,
      regraAnuidade: 'ANTERIOR_2024',
    }),
  ];

  const sampleTab =
    'nome_provisorio\tnomes_encontrados\tqtd_pagamentos\ttotal_pago\tprimeiro_pagamento\tultimo_pagamento\texercicios_pagos\tdocumentos\torigens\tpossivel_duplicado\tacao\r' +
    'Carmem Eugênio\tCARMEM EUGENIO\t1\t300,00\t2026-03-10\t2026-03-10\t2026\tDOC999\tplanilha\tUBE-0017 (Carmen Eugênio)\tVerificar duplicidade\r';

  const candidatos = parseNovosAssociadosCandidatosCSV(sampleTab, associados);
  assert.equal(candidatos.length, 1);

  const carmem = candidatos[0];
  assert.ok(carmem.nomeProvisorio.includes('Eugênio'));
  assert.ok(carmem.possivelDuplicado.includes('UBE-0017'));
  assert.ok(
    carmem.candidatosDuplicadosLive.some((cand) => cand.matricula === 'UBE-0017'),
    'Deve sugerir vínculo com UBE-0017 antes de criar ficha nova'
  );

  const proxMat = gerarProximaMatricula(associados);
  assert.match(proxMat, /^UBE-\d{4}$/);
  assert.ok(!associados.some((a) => a.matricula === proxMat));

  const novo = montarAssociadoDePagamento({
    matricula: proxMat,
    nomeCivil: 'Fulano Teste Pagador',
    nomeLiterario: 'Fulano Teste Pagador',
    dataFiliacao: '2026-04-10',
    anoFiliacao: 2026,
    aliases: ['FULANO TESTE'],
    nowISO: '2026-12-09T12:00:00Z',
  });
  assert.equal(novo.dadosIncompletos, true);
  assert.equal(novo.filiacaoProvisoria, true);
  assert.equal(novo.dataFiliacaoConfirmada, false);
  assert.equal(novo.regraAnuidade, 'NOVO_2024');
});
