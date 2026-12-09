import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alocarPagamentoFIFO,
  calcularAnuidadeParaAssociado,
  calcularDemonstrativoMensal,
  calcularStatusAnuidade,
  exerciciosComAnuidadesPendentes,
  gerarParcelasComResiduo,
  gerarPreviaLoteAnuidades,
  isAssociadoInadimplente,
  MOTIVO_ISENCAO_1O_ANO,
  MOTIVO_ISENCAO_1O_ANO_RENUNCIADA,
} from './anuidadeRules';
import { formatBRL, maskCPF, parseValorBR } from './formatters';
import { Anuidade, Associado, ConfigExercicio } from './types';

function makeConfig(ano: number): ConfigExercicio {
  return {
    ano,
    valorIntegral: 30000, // R$ 300,00
    dataVencimento: `${ano}-03-31`,
    percentualDesconto2oAno: 50,
    exercicioInicialCobranca: 2024,
    permiteParcelamento: true,
    maxParcelas: 10,
    aplicarMultaJuros: false,
    chavePix: 'pix@ubems.org.br',
    textoCobranca: 'Olá {{nome_literario}}',
    diasTravaCobranca: 15,
  };
}

function makeAssociado(overrides: Partial<Associado>): Associado {
  return {
    matricula: 'UBE-0001',
    nomeCivil: 'Escritor Teste',
    nomeLiterario: 'Escritor Teste',
    aniversarioDDMM: '01/01',
    dataFiliacao: '2024-02-01',
    anoFiliacao: 2024,
    regraAnuidade: 'NOVO_2024',
    categoria: 'Efetivo',
    status: 'Ativo',
    email: 'teste@ubems.org.br',
    telefone: '67999990000',
    endereco: 'Campo Grande/MS',
    aliases: [],
    observacoes: '',
    criadoEm: '2024-02-01T00:00:00Z',
    atualizadoEm: '2024-02-01T00:00:00Z',
    ...overrides,
  };
}

test('Regra A (NOVO_2024): isenção no 1º ano, 50% no 2º ano e integral a partir do 3º ano', () => {
  const assoc2024 = makeAssociado({ anoFiliacao: 2024, dataFiliacao: '2024-01-20', regraAnuidade: 'NOVO_2024' });

  // 1º ano (2024) -> Isento
  const r2024 = calcularAnuidadeParaAssociado(assoc2024, makeConfig(2024), '2024-06-01');
  assert.equal(r2024.elegivel, true);
  assert.equal(r2024.anuidade?.valorDevido, 0);
  assert.equal(r2024.anuidade?.percentualDesconto, 100);
  assert.equal(r2024.anuidade?.status, 'Isento');

  // 2º ano (2025) -> 50% de desconto (R$ 150,00)
  const r2025 = calcularAnuidadeParaAssociado(assoc2024, makeConfig(2025), '2025-02-10');
  assert.equal(r2025.elegivel, true);
  assert.equal(r2025.anuidade?.valorDevido, 15000);
  assert.equal(r2025.anuidade?.percentualDesconto, 50);
  assert.equal(r2025.anuidade?.motivoDesconto, '50% 2º ano');
  assert.equal(r2025.anuidade?.status, 'Em aberto');

  // 3º ano (2026) -> Integral (R$ 300,00)
  const r2026 = calcularAnuidadeParaAssociado(assoc2024, makeConfig(2026), '2026-04-15');
  assert.equal(r2026.elegivel, true);
  assert.equal(r2026.anuidade?.valorDevido, 30000);
  assert.equal(r2026.anuidade?.percentualDesconto, 0);
  assert.equal(r2026.anuidade?.status, 'Vencida');
});

