import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { useAppStore } from '../../data/store';
import {
  CentroCustoConfig,
  MetaFomento,
  ParcelaRepasseFomento,
  RubricaFomento,
} from '../../domain/types';
import { formatBRL, formatDateBR, parseValorBR } from '../../domain/formatters';
import {
  gerarRelatorioExecucaoFomento,
  gerarRelatorioMroscCSV,
  RODAPE_LEGAL_MROSC_PADRAO,
} from '../../domain/prestacaoContasMrosc';
import { gerarRelatorioExecucaoFomentoPDF } from '../../data/pdfGenerators';

interface ProjetosFomentoPanelProps {
  exercicioAtivo: number;
  onAbrirDRE: (centroNome: string) => void;
  onNovoLancamentoCentro: (centro: CentroCustoConfig) => void;
  onMensagem?: (msg: string) => void;
}

interface RubricaFormRow {
  id: string;
  nome: string;
  valorPrevistoStr: string;
}

interface ParcelaFormRow {
  numero: number;
  valorStr: string;
  dataPrevista: string;
}

interface CentroFormState {
  id: string;
  isNew: boolean;
  nome: string;
  tipo: 'Institucional' | 'Termo de Fomento';
  contaSegregada: string;
  ativo: boolean;
  numeroTermo: string;
  orgaoConcedente: string;
  objeto: string;
  vigenciaInicio: string;
  vigenciaFim: string;
  valorTotalStr: string;
  contrapartidaStr: string;
  rodapeLegalMrosc: string;
  rubricas: RubricaFormRow[];
  metas: MetaFomento[];
  parcelasRepasse: ParcelaFormRow[];
}

function centavosParaInput(val?: number): string {
  if (val === undefined || val === null) return '';
  return (val / 100).toFixed(2).replace('.', ',');
}

function criarFormDeCentro(
  centro: CentroCustoConfig,
  rodapePadrao: string,
  isNew = false
): CentroFormState {
  return {
    id: centro.id,
    isNew,
    nome: centro.nome,
    tipo: centro.tipo,
    contaSegregada: centro.contaSegregada || '',
    ativo: centro.ativo,
    numeroTermo: centro.numeroTermo || '',
    orgaoConcedente: centro.orgaoConcedente || '',
    objeto: centro.objeto || '',
    vigenciaInicio: centro.vigenciaInicio || '',
    vigenciaFim: centro.vigenciaFim || '',
    valorTotalStr: centavosParaInput(centro.valorTotal),
    contrapartidaStr: centavosParaInput(centro.contrapartida),
    rodapeLegalMrosc: centro.rodapeLegalMrosc || rodapePadrao || RODAPE_LEGAL_MROSC_PADRAO,
    rubricas: (centro.rubricas || []).map((r) => ({
      id: r.id,
      nome: r.nome,
      valorPrevistoStr: centavosParaInput(r.valorPrevisto),
    })),
    metas: (centro.metas || []).map((m) => ({ ...m })),
    parcelasRepasse: (centro.parcelasRepasse || []).map((p) => ({
      numero: p.numero,
      valorStr: centavosParaInput(p.valor),
      dataPrevista: p.dataPrevista,
    })),
  };
}

