import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Sparkles,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { ATTACHED_CSV_PATHS } from '../../data/seedLoader';
import { useAppStore } from '../../data/store';
import { formatBRL, formatDateBR } from '../../domain/formatters';
import {
  avaliarLoteBaixasSugeridas,
  CandidatoNovoAssociadoCSV,
  decodeTextBufferAuto,
  GrupoAcaoBaixaSugerida,
  ItemAvaliadoBaixaSugerida,
  parseNovosAssociadosCandidatosCSV,
  parsePagamentosIdentificadosCSV,
} from '../../domain/importarBaixasSugeridas';
import { ConfirmDialog } from './ConfirmDialog';
import {
  CriarFichaPorPagamentoModal,
  InicialFichaPorPagamento,
} from './CriarFichaPorPagamentoModal';

interface ImportarBaixasSugeridasPanelProps {
  onAbrirConciliacaoD3?: () => void;
  onMensagem?: (msg: string) => void;
}

const GRUPO_LABELS: Record<GrupoAcaoBaixaSugerida, string> = {
  BAIXAR: 'BAIXAR',
  CREDITO: 'CRÉDITO',
  REVISAR: 'REVISAR',
  'CADASTRAR/IDENTIFICAR': 'CADASTRAR / IDENTIFICAR',
  CLASSIFICAR: 'CLASSIFICAR',
};

