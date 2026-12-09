import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CreditCard, FileDown, FileText, Mail } from 'lucide-react';
import { useAppStore } from '../../data/store';
import { formatBRL, hojeISO } from '../../domain/formatters';
import {
  calcularDemonstrativoMensal,
  isAssociadoInadimplente,
} from '../../domain/anuidadeRules';
import {
  calcularEvolucaoMensalAnuidades,
  calcularResumoExecutivoInadimplencia,
} from '../../domain/painelAnalytics';
import { gerarResumoExecutivoInadimplenciaPDF } from '../../data/pdfGenerators';
import { resumirCreditosPendentes } from '../../domain/creditoRules';
import { listarPendenciasCadastro } from '../../domain/pendenciasCadastro';
import { Associado } from '../../domain/types';
import { EvolucaoAnuidadesCharts } from '../components/EvolucaoAnuidadesCharts';
import { ProporcaoAdimplenciaChart } from '../components/ProporcaoAdimplenciaChart';

interface PainelViewProps {
  onAbrirFicha: (assoc: Associado) => void;
  onAbrirPagamento: (matricula: string) => void;
  onCobrarPorEmail: (matricula?: string) => void;
  onIrParaPendencias?: () => void;
}

const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const STATUS_COLORS: Record<string, string> = {
  Quitada: '#047857',
  Isento: '#64748B',
  Parcial: '#D97706',
  'Em aberto': '#F59E0B',
  Vencida: '#B91C1C',
};

