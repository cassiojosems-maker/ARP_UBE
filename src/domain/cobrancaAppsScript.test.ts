import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLUNAS_FILA_APPS_SCRIPT,
  gerarFilaCobrancaAppsScript,
  parseCSVSemicolonRFC4180,
  processarRetornoAppsScript,
} from './cobrancaAppsScript';
import { Anuidade, Associado, Cobranca } from './types';

function makeAssociado(partial: Partial<Associado>): Associado {
  return {
    matricula: partial.matricula || 'UBE-0001',
    nomeCivil: partial.nomeCivil || 'João da Silva',
    nomeLiterario: partial.nomeLiterario ?? 'João Escritor',
    aniversarioDDMM: '01/01',
    dataFiliacao: '2020-01-10',
    anoFiliacao: 2020,
    regraAnuidade: 'ANTERIOR_2024',
    categoria: 'Efetivo',
    status: 'Ativo',
    email: partial.email ?? 'joao@exemplo.com',
    telefone: partial.telefone ?? '(67) 99999-1234',
    endereco: partial.endereco ?? 'Rua das Flores, 123, Campo Grande/MS',
    cpf: partial.cpf ?? '123.456.789-00',
    aliases: [],
    observacoes: '',
    criadoEm: '2024-01-01T00:00:00Z',
    atualizadoEm: '2024-01-01T00:00:00Z',
    ...partial,
  };
}

function makeAnuidade(partial: Partial<Anuidade>): Anuidade {
  return {
    id: partial.id || `${partial.matricula || 'UBE-0001'}_${partial.exercicio || 2026}`,
    matricula: partial.matricula || 'UBE-0001',
    nomeLiterario: partial.nomeLiterario || 'João Escritor',
    exercicio: partial.exercicio || 2026,
    valorIntegral: partial.valorIntegral ?? 30_000,
    percentualDesconto: partial.percentualDesconto ?? 0,
    motivoDesconto: partial.motivoDesconto ?? '',
    valorDevido: partial.valorDevido ?? 30_000,
    valorPago: partial.valorPago ?? 0,
    saldo: partial.saldo ?? 30_000,
    dataVencimento: partial.dataVencimento || '2026-03-31',
    status: partial.status || 'Vencida',
  };
}

