import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  extrairContraparteBB,
  parseAssociadosLimpoCSV,
  parseDemonstrativoComplementosCSV,
  parseDemonstrativoOficialCSV,
  parseDeParaNomesCSV,
  parseDetalhamentoCaixaDRE,
  parseExtratoBBCSV,
  sugerirClassificacaoExtrato,
} from './csvParsers';
import { calcularDemonstrativoMensal } from '../domain/anuidadeRules';
import { CONFIG_ENTIDADE_INICIAL, PLANO_CONTAS_INICIAL } from './defaults';
import { Lancamento } from '../domain/types';

test('parseAssociadosLimpoCSV lida com UTF-8 BOM, campos entre aspas com quebra de linha e regras', () => {
  const sample = `\uFEFFmatricula;nome_civil;nome_literario;aniversario_ddmm;data_filiacao;ano_filiacao;regra_anuidade;endereco;telefone;email;status_inicial;pendencias_cadastro;observacoes
UBE-0042;James Jorge Barbosa Flores;Jaminho;08/01;2018-04-12;2018;ANTERIOR_2024;Rua X;67999520443;"bjamesjorge@gmail.com \njames2@gmail.com";Ativo;;Cadastro 2026
UBE-0040;Ismael da Silva Machado;Ismael Machado;28/03;;;;Rua Y;67992244343;machado.ism@gmail.com;Ativo;sem data de filiação;`;

  const list = parseAssociadosLimpoCSV(sample);
  assert.equal(list.length, 2);
  assert.equal(list[0].matricula, 'UBE-0042');
  assert.equal(list[0].email, 'bjamesjorge@gmail.com');
  assert.equal(list[0].regraAnuidade, 'ANTERIOR_2024');
  assert.equal(list[1].anoFiliacao, null);
  assert.equal(list[1].pendenciasCadastro, 'sem data de filiação');
});

test('parseDeParaNomesCSV separa exatos de vínculos pendentes', () => {
  const sample = `\uFEFFnome_na_planilha_anuidades;exercicios;matricula_sugerida;nome_civil_sugerido;confianca;conferido_por_cassio
Benedito Lima;2024,2025,2026;UBE-0014;Benedito G.C. Lima;exato;
Cássio José Rodrigues;2024,2025,2026;UBE-0018;Cássio José Rodrigues Pereira;provavel;
André Alvez;2024,2025,2026;;;nao encontrado;`;

  const { aliasesExatos, vinculosPendentes } = parseDeParaNomesCSV(sample);
  assert.equal(aliasesExatos['benedito lima'], 'UBE-0014');
  assert.equal(vinculosPendentes.length, 2);
  assert.equal(vinculosPendentes[0].confianca, 'provavel');
  assert.equal(vinculosPendentes[1].confianca, 'nao encontrado');
});

test('parseExtratoBBCSV junta 2 linhas, extrai CPF/pagador e detecta duplicidades com ou sem pontos', () => {
  const sample = `\uFEFF1;;;;;;;;;;;;;
1;t. balancete;Dt. movimento;Ag. origem;Lote;Histórico;Documento;Valor R$;Saldo;;;;;
2;25/02/2026;3;0;0;000 Saldo Anterior;;;5.985,96 C;;;;;
3;02/03/2026;3;0;14397;821 Pix - Recebido;20.610.451.384.581;30,00 C;;Anuidade;30;;;
4;;3;;;02/03 06:10 25715780144 ELIAS BORGES D;;;;;;;;
5;04/03/2026;3;0;13113;170 Tar Mensal Programa Relac;810.630.700.149.672;5,00 D;5.345,40 C;;5;;;
6;;3;;;Cobrança referente 27/02/2026;;;;;;;;`;

  const assoc = parseAssociadosLimpoCSV(
    `matricula;nome_civil;nome_literario;aniversario_ddmm;data_filiacao;ano_filiacao;regra_anuidade;endereco;telefone;email;status_inicial;pendencias_cadastro;observacoes
UBE-0026;Elias Borges de Campos;Elias Borges;24/11;2004-04-13;2004;ANTERIOR_2024;Rua X;6799341077;elias@test.com;Ativo;;`
  );

  const layout = CONFIG_ENTIDADE_INICIAL.layoutsExtrato[0];
  const itens = parseExtratoBBCSV(sample, layout, assoc, []);
  assert.equal(itens.length, 2);
  assert.equal(itens[0].valorCentavos, 3000);
  assert.equal(itens[0].tipo, 'Entrada');
  assert.equal(itens[0].categoriaSugerida, 'Anuidade');
  assert.equal(itens[0].matriculaSugerida, 'UBE-0026');
  assert.equal(itens[0].cpfCnpjExtraido, '25715780144');

  assert.equal(itens[1].valorCentavos, 500);
  assert.equal(itens[1].tipo, 'Saída');
  assert.equal(itens[1].categoriaSugerida, 'Tarifas bancárias');

  // Duplicidade quando o lançamento anterior não tinha pontos no número do documento
  const existentes: Lancamento[] = [
    {
      id: 'l1',
      data: '2026-03-02',
      tipo: 'Entrada',
      conta: 'Conta Corrente BB',
      categoria: 'Anuidade',
      centroCusto: 'Institucional',
      historico: 'Pix',
      documento: '20610451384581',
      valor: 3000,
      conciliado: true,
      origem: 'Import extrato',
    },
  ];
  const itensComDup = parseExtratoBBCSV(sample, layout, assoc, existentes);
  assert.equal(itensComDup[0].duplicado, true);
  assert.equal(itensComDup[1].duplicado, false);

  const contraparte = extrairContraparteBB('02/03 06:10 25715780144 ELIAS BORGES D');
  assert.equal(contraparte.cpfCnpj, '25715780144');
  assert.equal(contraparte.nomePagador, 'ELIAS BORGES D');
});

