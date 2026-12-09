import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CreditCard,
  Download,
  FileText,
  Layers,
  PlusCircle,
  RotateCcw,
  Search,
  Split,
  X,
} from 'lucide-react';
import { useAppStore } from '../../data/store';
import { Anuidade, Associado } from '../../domain/types';
import { formatBRL, formatDateBR, hojeISO, normalizeName } from '../../domain/formatters';
import {
  gerarParcelasComResiduo,
  gerarPreviaLoteAnuidades,
} from '../../domain/anuidadeRules';
import { criarConfigExercicioPadrao } from '../../data/defaults';
import { downloadCSVBR } from '../../data/csvParsers';
import { StatusAnuidadeLabel, StatusParcelaLabel } from '../components/StatusText';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ReciboModal } from '../components/ReciboModal';
import {
  criarReciboModelo,
  DadosReciboUBE,
  montarDadosReciboDeParcela,
} from '../../domain/reciboModel';
import { obterHistoricoExibicaoParcela } from '../../domain/parcelaHistorico';

interface AnuidadesViewProps {
  onAbrirFicha: (assoc: Associado) => void;
  onAbrirPagamento: (matricula: string, parcelaId?: string, valorCentavos?: number) => void;
}

export const AnuidadesView: React.FC<AnuidadesViewProps> = ({
  onAbrirFicha,
  onAbrirPagamento,
}) => {
  const {
    state,
    exercicioAtivo,
    setExercicioAtivo,
    podeEscrever,
    usuarioAtualLabel,
    gerarAnuidadesLote,
    parcelarAnuidade,
    criarAcordoMultiExercicio,
    estornarPagamento,
  } = useAppStore();

  const hoje = hojeISO();
  const [aba, setAba] = useState<'anuidades' | 'parcelas'>('anuidades');
  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState('todos');
  const [mensagem, setMensagem] = useState('');
  const [reciboModal, setReciboModal] = useState<{
    dados: DadosReciboUBE;
    permitirEdicao: boolean;
  } | null>(null);

  // Modal Prévia de Geração em Lote
  const [modalLote, setModalLote] = useState(false);

  // Modal Parcelar Anuidade Individual
  const [parcelarAlvo, setParcelarAlvo] = useState<Anuidade | null>(null);
  const [numParcelas, setNumParcelas] = useState(3);
  const [primeiroVenc, setPrimeiroVenc] = useState(hoje);

  // Modal Acordo Multi-Exercício
  const [modalAcordo, setModalAcordo] = useState(false);
  const [acordoMatricula, setAcordoMatricula] = useState('');
  const [acordoAnuidadeIds, setAcordoAnuidadeIds] = useState<string[]>([]);
  const [acordoNumParcelas, setAcordoNumParcelas] = useState(6);
  const [acordoPrimeiroVenc, setAcordoPrimeiroVenc] = useState(hoje);

  // Modal Estorno
  const [estornoId, setEstornoId] = useState<string | null>(null);
  const [motivoEstorno, setMotivoEstorno] = useState('');

  const exercicios = useMemo(() => {
    const anos = new Set<number>([2024, 2025, 2026, 2027]);
    Object.keys(state.configExercicios).forEach((k) => anos.add(Number(k)));
    state.anuidades.forEach((a) => anos.add(a.exercicio));
    return Array.from(anos).sort((a, b) => b - a);
  }, [state.configExercicios, state.anuidades]);

  const configAtual =
    state.configExercicios[exercicioAtivo] ||
    criarConfigExercicioPadrao(exercicioAtivo, state.configEntidade.chavePixPadrao);

  const previaLote = useMemo(
    () => gerarPreviaLoteAnuidades(state.associados, state.anuidades, configAtual, hoje),
    [state.associados, state.anuidades, configAtual, hoje]
  );

  const listaAnuidades = useMemo(() => {
    const q = normalizeName(busca);
    return state.anuidades
      .filter((a) => a.exercicio === exercicioAtivo)
      .filter((a) => {
        if (filtroStatus !== 'todos' && a.status !== filtroStatus) return false;
        if (q) {
          const alvo = normalizeName(`${a.matricula} ${a.nomeLiterario} ${a.motivoDesconto}`);
          if (!alvo.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.nomeLiterario.localeCompare(b.nomeLiterario));
  }, [state.anuidades, exercicioAtivo, busca, filtroStatus]);

  const resumoExercicio = useMemo(() => {
    const todas = state.anuidades.filter((a) => a.exercicio === exercicioAtivo);
    return {
      totalRegistros: todas.length,
      devido: todas.reduce((acc, a) => acc + a.valorDevido, 0),
      pago: todas.reduce((acc, a) => acc + a.valorPago, 0),
      saldo: todas.reduce((acc, a) => acc + a.saldo, 0),
    };
  }, [state.anuidades, exercicioAtivo]);

  const listaParcelas = useMemo(() => {
    const q = normalizeName(busca);
    return state.parcelas
      .filter((p) => p.exercicio === exercicioAtivo || p.acordoId)
      .filter((p) => {
        if (!q) return true;
        const assoc = state.associados.find((a) => a.matricula === p.matricula);
        return normalizeName(`${p.matricula} ${assoc?.nomeLiterario || ''} ${p.reciboNumero || ''}`).includes(q);
      })
      .sort((a, b) => b.vencimento.localeCompare(a.vencimento));
  }, [state.parcelas, state.associados, exercicioAtivo, busca]);

  const previaParcelasIndividuais = useMemo(() => {
    if (!parcelarAlvo) return [];
    return gerarParcelasComResiduo({
      totalCentavos: parcelarAlvo.saldo,
      numParcelas,
      primeiroVencimentoISO: primeiroVenc,
      anuidadeId: parcelarAlvo.id,
      matricula: parcelarAlvo.matricula,
      exercicio: parcelarAlvo.exercicio,
      hojeISO: hoje,
    });
  }, [parcelarAlvo, numParcelas, primeiroVenc, hoje]);

  const anuidadesAbertasAcordo = useMemo(
    () =>
      state.anuidades
        .filter((a) => a.matricula === acordoMatricula && a.saldo > 0 && a.status !== 'Isento')
        .sort((a, b) => a.exercicio - b.exercicio),
    [state.anuidades, acordoMatricula]
  );

  const totalAcordoCentavos = useMemo(
    () =>
      anuidadesAbertasAcordo
        .filter((a) => acordoAnuidadeIds.includes(a.id))
        .reduce((acc, a) => acc + a.saldo, 0),
    [anuidadesAbertasAcordo, acordoAnuidadeIds]
  );

  const exportarAnuidadesCSV = () => {
    downloadCSVBR(
      ['Matrícula', 'Associado', 'Exercício', 'Integral', 'Desconto %', 'Motivo', 'Devido', 'Pago', 'Saldo', 'Vencimento', 'Status'],
      listaAnuidades.map((a) => [
        a.matricula,
        a.nomeLiterario,
        a.exercicio,
        (a.valorIntegral / 100).toFixed(2).replace('.', ','),
        a.percentualDesconto,
        a.motivoDesconto,
        (a.valorDevido / 100).toFixed(2).replace('.', ','),
        (a.valorPago / 100).toFixed(2).replace('.', ','),
        (a.saldo / 100).toFixed(2).replace('.', ','),
        formatDateBR(a.dataVencimento),
        a.status,
      ]),
      `Anuidades_UBE_MS_${exercicioAtivo}_${hoje}.csv`
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-[#0F2744] tracking-tight">
            Anuidades e Baixa de Pagamentos
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Cobrança anual por exercício ({exercicioAtivo}) · Valor integral configurado:{' '}
            <span className="font-mono-num font-medium">{formatBRL(configAtual.valorIntegral)}</span> ·
            Vencimento: <span className="font-mono-num">{formatDateBR(configAtual.dataVencimento)}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Selecionar exercício"
            value={exercicioAtivo}
            onChange={(e) => setExercicioAtivo(Number(e.target.value))}
            className="px-3 py-2 text-sm font-semibold font-mono-num bg-white border border-slate-300 rounded-md"
          >
            {exercicios.map((ano) => (
              <option key={ano} value={ano}>
                Exercício {ano}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              setReciboModal({
                dados: criarReciboModelo({
                  entidade: state.configEntidade,
                  usuarioEmissor: usuarioAtualLabel,
                  associadoExemplo: state.associados.find((a) => !a.anonimizado),
                  exercicio: exercicioAtivo,
                  valorIntegralCentavos: configAtual.valorIntegral,
                }),
                permitirEdicao: true,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FileText className="w-4 h-4 text-[#2EAE65]" />
            Modelo de Recibo
          </button>

          {podeEscrever && (
            <>
              <button
                type="button"
                onClick={() => setModalLote(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <PlusCircle className="w-4 h-4" />
                Gerar anuidades de {exercicioAtivo}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAcordoMatricula('');
                  setAcordoAnuidadeIds([]);
                  setModalAcordo(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Layers className="w-4 h-4" />
                Acordo multi-exercício
              </button>
              <button
                type="button"
                onClick={() => onAbrirPagamento('')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#0F2744] text-white rounded-md hover:bg-[#163357] whitespace-nowrap shrink-0"
              >
                <CreditCard className="w-4 h-4" />
                Registrar pagamento
              </button>
            </>
          )}
        </div>
      </div>

      {mensagem && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-md flex items-center justify-between">
          <span>{mensagem}</span>
          <button type="button" onClick={() => setMensagem('')} className="text-emerald-700 hover:text-emerald-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Faixa de resumo do exercício */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Anuidades lançadas ({exercicioAtivo})</p>
          <p className="text-lg font-bold font-mono-num text-slate-900 mt-0.5">
            {resumoExercicio.totalRegistros}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Valor devido total</p>
          <p className="text-lg font-bold font-mono-num text-slate-900 mt-0.5">
            {formatBRL(resumoExercicio.devido)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Total recebido</p>
          <p className="text-lg font-bold font-mono-num text-emerald-700 mt-0.5">
            {formatBRL(resumoExercicio.pago)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Saldo em aberto</p>
          <p className="text-lg font-bold font-mono-num text-red-700 mt-0.5">
            {formatBRL(resumoExercicio.saldo)}
          </p>
        </div>
      </div>

      {/* Abas + Filtros */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setAba('anuidades')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              aba === 'anuidades' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Anuidades de {exercicioAtivo} ({listaAnuidades.length})
          </button>
          <button
            type="button"
            onClick={() => setAba('parcelas')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              aba === 'parcelas' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Parcelas e Acordos ({listaParcelas.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Filtrar associado ou matrícula..."
              aria-label="Filtrar anuidades"
              className="pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
            />
          </div>
          {aba === 'anuidades' && (
            <>
              <select
                value={filtroStatus}
                onChange={(e) => setFiltroStatus(e.target.value)}
                aria-label="Filtrar por status da anuidade"
                className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="todos">Todos os status</option>
                <option value="Quitada">Quitada</option>
                <option value="Parcial">Parcial</option>
                <option value="Em aberto">Em aberto</option>
                <option value="Vencida">Vencida</option>
                <option value="Isento">Isento</option>
              </select>
              <button
                type="button"
                onClick={exportarAnuidadesCSV}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabela principal */}
      {aba === 'anuidades' ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Matrícula</th>
                  <th className="py-2.5 px-4">Associado</th>
                  <th className="py-2.5 px-4">Regra / Desconto</th>
                  <th className="py-2.5 px-4 text-right">Devido</th>
                  <th className="py-2.5 px-4 text-right">Pago</th>
                  <th className="py-2.5 px-4 text-right">Saldo</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {listaAnuidades.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      Nenhuma anuidade encontrada para {exercicioAtivo}. Utilize "Gerar anuidades de{' '}
                      {exercicioAtivo}" para criar o lote do exercício.
                    </td>
                  </tr>
                ) : (
                  listaAnuidades.map((an) => {
                    const assoc = state.associados.find((a) => a.matricula === an.matricula);
                    return (
                      <tr key={an.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                          {an.matricula}
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-medium text-slate-900">{an.nomeLiterario}</p>
                          {an.acordoId && (
                            <p className="text-[11px] text-[#0F2744]">Em acordo parcelado</p>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                          {an.percentualDesconto > 0
                            ? `${an.percentualDesconto}% · ${an.motivoDesconto}`
                            : 'Valor integral'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-900 whitespace-nowrap">
                          {formatBRL(an.valorDevido)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-emerald-700">
                          {formatBRL(an.valorPago)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono-num font-semibold ${
                            an.saldo > 0 ? 'text-red-700' : 'text-slate-400'
                          }`}
                        >
                          {formatBRL(an.saldo)}
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusAnuidadeLabel status={an.status} />
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-end gap-2">
                            {podeEscrever && an.saldo > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onAbrirPagamento(an.matricula, undefined, an.saldo)}
                                  className="px-2.5 py-1 text-xs font-medium bg-[#0F2744] text-white rounded hover:bg-[#163357] whitespace-nowrap"
                                >
                                  Receber
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setParcelarAlvo(an);
                                    setNumParcelas(3);
                                    setPrimeiroVenc(hoje);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50 whitespace-nowrap"
                                >
                                  <Split className="w-3 h-3" />
                                  Parcelar
                                </button>
                              </>
                            )}
                            {assoc && (
                              <button
                                type="button"
                                onClick={() => onAbrirFicha(assoc)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50 whitespace-nowrap"
                              >
                                <FileText className="w-3 h-3" />
                                Ficha
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Associado</th>
                  <th className="py-2.5 px-4">Exercício / Parcela</th>
                  <th className="py-2.5 px-4">Vencimento</th>
                  <th className="py-2.5 px-4">Pagamento / Forma</th>
                  <th className="py-2.5 px-4 text-right">Valor</th>
                  <th className="py-2.5 px-4">Status / Recibo</th>
                  <th className="py-2.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {listaParcelas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Nenhuma parcela registrada para {exercicioAtivo}.
                    </td>
                  </tr>
                ) : (
                  listaParcelas.map((p) => {
                    const assoc = state.associados.find((a) => a.matricula === p.matricula);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4">
                          <p className="font-medium text-slate-900">
                            {assoc?.nomeLiterario || p.matricula}
                          </p>
                          <p className="font-mono-num text-[11px] text-slate-500">{p.matricula}</p>
                        </td>
                        <td className="py-2.5 px-4 font-mono-num">
                          {p.exercicio} · {p.numero}/{p.totalParcelas}
                          {p.acordoId && <span className="text-[#0F2744] ml-1.5">(Acordo)</span>}
                        </td>
                        <td className="py-2.5 px-4 font-mono-num">{formatDateBR(p.vencimento)}</td>
                        <td className="py-2.5 px-4">
                          {p.dataPagamento ? (
                            <span className="font-mono-num">
                              {formatDateBR(p.dataPagamento)} · {p.formaPagamento}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                          {formatBRL(p.valor)}
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusParcelaLabel status={p.status} />
                          {p.reciboNumero && (
                            <span className="text-slate-400 font-mono-num ml-1.5">
                              {p.reciboNumero}
                            </span>
                          )}
                          {(() => {
                            const lanc = p.lancamentoCaixaId
                              ? state.lancamentos.find((l) => l.id === p.lancamentoCaixaId)
                              : undefined;
                            const hist = obterHistoricoExibicaoParcela(p, lanc);
                            return hist ? (
                              <p className="text-[11px] text-slate-500 mt-0.5 max-w-[260px] truncate" title={hist}>
                                {hist}
                              </p>
                            ) : null;
                          })()}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-2.5">
                            {p.status === 'Paga' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const lanc = p.lancamentoCaixaId
                                    ? state.lancamentos.find((l) => l.id === p.lancamentoCaixaId)
                                    : undefined;
                                  setReciboModal({
                                    dados: montarDadosReciboDeParcela({
                                      parcela: p,
                                      associado: assoc,
                                      lancamento: lanc,
                                      entidade: state.configEntidade,
                                      usuarioEmissor: usuarioAtualLabel,
                                    }),
                                    permitirEdicao: false,
                                  });
                                }}
                                className="inline-flex items-center gap-1 text-[#0F2744] hover:text-[#14532D] font-medium whitespace-nowrap"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                Recibo
                              </button>
                            )}
                            {podeEscrever && p.status !== 'Paga' && p.status !== 'Cancelada' && (
                              <button
                                type="button"
                                onClick={() => onAbrirPagamento(p.matricula, p.id, p.valor)}
                                className="px-2.5 py-1 text-xs font-medium bg-[#0F2744] text-white rounded hover:bg-[#163357]"
                              >
                                Baixar
                              </button>
                            )}
                            {podeEscrever && p.status === 'Paga' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEstornoId(p.id);
                                  setMotivoEstorno('');
                                }}
                                className="inline-flex items-center gap-1 text-red-700 hover:text-red-900 font-medium whitespace-nowrap"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Estornar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal de Prévia da Geração em Lote */}
      <ConfirmDialog
        open={modalLote}
        title={`Gerar anuidades do exercício ${exercicioAtivo}`}
        description="A geração é idempotente (nunca duplica matrícula + exercício) e aplica automaticamente a Regra A (filiados ≥ 2024: 1º ano isento, 2º ano 50%) e a Regra B (anteriores a 2024: integral)."
        confirmLabel={
          previaLote.novasAnuidades.length > 0
            ? `Confirmar criação de ${previaLote.novasAnuidades.length} anuidades`
            : 'Nenhuma nova anuidade'
        }
        onCancel={() => setModalLote(false)}
        onConfirm={() => {
          if (previaLote.novasAnuidades.length > 0) {
            const criadas = gerarAnuidadesLote(exercicioAtivo);
            setMensagem(`${criadas} anuidades geradas para o exercício ${exercicioAtivo}.`);
          }
          setModalLote(false);
        }}
      >
        <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 text-xs space-y-1.5 text-slate-700">
          <div className="flex justify-between">
            <span>Novas anuidades a criar:</span>
            <strong className="font-mono-num">{previaLote.novasAnuidades.length}</strong>
          </div>
          <div className="flex justify-between">
            <span>Isentos (1º ano / deliberação / honorário):</span>
            <strong className="font-mono-num">{previaLote.totalIsentos}</strong>
          </div>
          <div className="flex justify-between">
            <span>Com desconto de 2º ano ({configAtual.percentualDesconto2oAno}%):</span>
            <strong className="font-mono-num">{previaLote.totalComDesconto50}</strong>
          </div>
          <div className="flex justify-between">
            <span>Valor integral ({formatBRL(configAtual.valorIntegral)}):</span>
            <strong className="font-mono-num">{previaLote.totalIntegrais}</strong>
          </div>
          <div className="flex justify-between">
            <span>Já existentes (mantidas sem duplicar):</span>
            <strong className="font-mono-num">{previaLote.jaExistentes}</strong>
          </div>
          <div className="flex justify-between">
            <span>Ignorados sem data de filiação (Pendências):</span>
            <strong className="font-mono-num text-amber-700">
              {previaLote.ignoradosSemData.length}
            </strong>
          </div>
          <div className="flex justify-between pt-1.5 border-t border-slate-200 font-semibold text-slate-900">
            <span>Valor previsto das novas anuidades:</span>
            <span className="font-mono-num">{formatBRL(previaLote.totalPrevistoCentavos)}</span>
          </div>
        </div>
      </ConfirmDialog>

      {/* Modal Parcelar Anuidade Individual */}
      {parcelarAlvo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-[#0F2744]" />
                Parcelar Anuidade {parcelarAlvo.exercicio} — {parcelarAlvo.nomeLiterario}
              </h2>
              <button
                type="button"
                onClick={() => setParcelarAlvo(null)}
                aria-label="Fechar modal de parcelamento"
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Saldo a parcelar:{' '}
              <strong className="font-mono-num text-slate-900">
                {formatBRL(parcelarAlvo.saldo)}
              </strong>{' '}
              (resíduo de centavos ajustado na última parcela).
            </p>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="parc-qtd" className="block text-xs font-medium text-slate-700 mb-1">
                  Número de parcelas (máx. {configAtual.maxParcelas})
                </label>
                <input
                  id="parc-qtd"
                  type="number"
                  min={2}
                  max={configAtual.maxParcelas}
                  value={numParcelas}
                  onChange={(e) => setNumParcelas(Math.max(2, Math.min(configAtual.maxParcelas, Number(e.target.value) || 2)))}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="parc-venc" className="block text-xs font-medium text-slate-700 mb-1">
                  1º vencimento
                </label>
                <input
                  id="parc-venc"
                  type="date"
                  value={primeiroVenc}
                  onChange={(e) => setPrimeiroVenc(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-md divide-y divide-slate-100 text-xs">
              {previaParcelasIndividuais.map((p) => (
                <div key={p.numero} className="px-3 py-2 flex justify-between font-mono-num">
                  <span>
                    Parcela {p.numero}/{p.totalParcelas} — venc. {formatDateBR(p.vencimento)}
                  </span>
                  <span className="font-semibold text-slate-900">{formatBRL(p.valor)}</span>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setParcelarAlvo(null)}
                className="px-4 py-2 text-sm font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  parcelarAnuidade({
                    anuidadeId: parcelarAlvo.id,
                    numParcelas,
                    primeiroVencimento: primeiroVenc,
                  });
                  setMensagem(
                    `Parcelamento criado em ${numParcelas}x para ${parcelarAlvo.nomeLiterario}.`
                  );
                  setParcelarAlvo(null);
                }}
                className="px-4 py-2 text-sm font-medium bg-[#0F2744] text-white rounded-md hover:bg-[#163357]"
              >
                Confirmar parcelamento
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Acordo Multi-Exercício */}
      {modalAcordo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Acordo de Parcelamento Multi-Exercício
              </h2>
              <button
                type="button"
                onClick={() => setModalAcordo(false)}
                aria-label="Fechar acordo"
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label htmlFor="acordo-assoc" className="block text-xs font-medium text-slate-700 mb-1">
                Associado com débitos em aberto
              </label>
              <select
                id="acordo-assoc"
                value={acordoMatricula}
                onChange={(e) => {
                  const mat = e.target.value;
                  setAcordoMatricula(mat);
                  const ids = state.anuidades
                    .filter((a) => a.matricula === mat && a.saldo > 0 && a.status !== 'Isento')
                    .map((a) => a.id);
                  setAcordoAnuidadeIds(ids);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="">Selecione...</option>
                {state.associados
                  .filter((a) =>
                    state.anuidades.some(
                      (an) => an.matricula === a.matricula && an.saldo > 0 && an.status !== 'Isento'
                    )
                  )
                  .sort((a, b) => a.nomeLiterario.localeCompare(b.nomeLiterario))
                  .map((a) => (
                    <option key={a.matricula} value={a.matricula}>
                      {a.nomeLiterario} ({a.matricula})
                    </option>
                  ))}
              </select>
            </div>

            {anuidadesAbertasAcordo.length > 0 && (
              <div className="space-y-2 border border-slate-200 rounded-md p-3 bg-slate-50">
                <p className="text-xs font-medium text-slate-700">
                  Selecione as anuidades incluídas no acordo:
                </p>
                {anuidadesAbertasAcordo.map((an) => (
                  <label key={an.id} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={acordoAnuidadeIds.includes(an.id)}
                        onChange={(e) => {
                          if (e.target.checked)
                            setAcordoAnuidadeIds((prev) => [...prev, an.id]);
                          else
                            setAcordoAnuidadeIds((prev) => prev.filter((id) => id !== an.id));
                        }}
                      />
                      Exercício {an.exercicio} ({an.status})
                    </span>
                    <span className="font-mono-num font-semibold">{formatBRL(an.saldo)}</span>
                  </label>
                ))}
                <div className="pt-2 border-t border-slate-200 flex justify-between text-xs font-semibold text-slate-900">
                  <span>Total consolidado do acordo:</span>
                  <span className="font-mono-num">{formatBRL(totalAcordoCentavos)}</span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="acordo-qtd" className="block text-xs font-medium text-slate-700 mb-1">
                  Número de parcelas
                </label>
                <input
                  id="acordo-qtd"
                  type="number"
                  min={2}
                  max={24}
                  value={acordoNumParcelas}
                  onChange={(e) => setAcordoNumParcelas(Math.max(2, Number(e.target.value) || 2))}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="acordo-venc" className="block text-xs font-medium text-slate-700 mb-1">
                  1º vencimento
                </label>
                <input
                  id="acordo-venc"
                  type="date"
                  value={acordoPrimeiroVenc}
                  onChange={(e) => setAcordoPrimeiroVenc(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setModalAcordo(false)}
                className="px-4 py-2 text-sm font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={acordoAnuidadeIds.length === 0}
                onClick={() => {
                  criarAcordoMultiExercicio({
                    matricula: acordoMatricula,
                    anuidadeIds: acordoAnuidadeIds,
                    numParcelas: acordoNumParcelas,
                    primeiroVencimento: acordoPrimeiroVenc,
                  });
                  setMensagem(`Acordo consolidado gerado em ${acordoNumParcelas} parcelas.`);
                  setModalAcordo(false);
                }}
                className="px-4 py-2 text-sm font-medium bg-[#0F2744] text-white rounded-md hover:bg-[#163357] disabled:opacity-40"
              >
                Formalizar acordo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmação de Estorno */}
      <ConfirmDialog
        open={Boolean(estornoId)}
        title="Confirmar estorno de pagamento"
        description="Será criado um lançamento inverso no Caixa Geral e o saldo da anuidade será restabelecido, preservando toda a trilha de auditoria."
        confirmLabel="Confirmar estorno"
        variant="danger"
        onCancel={() => setEstornoId(null)}
        onConfirm={() => {
          if (estornoId && motivoEstorno.trim()) {
            estornarPagamento(estornoId, motivoEstorno.trim());
            setEstornoId(null);
            setMensagem('Pagamento estornado com lançamento inverso registrado no caixa.');
          }
        }}
      >
        <div>
          <label htmlFor="motivo-estorno-anuid" className="block text-xs font-medium text-slate-700 mb-1">
            Motivo do estorno *
          </label>
          <input
            id="motivo-estorno-anuid"
            type="text"
            value={motivoEstorno}
            onChange={(e) => setMotivoEstorno(e.target.value)}
            placeholder="Descreva o motivo..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
      </ConfirmDialog>

      <ReciboModal
        open={Boolean(reciboModal)}
        dadosIniciais={reciboModal?.dados || null}
        permitirEdicao={Boolean(reciboModal?.permitirEdicao)}
        onClose={() => setReciboModal(null)}
      />
    </div>
  );
};
