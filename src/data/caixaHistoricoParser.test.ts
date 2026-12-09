import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ArquivoCaixaHistoricoInput,
  isArquivoRascunho,
  parseCaixaHistoricoCSVs,
} from './caixaHistoricoParser';
import { parseAssociadosLimpoCSV, parseDeParaNomesCSV } from './csvParsers';

const ASSETS_DIR = path.resolve(process.cwd(), 'public/assets/aistudio');

const ARQUIVOS_2022 = [
  'CAIXA_UBE_-_2022_JAN.csv',
  'CAIXA_UBE_-_2022_FEV.csv',
  'CAIXA_UBE_-_2022_MAR.csv',
  'CAIXA_UBE_-_2022_ABR.csv',
  'CAIXA_UBE_-_2022_MAI.csv',
  'CAIXA_UBE_-_2022_JUN.csv',
  'CAIXA_UBE_-_2022_JULHO.csv',
  'CAIXA_UBE_-_2022_AGO.csv',
  'CAIXA_UBE_-_2022_SET.csv',
  'CAIXA_UBE_-_2022_OUT.csv',
  'CAIXA_UBE_-_2022_NOVEMBRO.csv',
  'CAIXA_UBE_-_2022_DEZEMBRO.csv',
];

const ARQUIVOS_2023 = [
  'CAIXA_UBE_-_2023_JAN_6a72f3a0.csv',
  'CAIXA_UBE_-_2023_FEV_6c92d959.csv',
  'CAIXA_UBE_-_2023_MAR_359f9343.csv',
  'CAIXA_UBE_-_2023_ABR_e1b994b6.csv',
  'CAIXA_UBE_-_2023_MAI_f1b8c7fd.csv',
  'CAIXA_UBE_-_2023_JUN_936c8312.csv',
  'CAIXA_UBE_-_2023_JULHO_e4cd3037.csv',
  'CAIXA_UBE_-_2023_AGO_c643b069.csv',
  'CAIXA_UBE_-_2023_SET_8798a726.csv',
  'CAIXA_UBE_-_2023_OUT_cbcf6417.csv',
  'CAIXA_UBE_-_2023_NOVEMBRO_2a2737f0.csv',
  'CAIXA_UBE_-_2023_DEZEMBRO_2880401d.csv',
];

function lerArquivos(nomes: string[]): ArquivoCaixaHistoricoInput[] {
  return nomes.map((nomeArquivo) => ({
    nomeArquivo,
    conteudo: fs.readFileSync(path.join(ASSETS_DIR, nomeArquivo), 'utf8'),
  }));
}

test('Ignora arquivos de rascunho (*_Rascunho.csv e *_Planilha2.csv)', () => {
  assert.equal(isArquivoRascunho('Demonstração UBE 2024_Rascunho.csv'), true);
  assert.equal(isArquivoRascunho('Demonstração UBE 2025_Planilha2.csv'), true);
  assert.equal(isArquivoRascunho('CAIXA_UBE_-_2022_JAN.csv'), false);
});