export const ProjetosFomentoPanel: React.FC<ProjetosFomentoPanelProps> = ({
  exercicioAtivo,
  onAbrirDRE,
  onNovoLancamentoCentro,
  onMensagem,
}) => {
  const { state, podeEscrever, isAdmin, salvarConfigEntidade, usuarioAtualLabel } = useAppStore();

  const [centroRelatorioId, setCentroRelatorioId] = useState<string | null>(null);
  const [periodoInicio, setPeriodoInicio] = useState<string>('');
  const [periodoFim, setPeriodoFim] = useState<string>('');
  const [saldoExtratoStr, setSaldoExtratoStr] = useState<string>('');

  // Editor de Termo de Fomento (somente admin)
  const [formEdit, setFormEdit] = useState<CentroFormState | null>(null);
  const [erroForm, setErroForm] = useState('');

  // Edição inline de realizado/justificativa das metas na tela do relatório
  const [metasDraft, setMetasDraft] = useState<Record<string, { realizado: string; justificativa: string }>>({});

  const rodapePadrao =
    state.configEntidade.rodapeLegalMroscPadrao || RODAPE_LEGAL_MROSC_PADRAO;

  const contasLista = useMemo(
    () => state.configEntidade.contasBancarias.map((c) => c.nome),
    [state.configEntidade.contasBancarias]
  );

  const resumoProjetos = useMemo(() => {
    const anoKey = String(exercicioAtivo);
    return state.configEntidade.centrosCusto.map((cc) => {
      const lancs = state.lancamentos.filter(
        (l) => l.centroCusto === cc.nome && Number(l.data.slice(0, 4)) === exercicioAtivo
      );
      const entradas = lancs
        .filter((l) => l.tipo === 'Entrada')
        .reduce((acc, l) => acc + l.valor, 0);
      const saidas = lancs.filter((l) => l.tipo === 'Saída').reduce((acc, l) => acc + l.valor, 0);
      const contaSeg = state.configEntidade.contasBancarias.find(
        (c) => c.nome === cc.contaSegregada || c.centroCustoVinculado === cc.nome
      );
      const saldoInicial =
        cc.tipo === 'Institucional'
          ? state.configEntidade.saldosAbertura[anoKey] ?? 0
          : contaSeg?.saldoAberturaPorAno[anoKey] ?? 0;
      return {
        centro: cc,
        contaVinculada:
          contaSeg?.nome ||
          cc.contaSegregada ||
          'Contas Institucionais (CC BB / Aplicação / Espécie)',
        saldoInicial,
        entradas,
        saidas,
        saldoAtual: saldoInicial + entradas - saidas,
        quantidade: lancs.length,
      };
    });
  }, [state.configEntidade, state.lancamentos, exercicioAtivo]);

  const centroRelatorio = useMemo(
    () => state.configEntidade.centrosCusto.find((c) => c.id === centroRelatorioId) || null,
    [state.configEntidade.centrosCusto, centroRelatorioId]
  );

  const abrirRelatorio = (cc: CentroCustoConfig) => {
    setCentroRelatorioId(cc.id);
    setPeriodoInicio(cc.vigenciaInicio || `${exercicioAtivo}-01-01`);
    setPeriodoFim(cc.vigenciaFim || `${exercicioAtivo}-12-31`);
    setSaldoExtratoStr('');
    const draft: Record<string, { realizado: string; justificativa: string }> = {};
    (cc.metas || []).forEach((m) => {
      draft[m.id] = { realizado: m.realizado || '', justificativa: m.justificativa || '' };
    });
    setMetasDraft(draft);
  };

  const relatorio = useMemo(() => {
    if (!centroRelatorio) return null;
    const anoRef = periodoInicio ? periodoInicio.slice(0, 4) : String(exercicioAtivo);
    const contaSeg = state.configEntidade.contasBancarias.find(
      (c) =>
        c.nome === centroRelatorio.contaSegregada ||
        c.centroCustoVinculado === centroRelatorio.nome
    );
    const saldoInicialCentavos = contaSeg?.saldoAberturaPorAno[anoRef] ?? 0;

    let saldoExtratoInformadoCentavos: number | null = null;
    if (saldoExtratoStr.trim() !== '') {
      const parsed = parseValorBR(saldoExtratoStr);
      saldoExtratoInformadoCentavos = parsed.centavos;
    }

    return gerarRelatorioExecucaoFomento(centroRelatorio, state.lancamentos, {
      inicio: periodoInicio || undefined,
      fim: periodoFim || undefined,
      saldoInicialCentavos,
      saldoExtratoInformadoCentavos,
      rodapeLegal: centroRelatorio.rodapeLegalMrosc || rodapePadrao,
    });
  }, [
    centroRelatorio,
    state.lancamentos,
    state.configEntidade.contasBancarias,
    periodoInicio,
    periodoFim,
    saldoExtratoStr,
    exercicioAtivo,
    rodapePadrao,
  ]);

  const abrirNovoTermo = () => {
    const novoCentro: CentroCustoConfig = {
      id: `cc_fomento_${Date.now().toString(36)}`,
      nome: '',
      tipo: 'Termo de Fomento',
      contaSegregada: '',
      ativo: true,
      vigenciaInicio: `${exercicioAtivo}-01-01`,
      vigenciaFim: `${exercicioAtivo}-12-31`,
      rubricas: [],
      metas: [],
      parcelasRepasse: [],
      rodapeLegalMrosc: rodapePadrao,
    };
    setErroForm('');
    setFormEdit(criarFormDeCentro(novoCentro, rodapePadrao, true));
  };

  const abrirEditorCentro = (cc: CentroCustoConfig) => {
    setErroForm('');
    setFormEdit(criarFormDeCentro(cc, rodapePadrao, false));
  };

  const handleSalvarForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formEdit || !isAdmin) return;
    if (!formEdit.nome.trim()) {
      setErroForm('Informe o nome do projeto / centro de custo.');
      return;
    }

    const rubricas: RubricaFomento[] = formEdit.rubricas
      .filter((r) => r.nome.trim())
      .map((r) => ({
        id: r.id,
        nome: r.nome.trim(),
        valorPrevisto: Math.max(0, parseValorBR(r.valorPrevistoStr).centavos),
      }));

    const metas: MetaFomento[] = formEdit.metas
      .filter((m) => m.descricao.trim())
      .map((m) => ({
        id: m.id,
        descricao: m.descricao.trim(),
        indicador: m.indicador.trim(),
        previsto: m.previsto.trim(),
        realizado: m.realizado?.trim() || undefined,
        justificativa: m.justificativa?.trim() || undefined,
      }));

    const parcelasRepasse: ParcelaRepasseFomento[] = formEdit.parcelasRepasse
      .filter((p) => p.dataPrevista || parseValorBR(p.valorStr).centavos > 0)
      .map((p, idx) => ({
        numero: p.numero || idx + 1,
        valor: Math.max(0, parseValorBR(p.valorStr).centavos),
        dataPrevista: p.dataPrevista,
      }));

    const valorTotal = formEdit.valorTotalStr.trim()
      ? Math.max(0, parseValorBR(formEdit.valorTotalStr).centavos)
      : undefined;
    const contrapartida = formEdit.contrapartidaStr.trim()
      ? Math.max(0, parseValorBR(formEdit.contrapartidaStr).centavos)
      : undefined;

    const updatedCentro: CentroCustoConfig = {
      id: formEdit.id,
      nome: formEdit.nome.trim(),
      tipo: formEdit.tipo,
      contaSegregada: formEdit.contaSegregada.trim() || undefined,
      ativo: formEdit.ativo,
      numeroTermo: formEdit.numeroTermo.trim() || undefined,
      orgaoConcedente: formEdit.orgaoConcedente.trim() || undefined,
      objeto: formEdit.objeto.trim() || undefined,
      vigenciaInicio: formEdit.vigenciaInicio || undefined,
      vigenciaFim: formEdit.vigenciaFim || undefined,
      valorTotal,
      contrapartida,
      rubricas: rubricas.length > 0 ? rubricas : undefined,
      metas: metas.length > 0 ? metas : undefined,
      parcelasRepasse: parcelasRepasse.length > 0 ? parcelasRepasse : undefined,
      rodapeLegalMrosc: formEdit.rodapeLegalMrosc.trim() || undefined,
    };

    const nextCentros = formEdit.isNew
      ? [...state.configEntidade.centrosCusto, updatedCentro]
      : state.configEntidade.centrosCusto.map((c) =>
          c.id === updatedCentro.id ? updatedCentro : c
        );

    salvarConfigEntidade({
      ...state.configEntidade,
      centrosCusto: nextCentros,
    });

    setFormEdit(null);
    onMensagem?.(`Dados do projeto "${updatedCentro.nome}" salvos com sucesso.`);
  };

  const handleSalvarMetasRealizado = () => {
    if (!centroRelatorio || !isAdmin) return;
    const novasMetas: MetaFomento[] = (centroRelatorio.metas || []).map((m) => ({
      ...m,
      realizado: metasDraft[m.id]?.realizado?.trim() || undefined,
      justificativa: metasDraft[m.id]?.justificativa?.trim() || undefined,
    }));
    const nextCentros = state.configEntidade.centrosCusto.map((c) =>
      c.id === centroRelatorio.id ? { ...c, metas: novasMetas } : c
    );
    salvarConfigEntidade({
      ...state.configEntidade,
      centrosCusto: nextCentros,
    });
    onMensagem?.(`Execução do objeto (metas) de "${centroRelatorio.nome}" atualizada.`);
  };

  const handleExportarCSV = () => {
    if (!relatorio) return;
    const csv = gerarRelatorioMroscCSV(relatorio);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = relatorio.centro.nome.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 32);
    a.download = `Prestacao_Contas_MROSC_${slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // MODO RELATÓRIO MROSC DETALHADO
  if (centroRelatorio && relatorio) {
    return (
      <div className="space-y-5">
        {/* Barra superior do relatório */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCentroRelatorioId(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Voltar aos Projetos
              </button>
              <div>
                <h2 className="text-base font-bold text-[#0F2744]">
                  Prestação de Contas MROSC — {centroRelatorio.nome}
                </h2>
                <p className="text-xs text-slate-500">
                  Termo nº {centroRelatorio.numeroTermo || 'Não informado'} • Órgão Concedente:{' '}
                  {centroRelatorio.orgaoConcedente || 'Não informado'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => abrirEditorCentro(centroRelatorio)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Editar Termo
                </button>
              )}
              <button
                type="button"
                onClick={handleExportarCSV}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar CSV (;)
              </button>
              <button
                type="button"
                onClick={() =>
                  gerarRelatorioExecucaoFomentoPDF(relatorio, state.configEntidade, usuarioAtualLabel)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
              >
                <FileText className="w-3.5 h-3.5" />
                Exportar PDF
              </button>
            </div>
          </div>

          {/* Filtros do período e saldo do extrato */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Período — Início
              </label>
              <input
                type="date"
                value={periodoInicio}
                onChange={(e) => setPeriodoInicio(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Período — Fim
              </label>
              <input
                type="date"
                value={periodoFim}
                onChange={(e) => setPeriodoFim(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Saldo informado do extrato bancário (R$)
              </label>
              <input
                type="text"
                placeholder="Ex: 12.500,00"
                value={saldoExtratoStr}
                onChange={(e) => setSaldoExtratoStr(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md font-mono-num"
              />
            </div>
          </div>

          {centroRelatorio.objeto && (
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
              <strong className="text-slate-800">Objeto:</strong> {centroRelatorio.objeto} •{' '}
              <strong className="text-slate-800">Vigência:</strong>{' '}
              {formatDateBR(centroRelatorio.vigenciaInicio)} a{' '}
              {formatDateBR(centroRelatorio.vigenciaFim)} •{' '}
              <strong className="text-slate-800">Conta Específica:</strong>{' '}
              {relatorio.conciliacaoConta.contaEspecifica}
            </div>
          )}
        </div>

        {/* (e) Alertas automáticos */}
        {relatorio.alertas.length > 0 ? (
          <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              Alertas Automáticos de Conformidade MROSC ({relatorio.alertas.length})
            </div>
            <ul className="space-y-1.5 text-xs">
              {relatorio.alertas.map((al, idx) => (
                <li
                  key={`${al.tipo}_${idx}`}
                  className={`flex items-start gap-2 px-2.5 py-1.5 rounded border ${
                    al.severidade === 'alta'
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : 'bg-white border-amber-200 text-amber-900'
                  }`}
                >
                  <span className="font-bold uppercase tracking-wide shrink-0">
                    [{al.severidade === 'alta' ? 'ALTO' : 'MÉDIO'}]
                  </span>
                  <span>{al.mensagem}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 flex items-center gap-2 text-sm text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              Nenhuma inconsistência automática detectada nos lançamentos deste Termo de Fomento no
              período selecionado.
            </span>
          </div>
        )}

        {/* (a) Resumo Financeiro */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-bold text-[#0F2744]">1. Resumo Financeiro</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="border border-slate-200 rounded-md p-3">
              <div className="text-[11px] text-slate-500 uppercase">Recursos Previstos</div>
              <div className="text-base font-bold font-mono-num text-slate-900 mt-0.5">
                {formatBRL(relatorio.resumo.valorPrevistoTotal)}
              </div>
              {relatorio.resumo.contrapartidaPrevista > 0 && (
                <div className="text-[11px] text-slate-500">
                  Contrapartida: {formatBRL(relatorio.resumo.contrapartidaPrevista)}
                </div>
              )}
            </div>
            <div className="border border-slate-200 rounded-md p-3">
              <div className="text-[11px] text-slate-500 uppercase">Repasses Recebidos</div>
              <div className="text-base font-bold font-mono-num text-[#047857] mt-0.5">
                {formatBRL(relatorio.resumo.repassesRecebidos)}
              </div>
              <div className="text-[11px] text-slate-500">
                Rendimentos: {formatBRL(relatorio.resumo.rendimentosAplicacao)}
              </div>
            </div>
            <div className="border border-slate-200 rounded-md p-3">
              <div className="text-[11px] text-slate-500 uppercase">Despesas Pagas</div>
              <div className="text-base font-bold font-mono-num text-[#B91C1C] mt-0.5">
                {formatBRL(relatorio.resumo.despesasPagas)}
              </div>
              {relatorio.resumo.despesasSemRubrica > 0 && (
                <div className="text-[11px] text-amber-700 font-medium">
                  Sem rubrica: {formatBRL(relatorio.resumo.despesasSemRubrica)}
                </div>
              )}
            </div>
            <div className="border border-slate-200 rounded-md p-3 bg-slate-50">
              <div className="text-[11px] text-slate-500 uppercase">Saldo Atual / A Devolver</div>
              <div className="text-base font-bold font-mono-num text-[#0F2744] mt-0.5">
                {formatBRL(relatorio.resumo.saldoAtual)}
              </div>
              <div className="text-[11px] text-slate-600">
                A devolver ao fim: {formatBRL(relatorio.resumo.saldoADevolver)}
              </div>
            </div>
          </div>
        </div>

        {/* (b) Execução por rubrica */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0F2744]">
              2. Execução por Rubrica do Plano de Trabalho
            </h3>
            <span className="text-xs text-slate-500">
              {relatorio.execucaoRubricas.length} rubrica(s) prevista(s)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Rubrica</th>
                  <th className="px-4 py-2.5 text-right">Previsto</th>
                  <th className="px-4 py-2.5 text-right">Executado</th>
                  <th className="px-4 py-2.5 text-right">Saldo</th>
                  <th className="px-4 py-2.5 text-right">% Exec.</th>
                  <th className="px-4 py-2.5">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {relatorio.execucaoRubricas.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500 text-xs">
                      Nenhuma rubrica cadastrada neste Termo de Fomento.{' '}
                      {isAdmin && 'Clique em "Editar Termo" para cadastrar o Plano de Trabalho.'}
                    </td>
                  </tr>
                ) : (
                  relatorio.execucaoRubricas.map((r) => (
                    <tr key={r.id} className={r.estourada ? 'bg-red-50/70' : ''}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{r.nome}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num">
                        {formatBRL(r.previsto)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num font-semibold">
                        {formatBRL(r.executado)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono-num font-semibold ${
                          r.saldo < 0 ? 'text-[#B91C1C]' : 'text-[#047857]'
                        }`}
                      >
                        {formatBRL(r.saldo)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono-num font-semibold ${
                          r.estourada ? 'text-[#B91C1C]' : 'text-slate-700'
                        }`}
                      >
                        {r.percentualExecutado.toFixed(1).replace('.', ',')}%
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {r.estourada ? (
                          <span className="font-bold text-[#B91C1C]">
                            Acima de 100% — requer aditivo/autorização
                          </span>
                        ) : (
                          <span className="text-[#047857] font-medium">Regular</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
                {relatorio.resumo.despesasSemRubrica > 0 && (
                  <tr className="bg-amber-50/70">
                    <td className="px-4 py-2.5 font-medium text-amber-900">
                      Despesas sem rubrica vinculada
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-slate-400">—</td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-amber-900">
                      {formatBRL(relatorio.resumo.despesasSemRubrica)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-amber-900">
                      {formatBRL(-relatorio.resumo.despesasSemRubrica)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-400">—</td>
                    <td className="px-4 py-2.5 text-xs font-semibold text-amber-800">
                      Pendente de classificação
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* (c) Relação de pagamentos */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0F2744]">3. Relação de Pagamentos</h3>
            <span className="text-xs text-slate-500">
              {relatorio.relacaoPagamentos.length} pagamento(s) no período
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Data</th>
                  <th className="px-3 py-2.5">Favorecido</th>
                  <th className="px-3 py-2.5">CPF/CNPJ</th>
                  <th className="px-3 py-2.5">Doc. Fiscal</th>
                  <th className="px-3 py-2.5">Rubrica</th>
                  <th className="px-3 py-2.5">Histórico</th>
                  <th className="px-3 py-2.5 text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {relatorio.relacaoPagamentos.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      Nenhum pagamento (saída) registrado para este Termo de Fomento no período.
                    </td>
                  </tr>
                ) : (
                  relatorio.relacaoPagamentos.map((p) => (
                    <tr key={p.lancamentoId} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-mono-num whitespace-nowrap">
                        {formatDateBR(p.data)}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900">{p.favorecido}</td>
                      <td className="px-3 py-2 font-mono-num text-slate-600">{p.cpfCnpj}</td>
                      <td className="px-3 py-2 font-mono-num text-slate-700">
                        {p.documentoFiscal}
                      </td>
                      <td className="px-3 py-2 text-slate-700">{p.rubricaNome}</td>
                      <td className="px-3 py-2 text-slate-700 max-w-xs truncate" title={p.historico}>
                        {p.historico}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num font-semibold text-[#B91C1C] whitespace-nowrap">
                        {formatBRL(p.valor)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* (d) Conciliação da conta específica */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#0F2744]">
              4. Conciliação da Conta Específica ({relatorio.conciliacaoConta.contaEspecifica})
            </h3>
            {relatorio.conciliacaoConta.conciliada !== null && (
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded ${
                  relatorio.conciliacaoConta.conciliada
                    ? 'bg-emerald-50 text-[#047857] border border-emerald-200'
                    : 'bg-red-50 text-[#B91C1C] border border-red-200'
                }`}
              >
                {relatorio.conciliacaoConta.conciliada
                  ? 'Conciliada (Diferença R$ 0,00)'
                  : `Divergência de ${formatBRL(relatorio.conciliacaoConta.diferenca || 0)}`}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
            <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
              <div className="text-slate-500">Saldo Inicial</div>
              <div className="font-mono-num font-bold text-slate-800 mt-0.5">
                {formatBRL(relatorio.conciliacaoConta.saldoInicial)}
              </div>
            </div>
            <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
              <div className="text-slate-500">(+) Entradas</div>
              <div className="font-mono-num font-bold text-[#047857] mt-0.5">
                {formatBRL(relatorio.conciliacaoConta.entradas)}
              </div>
            </div>
            <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
              <div className="text-slate-500">(-) Saídas</div>
              <div className="font-mono-num font-bold text-[#B91C1C] mt-0.5">
                {formatBRL(relatorio.conciliacaoConta.saidas)}
              </div>
            </div>
            <div className="p-2.5 bg-slate-100 rounded border border-slate-300">
              <div className="text-slate-600 font-medium">(=) Saldo Calculado</div>
              <div className="font-mono-num font-bold text-[#0F2744] mt-0.5">
                {formatBRL(relatorio.conciliacaoConta.saldoFinalCalculado)}
              </div>
            </div>
            <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
              <div className="text-slate-500">Saldo do Extrato</div>
              <div className="font-mono-num font-bold text-slate-800 mt-0.5">
                {relatorio.conciliacaoConta.saldoExtratoInformado !== null
                  ? formatBRL(relatorio.conciliacaoConta.saldoExtratoInformado)
                  : 'Não informado'}
              </div>
            </div>
            <div
              className={`p-2.5 rounded border ${
                relatorio.conciliacaoConta.diferenca === 0
                  ? 'bg-emerald-50 border-emerald-200'
                  : relatorio.conciliacaoConta.diferenca !== null
                  ? 'bg-red-50 border-red-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="text-slate-600">Diferença</div>
              <div
                className={`font-mono-num font-bold mt-0.5 ${
                  relatorio.conciliacaoConta.diferenca === 0
                    ? 'text-[#047857]'
                    : relatorio.conciliacaoConta.diferenca !== null
                    ? 'text-[#B91C1C]'
                    : 'text-slate-400'
                }`}
              >
                {relatorio.conciliacaoConta.diferenca !== null
                  ? formatBRL(relatorio.conciliacaoConta.diferenca)
                  : '—'}
              </div>
            </div>
          </div>
        </div>

        {/* (f) Execução do Objeto (Metas) */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0F2744]">
              5. Execução do Objeto (Metas do Plano de Trabalho)
            </h3>
            {isAdmin && relatorio.execucaoObjeto.length > 0 && (
              <button
                type="button"
                onClick={handleSalvarMetasRealizado}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
              >
                <Save className="w-3.5 h-3.5" />
                Salvar Metas Realizadas
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Meta / Ação</th>
                  <th className="px-3 py-2.5">Indicador</th>
                  <th className="px-3 py-2.5">Previsto</th>
                  <th className="px-3 py-2.5">Realizado</th>
                  <th className="px-3 py-2.5">Justificativa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {relatorio.execucaoObjeto.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                      Nenhuma meta cadastrada neste Termo de Fomento.
                    </td>
                  </tr>
                ) : (
                  relatorio.execucaoObjeto.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-2 font-medium text-slate-900">{m.descricao}</td>
                      <td className="px-3 py-2 text-slate-700">{m.indicador}</td>
                      <td className="px-3 py-2 text-slate-700">{m.previsto}</td>
                      <td className="px-3 py-2">
                        {isAdmin ? (
                          <input
                            type="text"
                            value={metasDraft[m.id]?.realizado ?? m.realizado ?? ''}
                            onChange={(e) =>
                              setMetasDraft((prev) => ({
                                ...prev,
                                [m.id]: {
                                  realizado: e.target.value,
                                  justificativa: prev[m.id]?.justificativa ?? m.justificativa ?? '',
                                },
                              }))
                            }
                            placeholder="Informar realizado"
                            className="w-full px-2 py-1 text-xs border border-slate-300 rounded"
                          />
                        ) : (
                          m.realizado || '—'
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {isAdmin ? (
                          <input
                            type="text"
                            value={metasDraft[m.id]?.justificativa ?? m.justificativa ?? ''}
                            onChange={(e) =>
                              setMetasDraft((prev) => ({
                                ...prev,
                                [m.id]: {
                                  realizado: prev[m.id]?.realizado ?? m.realizado ?? '',
                                  justificativa: e.target.value,
                                },
                              }))
                            }
                            placeholder="Justificativa / evidências"
                            className="w-full px-2 py-1 text-xs border border-slate-300 rounded"
                          />
                        ) : (
                          m.justificativa || '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Rodapé legal configurável */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-600">
          <strong className="text-slate-800">Base legal:</strong> {relatorio.rodapeLegal}
        </div>
      </div>
    );
  }

  // MODO LISTA DE PROJETOS / TERMOS DE FOMENTO
  return (
    <div className="space-y-4">
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-slate-700 max-w-3xl">
          <strong className="text-[#0F2744]">
            Segregação Contábil (MROSC — Lei nº 13.019/2014, art. 51):
          </strong>{' '}
          Recursos de Termos de Fomento e editais culturais são movimentados em conta bancária
          específica e centro de custo próprio, jamais misturados ao saldo institucional da UBE-MS.
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={abrirNovoTermo}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] shrink-0"
          >
            <Plus className="w-4 h-4" />
            Novo Termo de Fomento
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {resumoProjetos.map((rp) => {
          const isFomento = rp.centro.tipo === 'Termo de Fomento';
          return (
            <div
              key={rp.centro.id}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {rp.centro.tipo}
                    {rp.centro.numeroTermo ? ` • Termo nº ${rp.centro.numeroTermo}` : ''}
                  </div>
                  <h3 className="text-base font-bold text-[#0F2744] mt-0.5">{rp.centro.nome}</h3>
                  <div className="text-xs text-slate-500 mt-0.5">{rp.contaVinculada}</div>
                  {isFomento && (rp.centro.orgaoConcedente || rp.centro.vigenciaInicio) && (
                    <div className="text-xs text-slate-600 mt-1">
                      {rp.centro.orgaoConcedente && (
                        <span>Concedente: {rp.centro.orgaoConcedente}</span>
                      )}
                      {rp.centro.orgaoConcedente && rp.centro.vigenciaInicio && ' • '}
                      {rp.centro.vigenciaInicio && (
                        <span>
                          Vigência: {formatDateBR(rp.centro.vigenciaInicio)} a{' '}
                          {formatDateBR(rp.centro.vigenciaFim)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <span className="text-xs font-mono-num font-semibold text-slate-600 shrink-0">
                  {rp.quantidade} lanç.
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <div className="text-[11px] text-slate-500">Saldo Abertura</div>
                  <div className="text-sm font-bold font-mono-num text-slate-800">
                    {formatBRL(rp.saldoInicial)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Entradas</div>
                  <div className="text-sm font-bold font-mono-num text-[#047857]">
                    {formatBRL(rp.entradas)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Saídas</div>
                  <div className="text-sm font-bold font-mono-num text-[#B91C1C]">
                    {formatBRL(rp.saidas)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Saldo Segregado</div>
                  <div className="text-sm font-bold font-mono-num text-[#0F2744]">
                    {formatBRL(rp.saldoAtual)}
                  </div>
                </div>
              </div>

              {isFomento && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-3 py-1.5">
                  <span>
                    Previsto:{' '}
                    <strong className="font-mono-num text-slate-800">
                      {rp.centro.valorTotal !== undefined ? formatBRL(rp.centro.valorTotal) : '—'}
                    </strong>
                  </span>
                  <span>•</span>
                  <span>
                    Rubricas: <strong>{rp.centro.rubricas?.length || 0}</strong>
                  </span>
                  <span>•</span>
                  <span>
                    Metas: <strong>{rp.centro.metas?.length || 0}</strong>
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-3">
                  {isFomento && (
                    <button
                      type="button"
                      onClick={() => abrirRelatorio(rp.centro)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2744] rounded hover:bg-[#193B63]"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Relatório MROSC
                    </button>
                  )}
                  {isFomento && isAdmin && (
                    <button
                      type="button"
                      onClick={() => abrirEditorCentro(rp.centro)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar Termo / Plano de Trabalho
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onAbrirDRE(rp.centro.nome)}
                    className="text-xs font-semibold text-[#0F2744] hover:underline"
                  >
                    Abrir Demonstrativo Mensal →
                  </button>
                </div>

                {podeEscrever && (
                  <button
                    type="button"
                    onClick={() => onNovoLancamentoCentro(rp.centro)}
                    className="text-xs font-semibold text-[#047857] hover:underline"
                  >
                    + Lançar neste centro
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Editor de Termo de Fomento (somente admin) */}
      {formEdit && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-lg border border-slate-200 max-w-3xl w-full max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-[#0F2744]">
                  {formEdit.isNew
                    ? 'Novo Termo de Fomento (MROSC)'
                    : `Editar Termo / Plano de Trabalho — ${formEdit.nome}`}
                </h3>
                <p className="text-xs text-slate-500">
                  Dados do instrumento de parceria, rubricas previstas, metas e parcelas de repasse.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormEdit(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarForm} className="overflow-y-auto p-5 space-y-5">
              {erroForm && (
                <div className="px-3 py-2 text-xs text-red-800 bg-red-50 border border-red-200 rounded">
                  {erroForm}
                </div>
              )}

              {/* Dados básicos do Termo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nome do Projeto / Centro de Custo *
                  </label>
                  <input
                    type="text"
                    required
                    value={formEdit.nome}
                    onChange={(e) => setFormEdit({ ...formEdit, nome: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Conta Bancária Específica (art. 51)
                  </label>
                  <select
                    value={formEdit.contaSegregada}
                    onChange={(e) => setFormEdit({ ...formEdit, contaSegregada: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">— Selecionar conta específica —</option>
                    {contasLista.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Número do Termo
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Termo de Fomento nº 012/2026"
                    value={formEdit.numeroTermo}
                    onChange={(e) => setFormEdit({ ...formEdit, numeroTermo: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Órgão Concedente
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: SECTUR / FCMS / Prefeitura de Campo Grande"
                    value={formEdit.orgaoConcedente}
                    onChange={(e) => setFormEdit({ ...formEdit, orgaoConcedente: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Objeto da Parceria
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Descrição do objeto conforme Plano de Trabalho..."
                    value={formEdit.objeto}
                    onChange={(e) => setFormEdit({ ...formEdit, objeto: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Vigência — Início
                  </label>
                  <input
                    type="date"
                    value={formEdit.vigenciaInicio}
                    onChange={(e) => setFormEdit({ ...formEdit, vigenciaInicio: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Vigência — Fim
                  </label>
                  <input
                    type="date"
                    value={formEdit.vigenciaFim}
                    onChange={(e) => setFormEdit({ ...formEdit, vigenciaFim: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Valor Total Previsto (R$)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: 50.000,00"
                    value={formEdit.valorTotalStr}
                    onChange={(e) => setFormEdit({ ...formEdit, valorTotalStr: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Contrapartida (R$, opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: 0,00"
                    value={formEdit.contrapartidaStr}
                    onChange={(e) => setFormEdit({ ...formEdit, contrapartidaStr: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono-num"
                  />
                </div>
              </div>

              {/* Rubricas do Plano de Trabalho */}
              <div className="space-y-2 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[#0F2744]">
                    Rubricas do Plano de Trabalho
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      setFormEdit({
                        ...formEdit,
                        rubricas: [
                          ...formEdit.rubricas,
                          {
                            id: `rub_${Date.now().toString(36)}_${formEdit.rubricas.length + 1}`,
                            nome: '',
                            valorPrevistoStr: '',
                          },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F2744] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar rubrica
                  </button>
                </div>
                {formEdit.rubricas.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhuma rubrica cadastrada ainda.</p>
                ) : (
                  <div className="space-y-2">
                    {formEdit.rubricas.map((rub, idx) => (
                      <div key={rub.id} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          placeholder="Nome da rubrica (ex: Serviços gráficos / Impressão)"
                          value={rub.nome}
                          onChange={(e) =>
                            setFormEdit({
                              ...formEdit,
                              rubricas: formEdit.rubricas.map((x, i) =>
                                i === idx ? { ...x, nome: e.target.value } : x
                              ),
                            })
                          }
                          className="col-span-7 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                        />
                        <input
                          type="text"
                          placeholder="Previsto (R$)"
                          value={rub.valorPrevistoStr}
                          onChange={(e) =>
                            setFormEdit({
                              ...formEdit,
                              rubricas: formEdit.rubricas.map((x, i) =>
                                i === idx ? { ...x, valorPrevistoStr: e.target.value } : x
                              ),
                            })
                          }
                          className="col-span-4 px-2.5 py-1.5 text-xs border border-slate-300 rounded font-mono-num"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setFormEdit({
                              ...formEdit,
                              rubricas: formEdit.rubricas.filter((_, i) => i !== idx),
                            })
                          }
                          className="col-span-1 p-1.5 text-slate-400 hover:text-red-600"
                          title="Remover rubrica"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Metas do Objeto */}
              <div className="space-y-2 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[#0F2744]">
                    Metas do Objeto (Execução Física)
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      setFormEdit({
                        ...formEdit,
                        metas: [
                          ...formEdit.metas,
                          {
                            id: `meta_${Date.now().toString(36)}_${formEdit.metas.length + 1}`,
                            descricao: '',
                            indicador: '',
                            previsto: '',
                            realizado: '',
                            justificativa: '',
                          },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F2744] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar meta
                  </button>
                </div>
                {formEdit.metas.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhuma meta cadastrada ainda.</p>
                ) : (
                  <div className="space-y-3">
                    {formEdit.metas.map((meta, idx) => (
                      <div
                        key={meta.id}
                        className="p-3 border border-slate-200 rounded-md bg-slate-50/50 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Descrição da meta"
                            value={meta.descricao}
                            onChange={(e) =>
                              setFormEdit({
                                ...formEdit,
                                metas: formEdit.metas.map((x, i) =>
                                  i === idx ? { ...x, descricao: e.target.value } : x
                                ),
                              })
                            }
                            className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setFormEdit({
                                ...formEdit,
                                metas: formEdit.metas.filter((_, i) => i !== idx),
                              })
                            }
                            className="p-1 text-slate-400 hover:text-red-600"
                            title="Remover meta"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            placeholder="Indicador (ex: Exemplares)"
                            value={meta.indicador}
                            onChange={(e) =>
                              setFormEdit({
                                ...formEdit,
                                metas: formEdit.metas.map((x, i) =>
                                  i === idx ? { ...x, indicador: e.target.value } : x
                                ),
                              })
                            }
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                          />
                          <input
                            type="text"
                            placeholder="Previsto (ex: 500 un.)"
                            value={meta.previsto}
                            onChange={(e) =>
                              setFormEdit({
                                ...formEdit,
                                metas: formEdit.metas.map((x, i) =>
                                  i === idx ? { ...x, previsto: e.target.value } : x
                                ),
                              })
                            }
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                          />
                          <input
                            type="text"
                            placeholder="Realizado"
                            value={meta.realizado || ''}
                            onChange={(e) =>
                              setFormEdit({
                                ...formEdit,
                                metas: formEdit.metas.map((x, i) =>
                                  i === idx ? { ...x, realizado: e.target.value } : x
                                ),
                              })
                            }
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                          />
                        </div>
                        <input
                          type="text"
                          placeholder="Justificativa / evidências (opcional)"
                          value={meta.justificativa || ''}
                          onChange={(e) =>
                            setFormEdit({
                              ...formEdit,
                              metas: formEdit.metas.map((x, i) =>
                                i === idx ? { ...x, justificativa: e.target.value } : x
                              ),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Parcelas de repasse */}
              <div className="space-y-2 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[#0F2744]">
                    Cronograma de Parcelas de Repasse
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      setFormEdit({
                        ...formEdit,
                        parcelasRepasse: [
                          ...formEdit.parcelasRepasse,
                          {
                            numero: formEdit.parcelasRepasse.length + 1,
                            valorStr: '',
                            dataPrevista: '',
                          },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F2744] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar parcela
                  </button>
                </div>
                {formEdit.parcelasRepasse.length > 0 && (
                  <div className="space-y-2">
                    {formEdit.parcelasRepasse.map((p, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <span className="col-span-2 text-xs font-semibold text-slate-600">
                          Parcela {idx + 1}
                        </span>
                        <input
                          type="text"
                          placeholder="Valor (R$)"
                          value={p.valorStr}
                          onChange={(e) =>
                            setFormEdit({
                              ...formEdit,
                              parcelasRepasse: formEdit.parcelasRepasse.map((x, i) =>
                                i === idx ? { ...x, valorStr: e.target.value } : x
                              ),
                            })
                          }
                          className="col-span-5 px-2.5 py-1.5 text-xs border border-slate-300 rounded font-mono-num"
                        />
                        <input
                          type="date"
                          value={p.dataPrevista}
                          onChange={(e) =>
                            setFormEdit({
                              ...formEdit,
                              parcelasRepasse: formEdit.parcelasRepasse.map((x, i) =>
                                i === idx ? { ...x, dataPrevista: e.target.value } : x
                              ),
                            })
                          }
                          className="col-span-4 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setFormEdit({
                              ...formEdit,
                              parcelasRepasse: formEdit.parcelasRepasse.filter((_, i) => i !== idx),
                            })
                          }
                          className="col-span-1 p-1.5 text-slate-400 hover:text-red-600"
                          title="Remover parcela"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Rodapé legal configurável */}
              <div className="border-t border-slate-200 pt-4">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Rodapé Legal do Relatório MROSC (configurável)
                </label>
                <textarea
                  rows={2}
                  value={formEdit.rodapeLegalMrosc}
                  onChange={(e) => setFormEdit({ ...formEdit, rodapeLegalMrosc: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setFormEdit(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
                >
                  Salvar Termo de Fomento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
