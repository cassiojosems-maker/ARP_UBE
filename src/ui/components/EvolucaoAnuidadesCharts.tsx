import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  EvolucaoMensalAnuidadesResumo,
  PontoMensalAnuidade,
} from '../../domain/painelAnalytics';
import { formatBRL } from '../../domain/formatters';

interface EvolucaoAnuidadesChartsProps {
  resumo: EvolucaoMensalAnuidadesResumo;
}

type ModoVisualizacaoMensal = 'valores' | 'quantidade';

function formatEixoBRL(valorReais: number): string {
  if (!Number.isFinite(valorReais) || valorReais === 0) return 'R$ 0';
  if (Math.abs(valorReais) >= 1000) {
    const k = valorReais / 1000;
    const formatted = Number.isInteger(k) ? String(k) : k.toFixed(1).replace('.', ',');
    return `R$ ${formatted}k`;
  }
  return `R$ ${Math.round(valorReais)}`;
}

interface CustomTooltipPayloadItem {
  payload?: PontoMensalAnuidade;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  exercicio: number;
  exercicioAnterior: number;
  mostrarAnterior: boolean;
  modo: ModoVisualizacaoMensal;
}

const MensalTooltip: React.FC<CustomTooltipProps> = ({
  active,
  payload,
  exercicio,
  exercicioAnterior,
  mostrarAnterior,
  modo,
}) => {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) return null;
  const ponto = payload[0].payload;

  const deltaCentavos = ponto.arrecadadoCentavos - ponto.anteriorCentavos;
  const deltaPct =
    ponto.anteriorCentavos > 0
      ? Math.round((deltaCentavos / ponto.anteriorCentavos) * 100)
      : null;

  return (
    <div className="bg-white border border-slate-300 rounded-md px-3 py-2.5 shadow-sm text-xs text-slate-800 min-w-[210px]">
      <p className="font-semibold text-slate-900 border-b border-slate-100 pb-1.5 mb-2">
        {ponto.mesCompleto} de {exercicio}
      </p>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Arrecadado ({exercicio})</span>
          <span className="font-mono-num font-semibold text-[#0F2744]">
            {formatBRL(ponto.arrecadadoCentavos)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Recebimentos</span>
          <span className="font-mono-num font-medium text-slate-900">
            {ponto.quantidadePagamentos}{' '}
            {ponto.quantidadePagamentos === 1 ? 'pagamento' : 'pagamentos'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Acumulado no ano</span>
          <span className="font-mono-num font-medium text-emerald-700">
            {formatBRL(ponto.acumuladoCentavos)}
          </span>
        </div>

        {mostrarAnterior && (
          <div className="pt-1.5 mt-1.5 border-t border-slate-100 space-y-1">
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500">
                {modo === 'valores'
                  ? `Mesmo mês (${exercicioAnterior})`
                  : `Recebimentos (${exercicioAnterior})`}
              </span>
              <span className="font-mono-num text-slate-700">
                {modo === 'valores'
                  ? formatBRL(ponto.anteriorCentavos)
                  : `${ponto.quantidadeAnterior}`}
              </span>
            </div>
            {modo === 'valores' && deltaPct !== null && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Variação anual</span>
                <span
                  className={`font-mono-num font-semibold ${
                    deltaCentavos >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {deltaCentavos >= 0 ? '+' : ''}
                  {deltaPct}%
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface AcumuladoTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  exercicio: number;
  exercicioAnterior: number;
  mostrarAnterior: boolean;
  previstoCentavos: number;
}

const AcumuladoTooltip: React.FC<AcumuladoTooltipProps> = ({
  active,
  payload,
  exercicio,
  exercicioAnterior,
  mostrarAnterior,
  previstoCentavos,
}) => {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) return null;
  const ponto = payload[0].payload;

  return (
    <div className="bg-white border border-slate-300 rounded-md px-3 py-2.5 shadow-sm text-xs text-slate-800 min-w-[215px]">
      <p className="font-semibold text-slate-900 border-b border-slate-100 pb-1.5 mb-2">
        Acumulado até {ponto.mesCompleto}/{exercicio}
      </p>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Acumulado ({exercicio})</span>
          <span className="font-mono-num font-semibold text-emerald-700">
            {formatBRL(ponto.acumuladoCentavos)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">No mês ({ponto.mes})</span>
          <span className="font-mono-num text-slate-800">
            {formatBRL(ponto.arrecadadoCentavos)}
          </span>
        </div>

        {previstoCentavos > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-600">Atingimento do previsto</span>
            <span className="font-mono-num font-semibold text-[#0F2744]">
              {ponto.percentualPrevistoAcumulado.toFixed(1).replace('.', ',')}%
            </span>
          </div>
        )}

        {mostrarAnterior && (
          <div className="pt-1.5 mt-1.5 border-t border-slate-100 flex items-center justify-between gap-4">
            <span className="text-slate-500">Acumulado ({exercicioAnterior})</span>
            <span className="font-mono-num text-slate-700">
              {formatBRL(ponto.acumuladoAnteriorCentavos)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export const EvolucaoAnuidadesCharts: React.FC<EvolucaoAnuidadesChartsProps> = ({ resumo }) => {
  const [modoMensal, setModoMensal] = useState<ModoVisualizacaoMensal>('valores');
  const [compararAnterior, setCompararAnterior] = useState<boolean>(true);

  const exibirComparativo = compararAnterior && resumo.possuiDadosAnterior;

  const previstoReais = useMemo(
    () => Number((resumo.previstoExercicioCentavos / 100).toFixed(2)),
    [resumo.previstoExercicioCentavos]
  );

  // Exibe linha de referência do previsto no gráfico acumulado quando a escala mantém a curva legível
  const maxAcumuladoReais = useMemo(() => {
    const atual = resumo.meses[11]?.acumuladoReais ?? 0;
    const ant = exibirComparativo ? (resumo.meses[11]?.acumuladoAnteriorReais ?? 0) : 0;
    return Math.max(atual, ant);
  }, [resumo.meses, exibirComparativo]);

  const mostrarLinhaPrevisto =
    previstoReais > 0 && maxAcumuladoReais > 0 && previstoReais <= maxAcumuladoReais * 1.65;

  const labelFonte =
    resumo.fonteDados === 'livro_caixa'
      ? 'Fonte: Livro Caixa (categoria Anuidade)'
      : resumo.fonteDados === 'parcelas'
      ? 'Fonte: Baixas de anuidades registradas'
      : 'Sem movimentação no exercício';

  const larguraBarraProgresso = Math.min(100, Math.max(0, resumo.percentualRealizado));

  return (
    <section
      aria-labelledby="titulo-evolucao-anuidades"
      className="bg-white border border-slate-200 rounded-lg p-5"
      data-testid="secao-evolucao-anuidades"
    >
      {/* Cabeçalho da seção com controles interativos e metadados sem pílulas */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="min-w-0">
          <h2
            id="titulo-evolucao-anuidades"
            className="text-base font-semibold text-slate-900 tracking-tight"
          >
            Evolução da Arrecadação de Anuidades por Mês — {resumo.exercicio}
          </h2>

          {resumo.possuiDados ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 mt-1.5">
              <span>
                Total arrecadado:{' '}
                <strong className="font-mono-num text-slate-900">
                  {formatBRL(resumo.totalArrecadadoCentavos)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>
                Média mensal:{' '}
                <strong className="font-mono-num text-slate-900">
                  {formatBRL(resumo.mediaMensalCentavos)}
                </strong>
              </span>
              {resumo.melhorMes && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span>
                    Pico em {resumo.melhorMes.mes}:{' '}
                    <strong className="font-mono-num text-emerald-700">
                      {formatBRL(resumo.melhorMes.valorCentavos)}
                    </strong>
                  </span>
                </>
              )}
              {resumo.variacaoAnualPct !== null && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span>
                    Vs. {resumo.exercicioAnterior}:{' '}
                    <strong
                      className={`font-mono-num ${
                        resumo.variacaoAnualPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {resumo.variacaoAnualPct >= 0 ? '+' : ''}
                      {resumo.variacaoAnualPct.toFixed(1).replace('.', ',')}%
                    </strong>
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-slate-500">{labelFonte}</span>
            </div>
          ) : (
            <p className="text-xs text-slate-500 mt-1">
              Acompanhamento mensal e acumulado das entradas de anuidades ao longo do exercício.
            </p>
          )}
        </div>

        {/* Controles funcionais de modo e comparativo */}
        {resumo.possuiDados && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Métrica do gráfico mensal"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200"
            >
              <button
                type="button"
                aria-pressed={modoMensal === 'valores'}
                onClick={() => setModoMensal('valores')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  modoMensal === 'valores'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Valores (R$)
              </button>
              <button
                type="button"
                aria-pressed={modoMensal === 'quantidade'}
                onClick={() => setModoMensal('quantidade')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  modoMensal === 'quantidade'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Qtd. recebimentos
              </button>
            </div>

            {resumo.possuiDadosAnterior && (
              <button
                type="button"
                aria-pressed={compararAnterior}
                onClick={() => setCompararAnterior((prev) => !prev)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  compararAnterior
                    ? 'bg-[#0F2744] text-white border-[#0F2744] hover:bg-[#163357]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {compararAnterior
                  ? `Comparando com ${resumo.exercicioAnterior}`
                  : `Comparar com ${resumo.exercicioAnterior}`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Corpo com os dois gráficos Recharts ou estado vazio */}
      {!resumo.possuiDados ? (
        <div className="py-12 text-center">
          <p className="text-sm font-medium text-slate-700">
            Nenhuma arrecadação de anuidade registrada em {resumo.exercicio}.
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Registre baixas de pagamento ou importe o extrato bancário do exercício para acompanhar
            a curva mensal e o acumulado.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5">
          {/* Gráfico 1: Barras mensais + Linha comparativa do ano anterior + Média mensal */}
          <div className="lg:col-span-7 min-w-0">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {modoMensal === 'valores'
                    ? 'Arrecadação Mensal (R$)'
                    : 'Volume Mensal de Recebimentos'}
                </h3>
                <p className="text-xs text-slate-500">
                  {modoMensal === 'valores'
                    ? exibirComparativo
                      ? `Entradas mensais de ${resumo.exercicio} comparadas à curva de ${resumo.exercicioAnterior}`
                      : `Entradas mensais de anuidades em ${resumo.exercicio} com linha de média mensal`
                    : `${resumo.totalPagamentos} recebimentos contabilizados ao longo de ${resumo.exercicio}`}
                </p>
              </div>
              {modoMensal === 'valores' && resumo.mediaMensalCentavos > 0 && (
                <span className="text-xs font-mono-num text-emerald-700 whitespace-nowrap shrink-0">
                  Média: {formatBRL(resumo.mediaMensalCentavos)}/mês
                </span>
              )}
            </div>

            <div className="h-72 w-full" data-testid="grafico-anuidades-mensal">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={resumo.meses}
                  margin={{ top: 10, right: 12, left: 4, bottom: 2 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="mes"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={modoMensal === 'valores' ? 62 : 34}
                    allowDecimals={false}
                    tickFormatter={(v) =>
                      modoMensal === 'valores' ? formatEixoBRL(Number(v)) : String(v)
                    }
                  />
                  <Tooltip
                    content={
                      <MensalTooltip
                        exercicio={resumo.exercicio}
                        exercicioAnterior={resumo.exercicioAnterior}
                        mostrarAnterior={exibirComparativo}
                        modo={modoMensal}
                      />
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />

                  {modoMensal === 'valores' && resumo.mediaMensalReais > 0 && (
                    <ReferenceLine
                      y={resumo.mediaMensalReais}
                      stroke="#047857"
                      strokeDasharray="4 4"
                      strokeWidth={1.25}
                    />
                  )}

                  <Bar
                    dataKey={modoMensal === 'valores' ? 'arrecadadoReais' : 'quantidadePagamentos'}
                    name={
                      modoMensal === 'valores'
                        ? `Arrecadado ${resumo.exercicio}`
                        : `Recebimentos ${resumo.exercicio}`
                    }
                    fill="#0F2744"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={34}
                  />

                  {exibirComparativo && (
                    <Line
                      type="monotone"
                      dataKey={modoMensal === 'valores' ? 'anteriorReais' : 'quantidadeAnterior'}
                      name={
                        modoMensal === 'valores'
                          ? `Arrecadado ${resumo.exercicioAnterior}`
                          : `Recebimentos ${resumo.exercicioAnterior}`
                      }
                      stroke="#64748B"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      dot={{ r: 3, fill: '#64748B', strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: '#0F2744' }}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Gráfico 2: Curva Acumulada (AreaChart) + Comparativo + Progresso frente ao Previsto */}
          <div className="lg:col-span-5 min-w-0 lg:border-l lg:border-slate-100 lg:pl-6 flex flex-col">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Evolução Acumulada no Exercício
              </h3>
              <p className="text-xs text-slate-500">
                Soma progressiva mês a mês de janeiro a dezembro
              </p>
            </div>

            <div className="h-60 w-full" data-testid="grafico-anuidades-acumulado">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={resumo.meses}
                  margin={{ top: 10, right: 12, left: 4, bottom: 2 }}
                >
                  <defs>
                    <linearGradient id="gradAcumuladoAnuidade" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#047857" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#047857" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="mes"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={62}
                    tickFormatter={(v) => formatEixoBRL(Number(v))}
                  />
                  <Tooltip
                    content={
                      <AcumuladoTooltip
                        exercicio={resumo.exercicio}
                        exercicioAnterior={resumo.exercicioAnterior}
                        mostrarAnterior={exibirComparativo}
                        previstoCentavos={resumo.previstoExercicioCentavos}
                      />
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />

                  {mostrarLinhaPrevisto && (
                    <ReferenceLine
                      y={previstoReais}
                      stroke="#B45309"
                      strokeDasharray="6 4"
                      strokeWidth={1.5}
                      label={{
                        value: `Previsto (${formatBRL(resumo.previstoExercicioCentavos)})`,
                        position: 'insideTopRight',
                        fill: '#B45309',
                        fontSize: 10,
                      }}
                    />
                  )}

                  <Area
                    type="monotone"
                    dataKey="acumuladoReais"
                    name={`Acumulado ${resumo.exercicio}`}
                    stroke="#047857"
                    strokeWidth={2.25}
                    fill="url(#gradAcumuladoAnuidade)"
                    activeDot={{ r: 5, fill: '#047857' }}
                  />

                  {exibirComparativo && (
                    <Area
                      type="monotone"
                      dataKey="acumuladoAnteriorReais"
                      name={`Acumulado ${resumo.exercicioAnterior}`}
                      stroke="#64748B"
                      strokeWidth={1.75}
                      strokeDasharray="5 4"
                      fill="transparent"
                      activeDot={{ r: 4, fill: '#64748B' }}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {/* Indicador objetivo frente ao previsto do exercício */}
            {resumo.previstoExercicioCentavos > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-slate-600">
                    Realizado sobre o previsto ({resumo.exercicio})
                  </span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {formatBRL(resumo.totalArrecadadoCentavos)} /{' '}
                    {formatBRL(resumo.previstoExercicioCentavos)} ({resumo.percentualRealizado}%)
                  </span>
                </div>
                <div
                  className="w-full h-2 bg-slate-100 rounded-full overflow-hidden"
                  role="progressbar"
                  aria-label={`Percentual de arrecadação de anuidades em ${resumo.exercicio}`}
                  aria-valuenow={larguraBarraProgresso}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full bg-emerald-700 rounded-full transition-all duration-300"
                    style={{ width: `${larguraBarraProgresso}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
