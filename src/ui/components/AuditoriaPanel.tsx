import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Download, FileText, RefreshCw, Search } from 'lucide-react';
import { useAppStore } from '../../data/store';
import { consultarAuditoriaFirestore } from '../../data/firebaseClient';
import { Auditoria } from '../../domain/types';
import {
  filtrarAuditoria,
  FiltrosAuditoria,
  formatarDataHoraBR,
  gerarAuditoriaCSV,
} from '../../domain/auditoriaExport';
import { formatDateBR, hojeISO } from '../../domain/formatters';
import { gerarAuditoriaPDF } from '../../data/pdfGenerators';

const ACOES_CONHECIDAS = [
  'TODAS',
  'BAIXA_PAGAMENTO',
  'CONCILIAR_ANUIDADES_CAIXA',
  'GERAR_LOTE_ANUIDADES_AUTO',
  'GERAR_LOTE_ANUIDADES',
  'ESTORNO',
  'ESTORNO_PAGAMENTO',
  'PARCELAR_ANUIDADE',
  'ACORDO_PARCELAMENTO',
  'CRIAR_LANCAMENTO',
  'EXCLUIR_LANCAMENTO',
  'IMPORTAR_EXTRATO',
  'IMPORTAR_CAIXA_HISTORICO',
  'IMPORTAR_ANUIDADES_FIFO',
  'CRIAR_ASSOCIADO',
  'EDITAR_ASSOCIADO',
  'EXCLUIR_ASSOCIADO',
  'ANONIMIZAR_LGPD',
  'ENVIAR_COBRANCA',
  'VINCULAR_ALIAS',
  'EDITAR_CONFIG_ENTIDADE',
  'EDITAR_CONFIG_EXERCICIO',
  'EDITAR_PLANO_CONTAS',
  'SALVAR_USUARIO',
  'MIGRACAO_NUVEM',
  'DESCARTAR_PENDENCIA_SYNC',
];

const PAGE_SIZE = 100;

