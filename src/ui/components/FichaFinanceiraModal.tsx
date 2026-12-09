import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  FileCheck,
  FileText,
  History,
  Mail,
  Pencil,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  UserX,
  X,
} from 'lucide-react';
import { Associado, Auditoria } from '../../domain/types';
import {
  agoraFormatadoBR,
  formatBRL,
  formatDateBR,
  hojeISO,
  maskCPF,
} from '../../domain/formatters';
import { extrairEventosAssociado, formatarDataHoraBR } from '../../domain/auditoriaExport';
import { useAppStore } from '../../data/store';
import { consultarAuditoriaPorMatriculaFirestore } from '../../data/firebaseClient';
import {
  gerarDeclaracaoQuitacaoPDF,
  gerarFichaFinanceiraPDF,
} from '../../data/pdfGenerators';
import { StatusAnuidadeLabel, StatusAssociadoLabel, StatusParcelaLabel } from './StatusText';
import { ConfirmDialog } from './ConfirmDialog';
import { ReciboModal } from './ReciboModal';
import { DadosReciboUBE, montarDadosReciboDeParcela } from '../../domain/reciboModel';
import {
  obterHistoricoExibicaoParcela,
  PARCELA_HISTORICO_MAX_LEN,
} from '../../domain/parcelaHistorico';
import {
  formatarOrigemCredito,
  formatarStatusCredito,
  obterSaldoCreditoPendente,
} from '../../domain/creditoRules';

interface FichaFinanceiraModalProps {
  associado: Associado | null;
  onClose: () => void;
  onRegistrarPagamento: (matricula: string) => void;
  onCobrarPorEmail?: (matricula: string) => void;
}