export const ImportarBaixasSugeridasPanel: React.FC<ImportarBaixasSugeridasPanelProps> = ({
  onAbrirConciliacaoD3,
  onMensagem,
}) => {
  const {
    state,
    podeEscrever,
    importarBaixasSugeridasLote,
    vincularAliasAssociado,
  } = useAppStore();

  const [subAba, setSubAba] = useState<'baixas' | 'candidatos'>('baixas');

  // Estado E1 — pagamentos_anuidade_identificados.csv
  const [baixasNomeArquivo, setBaixasNomeArquivo] = useState('');
  const [baixasRawText, setBaixasRawText] = useState('');
  const [grupoFiltro, setGrupoFiltro] = useState<'TODOS' | GrupoAcaoBaixaSugerida>('TODOS');
  const [confirmLoteTipo, setConfirmLoteTipo] = useState<'BAIXAR' | 'CREDITO' | null>(null);

  // Estado E2 — novos_associados_candidatos.csv
  const [candNomeArquivo, setCandNomeArquivo] = useState('');
  const [candRawText, setCandRawText] = useState('');
  const [vinculadosSessao, setVinculadosSessao] = useState<Record<string, string>>({});
  const [criadosSessao, setCriadosSessao] = useState<Record<string, string>>({});

  // Modal Criar ficha a partir do pagamento
  const [fichaInicialModal, setFichaInicialModal] = useState<InicialFichaPorPagamento | null>(
    null
  );

  const linhasPagamentos = useMemo(
    () => (baixasRawText ? parsePagamentosIdentificadosCSV(baixasRawText) : []),
    [baixasRawText]
  );

  const avaliacao = useMemo(
    () =>
      avaliarLoteBaixasSugeridas({
        linhas: linhasPagamentos,
        associados: state.associados,
        anuidades: state.anuidades,
        parcelas: state.parcelas,
        creditos: state.creditos,
        lancamentos: state.lancamentos,
      }),
    [linhasPagamentos, state.associados, state.anuidades, state.parcelas, state.creditos, state.lancamentos]
  );

  const itensVisiveis = useMemo(() => {
    if (grupoFiltro === 'TODOS') return avaliacao.itens;
    return avaliacao.porGrupo[grupoFiltro] || [];
  }, [avaliacao, grupoFiltro]);

  const loteBaixarAplicavel = useMemo(
    () =>
      avaliacao.porGrupo.BAIXAR.filter(
        (i) => i.podeAplicarEmLote && i.linha.confianca === 'alta'
      ),
    [avaliacao]
  );

  const loteCreditoAplicavel = useMemo(
    () =>
      avaliacao.itens.filter(
        (i) =>
          i.podeAplicarEmLote &&
          (i.linha.grupoAcao === 'CREDITO' || i.status === 'aplicavel_credito')
      ),
    [avaliacao]
  );

  const candidatosNovos = useMemo(
    () =>
      candRawText
        ? parseNovosAssociadosCandidatosCSV(candRawText, state.associados)
        : [],
    [candRawText, state.associados]
  );

  const handleCarregarPagamentosAnexo = async () => {
    const res = await fetch(ATTACHED_CSV_PATHS.pagamentosIdentificados);
    const buf = await res.arrayBuffer();
    setBaixasRawText(decodeTextBufferAuto(buf));
    setBaixasNomeArquivo('pagamentos_anuidade_identificados.csv (anexo UBE-MS)');
  };

  const handleUploadPagamentos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBaixasNomeArquivo(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        setBaixasRawText(decodeTextBufferAuto(reader.result));
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleCarregarCandidatosAnexo = async () => {
    const res = await fetch(ATTACHED_CSV_PATHS.novosAssociadosCandidatos);
    const buf = await res.arrayBuffer();
    setCandRawText(decodeTextBufferAuto(buf));
    setCandNomeArquivo('novos_associados_candidatos.csv (anexo UBE-MS)');
  };

  const handleUploadCandidatos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCandNomeArquivo(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        setCandRawText(decodeTextBufferAuto(reader.result));
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleConfirmarLote = () => {
    const alvos: ItemAvaliadoBaixaSugerida[] =
      confirmLoteTipo === 'BAIXAR' ? loteBaixarAplicavel : loteCreditoAplicavel;
    setConfirmLoteTipo(null);
    if (alvos.length === 0) return;

    const res = importarBaixasSugeridasLote(alvos);
    onMensagem?.(
      `Importação de baixas sugeridas concluída: ${res.aplicadas} baixa(s), ${res.vinculadas} vínculo(s) com parcelas existentes, ${res.creditosCriados} crédito(s) pendente(s), ${res.ignoradas} ignorada(s) por idempotência.`
    );
  };

  const abrirCriarFichaDeLinha = (item: ItemAvaliadoBaixaSugerida) => {
    setFichaInicialModal({
      nomeProvisorio: item.linha.nomePagador || item.linha.nomeAssociado,
      aliasesIniciais: [item.linha.nomePagador].filter(Boolean),
      dataFiliacaoProvisoria: item.linha.data,
      possivelDuplicado: item.linha.candidatos,
      hipotese: item.linha.criterio || item.linha.acaoRaw,
      pagamentos: [
        {
          idPagamento: item.linha.idPagamento,
          lancamentoId: item.lancamentoCaixaExistente?.id,
          data: item.linha.data,
          valorCentavos: item.linha.valorCentavos,
          documento: item.linha.documento,
          origem: item.linha.origem,
          historico: `Pagamento ${item.linha.idPagamento} (${item.linha.origem})`,
        },
      ],
    });
  };

  const abrirCriarFichaDeCandidato = (cand: CandidatoNovoAssociadoCSV) => {
    const aliases = cand.nomesEncontrados
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    setFichaInicialModal({
      nomeProvisorio: cand.nomeProvisorio,
      aliasesIniciais: aliases,
      dataFiliacaoProvisoria: cand.dataFiliacaoProvisoria,
      possivelDuplicado: cand.possivelDuplicado,
      hipotese: `${cand.regraProvavel ? `[${cand.regraProvavel}] ` : ''}${cand.hipotese}`.trim(),
      pagamentos: cand.pagamentosParseados.map((p, idx) => ({
        idPagamento: `${cand.idCandidato}_pg_${idx + 1}`,
        data: p.data,
        valorCentavos: p.valorCentavos,
        documento: p.documento,
        origem: p.origem,
        historico: `${cand.idCandidato} (${p.origem})`,
      })),
    });
  };

  const handleVincularCandidato = (cand: CandidatoNovoAssociadoCSV, matriculaAlvo: string) => {
    const aliases = Array.from(
      new Set([
        cand.nomeProvisorio,
        ...cand.nomesEncontrados
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean),
      ])
    );
    vincularAliasAssociado(matriculaAlvo, aliases);
    setVinculadosSessao((prev) => ({ ...prev, [cand.idCandidato]: matriculaAlvo }));
    onMensagem?.(
      `Alias(es) de "${cand.nomeProvisorio}" vinculado(s) à matrícula ${matriculaAlvo} sem criar ficha duplicada.`
    );
  };

  return (
    <div className="space-y-4">
      {/* Sub-navegação E1 / E2 */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSubAba('baixas')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors ${
            subAba === 'baixas'
              ? 'bg-[#0F2744] text-white border-[#0F2744]'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          Baixas sugeridas (pagamentos_anuidade_identificados.csv)
        </button>
        <button
          type="button"
          onClick={() => setSubAba('candidatos')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors ${
            subAba === 'candidatos'
              ? 'bg-[#0F2744] text-white border-[#0F2744]'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
          }`}
        >
          <Users className="w-4 h-4" />
          Candidatos a novo associado (novos_associados_candidatos.csv)
        </button>
      </div>

      {/* E1: BAIXAS SUGERIDAS */}
      {subAba === 'baixas' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#0F2744]">
                  Importar Baixas Sugeridas (E1)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Recalcula cada linha contra o estado atual via <code className="font-mono">planejarAplicacao</code>. A coluna <em>alocacao_sugerida</em> do CSV é apenas referência. Somente <strong>BAIXAR</strong> com confiança <strong>alta</strong> ou <strong>CRÉDITO</strong> podem ser aplicados em lote; origem só <em>planilha</em> não cria lançamento duplicado no Caixa.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCarregarPagamentosAnexo()}
                  className="px-3 py-2 text-xs font-medium text-[#0F2744] bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 whitespace-nowrap"
                >
                  Carregar pagamentos_anuidade_identificados.csv
                </button>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  Enviar .CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleUploadPagamentos}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {baixasNomeArquivo && (
              <div className="text-xs text-slate-600 border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-3">
                <span>
                  Arquivo carregado: <strong className="text-slate-900">{baixasNomeArquivo}</strong> ({linhasPagamentos.length} linha(s))
                </span>
                {podeEscrever && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={loteBaixarAplicavel.length === 0}
                      onClick={() => setConfirmLoteTipo('BAIXAR')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#047857] rounded-md hover:bg-emerald-800 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Aplicar lote BAIXAR alta ({loteBaixarAplicavel.length})
                    </button>
                    {loteCreditoAplicavel.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setConfirmLoteTipo('CREDITO')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Aplicar lote CRÉDITO ({loteCreditoAplicavel.length})
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {linhasPagamentos.length > 0 && (
            <>
              {/* Cards de resumo recalculado */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                  <div className="text-[11px] font-medium text-slate-500 uppercase">Baixas aplicáveis</div>
                  <div className="text-xl font-bold font-mono-num text-[#047857] mt-1">
                    {avaliacao.totalAplicaveisBaixa}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                  <div className="text-[11px] font-medium text-slate-500 uppercase">Vínculos existentes</div>
                  <div className="text-xl font-bold font-mono-num text-[#0F2744] mt-1">
                    {avaliacao.totalAplicaveisVinculo}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                  <div className="text-[11px] font-medium text-slate-500 uppercase">Viram crédito</div>
                  <div className="text-xl font-bold font-mono-num text-sky-700 mt-1">
                    {avaliacao.totalAplicaveisCredito}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                  <div className="text-[11px] font-medium text-slate-500 uppercase">Já aplicados</div>
                  <div className="text-xl font-bold font-mono-num text-slate-700 mt-1">
                    {avaliacao.totalJaAplicados}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                  <div className="text-[11px] font-medium text-slate-500 uppercase">Valor lote aplicável</div>
                  <div className="text-xl font-bold font-mono-num text-[#0F2744] mt-1">
                    {formatBRL(avaliacao.valorTotalAplicavelCentavos)}
                  </div>
                </div>
              </div>

              {/* Filtros por grupo de ação */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setGrupoFiltro('TODOS')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
                    grupoFiltro === 'TODOS'
                      ? 'bg-[#0F2744] text-white border-[#0F2744]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Todas ({avaliacao.itens.length})
                </button>
                {(
                  [
                    'BAIXAR',
                    'CREDITO',
                    'REVISAR',
                    'CADASTRAR/IDENTIFICAR',
                    'CLASSIFICAR',
                  ] as GrupoAcaoBaixaSugerida[]
                ).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGrupoFiltro(g)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
                      grupoFiltro === g
                        ? 'bg-[#0F2744] text-white border-[#0F2744]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {GRUPO_LABELS[g]} ({avaliacao.porGrupo[g]?.length || 0})
                  </button>
                ))}
              </div>

              {/* Tabela */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="overflow-x-auto max-h-[520px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-2.5">Data / Valor / Origem</th>
                        <th className="px-3 py-2.5">Pagador / Associado</th>
                        <th className="px-3 py-2.5">Ação CSV / Confiança</th>
                        <th className="px-3 py-2.5">Recálculo atual (estado real)</th>
                        <th className="px-3 py-2.5 text-right">Atalho / Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {itensVisiveis.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                            Nenhuma linha neste grupo.
                          </td>
                        </tr>
                      ) : (
                        itensVisiveis.map((item) => {
                          const { linha } = item;
                          const statusColor =
                            item.status === 'aplicavel_baixa' || item.status === 'aplicavel_vinculo'
                              ? 'text-[#047857]'
                              : item.status === 'aplicavel_credito'
                              ? 'text-sky-700'
                              : item.status === 'ja_aplicado' ||
                                item.status === 'ja_baixado_equivalente'
                              ? 'text-slate-500'
                              : item.status === 'recusado'
                              ? 'text-[#B91C1C]'
                              : 'text-[#B45309]';

                          return (
                            <tr key={linha.idPagamento} className="hover:bg-slate-50/70 align-top">
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <div className="font-mono-num font-medium text-slate-800">
                                  {formatDateBR(linha.data)}
                                </div>
                                <div className="font-mono-num font-bold text-[#047857]">
                                  {formatBRL(linha.valorCentavos)}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {linha.origem}
                                  {item.lancamentoCaixaExistente
                                    ? ' · caixa vinculado'
                                    : linha.origem === 'planilha'
                                    ? ' · só planilha (sem caixa)'
                                    : ''}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 max-w-[220px]">
                                <div className="font-semibold text-slate-900">
                                  {linha.nomePagador || '(Sem pagador)'}
                                </div>
                                {linha.matricula ? (
                                  <div className="text-[11px] text-slate-600">
                                    <span className="font-mono-num font-semibold text-[#0F2744]">
                                      {linha.matricula}
                                    </span>{' '}
                                    — {linha.nomeAssociado}
                                  </div>
                                ) : (
                                  <div className="text-[11px] text-slate-500">Sem matrícula</div>
                                )}
                                {linha.candidatos && (
                                  <div className="text-[11px] text-slate-400 truncate max-w-[200px]">
                                    Candidatos: {linha.candidatos}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 max-w-[220px]">
                                <div className="font-semibold text-slate-800">{linha.acaoRaw}</div>
                                <div className="text-[11px] text-slate-500">
                                  Confiança: <strong>{linha.confianca || '—'}</strong>
                                  {linha.criterio ? ` · ${linha.criterio}` : ''}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 max-w-[240px]">
                                <div className={`font-medium ${statusColor}`}>{item.motivo}</div>
                                {linha.alocacaoSugerida && (
                                  <div className="text-[11px] text-slate-400 mt-0.5">
                                    Ref. CSV: {linha.alocacaoSugerida}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                {linha.grupoAcao === 'CADASTRAR/IDENTIFICAR' && podeEscrever && (
                                  <button
                                    type="button"
                                    onClick={() => abrirCriarFichaDeLinha(item)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0F2744] rounded hover:bg-[#193B63]"
                                  >
                                    <UserPlus className="w-3.5 h-3.5" />
                                    Criar ficha
                                  </button>
                                )}
                                {(linha.grupoAcao === 'REVISAR' ||
                                  linha.grupoAcao === 'CLASSIFICAR') &&
                                  onAbrirConciliacaoD3 && (
                                    <button
                                      type="button"
                                      onClick={onAbrirConciliacaoD3}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F2744] bg-white border border-slate-300 rounded hover:bg-slate-50"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                      Abrir fila D3
                                    </button>
                                  )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* E2: CANDIDATOS A NOVO ASSOCIADO (1 A 1, NUNCA EM LOTE) */}
      {subAba === 'candidatos' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#0F2744]">
                  Candidatos a Novo Associado (E2 — revisão 1 a 1)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Pagadores recorrentes não localizados no cadastro. A criação de ficha é sempre individual e verifica duplicidades no cadastro atual antes de gerar matrícula.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCarregarCandidatosAnexo()}
                  className="px-3 py-2 text-xs font-medium text-[#0F2744] bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 whitespace-nowrap"
                >
                  Carregar novos_associados_candidatos.csv
                </button>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  Enviar .CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleUploadCandidatos}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
            {candNomeArquivo && (
              <div className="text-xs text-slate-600 pt-2 border-t border-slate-100">
                Arquivo carregado: <strong className="text-slate-900">{candNomeArquivo}</strong> ({candidatosNovos.length} candidato(s))
              </div>
            )}
          </div>

          {candidatosNovos.length > 0 && (
            <div className="space-y-3">
              {candidatosNovos.map((cand) => {
                const matVinculada = vinculadosSessao[cand.idCandidato];
                const matCriada = criadosSessao[cand.idCandidato];
                const temDup =
                  cand.candidatosDuplicadosLive.length > 0 || cand.naoCriarPorSugestao;

                return (
                  <div
                    key={cand.idCandidato}
                    className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-num text-xs font-semibold text-slate-500">
                            {cand.idCandidato}
                          </span>
                          <span className="text-base font-bold text-[#0F2744]">
                            {cand.nomeProvisorio}
                          </span>
                          {cand.regraProvavel && (
                            <span className="text-xs font-medium text-slate-600">
                              · {cand.regraProvavel}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-600 space-y-0.5">
                          <div>
                            <strong>Nomes encontrados:</strong> {cand.nomesEncontrados || cand.nomeProvisorio}
                          </div>
                          <div>
                            <strong>Pagamentos:</strong> {cand.pagamentosResumo}{' '}
                            <span className="font-mono-num font-semibold text-[#047857]">
                              (Total: {formatBRL(cand.totalPagoCentavos)})
                            </span>
                          </div>
                          <div>
                            <strong>Filiação provisória:</strong>{' '}
                            {formatDateBR(cand.dataFiliacaoProvisoria) || cand.dataFiliacaoProvisoria || '—'}
                            {cand.hipotese && (
                              <span className="text-slate-500"> · {cand.hipotese}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {matVinculada ? (
                          <span className="text-xs font-semibold text-[#047857]">
                            Vinculado a {matVinculada}
                          </span>
                        ) : matCriada ? (
                          <span className="text-xs font-semibold text-[#047857]">
                            Ficha criada: {matCriada}
                          </span>
                        ) : podeEscrever ? (
                          <button
                            type="button"
                            onClick={() => abrirCriarFichaDeCandidato(cand)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] whitespace-nowrap"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            Criar ficha (1 a 1)
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {temDup && !matVinculada && !matCriada && (
                      <div className="bg-amber-50 border border-amber-300 rounded-md p-3 space-y-2">
                        <div className="flex items-start gap-2 text-xs text-amber-950">
                          <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                          <div>
                            <strong>Possível duplicidade detectada:</strong>{' '}
                            {cand.possivelDuplicado || cand.acaoSugerida}
                          </div>
                        </div>
                        {cand.candidatosDuplicadosLive.length > 0 && podeEscrever && (
                          <div className="flex flex-wrap gap-2">
                            {cand.candidatosDuplicadosLive.slice(0, 3).map((match) => (
                              <button
                                key={match.matricula}
                                type="button"
                                onClick={() =>
                                  handleVincularCandidato(cand, match.matricula)
                                }
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-[#B45309] rounded hover:bg-amber-800 whitespace-nowrap"
                              >
                                <Link2 className="w-3.5 h-3.5" />
                                Vincular a {match.matricula} ({match.nomeLiterario})
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Prévia e confirmação de lote (E1) */}
      <ConfirmDialog
        open={Boolean(confirmLoteTipo)}
        title={
          confirmLoteTipo === 'BAIXAR'
            ? `Aplicar lote de ${loteBaixarAplicavel.length} baixa(s) de confiança alta?`
            : `Gerar ${loteCreditoAplicavel.length} crédito(s) pendente(s) em lote?`
        }
        description={
          confirmLoteTipo === 'BAIXAR'
            ? `Todas as linhas foram recalculadas com o estado atual. Origem "planilha" cria apenas parcela sem duplicar lançamento no Livro Caixa. Total estimado do lote: ${formatBRL(
                loteBaixarAplicavel.reduce((acc, i) => acc + i.linha.valorCentavos, 0)
              )}.`
            : `Os valores excedentes ou sem anuidade gerada serão registrados na coleção creditos com status pendente para revisão posterior na Ficha Financeira.`
        }
        confirmLabel="Confirmar aplicação em lote"
        onCancel={() => setConfirmLoteTipo(null)}
        onConfirm={handleConfirmarLote}
      >
        <div className="max-h-48 overflow-y-auto border border-slate-200 rounded text-xs divide-y divide-slate-100">
          {(confirmLoteTipo === 'BAIXAR' ? loteBaixarAplicavel : loteCreditoAplicavel)
            .slice(0, 30)
            .map((it) => (
              <div key={it.linha.idPagamento} className="px-3 py-1.5 flex items-center justify-between gap-2">
                <div className="truncate">
                  <strong className="font-mono-num">{it.linha.matricula}</strong> ·{' '}
                  {it.linha.nomeAssociado || it.linha.nomePagador}
                  <div className="text-[11px] text-slate-500 truncate">{it.motivo}</div>
                </div>
                <span className="font-mono-num font-semibold text-[#047857] shrink-0">
                  {formatBRL(it.linha.valorCentavos)}
                </span>
              </div>
            ))}
        </div>
      </ConfirmDialog>

      <CriarFichaPorPagamentoModal
        open={Boolean(fichaInicialModal)}
        inicial={fichaInicialModal}
        onClose={() => setFichaInicialModal(null)}
        onCreated={(res) => {
          onMensagem?.(
            `Ficha criada: ${res.associado.matricula} (${res.associado.nomeCivil}) com ${res.anuidadesGeradas} anuidade(s), ${res.parcelasCriadas} baixa(s) e ${res.creditosCriados} crédito(s) pendente(s).`
          );
        }}
        onLinked={(mat) => {
          onMensagem?.(
            `Alias vinculado ao associado ${mat} sem criar ficha duplicada.`
          );
        }}
      />
    </div>
  );
};