test('Regra B (ANTERIOR_2024): integral a partir do exercício inicial configurável (2024)', () => {
  const assocAntigo = makeAssociado({
    matricula: 'UBE-0018',
    anoFiliacao: 2018,
    dataFiliacao: '2018-01-10',
    regraAnuidade: 'ANTERIOR_2024',
  });

  const r2023 = calcularAnuidadeParaAssociado(assocAntigo, makeConfig(2023), '2024-05-01');
  assert.equal(r2023.elegivel, false);

  const r2024 = calcularAnuidadeParaAssociado(assocAntigo, makeConfig(2024), '2024-02-01');
  assert.equal(r2024.elegivel, true);
  assert.equal(r2024.anuidade?.valorDevido, 30000);
  assert.equal(r2024.anuidade?.status, 'Em aberto');
});

test('Sem data de filiação não gera anuidade e entra na lista de pendências', () => {
  const semData = makeAssociado({
    matricula: 'UBE-0040',
    dataFiliacao: '',
    anoFiliacao: null,
    regraAnuidade: '',
  });
  const previa = gerarPreviaLoteAnuidades([semData], [], makeConfig(2026), '2026-05-01');
  assert.equal(previa.novasAnuidades.length, 0);
  assert.equal(previa.ignoradosSemData.length, 1);
  assert.equal(previa.ignoradosSemData[0].matricula, 'UBE-0040');
});

test('Parcelamento distribui resíduo de centavos na última parcela sem perda', () => {
  const parcelas7 = gerarParcelasComResiduo({
    totalCentavos: 30000,
    numParcelas: 7,
    primeiroVencimentoISO: '2026-04-10',
    anuidadeId: 'UBE-0018_2026',
    matricula: 'UBE-0018',
    exercicio: 2026,
    hojeISO: '2026-04-01',
  });
  assert.equal(parcelas7.length, 7);
  // 30000 / 7 = 4285 * 6 + 4290 = 30000
  assert.equal(parcelas7[0].valor, 4285);
  assert.equal(parcelas7[5].valor, 4285);
  assert.equal(parcelas7[6].valor, 4290);
  assert.equal(
    parcelas7.reduce((acc, p) => acc + p.valor, 0),
    30000
  );

  const parcelas3 = gerarParcelasComResiduo({
    totalCentavos: 10000,
    numParcelas: 3,
    primeiroVencimentoISO: '2026-04-10',
    anuidadeId: 'UBE-0018_2026',
    matricula: 'UBE-0018',
    exercicio: 2026,
    hojeISO: '2026-04-01',
  });
  assert.deepEqual(
    parcelas3.map((p) => p.valor),
    [3333, 3333, 3334]
  );
});

test('Alocação FIFO quita exercícios mais antigos primeiro e reporta excedente', () => {
  const anuidades: Anuidade[] = [
    {
      id: 'UBE-0018_2026',
      matricula: 'UBE-0018',
      nomeLiterario: 'Cássio Rodrigues',
      exercicio: 2026,
      valorIntegral: 30000,
      percentualDesconto: 0,
      motivoDesconto: '',
      valorDevido: 30000,
      valorPago: 0,
      saldo: 30000,
      dataVencimento: '2026-03-31',
      status: 'Vencida',
    },
    {
      id: 'UBE-0018_2024',
      matricula: 'UBE-0018',
      nomeLiterario: 'Cássio Rodrigues',
      exercicio: 2024,
      valorIntegral: 30000,
      percentualDesconto: 0,
      motivoDesconto: '',
      valorDevido: 30000,
      valorPago: 10000,
      saldo: 20000,
      dataVencimento: '2024-03-31',
      status: 'Vencida',
    },
    {
      id: 'UBE-0018_2025',
      matricula: 'UBE-0018',
      nomeLiterario: 'Cássio Rodrigues',
      exercicio: 2025,
      valorIntegral: 30000,
      percentualDesconto: 0,
      motivoDesconto: '',
      valorDevido: 30000,
      valorPago: 0,
      saldo: 30000,
      dataVencimento: '2025-03-31',
      status: 'Vencida',
    },
  ];

  const resultado = alocarPagamentoFIFO(45000, anuidades);
  assert.equal(resultado.excedenteCentavos, 0);
  assert.equal(resultado.alocacoes.length, 2);
  assert.equal(resultado.alocacoes[0].exercicio, 2024);
  assert.equal(resultado.alocacoes[0].valorAlocado, 20000);
  assert.equal(resultado.alocacoes[0].novoSaldo, 0);
  assert.equal(resultado.alocacoes[1].exercicio, 2025);
  assert.equal(resultado.alocacoes[1].valorAlocado, 25000);
  assert.equal(resultado.alocacoes[1].novoSaldo, 5000);
});

