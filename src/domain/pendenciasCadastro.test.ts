import test from 'node:test';
import assert from 'node:assert/strict';
import {
  avaliarPendencias,
  COLUNAS_PENDENCIAS_CADASTRO_CSV,
  gerarPendenciasCadastroCSV,
  listarPendenciasCadastro,
} from './pendenciasCadastro';
import { Associado, CreditoAssociado } from './types';

function makeAssociado(overrides: Partial<Associado> = {}): Associado {
  return {
    matricula: 'UBE-0001',
    nomeCivil: 'Maria da Silva',
    nomeLiterario: 'Maria Silva',
    aniversarioDDMM: '15/03',
    dataFiliacao: '2020-05-10',
    anoFiliacao: 2020,
    regraAnuidade: 'ANTERIOR_2024',
    categoria: 'Efetivo',
    status: 'Ativo',
    email: 'maria@exemplo.com',
    telefone: '67999990000',
    endereco: 'Rua das Flores, 100',
    aliases: [],
    observacoes: '',
    criadoEm: '2024-01-01T00:00:00Z',
    atualizadoEm: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

test('CPF vazio NUNCA gera pendência (LGPD art. 6º, III)', () => {
  const assoc = makeAssociado({ cpf: undefined });
  const res = avaliarPendencias(assoc, [], []);
  assert.equal(res.gravidade, 'OK');
  assert.deepEqual(res.campos, []);
  assert.deepEqual(res.impactos, []);
});

test('Classifica corretamente CRÍTICA, ALTA, MÉDIA e BAIXA e inclui impacto de crédito pendente', () => {
  const critico = makeAssociado({
    matricula: 'UBE-0040',
    dataFiliacao: '',
    anoFiliacao: null,
    regraAnuidade: '',
  });
  const credCritico: CreditoAssociado = {
    id: 'cred_40',
    matricula: 'UBE-0040',
    data: '2026-11-10',
    valor: 15000,
    origem: 'sem_anuidade_gerada',
    status: 'pendente',
    criadoEm: '2026-11-10T10:00:00Z',
  };

  const avCrit = avaliarPendencias(critico, [], [credCritico]);
  assert.equal(avCrit.gravidade, 'CRÍTICA');
  assert.ok(avCrit.campos.includes('ano de filiação'));
  assert.ok(avCrit.campos.includes('regra de anuidade'));
  assert.ok(avCrit.impactos.some((i) => i.includes('sem anuidade gerada')));
  assert.ok(avCrit.impactos.some((i) => i.includes('crédito pendente R$ 150,00')));

  const alto = makeAssociado({ matricula: 'UBE-0002', email: '' });
  const avAlto = avaliarPendencias(alto, [], []);
  assert.equal(avAlto.gravidade, 'ALTA');
  assert.deepEqual(avAlto.campos, ['e-mail']);
  assert.ok(avAlto.impactos.includes('fora da cobrança por e-mail'));

  const medio = makeAssociado({ matricula: 'UBE-0003', telefone: '', endereco: '' });
  const avMedio = avaliarPendencias(medio, [], []);
  assert.equal(avMedio.gravidade, 'MÉDIA');
  assert.deepEqual(avMedio.campos, ['telefone', 'endereço']);

  const baixo = makeAssociado({
    matricula: 'UBE-0004',
    dataFiliacao: '',
    anoFiliacao: 2019,
    aniversarioDDMM: '',
    status: 'A confirmar',
  });
  const avBaixo = avaliarPendencias(baixo, [], []);
  assert.equal(avBaixo.gravidade, 'BAIXA');
  assert.ok(avBaixo.campos.includes('data completa de filiação'));
  assert.ok(avBaixo.campos.includes('aniversário'));
  assert.ok(avBaixo.campos.includes('status "A confirmar"'));
});

test('Ficha criada por pagamento com filiacaoProvisoria permanece CRÍTICA até dataFiliacaoConfirmada = true', () => {
  const provisorio = makeAssociado({
    matricula: 'UBE-0110',
    dadosIncompletos: true,
    filiacaoProvisoria: true,
    dataFiliacaoConfirmada: false,
  });
  const av1 = avaliarPendencias(provisorio, [], []);
  assert.equal(av1.gravidade, 'CRÍTICA');
  assert.ok(av1.campos.some((c) => c.includes('provisória')));

  const confirmado = {
    ...provisorio,
    dadosIncompletos: false,
    filiacaoProvisoria: false,
    dataFiliacaoConfirmada: true,
  };
  const av2 = avaliarPendencias(confirmado, [], []);
  assert.equal(av2.gravidade, 'OK');
});

test('listarPendenciasCadastro ordena por gravidade e gerarPendenciasCadastroCSV gera BOM e ";" sem dados sensíveis', () => {
  const aOk = makeAssociado({ matricula: 'UBE-0001' });
  const aBaixo = makeAssociado({ matricula: 'UBE-0002', aniversarioDDMM: '' });
  const aCrit = makeAssociado({
    matricula: 'UBE-0003',
    dataFiliacao: '',
    anoFiliacao: null,
    regraAnuidade: '',
    email: 'secreto@teste.com',
    telefone: '67999991111',
  });

  const linhas = listarPendenciasCadastro([aOk, aBaixo, aCrit], [], []);
  assert.equal(linhas.length, 2);
  assert.equal(linhas[0].associado.matricula, 'UBE-0003');
  assert.equal(linhas[0].avaliacao.gravidade, 'CRÍTICA');
  assert.equal(linhas[1].associado.matricula, 'UBE-0002');
  assert.equal(linhas[1].avaliacao.gravidade, 'BAIXA');

  const csv = gerarPendenciasCadastroCSV([aOk, aBaixo, aCrit], [], []);
  assert.ok(csv.startsWith('\uFEFF'));
  const firstLine = csv.slice(1).split('\r\n')[0];
  assert.equal(firstLine, COLUNAS_PENDENCIAS_CADASTRO_CSV.join(';'));
  assert.ok(!csv.includes('secreto@teste.com'));
  assert.ok(!csv.includes('67999991111'));
});
