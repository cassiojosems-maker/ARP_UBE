import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Search,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { ResultadoConciliacaoAnuidades, useAppStore } from '../../data/store';
import {
  ConfiancaConciliacao,
  SugestaoConciliacao,
  sugerirConciliacaoAnuidades,
} from '../../domain/conciliacaoAnuidades';
import { formatarOrigemCredito } from '../../domain/creditoRules';
import {
  formatBRL,
  formatDateBR,
  maskCPF,
  normalizeName,
} from '../../domain/formatters';
import {
  CriarFichaPorPagamentoModal,
  InicialFichaPorPagamento,
} from './CriarFichaPorPagamentoModal';

type FiltroConfianca = 'todas' | 'alta' | 'revisar' | 'sem_match';

const BADGE_CONFIANCA: Record<
  ConfiancaConciliacao,
  { label: string; className: string }
> = {
  alta: {
    label: 'Alta',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  media: {
    label: 'Média',
    className: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  baixa: {
    label: 'Baixa',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  ambigua: {
    label: 'Ambígua',
    className: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  sem_match: {
    label: 'Sem associado',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

function descreverEfeitoPrevisto(
  sugestao: SugestaoConciliacao,
  matriculaSelecionada: string
): { texto: string; tom: 'ok' | 'alerta' | 'neutro' } {
  if (!matriculaSelecionada) {
    return { texto: 'Selecione um associado', tom: 'neutro' };
  }
  if (matriculaSelecionada !== (sugestao.matriculaSugerida || '')) {
    return { texto: 'Recalculado ao aplicar', tom: 'neutro' };
  }
  const plano = sugestao.plano;
  if (!plano) {
    return { texto: 'Recalculado ao aplicar', tom: 'neutro' };
  }
  if (plano.acao === 'vincular_existente') {
    return {
      texto: 'Só vincular (já baixado pela planilha)',
      tom: 'ok',
    };
  }
  if (plano.alocacoes.length === 0 && (!plano.credito || plano.credito.valor <= 0)) {
    return { texto: 'Sem anuidade em aberto', tom: 'alerta' };
  }

  const partes: string[] = [];
  if (plano.alocacoes.length > 0) {
    const fifoResumo = plano.alocacoes
      .map((a) => `${a.exercicio} ${formatBRL(a.valorAlocado)}`)
      .join(', ');
    partes.push(`Baixa FIFO: ${fifoResumo}`);
  }
  if (plano.credito && plano.credito.valor > 0) {
    partes.push(
      `Crédito pendente: ${formatBRL(plano.credito.valor)} (${formatarOrigemCredito(plano.credito.origem)})`
    );
  }

  return {
    texto: partes.join(' · '),
    tom: plano.credito ? 'alerta' : 'ok',
  };
}

export const ConciliacaoAnuidadesPanel: React.FC = () => {
  const { state, podeEscrever, isAdmin, conciliarLancamentosAnuidade } = useAppStore();

  const [filtro, setFiltro] = useState<FiltroConfianca>('todas');
  const [buscaAssociado, setBuscaAssociado] = useState('');
  const [memorizarPagador, setMemorizarPagador] = useState(true);
  const [selecoesManuais, setSelecoesManuais] = useState<Record<string, string>>({});
  const [ultimoResultado, setUltimoResultado] = useState<ResultadoConciliacaoAnuidades | null>(
    null
  );
  const [criarFichaInicial, setCriarFichaInicial] = useState<InicialFichaPorPagamento | null>(
    null
  );
  const [avisoCriacao, setAvisoCriacao] = useState('');

  const analise = useMemo(
    () =>
      sugerirConciliacaoAnuidades(
        state.lancamentos,
        state.associados,
        state.anuidades,
        state.parcelas,
        {},
        state.creditos || []
      ),
    [state.lancamentos, state.associados, state.anuidades, state.parcelas, state.creditos]
  );

  const associadosOrdenados = useMemo(() => {
    return [...state.associados]
      .filter((a) => !a.anonimizado)
      .sort((a, b) =>
        (a.nomeLiterario || a.nomeCivil).localeCompare(b.nomeLiterario || b.nomeCivil, 'pt-BR')
      );
  }, [state.associados]);

  const associadosFiltradosBusca = useMemo(() => {
    const q = normalizeName(buscaAssociado);
    if (!q) return associadosOrdenados;
    return associadosOrdenados.filter((a) =>
      normalizeName(`${a.matricula} ${a.nomeLiterario} ${a.nomeCivil}`).includes(q)
    );
  }, [associadosOrdenados, buscaAssociado]);

  const altaConfianca = useMemo(
    () => analise.sugestoes.filter((s) => s.confianca === 'alta' && s.matriculaSugerida),
    [analise.sugestoes]
  );

  const revisarCount = useMemo(
    () =>
      analise.sugestoes.filter(
        (s) => s.confianca === 'media' || s.confianca === 'baixa' || s.confianca === 'ambigua'
      ).length,
    [analise.sugestoes]
  );

  const semMatchCount = useMemo(
    () => analise.sugestoes.filter((s) => s.confianca === 'sem_match').length,
    [analise.sugestoes]
  );

  const sugestoesVisiveis = useMemo(() => {
    return analise.sugestoes.filter((s) => {
      if (filtro === 'alta') return s.confianca === 'alta';
      if (filtro === 'revisar') {
        return s.confianca === 'media' || s.confianca === 'baixa' || s.confianca === 'ambigua';
      }
      if (filtro === 'sem_match') return s.confianca === 'sem_match';
      return true;
    });
  }, [analise.sugestoes, filtro]);

  const getMatriculaSelecionada = (s: SugestaoConciliacao): string => {
    if (Object.prototype.hasOwnProperty.call(selecoesManuais, s.lancamento.id)) {
      return selecoesManuais[s.lancamento.id];
    }
    return s.matriculaSugerida || '';
  };

  const handleConciliarLinha = (s: SugestaoConciliacao) => {
    const mat = getMatriculaSelecionada(s);
    if (!mat) return;
    const res = conciliarLancamentosAnuidade([
      {
        lancamentoId: s.lancamento.id,
        matricula: mat,
        memorizarPagador,
      },
    ]);
    setUltimoResultado(res);
  };

  const handleAplicarAltaConfianca = () => {
    const itens = altaConfianca
      .map((s) => ({
        lancamentoId: s.lancamento.id,
        matricula: getMatriculaSelecionada(s),
        memorizarPagador,
      }))
      .filter((i) => Boolean(i.matricula));
    if (itens.length === 0) return;
    const res = conciliarLancamentosAnuidade(itens);
    setUltimoResultado(res);
  };

  return (
    <div className="space-y-4">
      {/* Banner explicativo */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="text-sm text-slate-700 leading-relaxed">
          <strong className="text-[#0F2744]">Conciliação Caixa Geral × Ficha Financeira:</strong>{' '}
          identifica entradas de <strong>Anuidade</strong> do extrato bancário que ainda não estão
          vinculadas a nenhuma parcela na ficha do associado.{' '}
          <strong className="text-[#0F2744]">
            Nada é baixado ou vinculado automaticamente sem o seu clique.
          </strong>
        </div>
        {podeEscrever && altaConfianca.length > 0 && (
          <button
            type="button"
            onClick={handleAplicarAltaConfianca}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-md hover:bg-[#065F46] whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            Aplicar {altaConfianca.length} de confiança alta
          </button>
        )}
      </div>

      {avisoCriacao && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center justify-between gap-2">
          <span>{avisoCriacao}</span>
          <button type="button" onClick={() => setAvisoCriacao('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Resumo do resultado após aplicação */}
      {ultimoResultado && (
        <div
          className={`rounded-lg border p-4 text-sm space-y-2 ${
            ultimoResultado.recusados.length > 0 &&
            ultimoResultado.baixados === 0 &&
            ultimoResultado.vinculados === 0 &&
            ultimoResultado.creditosCriados === 0
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-emerald-50 border-emerald-200 text-emerald-950'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Resultado da conciliação
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <span>
                  Baixas FIFO: <strong>{ultimoResultado.baixados}</strong>
                </span>
                <span>
                  Vínculos existentes: <strong>{ultimoResultado.vinculados}</strong>
                </span>
                <span>
                  Créditos pendentes criados: <strong>{ultimoResultado.creditosCriados}</strong>
                </span>
                {ultimoResultado.excedenteCentavos > 0 && (
                  <span>
                    Total em crédito: <strong>{formatBRL(ultimoResultado.excedenteCentavos)}</strong>
                  </span>
                )}
                <span>
                  Recusas: <strong>{ultimoResultado.recusados.length}</strong>
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setUltimoResultado(null)}
              aria-label="Fechar resumo da conciliação"
              className="p-1 rounded hover:bg-black/5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {ultimoResultado.recusados.length > 0 && (
            <ul className="text-xs space-y-1 pt-2 border-t border-black/10">
              {ultimoResultado.recusados.map((r, idx) => (
                <li key={`${r.lancamentoId}_${idx}`} className="flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    <strong className="font-mono-num">{r.lancamentoId}:</strong> {r.motivo}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Cards de resumo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Pendentes
          </div>
          <div className="text-2xl font-bold text-[#0F2744] font-mono-num mt-1">
            {analise.sugestoes.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Confiança alta
          </div>
          <div className="text-2xl font-bold text-[#047857] font-mono-num mt-1">
            {altaConfianca.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Já vinculados à ficha
          </div>
          <div className="text-2xl font-bold text-slate-800 font-mono-num mt-1">
            {analise.jaVinculados}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Sem nome do pagador
          </div>
          <div className="text-2xl font-bold text-slate-600 font-mono-num mt-1">
            {analise.semNomePagador}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Lançamentos agregados (DRE)</div>
        </div>
      </div>

      {/* Filtros e busca de associados */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'todas', label: `Todas (${analise.sugestoes.length})` },
              { id: 'alta', label: `Alta confiança (${altaConfianca.length})` },
              { id: 'revisar', label: `Revisar (${revisarCount})` },
              { id: 'sem_match', label: `Sem associado (${semMatchCount})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFiltro(f.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                filtro === f.id
                  ? 'bg-[#0F2744] text-white border-[#0F2744]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative min-w-[230px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={buscaAssociado}
              onChange={(e) => setBuscaAssociado(e.target.value)}
              placeholder="Filtrar lista de associados..."
              aria-label="Filtrar lista de associados"
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 whitespace-nowrap">
            <input
              type="checkbox"
              checked={memorizarPagador}
              onChange={(e) => setMemorizarPagador(e.target.checked)}
            />
            Memorizar pagador/CPF
          </label>
        </div>
      </div>

      {/* Tabela de sugestões */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                <th className="py-2.5 px-3">Data / Valor</th>
                <th className="py-2.5 px-3">Pagador do extrato</th>
                <th className="py-2.5 px-3">Confiança</th>
                <th className="py-2.5 px-3">Associado</th>
                <th className="py-2.5 px-3">Efeito previsto</th>
                <th className="py-2.5 px-3 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sugestoesVisiveis.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Nenhum lançamento pendente encontrado neste filtro.
                  </td>
                </tr>
              ) : (
                sugestoesVisiveis.map((s) => {
                  const matSel = getMatriculaSelecionada(s);
                  const badge = BADGE_CONFIANCA[s.confianca];
                  const efeito = descreverEfeitoPrevisto(s, matSel);
                  const top3 = s.candidatos.slice(0, 3);
                  const candMats = new Set(s.candidatos.map((c) => c.matricula));

                  // Lista do select: candidatos com ★ primeiro, depois todos em ordem alfabética (respeitando busca)
                  const outrosAssociados = associadosFiltradosBusca.filter(
                    (a) => !candMats.has(a.matricula)
                  );
                  const selecionadoForaDoFiltro =
                    matSel &&
                    !candMats.has(matSel) &&
                    !outrosAssociados.some((a) => a.matricula === matSel)
                      ? associadosOrdenados.find((a) => a.matricula === matSel)
                      : undefined;

                  return (
                    <tr key={s.lancamento.id} className="hover:bg-slate-50/60 align-top">
                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <div className="font-mono-num font-medium text-slate-800">
                          {formatDateBR(s.lancamento.data)}
                        </div>
                        <div className="font-mono-num font-bold text-[#047857] mt-0.5">
                          {formatBRL(s.lancamento.valor)}
                        </div>
                      </td>

                      <td className="py-3 px-2.5 max-w-[260px]">
                        <div className="font-semibold text-slate-900">
                          {s.nomePagador || '(Sem nome)'}
                        </div>
                        {s.cpfCnpj && (
                          <div className="text-[11px] text-slate-500 font-mono-num">
                            Doc.: {s.cpfCnpj.length === 11 ? maskCPF(s.cpfCnpj, isAdmin) : s.cpfCnpj}
                          </div>
                        )}
                        <div
                          className="text-[11px] text-slate-500 truncate mt-0.5"
                          title={s.lancamento.historico}
                        >
                          {s.lancamento.historico}
                        </div>

                        {top3.length > 0 ? (
                          <div className="mt-1.5 space-y-0.5">
                            {top3.map((c) => (
                              <div
                                key={c.matricula}
                                className="text-[11px] text-slate-600 flex items-center gap-1.5"
                              >
                                <span className="font-mono-num font-semibold text-[#0F2744]">
                                  {Math.round(c.score * 100)}%
                                </span>
                                <span className="truncate">{c.nomeLiterario}</span>
                                <span className="text-slate-400">({c.criterio})</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          s.confianca === 'sem_match' && (
                            <div className="mt-1.5 text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1">
                              pagador não encontrado no cadastro: associado novo não cadastrado ou
                              terceiro pagando por alguém
                            </div>
                          )
                        )}
                      </td>

                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>

                      <td className="py-3 px-2.5 w-[185px]">
                        <select
                          aria-label={`Associado para lançamento ${s.lancamento.id}`}
                          value={matSel}
                          onChange={(e) =>
                            setSelecoesManuais((prev) => ({
                              ...prev,
                              [s.lancamento.id]: e.target.value,
                            }))
                          }
                          disabled={!podeEscrever}
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                        >
                          <option value="">— Selecionar associado —</option>
                          {s.candidatos.length > 0 && (
                            <optgroup label="Candidatos sugeridos">
                              {s.candidatos.map((c) => (
                                <option key={`cand_${c.matricula}`} value={c.matricula}>
                                  ★ {c.nomeLiterario} ({c.matricula}) — {Math.round(c.score * 100)}%
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <optgroup label="Todos os associados">
                            {selecionadoForaDoFiltro && (
                              <option value={selecionadoForaDoFiltro.matricula}>
                                {selecionadoForaDoFiltro.nomeLiterario} (
                                {selecionadoForaDoFiltro.matricula})
                              </option>
                            )}
                            {outrosAssociados.map((a) => (
                              <option key={a.matricula} value={a.matricula}>
                                {a.nomeLiterario} ({a.matricula})
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </td>

                      <td className="py-3 px-2.5 max-w-[180px]">
                        <span
                          className={
                            efeito.tom === 'ok'
                              ? 'text-emerald-800 font-medium'
                              : efeito.tom === 'alerta'
                              ? 'text-amber-800 font-medium'
                              : 'text-slate-600'
                          }
                        >
                          {efeito.texto}
                        </span>
                      </td>

                      <td className="py-3 px-2.5 text-right whitespace-nowrap">
                        {podeEscrever ? (
                          <div className="inline-flex flex-col items-end gap-1.5">
                            <button
                              type="button"
                              disabled={!matSel}
                              onClick={() => handleConciliarLinha(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              Conciliar
                            </button>
                            {s.confianca === 'sem_match' && !matSel && (
                              <button
                                type="button"
                                title="Criar ficha a partir do pagamento"
                                onClick={() =>
                                  setCriarFichaInicial({
                                    nomeProvisorio: s.nomePagador,
                                    aliasesIniciais: s.nomePagador ? [s.nomePagador] : [],
                                    dataFiliacaoProvisoria: s.lancamento.data,
                                    hipotese: 'Sem correspondência na conciliação Caixa × Ficha',
                                    pagamentos: [
                                      {
                                        lancamentoId: s.lancamento.id,
                                        data: s.lancamento.data,
                                        valorCentavos: s.lancamento.valor,
                                        documento: s.lancamento.documento,
                                        origem: s.lancamento.origem,
                                        historico: s.lancamento.historico,
                                      },
                                    ],
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#0F2744] bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                              >
                                <UserPlus className="w-3 h-3" />
                                Criar ficha
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">Somente leitura</span>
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

      <CriarFichaPorPagamentoModal
        open={Boolean(criarFichaInicial)}
        inicial={criarFichaInicial}
        onClose={() => setCriarFichaInicial(null)}
        onCreated={(res) => {
          setAvisoCriacao(
            `Ficha criada: ${res.associado.matricula} (${res.associado.nomeCivil}) — ${res.anuidadesGeradas} anuidade(s), ${res.parcelasCriadas} baixa(s), ${res.creditosCriados} crédito(s) pendente(s).`
          );
        }}
        onLinked={(mat) => {
          setAvisoCriacao(
            `Alias vinculado ao associado ${mat}. Selecione-o na lista para conciliar.`
          );
        }}
      />
    </div>
  );
};