test('Cálculo de status vencido, em aberto, parcial, quitada e inadimplência', () => {
  assert.equal(calcularStatusAnuidade(30000, 0, '2026-03-31', '2026-03-31'), 'Em aberto');
  assert.equal(calcularStatusAnuidade(30000, 0, '2026-03-31', '2026-04-01'), 'Vencida');
  assert.equal(calcularStatusAnuidade(30000, 15000, '2026-03-31', '2026-02-15'), 'Parcial');
  assert.equal(calcularStatusAnuidade(30000, 15000, '2026-03-31', '2026-04-15'), 'Vencida');
  assert.equal(calcularStatusAnuidade(30000, 30000, '2026-03-31', '2026-04-15'), 'Quitada');
  assert.equal(calcularStatusAnuidade(0, 0, '2026-03-31', '2026-04-15'), 'Isento');

  const assoc = makeAssociado({ matricula: 'UBE-0018', status: 'Ativo' });
  const anuidadeVencida: Anuidade = {
    id: 'UBE-0018_2025',
    matricula: 'UBE-0018',
    nomeLiterario: 'Teste',
    exercicio: 2025,
    valorIntegral: 30000,
    percentualDesconto: 0,
    motivoDesconto: '',
    valorDevido: 30000,
    valorPago: 0,
    saldo: 30000,
    dataVencimento: '2025-03-31',
    status: 'Vencida',
  };
  assert.equal(isAssociadoInadimplente(assoc, [anuidadeVencida], '2026-01-10'), true);
});

test('Parsing monetário brasileiro com C/D, formatação BRL e máscara LGPD de CPF', () => {
  const c = parseValorBR('5.759,83 C');
  assert.equal(c.centavos, 575983);
  assert.equal(c.sinal, 'C');

  const d = parseValorBR('6,50 D');
  assert.equal(d.centavos, 650);
  assert.equal(d.sinal, 'D');

  assert.match(formatBRL(123456), /R\$\s?1\.234,56/);
  assert.equal(maskCPF('12345678901', false), '***.456.789-**');
  assert.equal(maskCPF('12345678901', true), '123.456.789-01');
});

test('Demonstrativo mensal fecha diferença zero quando transferências ocorrem entre contas', () => {
  const dre = calcularDemonstrativoMensal({
    exercicio: 2026,
    lancamentos: [
      {
        id: 'l1',
        data: '2026-01-10',
        tipo: 'Entrada',
        conta: 'Conta Corrente BB',
        categoria: 'Anuidade',
        centroCusto: 'Institucional',
        historico: 'Pix anuidade',
        documento: '1',
        valor: 30000,
        conciliado: true,
        origem: 'Baixa de parcela',
      },
      {
        id: 'l2',
        data: '2026-01-15',
        tipo: 'Transferência',
        conta: 'Conta Corrente BB',
        contaDestino: 'Aplicação BB RF Simples Ágil',
        categoria: 'Transferência entre contas',
        centroCusto: 'Institucional',
        historico: 'Aplicação',
        documento: '2',
        valor: 10000,
        conciliado: true,
        origem: 'Import extrato',
      },
    ],
    planoContas: [{ id: 'r1', nome: 'Anuidade', grupo: 'Receita', ativo: true }],
    saldoInicialAnoCentavos: 505058,
    saldoInicialContaCorrenteCentavos: 430996,
    saldoInicialAplicacaoCentavos: 25406,
    saldoInicialEspecieCentavos: 48656,
  });

  assert.equal(dre.totalReceitasMes[0], 30000);
  assert.equal(dre.totalDespesasMes[0], 0);
  assert.equal(dre.saldoFinalMes[0], 535058);
  assert.equal(dre.diferencaMes[0], 0);
});