export const FichaFinanceiraModal: React.FC<FichaFinanceiraModalProps> = ({
  associado,
  onClose,
  onRegistrarPagamento,
  onCobrarPorEmail,
}) => {
  const {
    state,
    authState,
    isAdmin,
    podeEscrever,
    usuarioAtualLabel,
    estornarPagamento,
    atualizarHistoricoParcela,
    anonimizarAssociado,
    aplicarCreditoEmAnuidade,
    reclassificarCreditoDoacao,
    registrarDevolucaoCredito,
  } = useAppStore();

  const [abaFicha, setAbaFicha] = useState<'resumo' | 'historico'>('resumo');
  const [historicoNuvem, setHistoricoNuvem] = useState<Auditoria[] | null>(null);
  const [carregandoHistorico, setCarregandoHistorico] = useState(false);

  const [estornoAlvoId, setEstornoAlvoId] = useState<string | null>(null);
  const [motivoEstorno, setMotivoEstorno] = useState('');
  const [confirmAnon, setConfirmAnon] = useState(false);
  const [motivoAnon, setMotivoAnon] = useState('Solicitação do titular desligado (LGPD art. 18)');
  const [reciboAtivo, setReciboAtivo] = useState<DadosReciboUBE | null>(null);
  const [editandoHistParcelaId, setEditandoHistParcelaId] = useState<string | null>(null);
  const [rascunhoHistParcela, setRascunhoHistParcela] = useState('');

  // Bloco C — Decisão manual sobre créditos pendentes
  const [creditoAcao, setCreditoAcao] = useState<{
    creditoId: string;
    tipo: 'aplicar' | 'reclassificar' | 'devolver';
  } | null>(null);
  const [creditoAnuidadeId, setCreditoAnuidadeId] = useState('');
  const [creditoLancSaidaId, setCreditoLancSaidaId] = useState('');
  const [creditoDecisao, setCreditoDecisao] = useState('');
  const [creditoErro, setCreditoErro] = useState('');

  const matriculaAtiva = associado?.matricula || '';

  useEffect(() => {
    setAbaFicha('resumo');
    setHistoricoNuvem(null);
    setEditandoHistParcelaId(null);
    setRascunhoHistParcela('');
  }, [matriculaAtiva]);

  useEffect(() => {
    if (
      !matriculaAtiva ||
      abaFicha !== 'historico' ||
      authState.modo !== 'firebase' ||
      !authState.autorizadoNuvem
    ) {
      return;
    }
    let ativo = true;
    setCarregandoHistorico(true);
    consultarAuditoriaPorMatriculaFirestore(matriculaAtiva)
      .then((list) => {
        if (ativo) setHistoricoNuvem(list);
      })
      .catch(() => {
        if (ativo) setHistoricoNuvem(null);
      })
      .finally(() => {
        if (ativo) setCarregandoHistorico(false);
      });
    return () => {
      ativo = false;
    };
  }, [matriculaAtiva, abaFicha, authState.modo, authState.autorizadoNuvem]);

  const historicoEventos = useMemo(() => {
    if (!matriculaAtiva) return [];
    const locais = extrairEventosAssociado(state.auditoria, matriculaAtiva);
    if (!historicoNuvem) return locais;
    const map = new Map<string, Auditoria>();
    for (const ev of historicoNuvem) map.set(ev.id, ev);
    for (const ev of locais) map.set(ev.id, ev);
    return Array.from(map.values()).sort((a, b) => b.quando.localeCompare(a.quando));
  }, [historicoNuvem, state.auditoria, matriculaAtiva]);

  if (!associado) return null;

  const assocAtual =
    state.associados.find((a) => a.matricula === associado.matricula) || associado;

  const anuidades = state.anuidades
    .filter((a) => a.matricula === assocAtual.matricula)
    .sort((a, b) => a.exercicio - b.exercicio);

  const parcelas = state.parcelas
    .filter((p) => p.matricula === assocAtual.matricula)
    .sort((a, b) =>
      a.exercicio !== b.exercicio ? a.exercicio - b.exercicio : a.numero - b.numero
    );

  const totalEmAberto = anuidades.reduce((acc, a) => acc + a.saldo, 0);
  const podeDeclaracaoQuitacao = totalEmAberto === 0 && anuidades.length > 0;

  const creditosAssociado = (state.creditos || [])
    .filter((c) => c.matricula === assocAtual.matricula)
    .sort((a, b) => b.data.localeCompare(a.data));
  const saldoCreditoPendente = obterSaldoCreditoPendente(
    assocAtual.matricula,
    state.creditos || []
  );
  const anuidadesAbertasCredito = anuidades.filter(
    (a) => a.saldo > 0 && a.status !== 'Isento'
  );
  const saidasCaixaRecentes = state.lancamentos
    .filter((l) => l.tipo === 'Saída')
    .sort((a, b) => b.data.localeCompare(a.data))
    .slice(0, 60);

  const handleExecutarAcaoCredito = () => {
    if (!creditoAcao) return;
    setCreditoErro('');
    const motivo = creditoDecisao.trim();
    if (!motivo) {
      setCreditoErro('Informe a justificativa/decisão obrigatória antes de confirmar.');
      return;
    }
    try {
      if (creditoAcao.tipo === 'aplicar') {
        if (!creditoAnuidadeId) {
          setCreditoErro('Selecione uma anuidade em aberto para aplicar o crédito.');
          return;
        }
        aplicarCreditoEmAnuidade(creditoAcao.creditoId, creditoAnuidadeId, motivo);
      } else if (creditoAcao.tipo === 'reclassificar') {
        reclassificarCreditoDoacao(creditoAcao.creditoId, motivo);
      } else {
        if (!creditoLancSaidaId) {
          setCreditoErro('Selecione o lançamento de saída no Livro Caixa referente à devolução.');
          return;
        }
        registrarDevolucaoCredito(creditoAcao.creditoId, creditoLancSaidaId, motivo);
      }
      setCreditoAcao(null);
      setCreditoDecisao('');
      setCreditoAnuidadeId('');
      setCreditoLancSaidaId('');
    } catch (err) {
      setCreditoErro(err instanceof Error ? err.message : 'Falha ao registrar decisão.');
    }
  };

  const exportarDadosLgpdJson = () => {
    const payload = {
      exportadoEm: new Date().toISOString(),
      entidade: state.configEntidade.nome,
      baseLegal: state.configEntidade.baseLegalLgpd,
      titular: {
        ...assocAtual,
        cpf: isAdmin ? assocAtual.cpf : maskCPF(assocAtual.cpf, false),
      },
      anuidades,
      parcelas,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Dados_LGPD_${assocAtual.matricula}_${hojeISO()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ficha-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Cabeçalho institucional */}
        <div className="bg-[#0F2744] text-white px-6 py-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-slate-300">
              {state.configEntidade.nome} ({state.configEntidade.sigla}) · CNPJ{' '}
              {state.configEntidade.cnpj}
            </p>
            <h2 id="ficha-modal-title" className="text-lg font-semibold mt-0.5">
              Ficha Financeira Individual — {assocAtual.nomeLiterario}
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">{state.configEntidade.endereco}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar ficha financeira"
            className="text-slate-300 hover:text-white p-1.5 rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de ações */}
        <div className="no-print px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const parcelasComOrigem = parcelas.map((p) => {
                  if (p.historico?.trim()) return p;
                  const lanc = p.lancamentoCaixaId
                    ? state.lancamentos.find((l) => l.id === p.lancamentoCaixaId)
                    : undefined;
                  const hist = obterHistoricoExibicaoParcela(p, lanc);
                  return hist ? { ...p, historico: hist } : p;
                });
                gerarFichaFinanceiraPDF(
                  assocAtual,
                  anuidades,
                  parcelasComOrigem,
                  state.configEntidade,
                  usuarioAtualLabel
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0F2744] text-white rounded-md hover:bg-[#163357] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir
            </button>
            <button
              type="button"
              disabled={!podeDeclaracaoQuitacao}
              onClick={() =>
                gerarDeclaracaoQuitacaoPDF(
                  assocAtual,
                  anuidades,
                  state.configEntidade,
                  usuarioAtualLabel
                )
              }
              title={
                podeDeclaracaoQuitacao
                  ? 'Gerar declaração de quitação em PDF'
                  : 'Disponível apenas quando o saldo em aberto for R$ 0,00'
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                podeDeclaracaoQuitacao
                  ? 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800'
                  : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
              }`}
            >
              <FileCheck className="w-3.5 h-3.5" />
              Declaração de quitação
            </button>
            {podeEscrever && totalEmAberto > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => onRegistrarPagamento(assocAtual.matricula)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Registrar pagamento
                </button>
                {onCobrarPorEmail && (
                  <button
                    type="button"
                    disabled={!assocAtual.email || !assocAtual.email.includes('@')}
                    onClick={() => onCobrarPorEmail(assocAtual.matricula)}
                    title={
                      assocAtual.email && assocAtual.email.includes('@')
                        ? `Cobrar por e-mail (${assocAtual.email})`
                        : 'Cadastre um e-mail no associado para cobrar'
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      assocAtual.email && assocAtual.email.includes('@')
                        ? 'bg-white border-slate-300 text-[#0F2744] hover:bg-slate-50'
                        : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Cobrar por e-mail
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportarDadosLgpdJson}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              title="LGPD art. 18 — Portabilidade de dados do titular"
            >
              <FileText className="w-3.5 h-3.5" />
              Exportar dados (LGPD)
            </button>
            {isAdmin && assocAtual.status === 'Desligado' && !assocAtual.anonimizado && (
              <button
                type="button"
                onClick={() => setConfirmAnon(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:text-red-900 whitespace-nowrap shrink-0"
              >
                <UserX className="w-3.5 h-3.5" />
                Anonimizar titular
              </button>
            )}
          </div>
        </div>

        {/* Sub-abas da Ficha */}
        <div className="no-print px-6 bg-white border-b border-slate-200 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAbaFicha('resumo')}
            className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              abaFicha === 'resumo'
                ? 'border-[#0F2744] text-[#0F2744]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            Resumo Financeiro
          </button>
          <button
            type="button"
            onClick={() => setAbaFicha('historico')}
            className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              abaFicha === 'historico'
                ? 'border-[#0F2744] text-[#0F2744]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Histórico ({historicoEventos.length})
          </button>
        </div>

        {/* Conteúdo da Ficha */}
        <div className="p-6 overflow-y-auto space-y-6">
          {abaFicha === 'historico' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Histórico de Auditoria — {assocAtual.matricula}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Eventos vinculados por matrícula, recibo, parcela ou lançamento no caixa.
                  </p>
                </div>
                {authState.modo === 'firebase' && authState.autorizadoNuvem && (
                  <button
                    type="button"
                    disabled={carregandoHistorico}
                    onClick={() => {
                      setCarregandoHistorico(true);
                      consultarAuditoriaPorMatriculaFirestore(assocAtual.matricula)
                        .then((list) => setHistoricoNuvem(list))
                        .finally(() => setCarregandoHistorico(false));
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${carregandoHistorico ? 'animate-spin' : ''}`} />
                    Atualizar do Firestore
                  </button>
                )}
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2.5">Data / Hora</th>
                      <th className="px-3 py-2.5">Usuário</th>
                      <th className="px-3 py-2.5">Ação</th>
                      <th className="px-3 py-2.5">Documento</th>
                      <th className="px-3 py-2.5">Resumo &amp; Referências</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {carregandoHistorico && historicoEventos.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                          Consultando trilha de auditoria...
                        </td>
                      </tr>
                    ) : historicoEventos.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                          Nenhum evento de auditoria encontrado para {assocAtual.matricula}.
                        </td>
                      </tr>
                    ) : (
                      historicoEventos.map((ev) => (
                        <tr key={ev.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-mono-num whitespace-nowrap text-slate-700">
                            {formatarDataHoraBR(ev.quando)}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{ev.quem}</td>
                          <td className="px-3 py-2 font-semibold text-[#0F2744] whitespace-nowrap">
                            {ev.acao}
                          </td>
                          <td className="px-3 py-2 font-mono-num text-slate-600">
                            {ev.colecao}/{ev.docId}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            <div>{ev.resumo || '—'}</div>
                            {ev.refs && (
                              <div className="text-[11px] font-mono-num text-slate-500 mt-0.5">
                                Refs: {ev.refs}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <>
          {/* Dados mínimos do associado (LGPD: telefone e endereço deliberadamente omitidos) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pb-5 border-b border-slate-200">
            <div>
              <p className="text-xs text-slate-500">Matrícula</p>
              <p className="text-sm font-mono-num font-semibold text-slate-900 mt-0.5">
                {assocAtual.matricula}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Nome civil</p>
              <p className="text-sm font-medium text-slate-900 mt-0.5">{assocAtual.nomeCivil}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Data / Ano de filiação</p>
              <p className="text-sm font-mono-num text-slate-900 mt-0.5">
                {assocAtual.dataFiliacao
                  ? formatDateBR(assocAtual.dataFiliacao)
                  : assocAtual.anoFiliacao ?? 'Não informada'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Regra e situação</p>
              <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-700">
                <span>
                  {assocAtual.regraAnuidade === 'NOVO_2024'
                    ? 'Filiado ≥ 2024'
                    : assocAtual.regraAnuidade === 'ANTERIOR_2024'
                    ? 'Anterior a 2024'
                    : 'Pendente'}
                </span>
                <span aria-hidden="true">·</span>
                <StatusAssociadoLabel status={assocAtual.status} />
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            Minimização LGPD (art. 6º, III): telefone e endereço residencial não são exibidos nem
            exportados na Ficha Financeira.
          </p>

          {/* Tabela por Exercício */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Resumo por Exercício</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3">Exercício</th>
                    <th className="py-2.5 px-3 text-right">Valor integral</th>
                    <th className="py-2.5 px-3">Desconto / Motivo</th>
                    <th className="py-2.5 px-3 text-right">Valor devido</th>
                    <th className="py-2.5 px-3 text-right">Valor pago</th>
                    <th className="py-2.5 px-3 text-right">Saldo</th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {anuidades.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500 text-xs">
                        Nenhuma anuidade lançada para este associado.
                      </td>
                    </tr>
                  ) : (
                    anuidades.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono-num font-semibold text-slate-900">
                          {a.exercicio}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">
                          {formatBRL(a.valorIntegral)}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">
                          {a.percentualDesconto > 0
                            ? `${a.percentualDesconto}% — ${a.motivoDesconto}`
                            : a.motivoDesconto || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-900">
                          {formatBRL(a.valorDevido)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-emerald-700">
                          {formatBRL(a.valorPago)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono-num font-semibold ${
                            a.saldo > 0 ? 'text-red-700' : 'text-slate-500'
                          }`}
                        >
                          {formatBRL(a.saldo)}
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusAnuidadeLabel status={a.status} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bloco C — Crédito do associado (separado do Total em aberto) */}
          {creditosAssociado.length > 0 && (
            <div className="border border-sky-200 bg-sky-50/40 rounded-md p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#0F2744]">
                    Crédito do associado
                  </h3>
                  <p className="text-xs text-slate-600">
                    Sobras de pagamento ou valores do 1º ano aguardando decisão. Nunca é abatido automaticamente de anuidades futuras nem reduz o total em aberto.
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] uppercase font-medium text-sky-900">
                    Saldo credor pendente
                  </p>
                  <p className="text-lg font-mono-num font-bold text-sky-800">
                    {formatBRL(saldoCreditoPendente)}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto bg-white border border-sky-200 rounded">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2 px-3">Data</th>
                      <th className="py-2 px-3">Origem</th>
                      <th className="py-2 px-3 text-right">Valor</th>
                      <th className="py-2 px-3">Status / Decisão</th>
                      <th className="py-2 px-3 text-right no-print">Ações (Tesouraria)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {creditosAssociado.map((c) => (
                      <React.Fragment key={c.id}>
                        <tr className="align-top">
                          <td className="py-2 px-3 font-mono-num whitespace-nowrap">
                            {formatDateBR(c.data)}
                          </td>
                          <td className="py-2 px-3 text-slate-700">
                            <div>{formatarOrigemCredito(c.origem)}</div>
                            {c.documento && (
                              <div className="text-[11px] text-slate-400 font-mono-num">
                                Doc: {c.documento}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num font-semibold text-sky-800 whitespace-nowrap">
                            {formatBRL(c.valor)}
                          </td>
                          <td className="py-2 px-3">
                            <div
                              className={`font-semibold ${
                                c.status === 'pendente'
                                  ? 'text-sky-800'
                                  : c.status === 'aplicado'
                                  ? 'text-emerald-700'
                                  : 'text-slate-700'
                              }`}
                            >
                              {formatarStatusCredito(c.status)}
                            </div>
                            {c.decisao && (
                              <div className="text-[11px] text-slate-600 mt-0.5">
                                {c.decisao}
                                {c.decididoPor ? ` · ${c.decididoPor}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right no-print whitespace-nowrap">
                            {podeEscrever && c.status === 'pendente' ? (
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={anuidadesAbertasCredito.length === 0}
                                  onClick={() => {
                                    setCreditoAcao({ creditoId: c.id, tipo: 'aplicar' });
                                    setCreditoAnuidadeId(anuidadesAbertasCredito[0]?.id || '');
                                    setCreditoDecisao('');
                                    setCreditoErro('');
                                  }}
                                  className="px-2 py-1 text-[11px] font-medium bg-[#047857] text-white rounded hover:bg-emerald-800 disabled:opacity-40"
                                >
                                  Aplicar em anuidade
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCreditoAcao({ creditoId: c.id, tipo: 'reclassificar' });
                                    setCreditoDecisao('');
                                    setCreditoErro('');
                                  }}
                                  className="px-2 py-1 text-[11px] font-medium bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
                                >
                                  Reclassificar doação
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCreditoAcao({ creditoId: c.id, tipo: 'devolver' });
                                    setCreditoLancSaidaId(saidasCaixaRecentes[0]?.id || '');
                                    setCreditoDecisao('');
                                    setCreditoErro('');
                                  }}
                                  className="px-2 py-1 text-[11px] font-medium bg-white border border-red-300 text-red-700 rounded hover:bg-red-50"
                                >
                                  Devolução
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                        {creditoAcao && creditoAcao.creditoId === c.id && (
                          <tr className="bg-sky-50/70 no-print">
                            <td colSpan={5} className="p-3 space-y-2.5">
                              <div className="text-xs font-semibold text-[#0F2744]">
                                {creditoAcao.tipo === 'aplicar'
                                  ? 'Aplicar crédito em anuidade em aberto'
                                  : creditoAcao.tipo === 'reclassificar'
                                  ? 'Reclassificar crédito como Contribuição / Doação'
                                  : 'Registrar devolução do crédito (vincular saída do Livro Caixa)'}
                              </div>
                              {creditoErro && (
                                <div className="text-xs text-red-700 font-medium">{creditoErro}</div>
                              )}
                              {creditoAcao.tipo === 'aplicar' && (
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                    Anuidade em aberto
                                  </label>
                                  <select
                                    value={creditoAnuidadeId}
                                    onChange={(e) => setCreditoAnuidadeId(e.target.value)}
                                    className="w-full max-w-md px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                                  >
                                    {anuidadesAbertasCredito.map((an) => (
                                      <option key={an.id} value={an.id}>
                                        Exercício {an.exercicio} — Saldo {formatBRL(an.saldo)} ({an.status})
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )}
                              {creditoAcao.tipo === 'devolver' && (
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                    Lançamento de saída no Livro Caixa
                                  </label>
                                  <select
                                    value={creditoLancSaidaId}
                                    onChange={(e) => setCreditoLancSaidaId(e.target.value)}
                                    className="w-full max-w-xl px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                                  >
                                    <option value="">— Selecionar saída no caixa —</option>
                                    {saidasCaixaRecentes.map((l) => (
                                      <option key={l.id} value={l.id}>
                                        {formatDateBR(l.data)} · {formatBRL(l.valor)} · {l.historico.slice(0, 65)}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )}
                              <div>
                                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                  Motivo / decisão (obrigatório — registrado em auditoria)
                                </label>
                                <input
                                  type="text"
                                  maxLength={300}
                                  value={creditoDecisao}
                                  onChange={(e) => setCreditoDecisao(e.target.value)}
                                  placeholder="Ex.: Associado solicitou aproveitamento para a anuidade 2027"
                                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                                />
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={handleExecutarAcaoCredito}
                                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2744] rounded hover:bg-[#193B63]"
                                >
                                  Confirmar decisão
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCreditoAcao(null);
                                    setCreditoErro('');
                                  }}
                                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Detalhe de Parcelas e Pagamentos */}
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Detalhe de Parcelas e Pagamentos
              </h3>
              <p className="text-[11px] text-slate-500 no-print">
                Clique em editar no campo Histórico / Origem para registrar dados da planilha financeira ou do extrato bancário.
              </p>
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3">Exercício</th>
                    <th className="py-2.5 px-3">Parcela</th>
                    <th className="py-2.5 px-3">Data pagto</th>
                    <th className="py-2.5 px-3">Forma</th>
                    <th className="py-2.5 px-3 text-right">Valor</th>
                    <th className="py-2.5 px-3">Status / Recibo</th>
                    <th className="py-2.5 px-3 min-w-[230px]">Histórico / Origem</th>
                    <th className="py-2.5 px-3 text-right no-print">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {parcelas.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-slate-500">
                        Nenhum pagamento ou parcelamento registrado.
                      </td>
                    </tr>
                  ) : (
                    parcelas.map((p) => {
                      const lancVinculado = p.lancamentoCaixaId
                        ? state.lancamentos.find((l) => l.id === p.lancamentoCaixaId)
                        : undefined;
                      const historicoExibicao = obterHistoricoExibicaoParcela(p, lancVinculado);
                      const emEdicao = editandoHistParcelaId === p.id;

                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70 align-top">
                          <td className="py-2.5 px-3 font-mono-num font-medium whitespace-nowrap">
                            {p.exercicio}
                          </td>
                          <td className="py-2.5 px-3 font-mono-num whitespace-nowrap">
                            {p.numero}/{p.totalParcelas}
                          </td>
                          <td className="py-2.5 px-3 font-mono-num whitespace-nowrap">
                            {p.dataPagamento ? formatDateBR(p.dataPagamento) : formatDateBR(p.vencimento)}
                            {!p.dataPagamento && (
                              <span className="block text-[10px] text-slate-400">vencimento</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                            {p.formaPagamento || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-medium whitespace-nowrap">
                            {formatBRL(p.valorPago > 0 ? p.valorPago : p.valor)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <StatusParcelaLabel status={p.status} />
                              {p.reciboNumero && (
                                <span className="text-slate-400 font-mono-num">
                                  · {p.reciboNumero}
                                </span>
                              )}
                            </div>
                            {p.motivoEstorno && (
                              <p className="text-[11px] text-red-600 mt-0.5 whitespace-normal">
                                Estorno: {p.motivoEstorno}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 max-w-[300px]">
                            {emEdicao ? (
                              <div className="space-y-1.5 no-print">
                                <label htmlFor={`hist-parcela-${p.id}`} className="sr-only">
                                  Histórico / origem da planilha para pagamento {p.exercicio}
                                </label>
                                <textarea
                                  id={`hist-parcela-${p.id}`}
                                  rows={2}
                                  maxLength={PARCELA_HISTORICO_MAX_LEN}
                                  value={rascunhoHistParcela}
                                  onChange={(e) => setRascunhoHistParcela(e.target.value)}
                                  placeholder="Ex.: Planilha Anuidades 2025, aba Março, linha 14 — PIX BB"
                                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
                                />
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[10px] text-slate-400 font-mono-num">
                                    {rascunhoHistParcela.length}/{PARCELA_HISTORICO_MAX_LEN}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditandoHistParcelaId(null);
                                        setRascunhoHistParcela('');
                                      }}
                                      className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-50"
                                    >
                                      Cancelar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        atualizarHistoricoParcela(p.id, rascunhoHistParcela);
                                        setEditandoHistParcelaId(null);
                                        setRascunhoHistParcela('');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-[#0F2744] rounded hover:bg-[#163357]"
                                    >
                                      <Check className="w-3 h-3" />
                                      Salvar
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                {historicoExibicao ? (
                                  <p className="text-slate-700 leading-snug break-words">
                                    {historicoExibicao}
                                  </p>
                                ) : (
                                  <p className="text-slate-400 italic">Sem histórico informado</p>
                                )}
                                {podeEscrever && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditandoHistParcelaId(p.id);
                                      setRascunhoHistParcela(historicoExibicao);
                                    }}
                                    className="no-print inline-flex items-center gap-1 text-[11px] font-medium text-[#0F2744] hover:text-[#163357]"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    {historicoExibicao ? 'Editar histórico' : 'Inserir histórico'}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right no-print whitespace-nowrap">
                            {p.valorPago > 0 && p.status === 'Paga' && (
                              <div className="inline-flex items-center justify-end gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReciboAtivo(
                                      montarDadosReciboDeParcela({
                                        parcela: p,
                                        associado: assocAtual,
                                        lancamento: lancVinculado,
                                        entidade: state.configEntidade,
                                        usuarioEmissor: usuarioAtualLabel,
                                      })
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 text-[#0F2744] hover:text-[#14532D] font-medium whitespace-nowrap"
                                >
                                  <FileText className="w-3 h-3" />
                                  Recibo
                                </button>
                                {podeEscrever && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEstornoAlvoId(p.id);
                                      setMotivoEstorno('');
                                    }}
                                    className="inline-flex items-center gap-1 text-red-700 hover:text-red-900 font-medium whitespace-nowrap"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    Estornar
                                  </button>
                                )}
                              </div>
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

          {/* Rodapé da Ficha */}
          <div className="bg-slate-50 border border-slate-200 rounded-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-wrap items-start gap-6">
              <div>
                <p className="text-xs text-slate-500">Total em aberto</p>
                <p
                  className={`text-xl font-mono-num font-bold ${
                    totalEmAberto > 0 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {formatBRL(totalEmAberto)}
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  Chave PIX: <span className="font-mono-num">{state.configEntidade.chavePixPadrao}</span>
                </p>
              </div>
              {saldoCreditoPendente > 0 && (
                <div className="pl-4 border-l border-slate-300">
                  <p className="text-xs text-sky-900 font-medium">
                    Saldo credor pendente (não aplicado automaticamente)
                  </p>
                  <p className="text-xl font-mono-num font-bold text-sky-800">
                    {formatBRL(saldoCreditoPendente)}
                  </p>
                </div>
              )}
            </div>
            <div className="text-xs text-slate-500 sm:text-right">
              <p>Emissão: {agoraFormatadoBR()}</p>
              <p>Emissor: {usuarioAtualLabel}</p>
            </div>
          </div>
            </>
          )}
        </div>
      </div>

      {/* Diálogo de confirmação de Estorno */}
      <ConfirmDialog
        open={Boolean(estornoAlvoId)}
        title="Confirmar estorno de pagamento"
        description="O estorno não apaga o registro histórico: será gerado um lançamento inverso no caixa geral e o saldo da anuidade será reaberto."
        confirmLabel="Confirmar estorno"
        variant="danger"
        onCancel={() => setEstornoAlvoId(null)}
        onConfirm={() => {
          if (estornoAlvoId && motivoEstorno.trim()) {
            estornarPagamento(estornoAlvoId, motivoEstorno.trim());
            setEstornoAlvoId(null);
          }
        }}
      >
        <div>
          <label htmlFor="motivo-estorno-ficha" className="block text-xs font-medium text-slate-700 mb-1">
            Motivo obrigatório do estorno
          </label>
          <input
            id="motivo-estorno-ficha"
            type="text"
            value={motivoEstorno}
            onChange={(e) => setMotivoEstorno(e.target.value)}
            placeholder="Ex.: PIX lançado em duplicidade ou associado incorreto"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
          />
        </div>
      </ConfirmDialog>

      {/* Diálogo de Anonimização LGPD */}
      <ConfirmDialog
        open={confirmAnon}
        title="Anonimizar titular desligado (LGPD art. 18)"
        description="Nome civil, nome literário, e-mail, telefone, endereço e CPF serão substituídos por dados anonimizados. Os registros financeiros serão mantidos intactos para prestação de contas."
        confirmLabel="Anonimizar permanentemente"
        variant="danger"
        onCancel={() => setConfirmAnon(false)}
        onConfirm={() => {
          anonimizarAssociado(assocAtual.matricula, motivoAnon);
          setConfirmAnon(false);
        }}
      >
        <div>
          <label htmlFor="motivo-anon-lgpd" className="block text-xs font-medium text-slate-700 mb-1">
            Justificativa registrada em auditoria
          </label>
          <input
            id="motivo-anon-lgpd"
            type="text"
            value={motivoAnon}
            onChange={(e) => setMotivoAnon(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
          />
        </div>
      </ConfirmDialog>

      <ReciboModal
        open={Boolean(reciboAtivo)}
        dadosIniciais={reciboAtivo}
        onClose={() => setReciboAtivo(null)}
      />
    </div>
  );
};
