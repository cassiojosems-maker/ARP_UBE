import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Info,
  Landmark,
  Layers,
  Upload,
} from 'lucide-react';
import { useAppStore } from '../../data/store';
import { ATTACHED_CSV_PATHS } from '../../data/seedLoader';
import {
  ArquivoCaixaHistoricoInput,
  parseCaixaHistoricoCSVs,
} from '../../data/caixaHistoricoParser';
import { formatBRL, formatDateBR, normalizeName, sanitizeId } from '../../domain/formatters';
import { Lancamento } from '../../domain/types';
import { ConfirmDialog } from './ConfirmDialog';

interface ImportadorCaixaHistoricoPanelProps {
  onImportSuccess: (msg: string) => void;
}

export const ImportadorCaixaHistoricoPanel: React.FC<ImportadorCaixaHistoricoPanelProps> = ({
  onImportSuccess,
}) => {
  const { state, podeEscrever, importarCaixaHistoricoLote } = useAppStore();

  const [arquivos, setArquivos] = useState<ArquivoCaixaHistoricoInput[]>([]);
  const [loteLabel, setLoteLabel] = useState('');
  const [carregando, setCarregando] = useState(false);

  // Mapa editável DE → PARA (fonte normalizada -> categoria do Plano de Contas)
  const [mapaFonteCustom, setMapaFonteCustom] = useState<Record<string, string>>({});
  // Correções manuais de data por itemId (nunca corrigido silenciosamente)
  const [datasEditadas, setDatasEditadas] = useState<Record<string, string>>({});
  // Seleção manual por itemId
  const [selecaoCustom, setSelecaoCustom] = useState<Record<string, boolean>>({});
  // Filtro da prévia
  const [filtroPrevia, setFiltroPrevia] = useState<'todos' | 'revisao' | 'anuidades' | 'duplicados'>('todos');
  const [abaDetalhe, setAbaDetalhe] = useState<'lancamentos' | 'conferencia' | 'depara' | 'aplicacoes'>('lancamentos');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const aliasesConhecidos = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of state.associados) {
      for (const al of a.aliases || []) {
        map[normalizeName(al)] = a.matricula;
      }
    }
    return map;
  }, [state.associados]);

  const categoriasPlano = useMemo(() => {
    const receitas = state.planoContas.filter((p) => p.ativo && p.grupo === 'Receita').map((p) => p.nome);
    const despesas = state.planoContas.filter((p) => p.ativo && p.grupo === 'Despesa').map((p) => p.nome);
    return { receitas, despesas, todas: [...receitas, ...despesas] };
  }, [state.planoContas]);

  const resultado = useMemo(() => {
    if (arquivos.length === 0) return null;
    return parseCaixaHistoricoCSVs({
      arquivos,
      associados: state.associados,
      aliasesExatos: aliasesConhecidos,
      lancamentosExistentes: state.lancamentos,
      mapaFonteCustom,
    });
  }, [arquivos, state.associados, aliasesConhecidos, state.lancamentos, mapaFonteCustom]);

  // Itens com data efetiva (editada pelo usuário, se houver) e seleção efetiva
  const itensComEstado = useMemo(() => {
    if (!resultado) return [];
    return resultado.itens.map((item) => {
      const dataEfetiva = datasEditadas[item.id] ?? item.dataISO;
      const dataValida = /^\d{4}-\d{2}-\d{2}$/.test(dataEfetiva);
      const revisaoPendente = item.requerRevisaoData && !datasEditadas[item.id];
      const selecionado =
        selecaoCustom[item.id] !== undefined ? selecaoCustom[item.id] : item.selecionado;
      return {
        ...item,
        dataEfetiva,
        dataValida,
        revisaoPendente,
        selecionado,
      };
    });
  }, [resultado, datasEditadas, selecaoCustom]);

  const itensFiltrados = useMemo(() => {
    return itensComEstado.filter((i) => {
      if (filtroPrevia === 'revisao') return i.requerRevisaoData;
      if (filtroPrevia === 'anuidades') return i.isAnuidade;
      if (filtroPrevia === 'duplicados') return i.duplicado;
      return true;
    });
  }, [itensComEstado, filtroPrevia]);

  const selecionadosValidos = useMemo(
    () => itensComEstado.filter((i) => i.selecionado && i.dataValida),
    [itensComEstado]
  );

  const selecionadosSemDataValida = useMemo(
    () => itensComEstado.filter((i) => i.selecionado && !i.dataValida),
    [itensComEstado]
  );

  const pendentesRevisaoCount = useMemo(
    () => itensComEstado.filter((i) => i.revisaoPendente).length,
    [itensComEstado]
  );

  const handleUploadArquivos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setCarregando(true);
    try {
      const loaded: ArquivoCaixaHistoricoInput[] = [];
      for (const file of Array.from(fileList)) {
        const conteudo = await file.text();
        loaded.push({ nomeArquivo: file.name, conteudo });
      }
      setArquivos(loaded);
      setLoteLabel(`${loaded.length} arquivo(s) selecionado(s)`);
      setDatasEditadas({});
      setSelecaoCustom({});
    } finally {
      setCarregando(false);
    }
  };

  const handleCarregarOficiais = async (modo: '2022' | '2023' | 'ambos') => {
    setCarregando(true);
    try {
      const lista =
        modo === '2022'
          ? ATTACHED_CSV_PATHS.caixaHistorico2022
          : modo === '2023'
          ? ATTACHED_CSV_PATHS.caixaHistorico2023
          : [...ATTACHED_CSV_PATHS.caixaHistorico2022, ...ATTACHED_CSV_PATHS.caixaHistorico2023];

      const loaded = await Promise.all(
        lista.map(async (item) => {
          const res = await fetch(item.path);
          const conteudo = res.ok ? await res.text() : '';
          return { nomeArquivo: item.nome, conteudo };
        })
      );
      setArquivos(loaded.filter((a) => a.conteudo.length > 0));
      setLoteLabel(
        modo === '2022'
          ? 'CAIXA UBE - 2022 (12 meses)'
          : modo === '2023'
          ? 'CAIXA UBE - 2023 (12 meses)'
          : 'CAIXA UBE - 2022 + 2023 encadeados (24 meses)'
      );
      setDatasEditadas({});
      setSelecaoCustom({});
    } finally {
      setCarregando(false);
    }
  };

  const handleConfirmarImportacao = () => {
    setConfirmOpen(false);
    if (!resultado || selecionadosValidos.length === 0) return;

    const lancamentos: Lancamento[] = selecionadosValidos.map((item) => ({
      id: sanitizeId(item.id),
      data: item.dataEfetiva,
      tipo: item.tipo,
      conta: 'Conta Corrente BB',
      categoria: item.categoriaMapeada,
      centroCusto: 'Institucional',
      historico: item.descricao,
      documento: item.documento || `HIST-${item.ano}-${String(item.mes).padStart(2, '0')}`,
      nomeContraparte: item.nomeAssociadoVinculado,
      valor: item.valorCentavos,
      conciliado: true,
      origem: 'Import caixa histórico',
    }));

    const res = importarCaixaHistoricoLote({
      lancamentos,
      vinculosPendentes: resultado.vinculosPendentesSugeridos,
      resumoLote: loteLabel || 'Livro Caixa Histórico 2022/2023',
    });

    onImportSuccess(
      `Migração histórica concluída (${loteLabel}): ${res.importados} lançamento(s) gravado(s) no Livro Caixa, ${res.duplicadosIgnorados} duplicidade(s) ignorada(s) e ${res.vinculosAdicionados} nome(s) de anuidade enviado(s) para Vínculos Pendentes. A DRE de ${Array.from(new Set(lancamentos.map((l) => l.data.slice(0, 4)))).sort().join(' e ')} já está disponível em Caixa Geral → Demonstrativo (DRE).`
    );
  };

  return (
    <div className="space-y-4">
      {/* Cabeçalho e Seleção de Arquivos */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#0F2744] flex items-center gap-2">
              <Layers className="w-4 h-4" />
              Módulo de Migração Histórica — Livro Caixa 2022 e 2023 (CAIXA UBE)
            </h2>
            <p className="text-xs text-slate-600 max-w-3xl">
              Aceita múltiplos CSVs mensais simultaneamente, descarta automaticamente arquivos de rascunho
              (<code>*_Rascunho.csv</code> e <code>*_Planilha2.csv</code>), recalcula o saldo linha a linha a
              partir de <code>SALDO ANT.</code>, separa saldos de aplicação como informativos e sinaliza
              anomalias para revisão humana antes de gravar.
            </p>
          </div>

          <label className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] cursor-pointer whitespace-nowrap shrink-0">
            <Upload className="w-4 h-4" />
            Selecionar CSVs (múltiplos)
            <input
              type="file"
              accept=".csv,text/csv"
              multiple
              onChange={(e) => void handleUploadArquivos(e)}
              className="hidden"
            />
          </label>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500 mr-1">
            Carregar arquivos oficiais UBE-MS para conferência:
          </span>
          <button
            type="button"
            disabled={carregando}
            onClick={() => void handleCarregarOficiais('2022')}
            className="px-3 py-1.5 text-xs font-medium text-[#0F2744] bg-slate-100 border border-slate-300 rounded hover:bg-slate-200 disabled:opacity-50"
          >
            CAIXA UBE - 2022 (12 meses)
          </button>
          <button
            type="button"
            disabled={carregando}
            onClick={() => void handleCarregarOficiais('2023')}
            className="px-3 py-1.5 text-xs font-medium text-[#0F2744] bg-slate-100 border border-slate-300 rounded hover:bg-slate-200 disabled:opacity-50"
          >
            CAIXA UBE - 2023 (12 meses)
          </button>
          <button
            type="button"
            disabled={carregando}
            onClick={() => void handleCarregarOficiais('ambos')}
            className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F2744] rounded hover:bg-[#193B63] disabled:opacity-50"
          >
            2022 + 2023 encadeados (24 meses)
          </button>
        </div>
      </div>

      {carregando && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-600">
          Lendo e auditando planilhas mensais...
        </div>
      )}

      {resultado && !carregando && (
        <>
          {/* Arquivos de rascunho ignorados */}
          {resultado.arquivosIgnorados.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-700 flex items-center gap-2">
              <Info className="w-4 h-4 text-slate-500 shrink-0" />
              <span>
                <strong>Arquivos de rascunho ignorados automaticamente:</strong>{' '}
                {resultado.arquivosIgnorados.join(', ')}
              </span>
            </div>
          )}

          {/* Barra de Resumo + Ação Confirmar */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Prévia Auditada — {loteLabel}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 mt-2">
                  <div>
                    <div className="text-[11px] text-slate-500">Meses lidos</div>
                    <div className="text-lg font-bold font-mono-num text-[#0F2744]">
                      {resultado.meses.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Prontos p/ gravar</div>
                    <div className="text-lg font-bold font-mono-num text-[#047857]">
                      {selecionadosValidos.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Datas p/ revisão</div>
                    <div
                      className={`text-lg font-bold font-mono-num ${
                        pendentesRevisaoCount > 0 ? 'text-[#B45309]' : 'text-[#047857]'
                      }`}
                    >
                      {pendentesRevisaoCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Duplicidades</div>
                    <div className="text-lg font-bold font-mono-num text-slate-700">
                      {resultado.totalDuplicados}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Anuidades p/ vínculo</div>
                    <div className="text-lg font-bold font-mono-num text-[#0F2744]">
                      {resultado.vinculosPendentesSugeridos.length}
                    </div>
                  </div>
                </div>
              </div>

              {podeEscrever && (
                <div className="flex flex-col items-end gap-1.5">
                  <button
                    type="button"
                    disabled={selecionadosValidos.length === 0 || selecionadosSemDataValida.length > 0}
                    onClick={() => setConfirmOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#047857] rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Importar {selecionadosValidos.length} lançamento(s)
                  </button>
                  {selecionadosSemDataValida.length > 0 && (
                    <span className="text-[11px] text-[#B91C1C]">
                      Corrija ou desmarque {selecionadosSemDataValida.length} item(ns) com data inválida antes de gravar.
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Painel de Anomalias para Revisão Humana (nunca auto-corrigidas) */}
            {resultado.anomalias.length > 0 && (
              <div className="border border-amber-200 bg-amber-50/70 rounded-lg p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0" />
                    Anomalias Detectadas ({resultado.anomalias.length}) — Sem correção automática
                  </div>
                  {pendentesRevisaoCount > 0 && (
                    <div className="flex items-center gap-3 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          const sugestoes: Record<string, string> = {};
                          for (const an of resultado.anomalias) {
                            if (an.itemId && an.sugestao) {
                              sugestoes[an.itemId] = an.sugestao;
                            }
                          }
                          setDatasEditadas((prev) => ({ ...prev, ...sugestoes }));
                        }}
                        className="text-xs font-semibold text-[#0F2744] bg-white border border-amber-300 px-2.5 py-1 rounded hover:bg-amber-100"
                      >
                        Aprovar sugestões de data ({pendentesRevisaoCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAbaDetalhe('lancamentos');
                          setFiltroPrevia('revisao');
                        }}
                        className="text-xs font-semibold text-[#0F2744] underline hover:no-underline"
                      >
                        Filtrar itens para revisar
                      </button>
                    </div>
                  )}
                </div>
                <ul className="space-y-1.5 text-xs text-amber-950 max-h-52 overflow-y-auto pr-1">
                  {resultado.anomalias.map((an) => (
                    <li
                      key={an.id}
                      className="flex flex-wrap items-start justify-between gap-2 py-1 border-b border-amber-200/60 last:border-b-0"
                    >
                      <div>
                        <span
                          className={`inline-block w-2 h-2 rounded-full mr-2 ${
                            an.severidade === 'revisao'
                              ? 'bg-[#B91C1C]'
                              : an.severidade === 'alerta'
                              ? 'bg-[#B45309]'
                              : 'bg-slate-400'
                          }`}
                        />
                        <span className="font-semibold">
                          [{an.mesNome}/{an.ano}]
                        </span>{' '}
                        {an.mensagem}
                      </div>
                      {an.itemId && an.sugestao && (
                        <button
                          type="button"
                          onClick={() =>
                            setDatasEditadas((prev) => ({ ...prev, [an.itemId!]: an.sugestao! }))
                          }
                          className="text-[11px] font-semibold text-[#0F2744] bg-white border border-amber-300 px-2 py-0.5 rounded hover:bg-amber-100 whitespace-nowrap shrink-0"
                        >
                          Aplicar {formatDateBR(an.sugestao)}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Sub-abas de conferência detalhada */}
            <div className="border-b border-slate-200 flex items-center gap-1 overflow-x-auto pt-1">
              <button
                type="button"
                onClick={() => setAbaDetalhe('lancamentos')}
                className={`px-3.5 py-2 text-xs font-semibold border-b-2 whitespace-nowrap ${
                  abaDetalhe === 'lancamentos'
                    ? 'border-[#0F2744] text-[#0F2744]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Lançamentos ({itensComEstado.length})
              </button>
              <button
                type="button"
                onClick={() => setAbaDetalhe('conferencia')}
                className={`px-3.5 py-2 text-xs font-semibold border-b-2 whitespace-nowrap ${
                  abaDetalhe === 'conferencia'
                    ? 'border-[#0F2744] text-[#0F2744]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Conferência Mensal &amp; Encadeamento ({resultado.meses.length})
              </button>
              <button
                type="button"
                onClick={() => setAbaDetalhe('depara')}
                className={`px-3.5 py-2 text-xs font-semibold border-b-2 whitespace-nowrap ${
                  abaDetalhe === 'depara'
                    ? 'border-[#0F2744] text-[#0F2744]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Mapeamento DE → PARA ({resultado.fontesEncontradas.length} fontes)
              </button>
              <button
                type="button"
                onClick={() => setAbaDetalhe('aplicacoes')}
                className={`px-3.5 py-2 text-xs font-semibold border-b-2 whitespace-nowrap ${
                  abaDetalhe === 'aplicacoes'
                    ? 'border-[#0F2744] text-[#0F2744]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Saldos em Aplicação — Informativo ({resultado.saldosAplicacao.length})
              </button>
            </div>

            {/* SUB-ABA 1: PRÉVIA DE LANÇAMENTOS */}
            {abaDetalhe === 'lancamentos' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap text-xs">
                    {(['todos', 'revisao', 'anuidades', 'duplicados'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFiltroPrevia(f)}
                        className={`px-2.5 py-1 rounded border font-medium ${
                          filtroPrevia === f
                            ? 'bg-[#0F2744] text-white border-[#0F2744]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {f === 'todos' && `Todos (${itensComEstado.length})`}
                        {f === 'revisao' &&
                          `Datas p/ revisão (${itensComEstado.filter((i) => i.requerRevisaoData).length})`}
                        {f === 'anuidades' &&
                          `Anuidades (${itensComEstado.filter((i) => i.isAnuidade).length})`}
                        {f === 'duplicados' && `Duplicados (${resultado.totalDuplicados})`}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Linhas zeradas descartadas: {resultado.totalLinhasDescartadasSemValor}
                  </span>
                </div>

                <div className="overflow-x-auto max-h-[420px] border border-slate-200 rounded">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10 text-[11px] uppercase text-slate-600">
                      <tr>
                        <th className="px-2.5 py-2 w-8">Imp.</th>
                        <th className="px-2.5 py-2">Data (Editável se revisão)</th>
                        <th className="px-2.5 py-2">Mês</th>
                        <th className="px-2.5 py-2">Descrição</th>
                        <th className="px-2.5 py-2">Fonte → Plano de Contas</th>
                        <th className="px-2.5 py-2 text-right">Valor</th>
                        <th className="px-2.5 py-2 text-right">Saldo Recalc.</th>
                        <th className="px-2.5 py-2">Situação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {itensFiltrados.map((item) => (
                        <tr
                          key={item.id}
                          className={
                            item.requerRevisaoData && !datasEditadas[item.id]
                              ? 'bg-amber-50/70'
                              : item.duplicado
                              ? 'bg-slate-50 text-slate-400'
                              : 'hover:bg-slate-50'
                          }
                        >
                          <td className="px-2.5 py-2">
                            <input
                              type="checkbox"
                              checked={item.selecionado}
                              onChange={(e) =>
                                setSelecaoCustom((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.checked,
                                }))
                              }
                            />
                          </td>
                          <td className="px-2.5 py-2 whitespace-nowrap font-mono-num">
                            {item.requerRevisaoData ? (
                              <div className="space-y-1">
                                <input
                                  type="date"
                                  value={item.dataEfetiva}
                                  onChange={(e) =>
                                    setDatasEditadas((prev) => ({
                                      ...prev,
                                      [item.id]: e.target.value,
                                    }))
                                  }
                                  className={`px-1.5 py-0.5 text-xs border rounded ${
                                    item.dataValida
                                      ? 'border-amber-400 bg-white text-slate-900'
                                      : 'border-red-500 bg-red-50 text-red-900'
                                  }`}
                                />
                                <div className="text-[10px] text-[#B45309]">
                                  Original: {item.dataOriginal}
                                  {item.dataSugeridaISO && !datasEditadas[item.id] && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDatasEditadas((prev) => ({
                                          ...prev,
                                          [item.id]: item.dataSugeridaISO!,
                                        }))
                                      }
                                      className="ml-1.5 underline font-semibold text-[#0F2744]"
                                    >
                                      Usar {formatDateBR(item.dataSugeridaISO)}
                                    </button>
                                  )}
                                </div>
                              </div>
                            ) : (
                              formatDateBR(item.dataEfetiva)
                            )}
                          </td>
                          <td className="px-2.5 py-2 whitespace-nowrap text-slate-600">
                            {item.mesNome.slice(0, 3)}/{item.ano}
                          </td>
                          <td className="px-2.5 py-2 max-w-[240px]">
                            <div className="font-medium text-slate-800 truncate" title={item.descricao}>
                              {item.descricao}
                            </div>
                            {item.isAnuidade && (
                              <div className="text-[10px] text-slate-500">
                                {item.matriculaVinculada
                                  ? `Associado: ${item.nomeAssociadoVinculado} (${item.matriculaVinculada})`
                                  : 'Sem vínculo exato — irá p/ Vínculos Pendentes'}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2">
                            <div className="text-[11px] text-slate-500">{item.fonteOriginal || '—'}</div>
                            <div className="font-medium text-[#0F2744]">{item.categoriaMapeada}</div>
                          </td>
                          <td
                            className={`px-2.5 py-2 text-right font-mono-num font-semibold whitespace-nowrap ${
                              item.tipo === 'Entrada' ? 'text-[#047857]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {item.tipo === 'Entrada' ? '+' : '−'} {formatBRL(item.valorCentavos)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono-num text-slate-700 whitespace-nowrap">
                            {formatBRL(item.saldoCorrenteCentavos)}
                          </td>
                          <td className="px-2.5 py-2 whitespace-nowrap text-[11px]">
                            {item.duplicado ? (
                              <span className="text-slate-500 font-medium">Duplicado</span>
                            ) : !item.dataValida ? (
                              <span className="text-[#B91C1C] font-semibold">Data inválida</span>
                            ) : item.revisaoPendente ? (
                              <span className="text-[#B45309] font-semibold">Revisar ano/data</span>
                            ) : (
                              <span className="text-[#047857] font-medium">OK</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SUB-ABA 2: CONFERÊNCIA MENSAL E ENCADEAMENTO */}
            {abaDetalhe === 'conferencia' && (
              <div className="overflow-x-auto border border-slate-200 rounded">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-[#0F2744] text-white text-[11px]">
                    <tr>
                      <th className="px-3 py-2">Mês/Ano</th>
                      <th className="px-3 py-2 text-right">SALDO ANT.</th>
                      <th className="px-3 py-2 text-right">Σ Débitos</th>
                      <th className="px-3 py-2 text-right">Σ Créditos</th>
                      <th className="px-3 py-2 text-right">Saldo Calculado</th>
                      <th className="px-3 py-2 text-right">Saldo Declarado</th>
                      <th className="px-3 py-2 text-right">Dif. Mês</th>
                      <th className="px-3 py-2">Encadeamento Próx. Mês</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono-num">
                    {resultado.meses.map((m) => (
                      <tr key={m.chaveAnoMes} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-sans font-semibold text-slate-800">
                          {m.mesNome}/{m.ano}
                          <div className="text-[10px] font-normal text-slate-500">
                            {m.qtdLancamentos} lanç.
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right">{formatBRL(m.saldoAnteriorCentavos)}</td>
                        <td className="px-3 py-2 text-right text-[#B91C1C]">
                          {formatBRL(m.somaDebitosCentavos)}
                        </td>
                        <td className="px-3 py-2 text-right text-[#047857]">
                          {formatBRL(m.somaCreditosCentavos)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {formatBRL(m.saldoCalculadoCentavos)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {m.saldoFinalDeclaradoCentavos !== null
                            ? formatBRL(m.saldoFinalDeclaradoCentavos)
                            : '—'}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ${
                            m.diferencaSaldoCentavos !== 0 ||
                            m.diferencaCreditoTotalCentavos !== 0 ||
                            m.diferencaDebitoTotalCentavos !== 0
                              ? 'text-[#B45309] bg-amber-50'
                              : 'text-[#047857]'
                          }`}
                        >
                          {formatBRL(m.diferencaSaldoCentavos)}
                          {m.diferencaCreditoTotalCentavos !== 0 && (
                            <div className="text-[10px] font-sans">
                              Créd. TOTAL: {formatBRL(m.diferencaCreditoTotalCentavos)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 font-sans text-[11px]">
                          {m.encadeamentoProximoMes ? (
                            m.encadeamentoProximoMes.ok ? (
                              <span className="text-[#047857] font-medium">
                                OK → {m.encadeamentoProximoMes.proximoMesNome}
                              </span>
                            ) : (
                              <span className="text-[#B45309] font-semibold">
                                Diverg. {formatBRL(m.encadeamentoProximoMes.diferencaCentavos)} →{' '}
                                {m.encadeamentoProximoMes.proximoMesNome}
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* SUB-ABA 3: TABELA DE -> PARA EDITÁVEL */}
            {abaDetalhe === 'depara' && (
              <div className="space-y-2">
                <p className="text-xs text-slate-600">
                  Ajuste abaixo o mapeamento de qualquer coluna <strong>FONTE</strong> das planilhas para o{' '}
                  <strong>Plano de Contas</strong> da UBE-MS. As alterações refletem imediatamente na prévia antes
                  da gravação.
                </p>
                <div className="overflow-x-auto border border-slate-200 rounded max-h-96">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                      <tr>
                        <th className="px-3 py-2">FONTE (Planilha Original)</th>
                        <th className="px-3 py-2">Ocorrências</th>
                        <th className="px-3 py-2">Tipo Predominante</th>
                        <th className="px-3 py-2">Categoria no Plano de Contas (Editável)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {resultado.fontesEncontradas.map((f) => {
                        const valorAtual = mapaFonteCustom[f.fonteNormalizada] || f.categoriaSugerida;
                        return (
                          <tr key={f.fonteNormalizada} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-medium text-slate-800">{f.fonteOriginal}</td>
                            <td className="px-3 py-2 font-mono-num text-slate-600">{f.ocorrencias}</td>
                            <td className="px-3 py-2">
                              <span
                                className={
                                  f.tipoPredominante === 'Entrada'
                                    ? 'text-[#047857] font-semibold'
                                    : 'text-[#B91C1C] font-semibold'
                                }
                              >
                                {f.tipoPredominante}
                              </span>
                            </td>
                            <td className="px-3 py-2">
                              <select
                                value={valorAtual}
                                onChange={(e) =>
                                  setMapaFonteCustom((prev) => ({
                                    ...prev,
                                    [f.fonteNormalizada]: e.target.value,
                                  }))
                                }
                                className="w-full max-w-xs px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                              >
                                <optgroup label="Receitas">
                                  {categoriasPlano.receitas.map((c) => (
                                    <option key={c} value={c}>
                                      {c}
                                    </option>
                                  ))}
                                </optgroup>
                                <optgroup label="Despesas">
                                  {categoriasPlano.despesas.map((c) => (
                                    <option key={c} value={c}>
                                      {c}
                                    </option>
                                  ))}
                                </optgroup>
                                {!categoriasPlano.todas.includes(valorAtual) && (
                                  <option value={valorAtual}>{valorAtual}</option>
                                )}
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SUB-ABA 4: SALDOS EM APLICAÇÃO (INFORMATIVO) */}
            {abaDetalhe === 'aplicacoes' && (
              <div className="space-y-2">
                <div className="text-xs text-slate-600 flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-[#0F2744]" />
                  Linhas abaixo da linha <code>TOTAL</code> nas planilhas são preservadas apenas como registro
                  informativo de saldo em aplicação — nunca somadas à movimentação da conta corrente.
                </div>
                {resultado.saldosAplicacao.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 border border-slate-200 rounded">
                    Nenhum registro de saldo em aplicação encontrado nos arquivos carregados.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Mês/Ano</th>
                          <th className="px-3 py-2">Data</th>
                          <th className="px-3 py-2">Descrição</th>
                          <th className="px-3 py-2">Valores Brutos</th>
                          <th className="px-3 py-2">Observação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {resultado.saldosAplicacao.map((ap, idx) => (
                          <tr
                            key={`${ap.arquivo}_${idx}`}
                            className={ap.possuiAnomaliaTexto ? 'bg-amber-50' : ''}
                          >
                            <td className="px-3 py-2 font-medium text-slate-800">
                              {ap.mesNome}/{ap.ano}
                            </td>
                            <td className="px-3 py-2 font-mono-num">{ap.data || '—'}</td>
                            <td className="px-3 py-2">{ap.descricao}</td>
                            <td className="px-3 py-2 font-mono-num">{ap.valoresBrutos.join(' | ')}</td>
                            <td className="px-3 py-2 text-[11px]">
                              {ap.possuiAnomaliaTexto ? (
                                <span className="text-[#B45309] font-semibold">
                                  Anomalia de digitação preservada como texto
                                </span>
                              ) : (
                                <span className="text-slate-500">Informativo</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {!resultado && !carregando && (
        <div className="bg-slate-50 border border-dashed border-slate-300 rounded-lg p-8 text-center space-y-2">
          <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-sm font-medium text-slate-700">
            Selecione os arquivos <code>CAIXA UBE - 2022_*.csv</code> ou <code>2023_*.csv</code> acima
          </div>
          <div className="text-xs text-slate-500">
            Você também pode carregar os 12 meses de 2022, os 12 meses de 2023 ou os 24 meses encadeados em um clique.
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Confirmar importação do Livro Caixa Histórico?"
        message={`Serão gravados ${selecionadosValidos.length} lançamento(s) com origem "Import caixa histórico" na Conta Corrente BB e ${
          resultado?.vinculosPendentesSugeridos.length ?? 0
        } pagador(es) de anuidade sem vínculo exato irão para a fila de Vínculos Pendentes. Duplicidades já existentes no banco serão ignoradas automaticamente.`}
        confirmLabel="Confirmar e gravar"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmarImportacao}
      />
    </div>
  );
};