test('Isenção do 1º ano é opcional: com renunciaIsencao1oAno gera R$ 300,00; sem a flag gera R$ 0,00; 2º ano segue 50%', () => {
  const base = makeAssociado({
    matricula: 'UBE-0200',
    anoFiliacao: 2026,
    dataFiliacao: '2026-02-10',
    regraAnuidade: 'NOVO_2024',
  });

  const semRenuncia = calcularAnuidadeParaAssociado(base, makeConfig(2026), '2026-02-15');
  assert.equal(semRenuncia.elegivel, true);
  assert.equal(semRenuncia.anuidade?.valorDevido, 0);
  assert.equal(semRenuncia.anuidade?.percentualDesconto, 100);
  assert.equal(semRenuncia.anuidade?.motivoDesconto, MOTIVO_ISENCAO_1O_ANO);
  assert.equal(semRenuncia.anuidade?.status, 'Isento');

  const comRenuncia = calcularAnuidadeParaAssociado(
    { ...base, renunciaIsencao1oAno: true },
    makeConfig(2026),
    '2026-02-15'
  );
  assert.equal(comRenuncia.elegivel, true);
  assert.equal(comRenuncia.anuidade?.valorDevido, 30000);
  assert.equal(comRenuncia.anuidade?.percentualDesconto, 0);
  assert.equal(comRenuncia.anuidade?.motivoDesconto, MOTIVO_ISENCAO_1O_ANO_RENUNCIADA);
  assert.equal(comRenuncia.anuidade?.status, 'Em aberto');

  // 2º ano continua com 50% mesmo se renunciou no 1º ano
  const segundoAno = calcularAnuidadeParaAssociado(
    { ...base, renunciaIsencao1oAno: true },
    makeConfig(2027),
    '2027-02-15'
  );
  assert.equal(segundoAno.anuidade?.percentualDesconto, 50);
  assert.equal(segundoAno.anuidade?.valorDevido, 15000);
});

test('exerciciosComAnuidadesPendentes detecta 2026 faltando, zera após gerar e aponta 2027 na virada do ano', () => {
  const assoc = makeAssociado({
    matricula: 'UBE-0018',
    anoFiliacao: 2018,
    dataFiliacao: '2018-01-10',
    regraAnuidade: 'ANTERIOR_2024',
  });

  const an2024 = calcularAnuidadeParaAssociado(assoc, makeConfig(2024), '2024-02-01').anuidade!;
  const an2025 = calcularAnuidadeParaAssociado(assoc, makeConfig(2025), '2025-02-01').anuidade!;

  const pendentes2026 = exerciciosComAnuidadesPendentes(
    [assoc],
    [an2024, an2025],
    makeConfig,
    '2026-12-09'
  );
  assert.deepEqual(pendentes2026, [{ ano: 2026, quantidade: 1 }]);

  const an2026 = calcularAnuidadeParaAssociado(assoc, makeConfig(2026), '2026-12-09').anuidade!;
  const aposGerar2026 = exerciciosComAnuidadesPendentes(
    [assoc],
    [an2024, an2025, an2026],
    makeConfig,
    '2026-12-09'
  );
  assert.deepEqual(aposGerar2026, []);

  const virada2027 = exerciciosComAnuidadesPendentes(
    [assoc],
    [an2024, an2025, an2026],
    makeConfig,
    '2027-01-02'
  );
  assert.deepEqual(virada2027, [{ ano: 2027, quantidade: 1 }]);
});