test('Extrato BB 2026 atualizado (até 09/12/2026) + Demonstrativo 2026 fecham DRE ao centavo', (t) => {
  const baseDir = path.resolve(process.cwd(), 'public/assets/aistudio');
  if (!fs.existsSync(path.join(baseDir, 'associados_limpo_6cb7ac41.csv'))) {
    t.skip('CSVs reais removidos do bundle público (Bloco A1)');
    return;
  }
  const assocCsv = fs.readFileSync(path.join(baseDir, 'associados_limpo_6cb7ac41.csv'), 'utf-8');
  const ext2026Csv = fs.readFileSync(
    path.join(baseDir, 'Demonstra__o_UBE_2025_extrato_2026_54f4312d.csv'),
    'utf-8'
  );
  const dre2026Csv = fs.readFileSync(
    path.join(baseDir, 'Demonstra__o_UBE_2025_extrato_2026_2_75bdcdb8.csv'),
    'utf-8'
  );

  const associados = parseAssociadosLimpoCSV(assocCsv);
  const layout2026 = CONFIG_ENTIDADE_INICIAL.layoutsExtrato.find((l) => l.id === 'bb_2026')!;
  const itens2026 = parseExtratoBBCSV(ext2026Csv, layout2026, associados, []);

  // Verifica lançamentos de Novembro e Dezembro/2026
  const nov = itens2026.filter((i) => i.data.startsWith('2026-11-'));
  const dez = itens2026.filter((i) => i.data.startsWith('2026-12-'));
  assert.equal(nov.length, 8);
  assert.equal(dez.length, 6);

  // Verifica identificação de associados nos pagamentos de Nov e Dez/2026
  const marcia = nov.find((i) => i.nomePagadorExtraido?.includes('MARCIA HELENA'));
  const james = nov.find((i) => i.nomePagadorExtraido?.includes('JAMES JORGE'));
  const ismaelNov = nov.find((i) => i.nomePagadorExtraido?.includes('ISMAEL'));
  const vicente = nov.find((i) => i.nomePagadorExtraido?.includes('VICENTE'));
  const rosangelaF = dez.find((i) => i.nomePagadorExtraido?.includes('ROSANGELA F'));
  const rosangelaM = dez.find((i) => i.nomePagadorExtraido?.includes('ROSANGELA M'));
  const carmen = dez.find((i) => i.nomePagadorExtraido?.includes('CARMEN CONC'));

  assert.equal(marcia?.matriculaSugerida, 'UBE-0057');
  assert.equal(marcia?.categoriaSugerida, 'Anuidade');
  assert.equal(marcia?.classificacaoOriginal, 'Anuidade');
  assert.equal(james?.matriculaSugerida, 'UBE-0042');
  assert.equal(james?.categoriaSugerida, 'Anuidade');
  assert.equal(ismaelNov?.matriculaSugerida, 'UBE-0040');
  assert.equal(ismaelNov?.categoriaSugerida, 'Anuidade');
  assert.equal(vicente?.categoriaSugerida, 'Camisetas e Bags');
  assert.equal(vicente?.classificacaoOriginal, 'Aquisição');
  assert.equal(rosangelaF?.matriculaSugerida, 'UBE-0082');
  assert.equal(rosangelaF?.categoriaSugerida, 'Anuidade');
  assert.equal(rosangelaM?.matriculaSugerida, undefined);
  assert.equal(rosangelaM?.categoriaSugerida, 'Anuidade');
  assert.equal(rosangelaM?.classificacaoOriginal, 'Anuidade');
  assert.equal(carmen?.matriculaSugerida, 'UBE-0017');
  assert.equal(carmen?.categoriaSugerida, 'Anuidade');

  const lancamentosExtrato: Lancamento[] = itens2026.map((item) => ({
    id: item.id,
    data: item.data,
    tipo: item.tipo,
    conta: 'Conta Corrente BB',
    contaDestino: item.contaDestino,
    categoria: item.categoriaSugerida,
    centroCusto: 'Institucional',
    historico: item.historico,
    documento: item.documento,
    valor: item.valorCentavos,
    conciliado: true,
    origem: 'Import extrato',
  }));

  const complementos = parseDemonstrativoComplementosCSV(dre2026Csv, 2026, lancamentosExtrato);
  const dre = calcularDemonstrativoMensal({
    exercicio: 2026,
    lancamentos: [...lancamentosExtrato, ...complementos],
    planoContas: PLANO_CONTAS_INICIAL,
    saldoInicialAnoCentavos: 505058,
    saldoInicialContaCorrenteCentavos: 430996,
    saldoInicialAplicacaoCentavos: 25406,
    saldoInicialEspecieCentavos: 48656,
    centroCustoFiltro: 'Institucional',
  });

  // Valores oficiais do Demonstrativo de Resultados 2026 (conciliado até 09/12/2026)
  assert.equal(dre.totalReceitasAno, 873367); // R$ 8.733,67
  assert.equal(dre.totalDespesasAno, 894596); // R$ 8.945,96
  assert.equal(dre.resultadoAno, -21229); // -R$ 212,29
  assert.equal(dre.saldoFinalMes[11], 483829); // R$ 4.838,29
  assert.equal(dre.aplicacoesMes[11], 27889); // R$ 278,89
  assert.equal(dre.contaCorrenteMes[11], 407284); // R$ 4.072,84
  assert.equal(dre.saldoBancoMes[11], 435173); // R$ 4.351,73
  assert.equal(dre.valorCaixaEspecieMes[11], 48656); // R$ 486,56
  assert.deepEqual(dre.diferencaMes, Array(12).fill(0));

  const det2026 = parseDetalhamentoCaixaDRE(dre2026Csv);
  assert.equal(det2026?.totalCentavos, 48656);
  assert.equal(det2026?.custodiantes.length, 2);
});