test('Exportação Apps Script gera colunas na ordem exata, BOM, ponto-e-vírgula, valor formatado e nunca inclui CPF/endereço/telefone', () => {
  const assoc = makeAssociado({
    matricula: 'UBE-0001',
    nomeLiterario: 'João Escritor',
    email: 'joao@exemplo.com',
    cpf: '987.654.321-99',
    endereco: 'Av. Afonso Pena, 9999',
    telefone: '67988887777',
    oposicaoComunicacao: false,
  });

  const assocOposicao = makeAssociado({
    matricula: 'UBE-0002',
    nomeLiterario: 'Maria Poeta',
    email: 'maria@exemplo.com',
    oposicaoComunicacao: true,
  });

  const assocSemEmail = makeAssociado({
    matricula: 'UBE-0003',
    nomeLiterario: 'Carlos Sem Email',
    email: '',
  });

  const assocAnon = makeAssociado({
    matricula: 'UBE-0004',
    nomeLiterario: 'Anonimizado LGPD',
    email: 'anon@exemplo.com',
    anonimizado: true,
  });

  const anuidades: Anuidade[] = [
    makeAnuidade({
      matricula: 'UBE-0001',
      exercicio: 2025,
      valorDevido: 15_000,
      saldo: 15_000,
      dataVencimento: '2025-03-31',
      status: 'Vencida',
    }),
    makeAnuidade({
      matricula: 'UBE-0001',
      exercicio: 2026,
      valorDevido: 30_000,
      saldo: 30_000,
      dataVencimento: '2026-03-31',
      status: 'Vencida',
    }),
    makeAnuidade({
      matricula: 'UBE-0002',
      exercicio: 2026,
      valorDevido: 30_000,
      saldo: 30_000,
      dataVencimento: '2026-03-31',
      status: 'Vencida',
    }),
    makeAnuidade({
      matricula: 'UBE-0003',
      exercicio: 2026,
      valorDevido: 30_000,
      saldo: 30_000,
      dataVencimento: '2026-03-31',
      status: 'Vencida',
    }),
    makeAnuidade({
      matricula: 'UBE-0004',
      exercicio: 2026,
      valorDevido: 30_000,
      saldo: 30_000,
      dataVencimento: '2026-03-31',
      status: 'Vencida',
    }),
  ];

  const refDate = new Date('2026-12-09T20:40:00.000Z'); // 16:40 em America/Campo_Grande (-04:00)

  const res = gerarFilaCobrancaAppsScript({
    associados: [assoc, assocOposicao, assocSemEmail, assocAnon],
    anuidades,
    cobrancas: [],
    exercicioRef: 2026,
    incluirAnteriores: true,
    diasTravaCobranca: 15,
    permitirRecobrancaTravados: false,
    chavePix: 'tesouraria@ubems.org.br',
    hojeISO: '2026-12-09',
    geradoEmDate: refDate,
  });

  // BOM UTF-8 e nome do arquivo
  assert.ok(res.csv.startsWith('\uFEFF'), 'CSV deve iniciar com BOM UTF-8');
  assert.equal(res.nomeArquivo, 'fila_cobranca_20261209_1640.csv');

  // Nunca contém CPF, endereço ou telefone (LGPD art. 6º, III)
  assert.ok(!res.csv.includes('987.654.321-99'));
  assert.ok(!res.csv.includes('98765432199'));
  assert.ok(!res.csv.includes('Afonso Pena'));
  assert.ok(!res.csv.includes('67988887777'));

  // Parse RFC-4180 com ';'
  const matrix = parseCSVSemicolonRFC4180(res.csv);
  assert.deepEqual(matrix[0], [...COLUNAS_FILA_APPS_SCRIPT]);

  // Apenas UBE-0001 e UBE-0002 no CSV (sem_email e anonimizado excluídos)
  assert.equal(matrix.length, 3);
  const row1 = matrix[1];
  assert.equal(row1[0], 'UBE-0001');
  assert.equal(row1[1], 'João Escritor');
  assert.equal(row1[2], 'joao@exemplo.com');
  assert.equal(row1[3], '2025, 2026');
  assert.equal(row1[4], 'R$ 450,00');
  assert.equal(
    row1[5],
    '2025: R$ 150,00 (venc. 31/03/2025)\n2026: R$ 300,00 (venc. 31/03/2026)'
  );
  assert.equal(row1[6], 'tesouraria@ubems.org.br');
  assert.equal(row1[7], '24/12/2026'); // 09/12/2026 + 15 dias
  assert.equal(row1[8], 'false');
  assert.equal(row1[9], '2026-12-09T16:40:00-04:00');

  const row2 = matrix[2];
  assert.equal(row2[0], 'UBE-0002');
  assert.equal(row2[8], 'true');

  // Aviso "contatar por outro canal" deve conter sem_email, anonimizado e oposicao_comunicacao
  const motivos = new Set(res.contatarOutroCanal.map((x) => x.motivo));
  assert.ok(motivos.has('sem_email'));
  assert.ok(motivos.has('anonimizado'));
  assert.ok(motivos.has('oposicao_comunicacao'));
});

test('Associado quitado após recalcular status não entra na fila de cobrança', () => {
  const assocQuitado = makeAssociado({
    matricula: 'UBE-0010',
    nomeLiterario: 'Associado Quitado',
    email: 'quitado@exemplo.com',
  });

  // Simula registro defasado (valorPago já igual ao valorDevido, mas saldo/status ainda antigos)
  const anuidadeDefasada = makeAnuidade({
    matricula: 'UBE-0010',
    exercicio: 2026,
    valorDevido: 30_000,
    valorPago: 30_000,
    saldo: 30_000, // saldo antigo defasado
    status: 'Vencida', // status antigo defasado
  });

  const res = gerarFilaCobrancaAppsScript({
    associados: [assocQuitado],
    anuidades: [anuidadeDefasada],
    cobrancas: [],
    exercicioRef: 2026,
    incluirAnteriores: true,
    diasTravaCobranca: 15,
    permitirRecobrancaTravados: false,
    chavePix: 'pix@ubems.org.br',
    hojeISO: '2026-12-09',
  });

  assert.equal(res.linhas.length, 0, 'Associado quitado após recálculo não pode entrar na fila');
  assert.equal(res.anuidadesRecalculadas[0].status, 'Quitada');
  assert.equal(res.anuidadesRecalculadas[0].saldo, 0);
});