test('CAIXA UBE 2022 (12 meses): detecta todas as anomalias conhecidas sem corrigir sozinho e confere saldos', (t) => {
  if (!fs.existsSync(path.join(ASSETS_DIR, 'associados_limpo_6cb7ac41.csv'))) {
    t.skip('CSVs reais removidos do bundle público (Bloco A1)');
    return;
  }
  const assocText = fs.readFileSync(path.join(ASSETS_DIR, 'associados_limpo_6cb7ac41.csv'), 'utf8');
  const deParaText = fs.readFileSync(path.join(ASSETS_DIR, 'de_para_nomes_anuidades_78d903c0.csv'), 'utf8');
  const associados = parseAssociadosLimpoCSV(assocText);
  const { aliasesExatos } = parseDeParaNomesCSV(deParaText);

  const res = parseCaixaHistoricoCSVs({
    arquivos: [
      ...lerArquivos(ARQUIVOS_2022),
      { nomeArquivo: 'CAIXA_UBE_2022_Rascunho.csv', conteudo: 'ignorar' },
    ],
    associados,
    aliasesExatos,
    lancamentosExistentes: [],
  });

  // Arquivo rascunho ignorado
  assert.deepEqual(res.arquivosIgnorados, ['CAIXA_UBE_2022_Rascunho.csv']);

  // Todos os 12 meses de 2022 lidos em ordem cronológica
  assert.equal(res.meses.length, 12);
  assert.equal(res.meses[0].chaveAnoMes, '2022-01');
  assert.equal(res.meses[11].chaveAnoMes, '2022-12');

  // 2 linhas de rendimento sem valor descartadas em JUN/2022
  assert.equal(res.totalLinhasDescartadasSemValor, 2);

  // Anomalias de data detectadas e NÃO corrigidas automaticamente
  const dataOut = res.itens.find((i) => i.dataOriginal === '03/102022');
  assert.ok(dataOut, 'Deve detectar 03/102022 em OUT/2022');
  assert.equal(dataOut.dataISO, '');
  assert.equal(dataOut.dataSugeridaISO, '2022-10-03');
  assert.equal(dataOut.requerRevisaoData, true);

  const dataAbr = res.itens.find((i) => i.dataOriginal === '26/04;2022');
  assert.ok(dataAbr, 'Deve detectar 26/04;2022 em ABR/2022');
  assert.equal(dataAbr.dataISO, '');
  assert.equal(dataAbr.dataSugeridaISO, '2022-04-26');
  assert.equal(dataAbr.requerRevisaoData, true);

  const dataJul = res.itens.find((i) => i.dataOriginal === '11/07/20221');
  assert.ok(dataJul, 'Deve detectar 11/07/20221 em JULHO/2022');
  assert.equal(dataJul.dataISO, '');
  assert.equal(dataJul.dataSugeridaISO, '2022-07-11');
  assert.equal(dataJul.requerRevisaoData, true);

  const dataMar2021 = res.itens.find((i) => i.dataOriginal === '21/03/2021');
  assert.ok(dataMar2021, 'Deve detectar 21/03/2021 em MAR/2022');
  assert.equal(dataMar2021.dataISO, '2021-03-21');
  assert.equal(dataMar2021.dataSugeridaISO, '2022-03-21');
  assert.equal(dataMar2021.requerRevisaoData, true);

  // OUT/2022: TOTAL crédito = 950,00 vs soma real = 1.200,00 (com saldo final 13.972,90 fechando com 1.200,00)
  const outMes = res.meses[9];
  assert.equal(outMes.somaCreditosCentavos, 120000);
  assert.equal(outMes.totalCreditoDeclaradoCentavos, 95000);
  assert.equal(outMes.saldoCalculadoCentavos, 1397290);
  assert.equal(outMes.saldoFinalDeclaradoCentavos, 1397290);
  assert.equal(outMes.diferencaSaldoCentavos, 0);
  assert.ok(res.anomalias.some((a) => a.tipo === 'divergencia_total_credito' && a.mes === 10));

  // JUN/2022: rendimento de 0,01 sem reflexo no saldo (diferença de 1 centavo)
  const junMes = res.meses[5];
  assert.equal(junMes.saldoCalculadoCentavos, 1186240);
  assert.equal(junMes.saldoFinalDeclaradoCentavos, 1186239);
  assert.equal(junMes.diferencaSaldoCentavos, 1);
  assert.ok(res.anomalias.some((a) => a.tipo === 'divergencia_saldo_mes' && a.mes === 6));

  // NOV/2022: 13.804.32 no bloco da aplicação marcado como anomalia e bloco não vira lançamento
  assert.ok(
    res.anomalias.some((a) => a.tipo === 'valor_aplicacao_invalido' && a.valorOriginal === '13.804.32')
  );
  assert.ok(res.saldosAplicacao.length >= 10, 'Deve extrair blocos informativos de aplicação (JAN, NOV, DEZ)');
  assert.equal(
    res.itens.some((i) => i.descricao.toLowerCase().includes('saldo com investimentos')),
    false,
    'Bloco de aplicação não pode virar lançamento'
  );

  // MAI/2022: número solto "4" na coluna I ignorado sem quebrar o lançamento
  assert.ok(res.anomalias.some((a) => a.tipo === 'coluna_extra_ignorada' && a.mes === 5));
  const gorete = res.itens.find((i) => i.descricao.includes('Maria Gorete'));
  assert.ok(gorete);
  assert.equal(gorete.valorCentavos, 30000);

  // Encadeamento interno 2022 (JAN -> DEZ) fecha sem divergência
  for (let m = 0; m < 11; m++) {
    assert.equal(
      res.meses[m].encadeamentoProximoMes?.ok,
      true,
      `Encadeamento ${res.meses[m].chaveAnoMes} deve bater com mês seguinte`
    );
  }

  // Saldo corrente recalculado em JAN/2022 fecha em R$ 11.195,58
  const itensJan = res.itens.filter((i) => i.mes === 1);
  assert.equal(itensJan[itensJan.length - 1].saldoCorrenteCentavos, 1119558);

  // DEZ/2022 fecha em R$ 10.613,71
  assert.equal(res.meses[11].saldoCalculadoCentavos, 1061371);
  assert.equal(res.meses[11].saldoFinalDeclaradoCentavos, 1061371);

  // Anuidades sem match exato vão para fila de Vínculos Pendentes
  assert.ok(res.vinculosPendentesSugeridos.length > 0);
});

test('Encadeamento 2022 + 2023 (24 meses) sinaliza divergência DEZ/2022 → JAN/2023 sem bloquear importação', (t) => {
  if (!fs.existsSync(path.join(ASSETS_DIR, ARQUIVOS_2022[0]))) {
    t.skip('CSVs reais removidos do bundle público (Bloco A1)');
    return;
  }
  const res = parseCaixaHistoricoCSVs({
    arquivos: [...lerArquivos(ARQUIVOS_2022), ...lerArquivos(ARQUIVOS_2023)],
    associados: [],
    aliasesExatos: {},
    lancamentosExistentes: [],
  });

  assert.equal(res.meses.length, 24);
  const dez2022 = res.meses.find((m) => m.chaveAnoMes === '2022-12');
  assert.ok(dez2022?.encadeamentoProximoMes);
  assert.equal(dez2022.encadeamentoProximoMes.proximoAnoMes, '2023-01');
  assert.equal(dez2022.encadeamentoProximoMes.ok, false);
  assert.ok(
    res.anomalias.some((a) => a.tipo === 'divergencia_encadeamento' && a.ano === 2022 && a.mes === 12)
  );
});