export const PainelView: React.FC<PainelViewProps> = ({
  onAbrirFicha,
  onAbrirPagamento,
  onCobrarPorEmail,
  onIrParaPendencias,
}) => {
  const { state, exercicioAtivo, setExercicioAtivo, podeEscrever, usuarioAtualLabel } = useAppStore();
  const hoje = hojeISO();

  const resumoExecutivoInadimplencia = useMemo(
    () =>
      calcularResumoExecutivoInadimplencia({
        associados: state.associados,
        anuidades: state.anuidades,
        exercicioReferencia: exercicioAtivo,
        hojeISO: hoje,
        creditos: state.creditos || [],
      }),
    [state.associados, state.anuidades, state.creditos, exercicioAtivo, hoje]
  );

  const resumoCreditos = useMemo(
    () => resumirCreditosPendentes(state.creditos || []),
    [state.creditos]
  );

  const resumoPendencias = useMemo(() => {
    const lista = listarPendenciasCadastro(
      state.associados,
      state.anuidades,
      state.creditos || []
    );
    return {
      total: lista.length,
      criticas: lista.filter((x) => x.avaliacao.gravidade === 'CRÍTICA').length,
    };
  }, [state.associados, state.anuidades, state.creditos]);

  const exerciciosDisponiveis = useMemo(() => {
    const anos = new Set<number>([2024, 2025, 2026]);
    Object.keys(state.configExercicios).forEach((k) => anos.add(Number(k)));
    state.anuidades.forEach((a) => anos.add(a.exercicio));
    state.lancamentos.forEach((l) => {
      const a = Number(l.data.slice(0, 4));
      if (a > 2000) anos.add(a);
    });
    return Array.from(anos).sort((a, b) => b - a);
  }, [state.configExercicios, state.anuidades, state.lancamentos]);

  const kpis = useMemo(() => {
    const doExercicio = state.anuidades.filter((a) => a.exercicio === exercicioAtivo);
    const anteriores = state.anuidades.filter((a) => a.exercicio < exercicioAtivo);

    const previstoExercicio = doExercicio.reduce((acc, a) => acc + a.valorDevido, 0);
    const recebidoExercicio = doExercicio.reduce((acc, a) => acc + a.valorPago, 0);
    const saldoReceberExercicio = doExercicio.reduce((acc, a) => acc + a.saldo, 0);
    const dividaAnteriores = anteriores.reduce((acc, a) => acc + a.saldo, 0);
    const isentosExercicio = doExercicio.filter((a) => a.status === 'Isento').length;

    const ativos = state.associados.filter((a) => a.status === 'Ativo');
    const inadimplentesCount = ativos.filter((a) =>
      isAssociadoInadimplente(a, state.anuidades, hoje)
    ).length;
    const pctAdimplentes =
      ativos.length > 0 ? Math.round(((ativos.length - inadimplentesCount) / ativos.length) * 100) : 100;

    // Saldo atual de caixa institucional (Conta Corrente + Aplicação + Espécie)
    const contasInst = state.configEntidade.contasBancarias.filter(
      (c) => c.tipo !== 'Projeto Fomento'
    );
    const saldoAberturaCC =
      contasInst.find((c) => c.tipo === 'Conta Corrente')?.saldoAberturaPorAno[
        String(exercicioAtivo)
      ] ?? 0;
    const saldoAberturaAplic =
      contasInst.find((c) => c.tipo === 'Aplicação')?.saldoAberturaPorAno[String(exercicioAtivo)] ??
      0;
    const saldoAberturaEspecie =
      contasInst.find((c) => c.tipo === 'Espécie')?.saldoAberturaPorAno[String(exercicioAtivo)] ??
      0;
    const saldoInicialTotal =
      state.configEntidade.saldosAbertura[String(exercicioAtivo)] ??
      saldoAberturaCC + saldoAberturaAplic + saldoAberturaEspecie;

    const dre = calcularDemonstrativoMensal({
      exercicio: exercicioAtivo,
      lancamentos: state.lancamentos,
      planoContas: state.planoContas,
      saldoInicialAnoCentavos: saldoInicialTotal,
      saldoInicialContaCorrenteCentavos: saldoAberturaCC,
      saldoInicialAplicacaoCentavos: saldoAberturaAplic,
      saldoInicialEspecieCentavos: saldoAberturaEspecie,
      centroCustoFiltro: 'Institucional',
    });

    const saldoAtualCaixa = dre.saldoFinalMes[11];

    return {
      previstoExercicio,
      recebidoExercicio,
      saldoReceberExercicio,
      dividaAnteriores,
      pctAdimplentes,
      ativosTotal: ativos.length,
      inadimplentesCount,
      isentosExercicio,
      saldoAtualCaixa,
      dre,
    };
  }, [state, exercicioAtivo, hoje]);

  // Evolução mensal e acumulada da arrecadação de anuidades (com comparativo anual)
  const evolucaoMensalAnuidades = useMemo(() => {
    return calcularEvolucaoMensalAnuidades({
      exercicio: exercicioAtivo,
      lancamentos: state.lancamentos,
      parcelas: state.parcelas,
      anuidades: state.anuidades,
    });
  }, [exercicioAtivo, state.lancamentos, state.parcelas, state.anuidades]);

  // Gráfico 1: Arrecadação de anuidades por exercício (2024 em diante)
  const dadosPorExercicio = useMemo(() => {
    const anos = exerciciosDisponiveis.filter((a) => a >= 2024).sort((a, b) => a - b);
    return anos.map((ano) => {
      const lista = state.anuidades.filter((a) => a.exercicio === ano);
      return {
        ano: String(ano),
        Previsto: Number((lista.reduce((acc, a) => acc + a.valorDevido, 0) / 100).toFixed(2)),
        Recebido: Number((lista.reduce((acc, a) => acc + a.valorPago, 0) / 100).toFixed(2)),
      };
    });
  }, [exerciciosDisponiveis, state.anuidades]);

  // Gráfico 2: Receitas x Despesas mês a mês do exercício
  const dadosMensaisCaixa = useMemo(() => {
    return MESES_CURTOS.map((mes, idx) => ({
      mes,
      Receitas: Number((kpis.dre.totalReceitasMes[idx] / 100).toFixed(2)),
      Despesas: Number((kpis.dre.totalDespesasMes[idx] / 100).toFixed(2)),
    }));
  }, [kpis.dre]);

  // Gráfico 3: Distribuição por status de anuidade
  const dadosStatus = useMemo(() => {
    const counts: Record<string, number> = {
      Quitada: 0,
      Isento: 0,
      Parcial: 0,
      'Em aberto': 0,
      Vencida: 0,
    };
    state.anuidades
      .filter((a) => a.exercicio === exercicioAtivo)
      .forEach((a) => {
        counts[a.status] = (counts[a.status] || 0) + 1;
      });
    return Object.entries(counts)
      .filter(([, value]) => value > 0)
      .map(([name, value]) => ({ name, value }));
  }, [state.anuidades, exercicioAtivo]);

  // Top 10 maiores débitos acumulados
  const maioresDebitos = useMemo(() => {
    const saldoPorMat = new Map<string, { saldo: number; exercicios: number[] }>();
    for (const an of state.anuidades) {
      if (an.saldo <= 0 || an.status === 'Isento') continue;
      const item = saldoPorMat.get(an.matricula) || { saldo: 0, exercicios: [] };
      item.saldo += an.saldo;
      item.exercicios.push(an.exercicio);
      saldoPorMat.set(an.matricula, item);
    }

    return Array.from(saldoPorMat.entries())
      .map(([matricula, info]) => {
        const assoc = state.associados.find((a) => a.matricula === matricula);
        return assoc
          ? {
              associado: assoc,
              saldo: info.saldo,
              exercicios: info.exercicios.sort((a, b) => a - b),
            }
          : null;
      })
      .filter((x): x is { associado: Associado; saldo: number; exercicios: number[] } => Boolean(x))
      .sort((a, b) => b.saldo - a.saldo)
      .slice(0, 10);
  }, [state.anuidades, state.associados]);

  return (
    <div className="space-y-6">
      {/* Cabeçalho com filtro de exercício */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Painel Executivo
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Visão consolidada de anuidades, adimplência e tesouraria institucional da UBE-MS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label htmlFor="painel-exercicio" className="text-xs font-medium text-slate-600">
            Exercício de referência:
          </label>
          <select
            id="painel-exercicio"
            value={exercicioAtivo}
            onChange={(e) => setExercicioAtivo(Number(e.target.value))}
            className="px-3 py-2 text-sm font-semibold font-mono-num bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
          >
            {exerciciosDisponiveis.map((ano) => (
              <option key={ano} value={ano}>
                {ano}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() =>
              gerarResumoExecutivoInadimplenciaPDF(
                resumoExecutivoInadimplencia,
                state.configEntidade,
                usuarioAtualLabel
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#193A64] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Exportar resumo executivo da inadimplência em PDF (sem dados sensíveis LGPD)"
          >
            <FileDown className="w-4 h-4 shrink-0" />
            Resumo Inadimplência (PDF)
          </button>
        </div>
      </div>

      {/* 7 KPIs institucionais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Previsto no exercício ({exercicioAtivo})</p>
          <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1.5">
            {formatBRL(kpis.previstoExercicio)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Anuidades geradas menos isenções e descontos</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Recebido no exercício ({exercicioAtivo})</p>
          <p className="text-2xl font-bold font-mono-num text-emerald-700 mt-1.5">
            {formatBRL(kpis.recebidoExercicio)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {kpis.previstoExercicio > 0
              ? `${Math.round((kpis.recebidoExercicio / kpis.previstoExercicio) * 100)}% do previsto realizado`
              : 'Sem previsto cadastrado'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Saldo a receber ({exercicioAtivo})</p>
          <p className="text-2xl font-bold font-mono-num text-amber-700 mt-1.5">
            {formatBRL(kpis.saldoReceberExercicio)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Anuidades em aberto ou parciais do ano</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Dívida de exercícios anteriores</p>
          <p className="text-2xl font-bold font-mono-num text-red-700 mt-1.5">
            {formatBRL(kpis.dividaAnteriores)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Saldo vencido anterior a {exercicioAtivo}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Associados adimplentes</p>
          <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1.5">
            {kpis.pctAdimplentes}%
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {kpis.ativosTotal - kpis.inadimplentesCount} de {kpis.ativosTotal} ativos sem débito vencido
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Isentos no exercício ({exercicioAtivo})</p>
          <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1.5">
            {kpis.isentosExercicio}
          </p>
          <p className="text-xs text-slate-500 mt-1">1º ano de filiação, honorários ou deliberação</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Saldo atual de caixa (Institucional)</p>
          <p className="text-2xl font-bold font-mono-num text-[#0F2744] mt-1.5">
            {formatBRL(kpis.saldoAtualCaixa)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Conta Corrente + Aplicação BB + Espécie (sem recursos de fomento)
          </p>
        </div>
      </div>

      {/* Créditos pendentes e Pendências de cadastro */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Créditos pendentes de revisão</p>
            <p className="text-2xl font-bold font-mono-num text-[#0F2744] mt-1">
              {formatBRL(resumoCreditos.totalCentavos)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {resumoCreditos.quantidadeAssociados} associado(s) · não abatido automaticamente de
              cobranças
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Pendências de cadastro</p>
            <p className="text-2xl font-bold font-mono-num text-[#B45309] mt-1">
              {resumoPendencias.total}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {resumoPendencias.criticas} crítica(s) impedindo cálculo ou cobrança regular
            </p>
          </div>
          {onIrParaPendencias && (
            <button
              type="button"
              onClick={onIrParaPendencias}
              className="px-3 py-1.5 text-xs font-semibold text-[#0F2744] bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 whitespace-nowrap shrink-0"
            >
              Abrir pendências →
            </button>
          )}
        </div>
      </div>

      {/* Evolução mensal e acumulada da arrecadação de anuidades */}
      <EvolucaoAnuidadesCharts resumo={evolucaoMensalAnuidades} />

      {/* Gráficos complementares (2x2 equilibrado: Adimplência & Status + Exercícios & Caixa) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ProporcaoAdimplenciaChart
          associados={state.associados}
          anuidades={state.anuidades}
          hojeISO={hoje}
          exercicioAtivo={exercicioAtivo}
        />

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Distribuição por Status — {exercicioAtivo}
          </h2>
          <p className="text-xs text-slate-500 mb-4">Situação das anuidades no exercício</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={dadosStatus}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="46%"
                  innerRadius={48}
                  outerRadius={78}
                  paddingAngle={2}
                >
                  {dadosStatus.map((entry) => (
                    <Cell key={entry.name} fill={STATUS_COLORS[entry.name] || '#64748B'} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '6px' }} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Arrecadação de Anuidades por Exercício
          </h2>
          <p className="text-xs text-slate-500 mb-4">Previsto × Recebido (2024 em diante)</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dadosPorExercicio} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="ano" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  formatter={(v) => formatBRL(Math.round(Number(v ?? 0) * 100))}
                  contentStyle={{ fontSize: '12px', borderRadius: '6px', borderColor: '#CBD5E1' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Previsto" fill="#0F2744" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Recebido" fill="#047857" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Receitas × Despesas — {exercicioAtivo}
          </h2>
          <p className="text-xs text-slate-500 mb-4">Movimentação mensal do caixa institucional</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dadosMensaisCaixa} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="mes" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  formatter={(v) => formatBRL(Math.round(Number(v ?? 0) * 100))}
                  contentStyle={{ fontSize: '12px', borderRadius: '6px', borderColor: '#CBD5E1' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Receitas" fill="#047857" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Despesas" fill="#B91C1C" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Lista Maiores Débitos (Top 10) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Maiores Débitos Acumulados (Top 10)
            </h2>
            <p className="text-xs text-slate-500">
              Associados com maior saldo de anuidades em aberto considerando todos os exercícios.
            </p>
          </div>
          {podeEscrever && maioresDebitos.length > 0 && (
            <button
              type="button"
              onClick={() => onCobrarPorEmail()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2744] rounded-md hover:bg-[#163357] whitespace-nowrap shrink-0"
            >
              <Mail className="w-3.5 h-3.5" />
              Cobrar inadimplentes por e-mail
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Matrícula</th>
                <th className="py-2.5 px-4">Associado</th>
                <th className="py-2.5 px-4">Exercícios em aberto</th>
                <th className="py-2.5 px-4 text-right">Saldo acumulado</th>
                <th className="py-2.5 px-4 text-right">Ações rápidas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {maioresDebitos.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500 text-sm">
                    Nenhum débito acumulado encontrado.
                  </td>
                </tr>
              ) : (
                maioresDebitos.map(({ associado, saldo, exercicios }) => (
                  <tr key={associado.matricula} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600">
                      {associado.matricula}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">{associado.nomeLiterario}</p>
                      <p className="text-xs text-slate-500">{associado.nomeCivil}</p>
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600">
                      {exercicios.join(', ')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-red-700">
                      {formatBRL(saldo)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center justify-end gap-2">
                        {podeEscrever && (
                          <button
                            type="button"
                            onClick={() => onAbrirPagamento(associado.matricula)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#0F2744] text-white rounded hover:bg-[#163357] whitespace-nowrap shrink-0"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Registrar pagamento
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onAbrirFicha(associado)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Ver ficha
                        </button>
                        {podeEscrever && (
                          <button
                            type="button"
                            disabled={!associado.email || !associado.email.includes('@')}
                            onClick={() => onCobrarPorEmail(associado.matricula)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border whitespace-nowrap shrink-0 ${
                              associado.email && associado.email.includes('@')
                                ? 'bg-white border-slate-300 text-[#0F2744] hover:bg-slate-50'
                                : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                            }`}
                            title={
                              associado.email && associado.email.includes('@')
                                ? `Enviar cobrança por e-mail para ${associado.email}`
                                : 'Associado sem e-mail cadastrado'
                            }
                          >
                            <Mail className="w-3.5 h-3.5" />
                            {associado.email && associado.email.includes('@')
                              ? 'Cobrar e-mail'
                              : 'Sem e-mail'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
