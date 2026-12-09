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
import { Anuidade, CreditoAssociado, Parcela } from './types';

const baseDir = path.resolve(process.cwd(), 'public/assets/aistudio');

test('parsePagamentosIdentificadosCSV lê o CSV real de pagamentos identificados com BOM e ";"', () => {
  const buf = fs.readFileSync(
    path.join(baseDir, 'pagamentos_anuidade_identificados_033848bf.csv')
  );
  const text = decodeTextBufferAuto(buf);
  const rows = parsePagamentosIdentificadosCSV(text);

  assert.ok(rows.length >= 100, `Esperava >= 100 linhas, veio ${rows.length}`);
  const baixar = rows.filter((r) => r.grupoAcao === 'BAIXAR');
  const revisar = rows.filter((r) => r.grupoAcao === 'REVISAR');
  const cadastrar = rows.filter((r) => r.grupoAcao === 'CADASTRAR/IDENTIFICAR');
  const classificar = rows.filter((r) => r.grupoAcao === 'CLASSIFICAR');

  assert.ok(baixar.length >= 80);
  assert.ok(revisar.length >= 20);
  assert.ok(cadastrar.length >= 10);
  assert.ok(classificar.length >= 10);
  assert.ok(rows.every((r) => r.idPagamento && r.valorCentavos > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.data)));
});

test('avaliarLoteBaixasSugeridas aplica apenas BAIXAR alta e CREDITO em lote, mantendo idempotência', () => {
  const assocCsv = fs.readFileSync(path.join(baseDir, 'associados_limpo_6cb7ac41.csv'), 'utf-8');
  const associados = parseAssociadosLimpoCSV(assocCsv);

  // Gera anuidades 2024..2026 para todos os associados elegíveis
  const anuidades: Anuidade[] = [];
  for (const ano of [2024, 2025, 2026]) {
    const cfg = CONFIG_EXERCICIOS_INICIAL[ano];
    for (const a of associados) {
      const calc = calcularAnuidadeParaAssociado(a, cfg, '2026-12-09');
      if (calc.elegivel && calc.anuidade) anuidades.push(calc.anuidade);
    }
  }

  const pagText = decodeTextBufferAuto(
    fs.readFileSync(path.join(baseDir, 'pagamentos_anuidade_identificados_033848bf.csv'))
  );
  const rows = parsePagamentosIdentificadosCSV(pagText);

  const avaliacao1 = avaliarLoteBaixasSugeridas({
    linhas: rows,
    associados,
    anuidades,
    parcelas: [],
    lancamentos: [],
    creditos: [],
  });

  // Apenas BAIXAR com confianca=alta ou CREDITO podem ser marcados como podeAplicarEmLote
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

  // Testa idempotência: se a parcela imp_<id>_<ex> já existir, marca status === 'ja_aplicado'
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

test('parseNovosAssociadosCandidatosCSV decodifica Windows-1252 + TAB + CR e detecta duplicidade de Carmem Eugênio (UBE-0017)', () => {
  const assocCsv = fs.readFileSync(path.join(baseDir, 'associados_limpo_6cb7ac41.csv'), 'utf-8');
  const associados = parseAssociadosLimpoCSV(assocCsv);

  const candBuf = fs.readFileSync(
    path.join(baseDir, 'novos_associados_candidatos_d3d67522.csv')
  );
  const candText = decodeTextBufferAuto(candBuf);
  const candidatos = parseNovosAssociadosCandidatosCSV(candText, associados);

  assert.ok(candidatos.length >= 8, `Esperava >= 8 candidatos, veio ${candidatos.length}`);

  // Verifica acentuação preservada via Windows-1252
  const carmem = candidatos.find((c) => c.nomeProvisorio.toLowerCase().includes('carmem'));
  assert.ok(carmem, 'Deveria encontrar Carmem Eugênio');
  assert.ok(carmem.nomeProvisorio.includes('Eugênio'), `Acentuação preservada: ${carmem.nomeProvisorio}`);
  assert.ok(carmem.possivelDuplicado.includes('UBE-0017'));
  assert.ok(
    carmem.candidatosDuplicadosLive.some((cand) => cand.matricula === 'UBE-0017'),
    'Deve sugerir vínculo com UBE-0017 antes de criar ficha nova'
  );

  // Testa geração de próxima matrícula livre e criação de ficha provisória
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