test('Importar o mesmo retorno do Apps Script duas vezes é idempotente e não duplica a cobrança', () => {
  const associados = [
    makeAssociado({ matricula: 'UBE-0001', nomeLiterario: 'João Escritor' }),
    makeAssociado({ matricula: 'UBE-0002', nomeLiterario: 'Maria Poeta' }),
  ];

  const retornoCsv =
    '\uFEFFquando;matricula;email;exercicios;valor_total;status;detalhe;chave_envio\r\n' +
    '2026-12-09T17:00:00-04:00;UBE-0001;joao@exemplo.com;2025, 2026;R$ 450,00;enviado;OK;ch_001\r\n' +
    '2026-12-09T17:01:00-04:00;UBE-0002;maria@exemplo.com;2026;R$ 300,00;falhou;Caixa cheia;ch_002\r\n' +
    '2026-12-09T17:02:00-04:00;UBE-0001;tesouraria@ubems.org.br;2026;R$ 300,00;teste;Envio de teste;ch_003\r\n';

  // 1ª importação
  const imp1 = processarRetornoAppsScript({
    csvText: retornoCsv,
    cobrancasExistentes: [],
    associados,
    usuarioImportador: 'Tesouraria',
    now: new Date('2026-12-09T21:10:00.000Z'),
  });

  assert.equal(imp1.totalEnviados, 1);
  assert.equal(imp1.totalFalhas, 1);
  assert.equal(imp1.jaImportadas, 0);
  assert.equal(imp1.ignoradosTeste, 1);
  assert.equal(imp1.novasCobrancas.length, 1);

  const cob: Cobranca = imp1.novasCobrancas[0];
  assert.equal(cob.provedorUsado, 'apps_script');
  assert.equal(cob.usuario, 'Tesouraria');
  assert.deepEqual(cob.exerciciosCobrados, [2025, 2026]);
  assert.equal(cob.destinatarios.length, 2);
  assert.equal(cob.destinatarios[0].valorTotal, 45_000);
  assert.equal(cob.destinatarios[0].status, 'enviado');
  assert.equal(cob.destinatarios[1].valorTotal, 30_000);
  assert.equal(cob.destinatarios[1].status, 'falhou');
  assert.equal(cob.destinatarios[1].erro, 'Caixa cheia');
  assert.equal(cob.chavesImportadas?.length, 2);

  // 2ª importação do mesmo arquivo — não deve duplicar
  const imp2 = processarRetornoAppsScript({
    csvText: retornoCsv,
    cobrancasExistentes: [cob],
    associados,
    usuarioImportador: 'Tesouraria',
    now: new Date('2026-12-09T21:15:00.000Z'),
  });

  assert.equal(imp2.novasCobrancas.length, 0);
  assert.equal(imp2.totalEnviados, 0);
  assert.equal(imp2.totalFalhas, 0);
  assert.equal(imp2.jaImportadas, 2);
  assert.equal(imp2.ignoradosTeste, 1);
});

test('Crédito pendente NÃO abate valor_total na fila Apps Script e aparece como observação para tesouraria', () => {
  const assoc = makeAssociado({
    matricula: 'UBE-0055',
    nomeLiterario: 'Escritor Com Crédito',
    email: 'credito@exemplo.com',
  });
  const anuidade = makeAnuidade({
    matricula: 'UBE-0055',
    exercicio: 2026,
    valorDevido: 30_000,
    saldo: 30_000,
    status: 'Vencida',
  });

  const res = gerarFilaCobrancaAppsScript({
    associados: [assoc],
    anuidades: [anuidade],
    cobrancas: [],
    creditos: [
      {
        id: 'cred_55',
        matricula: 'UBE-0055',
        data: '2026-05-01',
        valor: 15_000,
        origem: 'excedente_pagamento',
        status: 'pendente',
        criadoEm: '2026-05-01T10:00:00Z',
      },
    ],
    exercicioRef: 2026,
    incluirAnteriores: true,
    diasTravaCobranca: 15,
    permitirRecobrancaTravados: false,
    chavePix: 'pix@ubems.org.br',
    hojeISO: '2026-12-09',
  });

  assert.equal(res.linhas.length, 1);
  // Valor devido integral de R$ 300,00 mantido (não abatido automaticamente pelo crédito de R$ 150,00)
  assert.equal(res.linhas[0].valorTotalCentavos, 30_000);
  assert.equal(res.linhas[0].valor_total, 'R$ 300,00');
  assert.equal(res.observacoesCreditoTesouraria.length, 1);
  assert.equal(res.observacoesCreditoTesouraria[0].matricula, 'UBE-0055');
  assert.equal(res.observacoesCreditoTesouraria[0].creditoPendenteCentavos, 15_000);
});

