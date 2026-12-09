import React, { useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  calcularProporcaoAdimplencia,
  FatiaAdimplencia,
} from '../../domain/painelAnalytics';
import { formatBRL } from '../../domain/formatters';
import { Anuidade, Associado } from '../../domain/types';

interface ProporcaoAdimplenciaChartProps {
  associados: Associado[];
  anuidades: Anuidade[];
  hojeISO: string;
  exercicioAtivo: number;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: FatiaAdimplencia }>;
  ativosTotal: number;
  saldoVencidoCentavos: number;
}

const AdimplenciaTooltip: React.FC<CustomTooltipProps> = ({
  active,
  payload,
  ativosTotal,
  saldoVencidoCentavos,
}) => {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) return null;
  const fatia = payload[0].payload;

  return (
    <div className="bg-white border border-slate-300 rounded-md px-3 py-2.5 shadow-sm text-xs text-slate-800 min-w-[195px]">
      <p className="font-semibold text-slate-900 border-b border-slate-100 pb-1 mb-1.5">
        Associados — {fatia.nome}
      </p>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Quantidade</span>
          <span className="font-mono-num font-semibold text-slate-900">
            {fatia.quantidade} de {ativosTotal}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Proporção</span>
          <span
            className={`font-mono-num font-semibold ${
              fatia.id === 'em_dia' ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {fatia.percentual}%
          </span>
        </div>
        {fatia.id === 'inadimplentes' && saldoVencidoCentavos > 0 && (
          <div className="pt-1 mt-1 border-t border-slate-100 flex items-center justify-between gap-4">
            <span className="text-slate-600">Saldo vencido</span>
            <span className="font-mono-num font-semibold text-red-700">
              {formatBRL(saldoVencidoCentavos)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export const ProporcaoAdimplenciaChart: React.FC<ProporcaoAdimplenciaChartProps> = ({
  associados,
  anuidades,
  hojeISO,
  exercicioAtivo,
}) => {
  const [escopo, setEscopo] = useState<'geral' | 'exercicio'>('geral');

  const resumo = useMemo(() => {
    return calcularProporcaoAdimplencia({
      associados,
      anuidades,
      hojeISO,
      exercicio: escopo === 'exercicio' ? exercicioAtivo : undefined,
    });
  }, [associados, anuidades, hojeISO, escopo, exercicioAtivo]);

  const dadosGrafico = useMemo(
    () => resumo.fatias.filter((f) => f.quantidade > 0),
    [resumo.fatias]
  );

  return (
    <div
      className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between"
      data-testid="card-proporcao-adimplencia"
    >
      {/* Cabeçalho com alternador de escopo */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">
            Associados: Em dia × Inadimplentes
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {escopo === 'geral'
              ? 'Proporção de associados ativos considerando todos os exercícios'
              : `Proporção de associados ativos referente ao exercício ${exercicioAtivo}`}
          </p>
        </div>

        <div
          role="group"
          aria-label="Escopo da proporção de adimplência"
          className="inline-flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200 shrink-0"
        >
          <button
            type="button"
            aria-pressed={escopo === 'geral'}
            onClick={() => setEscopo('geral')}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              escopo === 'geral'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Geral
          </button>
          <button
            type="button"
            aria-pressed={escopo === 'exercicio'}
            onClick={() => setEscopo('exercicio')}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              escopo === 'exercicio'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Somente {exercicioAtivo}
          </button>
        </div>
      </div>

      {/* Conteúdo: Rosca Recharts + Detalhamento tabular */}
      {!resumo.possuiDados ? (
        <div className="h-56 flex flex-col items-center justify-center text-center px-4">
          <p className="text-sm font-medium text-slate-700">
            Nenhum associado ativo cadastrado.
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Cadastre ou importe associados ativos para acompanhar a proporção de adimplência.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-4 my-auto">
          <div className="sm:col-span-6 h-56 w-full" data-testid="grafico-rosca-adimplencia">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={dadosGrafico}
                  dataKey="quantidade"
                  nameKey="nome"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={84}
                  paddingAngle={dadosGrafico.length > 1 ? 2 : 0}
                  startAngle={90}
                  endAngle={-270}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                >
                  {dadosGrafico.map((entry) => (
                    <Cell key={entry.id} fill={entry.cor} />
                  ))}
                </Pie>

                {/* Indicador central do gráfico de rosca */}
                <text
                  x="50%"
                  y="47%"
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="fill-slate-900 font-mono-num"
                  style={{ fontSize: '22px', fontWeight: 700 }}
                >
                  {resumo.emDiaPct}%
                </text>
                <text
                  x="50%"
                  y="59%"
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="fill-slate-500"
                  style={{ fontSize: '11px', fontWeight: 500 }}
                >
                  em dia
                </text>

                <Tooltip
                  content={
                    <AdimplenciaTooltip
                      ativosTotal={resumo.ativosTotal}
                      saldoVencidoCentavos={resumo.saldoVencidoTotalCentavos}
                    />
                  }
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          {/* Legenda tabular detalhada */}
          <div className="sm:col-span-6 divide-y divide-slate-100">
            <div className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-xs bg-[#047857] shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-sm font-medium text-slate-900">Em dia</span>
                </div>
                <span className="font-mono-num text-base font-bold text-emerald-700">
                  {resumo.emDiaPct}%
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 pl-4.5 font-mono-num">
                {resumo.emDiaCount} {resumo.emDiaCount === 1 ? 'associado' : 'associados'} sem
                débito vencido
              </p>
            </div>

            <div className="pt-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-xs bg-[#B91C1C] shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-sm font-medium text-slate-900">Inadimplentes</span>
                </div>
                <span className="font-mono-num text-base font-bold text-red-700">
                  {resumo.inadimplentesPct}%
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 pl-4.5 font-mono-num">
                {resumo.inadimplentesCount}{' '}
                {resumo.inadimplentesCount === 1 ? 'associado' : 'associados'} com pendência vencida
              </p>
              {resumo.saldoVencidoTotalCentavos > 0 && (
                <p className="text-xs text-slate-600 mt-1 pl-4.5">
                  Saldo vencido:{' '}
                  <strong className="font-mono-num text-red-700">
                    {formatBRL(resumo.saldoVencidoTotalCentavos)}
                  </strong>
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rodapé de metadados limpo sem pílulas */}
      {resumo.possuiDados && (
        <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          <span>
            Base:{' '}
            <strong className="font-mono-num text-slate-700">{resumo.ativosTotal}</strong>{' '}
            associados ativos
          </span>
          {resumo.naoAtivosCount > 0 && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>
                {resumo.naoAtivosCount}{' '}
                {resumo.naoAtivosCount === 1
                  ? 'inativo/a confirmar fora da base'
                  : 'inativos/a confirmar fora da base'}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