test('Prestação de Contas 2024 fecha DRE ao centavo (Diferença = 0 em todos os 12 meses)', (t) => {
  const baseDir = path.resolve(process.cwd(), 'public/assets/aistudio');
  if (
    !fs.existsSync(
      path.join(baseDir, 'Demonstra__o_UBE_2024_Presta__o_de_contas_2024_032b8a5d.csv')
    )
  ) {
    t.skip('CSVs reais removidos do bundle público (Bloco A1)');
    return;
  }
  const dre2024Csv = fs.readFileSync(
    path.join(baseDir, 'Demonstra__o_UBE_2024_Presta__o_de_contas_2024_032b8a5d.csv'),
    'utf-8'
  );

  const { lancamentos, detalhamentoCaixa } = parseDemonstrativoOficialCSV(dre2024Csv, 2024, {
    cc: 0,
    aplicacao: 211767,
    especie: 0,
  });

  const dre = calcularDemonstrativoMensal({
    exercicio: 2024,
    lancamentos,
    planoContas: PLANO_CONTAS_INICIAL,
    saldoInicialAnoCentavos: 211767,
    saldoInicialContaCorrenteCentavos: 0,
    saldoInicialAplicacaoCentavos: 211767,
    saldoInicialEspecieCentavos: 0,
    centroCustoFiltro: 'Institucional',
  });

  assert.equal(dre.totalReceitasAno, 1555370); // R$ 15.553,70
  assert.equal(dre.totalDespesasAno, 1109100); // R$ 11.091,00 (incl. estorno passagens Set/2024)
  assert.equal(dre.resultadoAno, 446270); // R$ 4.462,70
  assert.equal(dre.saldoFinalMes[11], 658037); // R$ 6.580,37
  assert.equal(dre.aplicacoesMes[11], 23398); // R$ 233,98
  assert.equal(dre.contaCorrenteMes[11], 575983); // R$ 5.759,83
  assert.equal(dre.saldoBancoMes[11], 599381); // R$ 5.993,81
  assert.equal(dre.valorCaixaEspecieMes[11], 58656); // R$ 586,56
  assert.deepEqual(dre.diferencaMes, Array(12).fill(0));
  assert.equal(detalhamentoCaixa?.totalCentavos, 58656);
});

