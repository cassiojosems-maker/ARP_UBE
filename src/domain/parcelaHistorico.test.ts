import test from 'node:test';
import assert from 'node:assert/strict';
import {
  anexarOrigemHistoricoParcela,
  formatarHistoricoExtratoParcela,
  formatarHistoricoPlanilhaAnuidade,
  obterHistoricoExibicaoParcela,
  PARCELA_HISTORICO_MAX_LEN,
  sanitizarHistoricoParcela,
} from './parcelaHistorico';
import { Lancamento, Parcela } from './types';

test('sanitizarHistoricoParcela remove espaços excedentes e limita a 500 caracteres', () => {
  assert.equal(sanitizarHistoricoParcela('  Planilha   2025 \n linha 12  '), 'Planilha 2025 linha 12');
  const longo = 'A'.repeat(650);
  assert.equal(sanitizarHistoricoParcela(longo).length, PARCELA_HISTORICO_MAX_LEN);
});

test('formatarHistoricoPlanilhaAnuidade e formatarHistoricoExtratoParcela geram origens legíveis', () => {
  const hPlan = formatarHistoricoPlanilhaAnuidade({
    anoRecebimento: 2025,
    mes: 3,
    nomePlanilha: 'Cido Fernandes',
  });
  assert.equal(hPlan, 'Planilha Anuidades 2025 · Mês 03/2025 · Nome na planilha: Cido Fernandes');

  const hExt = formatarHistoricoExtratoParcela({
    conta: 'Conta Corrente BB',
    documento: '821',
    historicoLancamento: 'Pix - Recebido — 22/10 16:48 CRISTIANE',
  });
  assert.equal(
    hExt,
    'Extrato Conta Corrente BB · Doc. 821 · Pix - Recebido — 22/10 16:48 CRISTIANE'
  );
});

test('anexarOrigemHistoricoParcela preserva histórico anterior sem duplicar', () => {
  const base = 'Planilha Anuidades 2026 · Mês 02/2026 · Nome na planilha: Maria';
  const extra = 'Extrato Conta Corrente BB · Doc. 102 · Pix Maria';
  const combinado = anexarOrigemHistoricoParcela(base, extra);
  assert.equal(combinado, `${base} | ${extra}`);
  assert.equal(anexarOrigemHistoricoParcela(combinado, extra), combinado);
});

test('obterHistoricoExibicaoParcela prioriza parcela.historico e usa lançamento vinculado como fallback', () => {
  const parcelaBase: Parcela = {
    id: 'p1',
    anuidadeId: 'UBE-0001_2026',
    matricula: 'UBE-0001',
    exercicio: 2026,
    numero: 1,
    totalParcelas: 1,
    vencimento: '2026-03-31',
    valor: 30000,
    valorPago: 30000,
    dataPagamento: '2026-03-10',
    formaPagamento: 'PIX',
    status: 'Paga',
    lancamentoCaixaId: 'l1',
  };
  const lanc: Lancamento = {
    id: 'l1',
    data: '2026-03-10',
    tipo: 'Entrada',
    conta: 'Conta Corrente BB',
    categoria: 'Anuidade',
    centroCusto: 'Institucional',
    historico: 'Pix - Recebido — 10/03 ADRIAN',
    documento: '555',
    valor: 30000,
    conciliado: true,
    origem: 'Import extrato',
  };

  assert.equal(
    obterHistoricoExibicaoParcela(parcelaBase, lanc),
    'Extrato Conta Corrente BB · Doc. 555 · Pix - Recebido — 10/03 ADRIAN'
  );

  const parcelaComHist: Parcela = {
    ...parcelaBase,
    historico: 'Planilha Caixa Mar/2026 — linha 8',
  };
  assert.equal(
    obterHistoricoExibicaoParcela(parcelaComHist, lanc),
    'Planilha Caixa Mar/2026 — linha 8'
  );
});