export const AuditoriaPanel: React.FC = () => {
  const { state, authState, usuarioAtualLabel } = useAppStore();

  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [acao, setAcao] = useState('TODAS');
  const [usuario, setUsuario] = useState('');
  const [termo, setTermo] = useState('');

  const [carregando, setCarregando] = useState(false);
  const [erroConsulta, setErroConsulta] = useState('');
  const [eventosNuvem, setEventosNuvem] = useState<Auditoria[]>([]);
  const [cursorNuvem, setCursorNuvem] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [temMaisNuvem, setTemMaisNuvem] = useState(false);

  const [limiteLocal, setLimiteLocal] = useState(PAGE_SIZE);

  const modoNuvem = authState.modo === 'firebase' && authState.autorizadoNuvem;

  const filtrosAtuais: FiltrosAuditoria = useMemo(
    () => ({
      dataInicio: dataInicio || undefined,
      dataFim: dataFim || undefined,
      acao: acao !== 'TODAS' ? acao : undefined,
      usuario: usuario.trim() || undefined,
      termo: termo.trim() || undefined,
    }),
    [dataInicio, dataFim, acao, usuario, termo]
  );

  const buscarNuvem = useCallback(
    async (reset: boolean) => {
      if (!modoNuvem) return;
      setCarregando(true);
      setErroConsulta('');
      try {
        const res = await consultarAuditoriaFirestore({
          pageSize: PAGE_SIZE,
          cursor: reset ? null : cursorNuvem,
          filtros: filtrosAtuais,
        });
        setEventosNuvem((prev) => (reset ? res.itens : [...prev, ...res.itens]));
        setCursorNuvem(res.ultimoDoc);
        setTemMaisNuvem(res.temMais);
      } catch (err) {
        setErroConsulta(
          err instanceof Error
            ? `Erro ao consultar trilha no Firestore: ${err.message.slice(0, 180)}`
            : 'Erro ao consultar trilha no Firestore.'
        );
      } finally {
        setCarregando(false);
      }
    },
    [modoNuvem, cursorNuvem, filtrosAtuais]
  );

  useEffect(() => {
    if (modoNuvem) {
      void buscarNuvem(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modoNuvem]);

  const eventosLocaisFiltrados = useMemo(
    () => filtrarAuditoria(state.auditoria, filtrosAtuais),
    [state.auditoria, filtrosAtuais]
  );

  const eventosExibidos = modoNuvem
    ? eventosNuvem
    : eventosLocaisFiltrados.slice(0, limiteLocal);

  const temMais = modoNuvem ? temMaisNuvem : eventosLocaisFiltrados.length > limiteLocal;

  const periodoLabel = useMemo(() => {
    if (dataInicio && dataFim) return `${formatDateBR(dataInicio)} a ${formatDateBR(dataFim)}`;
    if (dataInicio) return `A partir de ${formatDateBR(dataInicio)}`;
    if (dataFim) return `Até ${formatDateBR(dataFim)}`;
    return 'Todo o histórico carregado';
  }, [dataInicio, dataFim]);

  const handleSubmitFiltros = (e: React.FormEvent) => {
    e.preventDefault();
    if (modoNuvem) {
      void buscarNuvem(true);
    } else {
      setLimiteLocal(PAGE_SIZE);
    }
  };

  const handleExportarCSV = () => {
    const listaExport = modoNuvem ? eventosNuvem : eventosLocaisFiltrados;
    const csv = gerarAuditoriaCSV(listaExport);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Auditoria_${state.configEntidade.sigla}_${hojeISO()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportarPDF = () => {
    const listaExport = modoNuvem ? eventosNuvem : eventosLocaisFiltrados;
    gerarAuditoriaPDF({
      eventos: listaExport,
      entidade: state.configEntidade,
      periodoLabel,
      usuarioEmissor: usuarioAtualLabel,
    });
  };

  return (
    <div className="space-y-4">
      {/* Barra de filtros */}
      <form
        onSubmit={handleSubmitFiltros}
        className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#0F2744]">
              Trilha de Auditoria Imutável (LGPD art. 37)
            </h2>
            <p className="text-xs text-slate-500">
              {modoNuvem
                ? 'Consultando diretamente a coleção imutável no Firestore (páginas de 100 eventos).'
                : `Modo local: consultando até ${state.auditoria.length} registro(s) recentes em cache local.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportarCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV (;)
            </button>
            <button
              type="button"
              onClick={handleExportarPDF}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              Exportar PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-1">
          <div>
            <label htmlFor="aud-de" className="block text-[11px] font-medium text-slate-600 mb-1">
              Período de
            </label>
            <input
              id="aud-de"
              type="date"
              value={dataInicio}
              onChange={(e) => setDataInicio(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="aud-ate" className="block text-[11px] font-medium text-slate-600 mb-1">
              Até
            </label>
            <input
              id="aud-ate"
              type="date"
              value={dataFim}
              onChange={(e) => setDataFim(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="aud-acao" className="block text-[11px] font-medium text-slate-600 mb-1">
              Ação
            </label>
            <select
              id="aud-acao"
              value={acao}
              onChange={(e) => setAcao(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              {ACOES_CONHECIDAS.map((a) => (
                <option key={a} value={a}>
                  {a === 'TODAS' ? 'Todas as ações' : a}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="aud-user" className="block text-[11px] font-medium text-slate-600 mb-1">
              Usuário
            </label>
            <input
              id="aud-user"
              type="text"
              placeholder="E-mail ou operador"
              value={usuario}
              onChange={(e) => setUsuario(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="aud-doc" className="block text-[11px] font-medium text-slate-600 mb-1">
              Matrícula / Documento
            </label>
            <input
              id="aud-doc"
              type="text"
              placeholder="Ex.: UBE-0026 ou REC-"
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={carregando}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] disabled:opacity-50"
            >
              {carregando ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              Filtrar
            </button>
          </div>
        </div>

        {erroConsulta && (
          <div className="text-xs text-[#B91C1C] bg-red-50 border border-red-200 rounded px-3 py-2">
            {erroConsulta}
          </div>
        )}
      </form>

      {/* Tabela paginada */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <span>
            Exibindo <strong className="text-slate-900">{eventosExibidos.length}</strong> evento(s)
            {!modoNuvem && ` de ${eventosLocaisFiltrados.length} filtrado(s)`}
          </span>
          <span className="font-mono-num">{periodoLabel}</span>
        </div>
        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase sticky top-0">
              <tr>
                <th className="px-4 py-2.5">Data / Hora</th>
                <th className="px-4 py-2.5">Usuário</th>
                <th className="px-4 py-2.5">Ação</th>
                <th className="px-4 py-2.5">Coleção / Doc</th>
                <th className="px-4 py-2.5">Resumo &amp; Referências</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {eventosExibidos.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    {carregando
                      ? 'Consultando registros de auditoria...'
                      : 'Nenhum evento encontrado para os filtros aplicados.'}
                  </td>
                </tr>
              ) : (
                eventosExibidos.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-mono-num whitespace-nowrap text-slate-700">
                      {formatarDataHoraBR(a.quando)}
                    </td>
                    <td className="px-4 py-2 text-slate-700">{a.quem}</td>
                    <td className="px-4 py-2 font-semibold text-[#0F2744] whitespace-nowrap">
                      {a.acao}
                    </td>
                    <td className="px-4 py-2 font-mono-num text-slate-600">
                      {a.colecao}/{a.docId}
                    </td>
                    <td className="px-4 py-2 text-slate-700">
                      <div>{a.resumo || '—'}</div>
                      {a.refs && (
                        <div className="text-[11px] font-mono-num text-slate-500 mt-0.5">
                          Refs: {a.refs}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {temMais && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-center">
            <button
              type="button"
              disabled={carregando}
              onClick={() => {
                if (modoNuvem) {
                  void buscarNuvem(false);
                } else {
                  setLimiteLocal((prev) => prev + PAGE_SIZE);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-[#0F2744] bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50"
            >
              {carregando && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              Carregar mais ({PAGE_SIZE})
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