test('Prestação de Contas 2025 fecha DRE ao centavo (Diferença = 0 em todos os 12 meses)', (t) => {
  const baseDir = path.resolve(process.cwd(), 'public/assets/aistudio');
  if (
    !fs.existsSync(
      path.join(baseDir, 'Demonstra__o_UBE_2025_Presta__o_de_contas_2025_f860635b.csv')
    )
  ) {
    t.skip('CSVs reais removidos do bundle público (Bloco A1)');
    return;
  }
  const dre2025Csv = fs.readFileSync(
    path.join(baseDir, 'Demonstra__o_UBE_2025_Presta__o_de_contas_2025_f860635b.csv'),
    'utf-8'
  );

  const { lancamentos, detalhamentoCaixa } = parseDemonstrativoOficialCSV(dre2025Csv, 2025, {
    cc: 575983,
    aplicacao: 23398,
    especie: 58656,
  });

  const dre = calcularDemonstrativoMensal({
    exercicio: 2025,
    lancamentos,
    planoContas: PLANO_CONTAS_INICIAL,
    saldoInicialAnoCentavos: 658037,
    saldoInicialContaCorrenteCentavos: 575983,
    saldoInicialAplicacaoCentavos: 23398,
    saldoInicialEspecieCentavos: 58656,
    centroCustoFiltro: 'Institucional',
  });

  assert.equal(dre.totalReceitasAno, 894730); // R$ 8.947,30
  assert.equal(dre.totalDespesasAno, 1047709); // R$ 10.477,09 (incl. Cartório Dez/2025 R$ 308,24)
  assert.equal(dre.resultadoAno, -152979); // -R$ 1.529,79
  assert.equal(dre.saldoFinalMes[11], 505058); // R$ 5.050,58
  assert.equal(dre.aplicacoesMes[11], 25406); // R$ 254,06
  assert.equal(dre.contaCorrenteMes[11], 430996); // R$ 4.309,96
  assert.equal(dre.saldoBancoMes[11], 456402); // R$ 4.564,02
  assert.equal(dre.valorCaixaEspecieMes[11], 48656); // R$ 486,56
  assert.deepEqual(dre.diferencaMes, Array(12).fill(0));
  assert.equal(detalhamentoCaixa?.totalCentavos, 48656);
});

test('Bloco D1: entrada sem rótulo vira A classificar, Pix Rejeitado pede revisão e CNPJ UBE vira Transferência', () => {
  const assocFake = {
    matricula: 'UBE-0026',
    nomeCivil: 'Elias Borges de Campos',
    nomeLiterario: 'Elias Borges',
    aniversarioDDMM: '24/11',
    dataFiliacao: '2004-04-13',
    anoFiliacao: 2004,
    regraAnuidade: 'ANTERIOR_2024' as const,
    categoria: 'Efetivo' as const,
    status: 'Ativo' as const,
    email: 'elias@test.com',
    telefone: '67999990000',
    endereco: 'CG',
    aliases: [],
    observacoes: '',
    criadoEm: '2024-01-01T00:00:00Z',
    atualizadoEm: '2024-01-01T00:00:00Z',
  };

  // Entrada sem rótulo mesmo com associadoMatch não vira Anuidade nem Camisetas e Bags
  const semRotulo = sugerirClassificacaoExtrato(
    '821 Pix - Recebido',
    '02/03 06:10 25715780144 ELIAS BORGES D',
    '',
    'Entrada',
    assocFake
  );
  assert.equal(semRotulo.tipo, 'Entrada');
  assert.equal(semRotulo.categoria, 'A classificar');

  // Pix Rejeitado não é receita -> revisão obrigatória
  const pixRej = sugerirClassificacaoExtrato(
    '821 Pix Rejeitado',
    '05/04 10:00 DEVOLUCAO PIX',
    '',
    'Entrada'
  );
  assert.equal(pixRej.revisaoObrigatoria, true);
  assert.equal(pixRej.categoria, 'A classificar');

  // Entrada do próprio CNPJ da UBE (02.955.649/0001-91) -> Transferência entre contas
  const proprioCnpj = sugerirClassificacaoExtrato(
    '821 Pix - Recebido',
    '10/05 14:20 02955649000191 UNIAO BRASILEIRA DE ESCRITORES',
    '',
    'Entrada'
  );
  assert.equal(proprioCnpj.tipo, 'Transferência');
  assert.equal(proprioCnpj.categoria, 'Transferência entre contas');
});



