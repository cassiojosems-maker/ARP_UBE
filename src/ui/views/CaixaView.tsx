import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Link2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '../../data/store';
import { Lancamento, LayoutExtratoSalvo, TipoLancamento } from '../../domain/types';
import {
  formatBRL,
  formatDateBR,
  hojeISO,
  normalizeName,
  parseValorBR,
} from '../../domain/formatters';
import { calcularDemonstrativoMensal } from '../../domain/anuidadeRules';
import {
  downloadCSVBR,
  ExtratoItemConciliacao,
  parseCSVMatrix,
  parseExtratoBBCSV,
} from '../../data/csvParsers';
import { gerarDemonstrativoMensalPDF } from '../../data/pdfGenerators';
import { ATTACHED_CSV_PATHS } from '../../data/seedLoader';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ConciliacaoAnuidadesPanel } from '../components/ConciliacaoAnuidadesPanel';
import { ProjetosFomentoPanel } from '../components/ProjetosFomentoPanel';

const MESES_LABEL = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export interface CaixaViewProps {
  abaInicial?: 'livro' | 'dre' | 'extrato' | 'anuidades' | 'projetos';
}

export const CaixaView: React.FC<CaixaViewProps> = ({ abaInicial }) => {
  const {
    state,
    exercicioAtivo,
    setExercicioAtivo,
    podeEscrever,
    adicionarLancamento,
    atualizarCategoriaLancamento,
    excluirLancamento,
    importarExtratoConciliado,
    salvarConfigEntidade,
  } = useAppStore();

  const [aba, setAba] = useState<'livro' | 'dre' | 'extrato' | 'anuidades' | 'projetos'>(
    abaInicial || 'livro'
  );

  useEffect(() => {
    if (abaInicial) {
      setAba(abaInicial);
    }
  }, [abaInicial]);

  const [mensagem, setMensagem] = useState('');

  // Filtros do Livro Caixa
  const [busca, setBusca] = useState('');
  const [filtroMes, setFiltroMes] = useState<string>('todos');
  const [filtroTipo, setFiltroTipo] = useState<string>('todos');
  const [filtroConta, setFiltroConta] = useState<string>('todas');
  const [filtroCentroCusto, setFiltroCentroCusto] = useState<string>('todos');
  const [filtroCategoria, setFiltroCategoria] = useState<'todas' | 'A classificar'>('todas');

  // Modal Novo Lançamento Manual
  const [modalNovo, setModalNovo] = useState(false);
  const [novoData, setNovoData] = useState(hojeISO());
  const [novoTipo, setNovoTipo] = useState<TipoLancamento>('Saída');
  const [novoConta, setNovoConta] = useState('Conta Corrente BB');
  const [novoContaDestino, setNovoContaDestino] = useState('Aplicação BB RF Simples Ágil');
  const [novoCategoria, setNovoCategoria] = useState('Tarifas bancárias');
  const [novoCentroCusto, setNovoCentroCusto] = useState('Institucional');
  const [novoHistorico, setNovoHistorico] = useState('');
  const [novoDocumento, setNovoDocumento] = useState('');
  const [novoValorStr, setNovoValorStr] = useState('');
  const [novoComprovante, setNovoComprovante] = useState('');
  const [novoRubricaId, setNovoRubricaId] = useState('');
  const [novoNumeroDocFiscal, setNovoNumeroDocFiscal] = useState('');
  const [novoFavorecido, setNovoFavorecido] = useState('');
  const [novoFornecedorCnpjCpf, setNovoFornecedorCnpjCpf] = useState('');

  // Confirmação de exclusão
  const [excluirId, setExcluirId] = useState<string | null>(null);

  // DRE filtros
  const [dreCentroCusto, setDreCentroCusto] = useState<string>('Institucional');
  const [mostrarRubricasZeradas, setMostrarRubricasZeradas] = useState<boolean>(false);

  // Conciliação Extrato BB
  const [extratoRaw, setExtratoRaw] = useState('');
  const [extratoNomeArquivo, setExtratoNomeArquivo] = useState('');
  const [layoutSelecionadoId, setLayoutSelecionadoId] = useState(
    state.configEntidade.layoutsExtrato[0]?.id || 'bb_2026'
  );
  const [layoutEdit, setLayoutEdit] = useState<LayoutExtratoSalvo>(
    state.configEntidade.layoutsExtrato[0] || {
      id: 'bb_2026',
      nome: 'Extrato BB 2026 (2 linhas)',
      linhaCabecalho: 2,
      colData: 1,
      colHistorico: 5,
      colDocumento: 6,
      colValor: 7,
      colClassificacao: 9,
    }
  );
  const [extratoConta, setExtratoConta] = useState('Conta Corrente BB');
  const [extratoCentroCusto, setExtratoCentroCusto] = useState('Institucional');
  const [itensConciliacao, setItensConciliacao] = useState<ExtratoItemConciliacao[]>([]);
  const [confirmarImportacao, setConfirmarImportacao] = useState(false);

  const exercicios = useMemo(() => {
    const anos = new Set<number>([2024, 2025, 2026]);
    state.lancamentos.forEach((l) => {
      const a = Number(l.data.slice(0, 4));
      if (a > 2000) anos.add(a);
    });
    return Array.from(anos).sort((a, b) => b - a);
  }, [state.lancamentos]);

  const contasLista = useMemo(
    () => state.configEntidade.contasBancarias.map((c) => c.nome),
    [state.configEntidade.contasBancarias]
  );

  const centrosLista = useMemo(
    () => state.configEntidade.centrosCusto.filter((c) => c.ativo),
    [state.configEntidade.centrosCusto]
  );

  const categoriasDisponiveis = useMemo(() => {
    if (novoTipo === 'Transferência') return ['Transferência entre contas'];
    const grupo = novoTipo === 'Entrada' ? 'Receita' : 'Despesa';
    return state.planoContas.filter((p) => p.ativo && p.grupo === grupo).map((p) => p.nome);
  }, [novoTipo, state.planoContas]);

  const aClassificarCount = useMemo(
    () =>
      state.lancamentos.filter(
        (l) => Number(l.data.slice(0, 4)) === exercicioAtivo && l.categoria === 'A classificar'
      ).length,
    [state.lancamentos, exercicioAtivo]
  );

  const lancamentosFiltrados = useMemo(() => {
    const q = normalizeName(busca);
    return state.lancamentos
      .filter((l) => {
        if (Number(l.data.slice(0, 4)) !== exercicioAtivo) return false;
        if (filtroMes !== 'todos' && l.data.slice(5, 7) !== filtroMes) return false;
        if (filtroTipo !== 'todos' && l.tipo !== filtroTipo) return false;
        if (filtroConta !== 'todas' && l.conta !== filtroConta) return false;
        if (filtroCentroCusto !== 'todos' && l.centroCusto !== filtroCentroCusto) return false;
        if (filtroCategoria === 'A classificar' && l.categoria !== 'A classificar') return false;
        if (q) {
          const hay = normalizeName(
            `${l.historico} ${l.categoria} ${l.classificacaoOriginal || ''} ${l.documento} ${l.nomeContraparte || ''} ${l.conta}`
          );
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.data.localeCompare(a.data));
  }, [
    state.lancamentos,
    exercicioAtivo,
    filtroMes,
    filtroTipo,
    filtroConta,
    filtroCentroCusto,
    filtroCategoria,
    busca,
  ]);

  const totaisFiltrados = useMemo(() => {
    let entradas = 0;
    let saidas = 0;
    let transferencias = 0;
    for (const l of lancamentosFiltrados) {
      if (l.tipo === 'Entrada') entradas += l.valor;
      else if (l.tipo === 'Saída') saidas += l.valor;
      else transferencias += l.valor;
    }
    return { entradas, saidas, transferencias, resultado: entradas - saidas };
  }, [lancamentosFiltrados]);

  // Cálculo do Demonstrativo Mensal (DRE)
  const dre = useMemo(() => {
    const anoKey = String(exercicioAtivo);
    const isInstitucional = dreCentroCusto === 'Institucional';
    const ccConta = state.configEntidade.contasBancarias.find((c) => c.tipo === 'Conta Corrente');
    const aplicConta = state.configEntidade.contasBancarias.find((c) => c.tipo === 'Aplicação');
    const espConta = state.configEntidade.contasBancarias.find((c) => c.tipo === 'Espécie');
    const projConta = state.configEntidade.contasBancarias.find(
      (c) => c.centroCustoVinculado === dreCentroCusto
    );

    const saldoCC = isInstitucional
      ? ccConta?.saldoAberturaPorAno[anoKey] ?? 0
      : projConta?.saldoAberturaPorAno[anoKey] ?? 0;
    const saldoAplic = isInstitucional ? aplicConta?.saldoAberturaPorAno[anoKey] ?? 0 : 0;
    const saldoEsp = isInstitucional ? espConta?.saldoAberturaPorAno[anoKey] ?? 0 : 0;
    const saldoTotal = saldoCC + saldoAplic + saldoEsp;

    return calcularDemonstrativoMensal({
      exercicio: exercicioAtivo,
      lancamentos: state.lancamentos,
      planoContas: state.planoContas,
      saldoInicialAnoCentavos: saldoTotal,
      saldoInicialContaCorrenteCentavos: saldoCC,
      saldoInicialAplicacaoCentavos: saldoAplic,
      saldoInicialEspecieCentavos: saldoEsp,
      centroCustoFiltro: dreCentroCusto === 'todos' ? undefined : dreCentroCusto,
    });
  }, [exercicioAtivo, dreCentroCusto, state.lancamentos, state.planoContas, state.configEntidade]);

  const centroNovoSelecionado = useMemo(
    () => state.configEntidade.centrosCusto.find((c) => c.nome === novoCentroCusto) || null,
    [state.configEntidade.centrosCusto, novoCentroCusto]
  );
  const isNovoTermoFomento = centroNovoSelecionado?.tipo === 'Termo de Fomento';

  const handleSalvarLancamento = (e: React.FormEvent) => {
    e.preventDefault();
    const { centavos } = parseValorBR(novoValorStr);
    if (centavos <= 0) {
      setMensagem('Informe um valor maior que zero.');
      return;
    }
    if (!novoHistorico.trim()) {
      setMensagem('Informe o histórico do lançamento.');
      return;
    }
    const docFiscalLimpo = novoNumeroDocFiscal.trim();
    const docGeralLimpo = novoDocumento.trim() || docFiscalLimpo;
    adicionarLancamento({
      data: novoData,
      tipo: novoTipo,
      conta: novoConta,
      contaDestino: novoTipo === 'Transferência' ? novoContaDestino : undefined,
      categoria: novoTipo === 'Transferência' ? 'Transferência entre contas' : novoCategoria,
      centroCusto: novoCentroCusto,
      historico: novoHistorico.trim(),
      documento: docGeralLimpo,
      valor: centavos,
      comprovanteUrl: novoComprovante.trim() || undefined,
      nomeContraparte: isNovoTermoFomento && novoFavorecido.trim() ? novoFavorecido.trim() : undefined,
      rubricaId:
        isNovoTermoFomento && novoTipo === 'Saída' && novoRubricaId ? novoRubricaId : undefined,
      numeroDocumentoFiscal: isNovoTermoFomento && docFiscalLimpo ? docFiscalLimpo : undefined,
      fornecedorCnpjCpf:
        isNovoTermoFomento && novoFornecedorCnpjCpf.trim()
          ? novoFornecedorCnpjCpf.trim()
          : undefined,
      conciliado: true,
      origem: 'Manual',
    });
    setModalNovo(false);
    setNovoHistorico('');
    setNovoDocumento('');
    setNovoValorStr('');
    setNovoComprovante('');
    setNovoRubricaId('');
    setNovoNumeroDocFiscal('');
    setNovoFavorecido('');
    setNovoFornecedorCnpjCpf('');
    setMensagem('Lançamento registrado no livro caixa com sucesso.');
  };

  const handleExportarLivroCSV = () => {
    const headers = [
      'Data',
      'Tipo',
      'Conta',
      'Conta Destino',
      'Categoria',
      'Centro de Custo',
      'Histórico',
      'Documento',
      'Valor (R$)',
      'Origem',
    ];
    const rows = lancamentosFiltrados.map((l) => [
      formatDateBR(l.data),
      l.tipo,
      l.conta,
      l.contaDestino || '',
      l.categoria,
      l.centroCusto,
      l.historico,
      l.documento,
      (l.valor / 100).toFixed(2).replace('.', ','),
      l.origem,
    ]);
    downloadCSVBR(headers, rows, `Livro_Caixa_UBE_MS_${exercicioAtivo}.csv`);
  };

  const detalhamentoCaixaAno = useMemo(() => {
    if (dreCentroCusto !== 'Institucional' && dreCentroCusto !== 'todos') return undefined;
    return state.configEntidade.detalhamentoCaixaPorAno?.[String(exercicioAtivo)];
  }, [state.configEntidade.detalhamentoCaixaPorAno, exercicioAtivo, dreCentroCusto]);

  const dreConciliado = useMemo(
    () => dre.diferencaMes.every((v) => v === 0),
    [dre.diferencaMes]
  );

  const receitasExibidas = useMemo(
    () =>
      mostrarRubricasZeradas
        ? dre.receitas
        : dre.receitas.filter((r) => r.meses.some((m) => m !== 0)),
    [dre.receitas, mostrarRubricasZeradas]
  );

  const despesasExibidas = useMemo(
    () =>
      mostrarRubricasZeradas
        ? dre.despesas
        : dre.despesas.filter((d) => d.meses.some((m) => m !== 0)),
    [dre.despesas, mostrarRubricasZeradas]
  );

  const handleExportarDRECSV = () => {
    const headers = ['Rubrica', ...MESES_LABEL, 'Total'];
    const f = (v: number) => (v / 100).toFixed(2).replace('.', ',');
    const rows: (string | number)[][] = [
      ['Saldo Inicial', ...dre.saldoInicialMes.map(f), f(dre.saldoInicialMes[0])],
      ['RECEITAS', ...Array(13).fill('')],
      ...receitasExibidas.map((r) => [r.categoria, ...r.meses.map(f), f(r.total)]),
      ['Total de Receitas', ...dre.totalReceitasMes.map(f), f(dre.totalReceitasAno)],
      ['DESPESAS', ...Array(13).fill('')],
      ...despesasExibidas.map((d) => [d.categoria, ...d.meses.map(f), f(d.total)]),
      ['Total de Despesas', ...dre.totalDespesasMes.map(f), f(dre.totalDespesasAno)],
      ['Resultado', ...dre.resultadoMes.map(f), f(dre.resultadoAno)],
      ['Saldo Final', ...dre.saldoFinalMes.map(f), f(dre.saldoFinalMes[11])],
      ['Aplicações', ...dre.aplicacoesMes.map(f), f(dre.aplicacoesMes[11])],
      ['Conta-Corrente', ...dre.contaCorrenteMes.map(f), f(dre.contaCorrenteMes[11])],
      ['Saldo em banco', ...dre.saldoBancoMes.map(f), f(dre.saldoBancoMes[11])],
      ['Valor em Caixa', ...dre.valorCaixaEspecieMes.map(f), f(dre.valorCaixaEspecieMes[11])],
      ['Diferença', ...dre.diferencaMes.map(f), f(dre.diferencaMes[11])],
      ['Status', ...Array(12).fill(''), dreConciliado ? 'Conciliado' : 'Divergência detectada'],
    ];
    if (detalhamentoCaixaAno) {
      rows.push(['', ...Array(13).fill('')]);
      rows.push(['Caixa (Detalhamento em Espécie)', ...Array(13).fill('')]);
      for (const it of detalhamentoCaixaAno.itens) {
        rows.push([it.descricao, f(it.valorCentavos), ...Array(12).fill('')]);
      }
      rows.push(['TOTAL', f(detalhamentoCaixaAno.totalCentavos), ...Array(12).fill('')]);
      if (detalhamentoCaixaAno.custodiantes.length > 0) {
        rows.push(['', ...Array(13).fill('')]);
        for (const c of detalhamentoCaixaAno.custodiantes) {
          rows.push([c.descricao, f(c.valorCentavos), ...Array(12).fill('')]);
        }
      }
    }
    downloadCSVBR(
      headers,
      rows,
      `Prestacao_Contas_UBE_MS_${exercicioAtivo}_${dreCentroCusto.replace(/\s+/g, '_')}.csv`
    );
  };

  const reprocessarExtrato = (rawText: string, layout: LayoutExtratoSalvo) => {
    if (!rawText) {
      setItensConciliacao([]);
      return;
    }
    const parsed = parseExtratoBBCSV(rawText, layout, state.associados, state.lancamentos);
    setItensConciliacao(parsed);
  };

  const handleUploadExtrato = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtratoNomeArquivo(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      setExtratoRaw(text);
      reprocessarExtrato(text, layoutEdit);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleCarregarAmostraBB = async (ano: '2025' | '2026') => {
    const url = ano === '2026' ? ATTACHED_CSV_PATHS.extrato2026 : ATTACHED_CSV_PATHS.extrato2025;
    const layout =
      state.configEntidade.layoutsExtrato.find((l) => l.id === `bb_${ano}`) || layoutEdit;
    setLayoutSelecionadoId(layout.id);
    setLayoutEdit(layout);
    setExtratoNomeArquivo(`Extrato Banco do Brasil ${ano} (anexo UBE-MS)`);
    const res = await fetch(url);
    const text = await res.text();
    setExtratoRaw(text);
    reprocessarExtrato(text, layout);
  };

  const amostraColunasCSV = useMemo(() => {
    if (!extratoRaw) return [];
    return parseCSVMatrix(extratoRaw, ';').slice(0, 6);
  }, [extratoRaw]);

  const handleSelecionarLayoutPreset = (id: string) => {
    setLayoutSelecionadoId(id);
    const found = state.configEntidade.layoutsExtrato.find((l) => l.id === id);
    if (found) {
      setLayoutEdit(found);
      if (extratoRaw) reprocessarExtrato(extratoRaw, found);
    }
  };

  const handleSalvarLayoutAtual = () => {
    const exists = state.configEntidade.layoutsExtrato.some((l) => l.id === layoutEdit.id);
    const nextLayouts = exists
      ? state.configEntidade.layoutsExtrato.map((l) => (l.id === layoutEdit.id ? layoutEdit : l))
      : [...state.configEntidade.layoutsExtrato, layoutEdit];
    salvarConfigEntidade({ ...state.configEntidade, layoutsExtrato: nextLayouts });
    setMensagem(`Layout "${layoutEdit.nome}" salvo nas configurações.`);
  };

  const handleConfirmarImportacaoExtrato = () => {
    const res = importarExtratoConciliado(itensConciliacao, extratoConta, extratoCentroCusto);
    setConfirmarImportacao(false);
    setMensagem(
      `Conciliação concluída: ${res.importados} lançamento(s) importado(s) no caixa, ${res.anuidadesBaixadas} baixa(s) automática(s) de anuidade${
        res.creditosCriados > 0 ? ` e ${res.creditosCriados} crédito(s) pendente(s) registrado(s)` : ''
      }.`
    );
    if (extratoRaw) {
      // Atualiza marcação de duplicados após importar
      setTimeout(() => reprocessarExtrato(extratoRaw, layoutEdit), 50);
    }
  };

  const itensSelecionadosCount = itensConciliacao.filter((i) => i.selecionado && !i.duplicado).length;
  const itensDuplicadosCount = itensConciliacao.filter((i) => i.duplicado).length;

  return (
    <div className="space-y-6">
      {/* Cabeçalho da página */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2744] tracking-tight">Caixa Geral &amp; Prestação de Contas</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Livro caixa unificado, conciliação de extrato Banco do Brasil, demonstrativo mensal e segregação de Termos de Fomento.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <select
            value={exercicioAtivo}
            onChange={(e) => setExercicioAtivo(Number(e.target.value))}
            aria-label="Exercício do caixa"
            className="px-3 py-2 text-sm font-semibold text-[#0F2744] bg-white border border-slate-300 rounded-md"
          >
            {exercicios.map((ano) => (
              <option key={ano} value={ano}>
                Exercício {ano}
              </option>
            ))}
          </select>

          {podeEscrever && (
            <button
              type="button"
              onClick={() => setModalNovo(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Novo Lançamento
            </button>
          )}
        </div>
      </div>

      {mensagem && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900">
          <span>{mensagem}</span>
          <button
            type="button"
            onClick={() => setMensagem('')}
            className="text-emerald-700 hover:text-emerald-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-abas */}
      <div className="border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
        {(
          [
            { id: 'livro', label: 'Livro Caixa', icon: Landmark },
            { id: 'dre', label: 'Demonstrativo Mensal (DRE)', icon: FileSpreadsheet },
            { id: 'extrato', label: 'Conciliar Extrato BB', icon: Upload },
            { id: 'anuidades', label: 'Anuidades × Ficha Financeira', icon: Link2 },
            { id: 'projetos', label: 'Projetos / Termos de Fomento', icon: Building2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = aba === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAba(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-[#0F2744] text-[#0F2744]'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ABA 1: LIVRO CAIXA */}
      {aba === 'livro' && (
        <div className="space-y-4">
          {/* KPIs do período filtrado */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                Entradas (Receitas)
              </div>
              <div className="text-xl font-bold text-[#047857] font-mono-num mt-1">
                {formatBRL(totaisFiltrados.entradas)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                Saídas (Despesas)
              </div>
              <div className="text-xl font-bold text-[#B91C1C] font-mono-num mt-1">
                {formatBRL(totaisFiltrados.saidas)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                Resultado do Período
              </div>
              <div
                className={`text-xl font-bold font-mono-num mt-1 ${
                  totaisFiltrados.resultado >= 0 ? 'text-[#0F2744]' : 'text-[#B91C1C]'
                }`}
              >
                {formatBRL(totaisFiltrados.resultado)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                Transferências Internas
              </div>
              <div className="text-xl font-bold text-slate-700 font-mono-num mt-1">
                {formatBRL(totaisFiltrados.transferencias)}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">Não entram como receita/despesa</div>
            </div>
          </div>

          {/* Barra de filtros */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar histórico, categoria, documento ou contraparte..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F2744]"
              />
            </div>

            <select
              value={filtroMes}
              onChange={(e) => setFiltroMes(e.target.value)}
              aria-label="Filtrar por mês"
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="todos">Todos os meses</option>
              {MESES_LABEL.map((m, idx) => (
                <option key={m} value={String(idx + 1).padStart(2, '0')}>
                  {m}/{exercicioAtivo}
                </option>
              ))}
            </select>

            <select
              value={filtroTipo}
              onChange={(e) => setFiltroTipo(e.target.value)}
              aria-label="Filtrar por tipo"
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="todos">Todos os tipos</option>
              <option value="Entrada">Entrada</option>
              <option value="Saída">Saída</option>
              <option value="Transferência">Transferência</option>
            </select>

            <select
              value={filtroConta}
              onChange={(e) => setFiltroConta(e.target.value)}
              aria-label="Filtrar por conta"
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="todas">Todas as contas</option>
              {contasLista.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={filtroCentroCusto}
              onChange={(e) => setFiltroCentroCusto(e.target.value)}
              aria-label="Filtrar por centro de custo"
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="todos">Todos os centros</option>
              {centrosLista.map((c) => (
                <option key={c.id} value={c.nome}>
                  {c.nome}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                setFiltroCategoria((prev) => (prev === 'A classificar' ? 'todas' : 'A classificar'))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                filtroCategoria === 'A classificar'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : aClassificarCount > 0
                  ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              A classificar ({aClassificarCount})
            </button>

            <button
              type="button"
              onClick={handleExportarLivroCSV}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              Exportar CSV
            </button>
          </div>

          {/* Tabela de lançamentos */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-3 font-semibold">Data</th>
                    <th className="px-3 py-3 font-semibold">Tipo</th>
                    <th className="px-3 py-3 font-semibold">Categoria / Centro</th>
                    <th className="px-3 py-3 font-semibold">Histórico</th>
                    <th className="px-3 py-3 font-semibold">Conta</th>
                    <th className="px-3 py-3 font-semibold text-right">Valor</th>
                    <th className="px-3 py-3 font-semibold text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lancamentosFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                        Nenhum lançamento encontrado para os filtros selecionados em {exercicioAtivo}.
                      </td>
                    </tr>
                  ) : (
                    lancamentosFiltrados.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-3 font-mono-num text-slate-700 whitespace-nowrap">
                          {formatDateBR(l.data)}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              l.tipo === 'Entrada'
                                ? 'text-[#047857]'
                                : l.tipo === 'Saída'
                                ? 'text-[#B91C1C]'
                                : 'text-slate-600'
                            }`}
                          >
                            {l.tipo === 'Entrada' && <ArrowDownLeft className="w-3.5 h-3.5" />}
                            {l.tipo === 'Saída' && <ArrowUpRight className="w-3.5 h-3.5" />}
                            {l.tipo === 'Transferência' && <ArrowLeftRight className="w-3.5 h-3.5" />}
                            {l.tipo}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {l.categoria === 'A classificar' && podeEscrever ? (
                            <select
                              aria-label={`Classificar lançamento ${l.id}`}
                              value={l.categoria}
                              onChange={(e) => {
                                const nova = e.target.value;
                                if (!nova || nova === l.categoria) return;
                                atualizarCategoriaLancamento(l.id, nova);
                                setMensagem(
                                  nova === 'Anuidade'
                                    ? `Lançamento classificado como "Anuidade" e encaminhado para a fila Anuidades × Ficha Financeira.`
                                    : `Categoria atualizada para "${nova}".`
                                );
                              }}
                              className="px-2 py-1 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-300 rounded"
                            >
                              <option value="A classificar">A classificar</option>
                              <option value="Anuidade">Anuidade</option>
                              <option value="Venda de livros e Piúna">Venda de livros e Piúna</option>
                              <option value="Camisetas e Bags">Camisetas e Bags</option>
                              <option value="Feiras e Festivais">Feiras e Festivais</option>
                              <option value="Contribuições e Doações">Contribuições e Doações</option>
                              <option value="Outra">Outra</option>
                            </select>
                          ) : (
                            <div className="font-medium text-slate-900">{l.categoria}</div>
                          )}
                          <div className="text-xs text-slate-500">
                            {l.centroCusto}
                            {l.classificacaoOriginal ? ` · Planilha: ${l.classificacaoOriginal}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-3 max-w-[260px]">
                          <div className="text-slate-800 truncate" title={l.historico}>
                            {l.historico}
                          </div>
                          <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5 truncate">
                            <span>Origem: {l.origem}</span>
                            {l.documento && <span>Doc: {l.documento}</span>}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-slate-700 max-w-[140px]">
                          <div className="truncate" title={l.conta}>
                            {l.conta}
                          </div>
                          {l.contaDestino && (
                            <div className="text-xs text-slate-500 truncate">→ {l.contaDestino}</div>
                          )}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono-num font-semibold whitespace-nowrap ${
                            l.tipo === 'Entrada'
                              ? 'text-[#047857]'
                              : l.tipo === 'Saída'
                              ? 'text-[#B91C1C]'
                              : 'text-slate-700'
                          }`}
                        >
                          {l.tipo === 'Saída' ? '- ' : ''}
                          {formatBRL(l.valor)}
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          {podeEscrever && l.origem !== 'Estorno' && (
                            <button
                              type="button"
                              onClick={() => setExcluirId(l.id)}
                              title="Excluir lançamento"
                              className="p-1.5 text-slate-400 hover:text-[#B91C1C] rounded"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: DEMONSTRATIVO MENSAL (DRE) */}
      {aba === 'dre' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <label className="text-sm font-medium text-slate-700">Centro de Custo:</label>
              <select
                value={dreCentroCusto}
                onChange={(e) => setDreCentroCusto(e.target.value)}
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
              >
                {centrosLista.map((cc) => (
                  <option key={cc.id} value={cc.nome}>
                    {cc.nome}
                  </option>
                ))}
                <option value="todos">Consolidado (Todos os Centros)</option>
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={mostrarRubricasZeradas}
                  onChange={(e) => setMostrarRubricasZeradas(e.target.checked)}
                />
                Mostrar rubricas sem movimento
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportarDRECSV}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                Exportar CSV (;)
              </button>
              <button
                type="button"
                onClick={() =>
                  gerarDemonstrativoMensalPDF(
                    dre,
                    state.configEntidade,
                    dreCentroCusto === 'todos' ? 'Consolidado' : dreCentroCusto,
                    detalhamentoCaixaAno
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] whitespace-nowrap shrink-0"
              >
                <FileText className="w-4 h-4" />
                Exportar PDF (A4 Paisagem)
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <h2 className="text-sm font-bold text-[#0F2744]">
                  Demonstrativo de Resultados — UBE-MS • Exercício: {exercicioAtivo} ({dreCentroCusto === 'todos' ? 'Consolidado' : dreCentroCusto})
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    dreConciliado ? 'text-[#047857]' : 'text-[#B91C1C]'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      dreConciliado ? 'bg-[#047857]' : 'bg-[#B91C1C]'
                    }`}
                  />
                  {dreConciliado ? 'Conciliado' : 'Divergência detectada'}
                </span>
              </div>
              <span className="text-xs text-slate-500">
                Valores em R$ • Transferências entre contas excluídas de Receitas/Despesas
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[11px] text-left border-collapse">
                <thead className="bg-[#0F2744] text-white">
                  <tr>
                    <th className="px-2 py-2 font-semibold sticky left-0 bg-[#0F2744] min-w-[138px] max-w-[165px]">
                      Rubrica
                    </th>
                    {MESES_LABEL.map((m) => (
                      <th key={m} className="px-1 py-2 font-semibold text-right min-w-[52px]">
                        {m}
                      </th>
                    ))}
                    <th className="px-2 py-2 font-semibold text-right min-w-[68px] bg-[#0B1E36] sticky right-0">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono-num">
                  {/* Saldo Inicial */}
                  <tr className="bg-slate-100 font-semibold text-slate-800">
                    <td className="px-2 py-1.5 font-sans sticky left-0 bg-slate-100">Saldo Inicial</td>
                    {dre.saldoInicialMes.map((v, i) => (
                      <td key={i} className="px-1 py-1.5 text-right whitespace-nowrap">
                        {formatBRL(v).replace('R$\u00a0', '')}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right bg-slate-200 sticky right-0 whitespace-nowrap">
                      {formatBRL(dre.saldoInicialMes[0]).replace('R$\u00a0', '')}
                    </td>
                  </tr>

                  {/* Receitas */}
                  <tr className="bg-emerald-50/40">
                    <td
                      colSpan={14}
                      className="px-2 py-1.5 font-sans font-bold text-[#047857] uppercase tracking-wider text-[10px]"
                    >
                      Receitas
                    </td>
                  </tr>
                  {receitasExibidas.map((r) => (
                    <tr key={r.categoria} className="hover:bg-slate-50">
                      <td className="px-2 py-1.5 font-sans text-slate-700 sticky left-0 bg-white">
                        {r.categoria}
                      </td>
                      {r.meses.map((v, i) => (
                        <td
                          key={i}
                          className={`px-1 py-1.5 text-right whitespace-nowrap ${v === 0 ? 'text-slate-300' : 'text-slate-800'}`}
                        >
                          {v === 0 ? '—' : formatBRL(v).replace('R$\u00a0', '')}
                        </td>
                      ))}
                      <td className="px-2 py-1.5 text-right font-semibold text-[#047857] bg-slate-50 sticky right-0 whitespace-nowrap">
                        {formatBRL(r.total).replace('R$\u00a0', '')}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-emerald-50 font-bold text-[#047857]">
                    <td className="px-2 py-1.5 font-sans sticky left-0 bg-emerald-50">Total de Receitas</td>
                    {dre.totalReceitasMes.map((v, i) => (
                      <td key={i} className="px-1 py-1.5 text-right whitespace-nowrap">
                        {formatBRL(v).replace('R$\u00a0', '')}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right bg-emerald-100 sticky right-0 whitespace-nowrap">
                      {formatBRL(dre.totalReceitasAno).replace('R$\u00a0', '')}
                    </td>
                  </tr>

                  {/* Despesas */}
                  <tr className="bg-red-50/40">
                    <td
                      colSpan={14}
                      className="px-2 py-1.5 font-sans font-bold text-[#B91C1C] uppercase tracking-wider text-[10px]"
                    >
                      Despesas
                    </td>
                  </tr>
                  {despesasExibidas.map((d) => (
                    <tr key={d.categoria} className="hover:bg-slate-50">
                      <td className="px-2 py-1.5 font-sans text-slate-700 sticky left-0 bg-white">
                        {d.categoria}
                      </td>
                      {d.meses.map((v, i) => (
                        <td
                          key={i}
                          className={`px-1 py-1.5 text-right whitespace-nowrap ${v === 0 ? 'text-slate-300' : 'text-slate-800'}`}
                        >
                          {v === 0 ? '—' : formatBRL(v).replace('R$\u00a0', '')}
                        </td>
                      ))}
                      <td className="px-2 py-1.5 text-right font-semibold text-[#B91C1C] bg-slate-50 sticky right-0 whitespace-nowrap">
                        {formatBRL(d.total).replace('R$\u00a0', '')}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-red-50 font-bold text-[#B91C1C]">
                    <td className="px-2 py-1.5 font-sans sticky left-0 bg-red-50">Total de Despesas</td>
                    {dre.totalDespesasMes.map((v, i) => (
                      <td key={i} className="px-1 py-1.5 text-right whitespace-nowrap">
                        {formatBRL(v).replace('R$\u00a0', '')}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right bg-red-100 sticky right-0 whitespace-nowrap">
                      {formatBRL(dre.totalDespesasAno).replace('R$\u00a0', '')}
                    </td>
                  </tr>

                  {/* Resultado e Fechamento */}
                  <tr className="font-bold bg-white">
                    <td className="px-2 py-1.5 font-sans sticky left-0 bg-white text-[#0F2744]">
                      Resultado (Rec. − Desp.)
                    </td>
                    {dre.resultadoMes.map((v, i) => (
                      <td
                        key={i}
                        className={`px-1 py-1.5 text-right whitespace-nowrap ${v < 0 ? 'text-[#B91C1C]' : 'text-[#047857]'}`}
                      >
                        {formatBRL(v).replace('R$\u00a0', '')}
                      </td>
                    ))}
                    <td
                      className={`px-2 py-1.5 text-right bg-slate-100 sticky right-0 whitespace-nowrap ${
                        dre.resultadoAno < 0 ? 'text-[#B91C1C]' : 'text-[#047857]'
                      }`}
                    >
                      {formatBRL(dre.resultadoAno).replace('R$\u00a0', '')}
                    </td>
                  </tr>

                  <tr className="bg-slate-200 font-bold text-[#0F2744]">
                    <td className="px-2 py-1.5 font-sans sticky left-0 bg-slate-200">Saldo Final</td>
                    {dre.saldoFinalMes.map((v, i) => (
                      <td key={i} className="px-1 py-1.5 text-right whitespace-nowrap">
                        {formatBRL(v).replace('R$\u00a0', '')}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right bg-slate-300 sticky right-0 whitespace-nowrap">
                      {formatBRL(dre.saldoFinalMes[11]).replace('R$\u00a0', '')}
                    </td>
                  </tr>

                  <tr>
                    <td className="px-2 py-1.5 font-sans text-slate-600 sticky left-0 bg-white">
                      Aplicações
                    </td>
                    {dre.aplicacoesMes.map((v, i) => (
                      <td key={i} className="px-1 py-1.5 text-right text-slate-700 whitespace-nowrap">
                        {formatBRL(v).replace('R$\u00a0', '')}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right bg-slate-50 sticky right-0 whitespace-nowrap">
                      {formatBRL(dre.aplicacoesMes[11]).replace('R$\u00a0', '')}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1.5 font-sans text-slate-600 sticky left-0 bg-white">
                      Conta-Corrente
                    </td>
                    {dre.contaCorrenteMes.map((v, i) => (
                      <td key={i} className="px-1 py-1.5 text-right text-slate-700 whitespace-nowrap">
                        {formatBRL(v).replace('R$\u00a0', '')}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right bg-slate-50 sticky right-0 whitespace-nowrap">
                      {formatBRL(dre.contaCorrenteMes[11]).replace('R$\u00a0', '')}
                    </td>
                  </tr>
                  <tr className="font-semibold">
                    <td className="px-2 py-1.5 font-sans text-slate-800 sticky left-0 bg-white">
                      Saldo em banco
                    </td>
                    {dre.saldoBancoMes.map((v, i) => (
                      <td key={i} className="px-1 py-1.5 text-right text-slate-800 whitespace-nowrap">
                        {formatBRL(v).replace('R$\u00a0', '')}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right bg-slate-50 sticky right-0 whitespace-nowrap">
                      {formatBRL(dre.saldoBancoMes[11]).replace('R$\u00a0', '')}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1.5 font-sans text-slate-600 sticky left-0 bg-white">
                      Valor em Caixa
                    </td>
                    {dre.valorCaixaEspecieMes.map((v, i) => (
                      <td key={i} className="px-1 py-1.5 text-right text-slate-700 whitespace-nowrap">
                        {formatBRL(v).replace('R$\u00a0', '')}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right bg-slate-50 sticky right-0 whitespace-nowrap">
                      {formatBRL(dre.valorCaixaEspecieMes[11]).replace('R$\u00a0', '')}
                    </td>
                  </tr>
                  <tr className="font-bold border-t-2 border-slate-300">
                    <td className="px-2 py-1.5 font-sans sticky left-0 bg-white text-slate-900">
                      Diferença
                    </td>
                    {dre.diferencaMes.map((v, i) => (
                      <td
                        key={i}
                        className={`px-1 py-1.5 text-right whitespace-nowrap ${
                          v !== 0 ? 'bg-red-100 text-[#B91C1C]' : 'text-[#047857]'
                        }`}
                      >
                        {formatBRL(v).replace('R$\u00a0', '')}
                      </td>
                    ))}
                    <td
                      className={`px-2 py-1.5 text-right sticky right-0 whitespace-nowrap ${
                        dre.diferencaMes[11] !== 0
                          ? 'bg-red-200 text-[#B91C1C]'
                          : 'bg-emerald-50 text-[#047857]'
                      }`}
                    >
                      {formatBRL(dre.diferencaMes[11]).replace('R$\u00a0', '')}
                    </td>
                  </tr>
                  <tr className={dreConciliado ? 'bg-emerald-50' : 'bg-red-50'}>
                    <td className="px-2 py-1.5 font-sans font-bold text-slate-700 sticky left-0 bg-inherit">
                      Situação
                    </td>
                    <td colSpan={12} className="px-1 py-1.5 text-right font-sans text-[11px] text-slate-600">
                      {dreConciliado
                        ? 'Todos os 12 meses fechados com Diferença = R$ 0,00'
                        : 'Há mês(es) com divergência entre Saldo Final e Saldo em Banco + Caixa'}
                    </td>
                    <td
                      className={`px-2 py-1.5 text-right font-sans font-bold sticky right-0 bg-inherit whitespace-nowrap ${
                        dreConciliado ? 'text-[#047857]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {dreConciliado ? 'Conciliado' : 'Verificar'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {detalhamentoCaixaAno && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0F2744]">
                  Caixa — Detalhamento do Valor em Espécie ({exercicioAtivo})
                </h3>
                <span className="text-xs font-mono-num font-bold text-[#0F2744]">
                  Total: {formatBRL(detalhamentoCaixaAno.totalCentavos)}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                <div className="md:col-span-2 overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                      <tr>
                        <th className="px-4 py-2">Histórico / Movimentação em Espécie</th>
                        <th className="px-4 py-2 text-right">Valor (R$)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detalhamentoCaixaAno.itens.map((it, idx) => (
                        <tr key={`${it.descricao}_${idx}`} className="hover:bg-slate-50">
                          <td className="px-4 py-1.5 text-slate-700">{it.descricao}</td>
                          <td
                            className={`px-4 py-1.5 text-right font-mono-num font-medium ${
                              it.valorCentavos < 0 ? 'text-[#B91C1C]' : 'text-slate-800'
                            }`}
                          >
                            {formatBRL(it.valorCentavos)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-slate-100 font-bold text-[#0F2744]">
                        <td className="px-4 py-2">TOTAL EM CAIXA</td>
                        <td className="px-4 py-2 text-right font-mono-num">
                          {formatBRL(detalhamentoCaixaAno.totalCentavos)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="p-4 bg-slate-50/50 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Custódia do Caixa Físico
                  </div>
                  <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-md">
                    {detalhamentoCaixaAno.custodiantes.map((c, idx) => (
                      <div
                        key={`${c.descricao}_${idx}`}
                        className="px-3.5 py-2.5 flex items-center justify-between text-sm"
                      >
                        <span className="font-medium text-slate-800">{c.descricao}</span>
                        <span className="font-mono-num font-bold text-[#0F2744]">
                          {formatBRL(c.valorCentavos)}
                        </span>
                      </div>
                    ))}
                    <div className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-slate-100 font-bold text-[#0F2744]">
                      <span>Soma Custódia</span>
                      <span className="font-mono-num">
                        {formatBRL(
                          detalhamentoCaixaAno.custodiantes.reduce((s, c) => s + c.valorCentavos, 0)
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ABA 3: CONCILIAR EXTRATO BB */}
      {aba === 'extrato' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#0F2744]">
                  Importação e Conciliação — Extrato Banco do Brasil (2 linhas)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Une automaticamente a linha de lançamento e a linha de complemento (CPF/pagador), sugere anuidades, tarifas bancárias e transferências BB RF Simples Ágil, e detecta duplicidades.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] cursor-pointer whitespace-nowrap shrink-0">
                  <Upload className="w-4 h-4" />
                  Selecionar CSV do BB
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleUploadExtrato}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleCarregarAmostraBB('2026')}
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 whitespace-nowrap shrink-0"
                >
                  Testar com Extrato 2026
                </button>
                <button
                  type="button"
                  onClick={() => void handleCarregarAmostraBB('2025')}
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 whitespace-nowrap shrink-0"
                >
                  Testar com Extrato 2025
                </button>
              </div>
            </div>

            {/* Mapeador de layout visual (DE -> PARA) */}
            <div className="border-t border-slate-200 pt-4 grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Layout salvo do banco
                </label>
                <select
                  value={layoutSelecionadoId}
                  onChange={(e) => handleSelecionarLayoutPreset(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {state.configEntidade.layoutsExtrato.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Linha inicial</label>
                <input
                  type="number"
                  min={1}
                  value={layoutEdit.linhaCabecalho}
                  onChange={(e) => {
                    const next = { ...layoutEdit, linhaCabecalho: Number(e.target.value) || 1 };
                    setLayoutEdit(next);
                    if (extratoRaw) reprocessarExtrato(extratoRaw, next);
                  }}
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Col. Data (0-idx)</label>
                <input
                  type="number"
                  min={0}
                  value={layoutEdit.colData}
                  onChange={(e) => {
                    const next = { ...layoutEdit, colData: Number(e.target.value) || 0 };
                    setLayoutEdit(next);
                    if (extratoRaw) reprocessarExtrato(extratoRaw, next);
                  }}
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Col. Histórico</label>
                <input
                  type="number"
                  min={0}
                  value={layoutEdit.colHistorico}
                  onChange={(e) => {
                    const next = { ...layoutEdit, colHistorico: Number(e.target.value) || 0 };
                    setLayoutEdit(next);
                    if (extratoRaw) reprocessarExtrato(extratoRaw, next);
                  }}
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Col. Valor</label>
                <input
                  type="number"
                  min={0}
                  value={layoutEdit.colValor}
                  onChange={(e) => {
                    const next = { ...layoutEdit, colValor: Number(e.target.value) || 0 };
                    setLayoutEdit(next);
                    if (extratoRaw) reprocessarExtrato(extratoRaw, next);
                  }}
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md font-mono-num"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-3 flex-wrap">
                <div>
                  <label className="text-xs font-medium text-slate-600 mr-2">Conta destino:</label>
                  <select
                    value={extratoConta}
                    onChange={(e) => setExtratoConta(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {contasLista.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 mr-2">Centro de custo:</label>
                  <select
                    value={extratoCentroCusto}
                    onChange={(e) => setExtratoCentroCusto(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {centrosLista.map((c) => (
                      <option key={c.id} value={c.nome}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {podeEscrever && (
                <button
                  type="button"
                  onClick={handleSalvarLayoutAtual}
                  className="text-xs font-medium text-[#0F2744] hover:underline"
                >
                  Salvar mapeamento de colunas
                </button>
              )}
            </div>

            {amostraColunasCSV.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded p-3 overflow-x-auto">
                <div className="text-xs font-semibold text-slate-600 mb-1">
                  Amostra bruta ({extratoNomeArquivo}) — índices de coluna para conferência:
                </div>
                <table className="text-[11px] font-mono-num text-slate-600">
                  <tbody>
                    {amostraColunasCSV.slice(0, 4).map((row, rIdx) => (
                      <tr key={rIdx}>
                        <td className="pr-2 font-bold text-slate-400">L{rIdx + 1}</td>
                        {row.slice(0, 11).map((cell, cIdx) => (
                          <td key={cIdx} className="pr-3 whitespace-nowrap">
                            <span className="text-slate-400">[{cIdx}]</span> {cell.slice(0, 26)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {itensConciliacao.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm text-slate-700">
                  <strong>{itensConciliacao.length}</strong> itens lidos •{' '}
                  <span className="text-[#047857] font-semibold">
                    {itensSelecionadosCount} novo(s) selecionado(s)
                  </span>{' '}
                  •{' '}
                  <span className="text-[#B45309] font-semibold">
                    {itensDuplicadosCount} duplicado(s) ignorado(s)
                  </span>
                </div>
                {podeEscrever && (
                  <button
                    type="button"
                    disabled={itensSelecionadosCount === 0}
                    onClick={() => setConfirmarImportacao(true)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-white bg-[#047857] rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Confirmar Conciliação ({itensSelecionadosCount})
                  </button>
                )}
              </div>

              <div className="overflow-x-auto max-h-[480px]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-600 sticky top-0 z-10 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2.5 w-10">Inc.</th>
                      <th className="px-3 py-2.5">Data</th>
                      <th className="px-3 py-2.5">Histórico / Pagador</th>
                      <th className="px-3 py-2.5">Tipo</th>
                      <th className="px-3 py-2.5">Categoria</th>
                      <th className="px-3 py-2.5">Associado (se Anuidade)</th>
                      <th className="px-3 py-2.5 text-right">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {itensConciliacao.map((item, idx) => (
                      <tr
                        key={item.id}
                        className={
                          item.duplicado
                            ? 'bg-amber-50/60 opacity-70'
                            : item.revisaoObrigatoria
                            ? 'bg-red-50/60 hover:bg-red-50'
                            : 'hover:bg-slate-50'
                        }
                      >
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            disabled={item.duplicado}
                            checked={item.selecionado}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setItensConciliacao((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, selecionado: checked } : x))
                              );
                            }}
                          />
                        </td>
                        <td className="px-3 py-2 font-mono-num whitespace-nowrap">
                          {formatDateBR(item.data)}
                          {item.duplicado && (
                            <div className="text-[10px] font-semibold text-[#B45309]">Duplicado</div>
                          )}
                        </td>
                        <td className="px-3 py-2 max-w-xs">
                          <div className="text-slate-800 truncate" title={item.historico}>
                            {item.historico}
                          </div>
                          {item.classificacaoOriginal && (
                            <div className="text-[11px] text-slate-500">
                              Rótulo extrato: {item.classificacaoOriginal}
                            </div>
                          )}
                          {item.revisaoObrigatoria && (
                            <div className="text-[11px] font-semibold text-[#B91C1C]">
                              {item.motivoRevisao || 'Revisão obrigatória (não é receita)'}
                            </div>
                          )}
                          {item.documento && (
                            <div className="text-[11px] text-slate-500">Doc: {item.documento}</div>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <select
                            disabled={item.duplicado}
                            value={item.tipo}
                            onChange={(e) => {
                              const val = e.target.value as TipoLancamento;
                              setItensConciliacao((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, tipo: val } : x))
                              );
                            }}
                            className="px-2 py-1 border border-slate-300 rounded bg-white text-xs"
                          >
                            <option value="Entrada">Entrada</option>
                            <option value="Saída">Saída</option>
                            <option value="Transferência">Transferência</option>
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <select
                            disabled={item.duplicado}
                            value={item.categoriaSugerida}
                            onChange={(e) => {
                              const val = e.target.value;
                              setItensConciliacao((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, categoriaSugerida: val } : x
                                )
                              );
                            }}
                            className="px-2 py-1 border border-slate-300 rounded bg-white text-xs max-w-[180px]"
                          >
                            <option value="Transferência entre contas">Transferência entre contas</option>
                            {state.planoContas.map((p) => (
                              <option key={p.id} value={p.nome}>
                                {p.nome}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          {item.tipo === 'Entrada' && item.categoriaSugerida === 'Anuidade' ? (
                            <select
                              disabled={item.duplicado}
                              value={item.matriculaSugerida || ''}
                              onChange={(e) => {
                                const mat = e.target.value || undefined;
                                setItensConciliacao((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, matriculaSugerida: mat } : x
                                  )
                                );
                              }}
                              className="px-2 py-1 border border-slate-300 rounded bg-white text-xs max-w-[180px]"
                            >
                              <option value="">— Não vincular —</option>
                              {state.associados.map((a) => (
                                <option key={a.matricula} value={a.matricula}>
                                  {a.nomeLiterario} ({a.matricula})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num font-semibold whitespace-nowrap">
                          {formatBRL(item.valorCentavos)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ABA 4: ANUIDADES × FICHA FINANCEIRA */}
      {aba === 'anuidades' && <ConciliacaoAnuidadesPanel />}

      {/* ABA 5: PROJETOS / TERMOS DE FOMENTO (Lei 13.019/2014 art. 51) */}
      {aba === 'projetos' && (
        <ProjetosFomentoPanel
          exercicioAtivo={exercicioAtivo}
          onAbrirDRE={(centroNome) => {
            setDreCentroCusto(centroNome);
            setAba('dre');
          }}
          onNovoLancamentoCentro={(centro) => {
            setNovoCentroCusto(centro.nome);
            setNovoRubricaId('');
            if (centro.contaSegregada && contasLista.includes(centro.contaSegregada)) {
              setNovoConta(centro.contaSegregada);
            }
            setModalNovo(true);
          }}
          onMensagem={(msg) => setMensagem(msg)}
        />
      )}

      {/* Modal Novo Lançamento */}
      {modalNovo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-lg border border-slate-200 max-w-lg w-full shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-[#0F2744]">Novo Lançamento no Caixa</h3>
              <button
                type="button"
                onClick={() => setModalNovo(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSalvarLancamento} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
                  <input
                    type="date"
                    required
                    value={novoData}
                    onChange={(e) => setNovoData(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tipo</label>
                  <select
                    value={novoTipo}
                    onChange={(e) => {
                      const t = e.target.value as TipoLancamento;
                      setNovoTipo(t);
                      if (t === 'Entrada') setNovoCategoria('Anuidade');
                      else if (t === 'Saída') setNovoCategoria('Tarifas bancárias');
                      else setNovoCategoria('Transferência entre contas');
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Entrada">Entrada (Receita)</option>
                    <option value="Saída">Saída (Despesa)</option>
                    <option value="Transferência">Transferência entre contas</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {novoTipo === 'Transferência' ? 'Conta de Origem' : 'Conta'}
                  </label>
                  <select
                    value={novoConta}
                    onChange={(e) => setNovoConta(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    {contasLista.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                {novoTipo === 'Transferência' ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Conta de Destino
                    </label>
                    <select
                      value={novoContaDestino}
                      onChange={(e) => setNovoContaDestino(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                    >
                      {contasLista.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Categoria (Plano de Contas)
                    </label>
                    <select
                      value={novoCategoria}
                      onChange={(e) => setNovoCategoria(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                    >
                      {categoriasDisponiveis.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Centro de Custo
                  </label>
                  <select
                    value={novoCentroCusto}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNovoCentroCusto(val);
                      setNovoRubricaId('');
                      const cc = state.configEntidade.centrosCusto.find((c) => c.nome === val);
                      if (cc?.contaSegregada && contasLista.includes(cc.contaSegregada)) {
                        setNovoConta(cc.contaSegregada);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    {centrosLista.map((c) => (
                      <option key={c.id} value={c.nome}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Valor (R$)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: 150,00"
                    value={novoValorStr}
                    onChange={(e) => setNovoValorStr(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono-num"
                  />
                </div>
              </div>

              {isNovoTermoFomento && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                  <div className="text-xs font-bold text-[#0F2744] uppercase tracking-wide">
                    Campos MROSC — Termo de Fomento
                  </div>
                  {novoTipo === 'Saída' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Rubrica do Plano de Trabalho
                      </label>
                      <select
                        value={novoRubricaId}
                        onChange={(e) => setNovoRubricaId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                      >
                        <option value="">— Selecionar rubrica —</option>
                        {(centroNovoSelecionado?.rubricas || []).map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.nome} (Previsto: {formatBRL(r.valorPrevisto)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Doc. Fiscal (NF / Recibo)
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: NF-e 1234"
                        value={novoNumeroDocFiscal}
                        onChange={(e) => setNovoNumeroDocFiscal(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Favorecido / Fornecedor
                      </label>
                      <input
                        type="text"
                        placeholder="Razão social ou nome"
                        value={novoFavorecido}
                        onChange={(e) => setNovoFavorecido(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        CNPJ / CPF Fornecedor
                      </label>
                      <input
                        type="text"
                        placeholder="00.000.000/0001-00"
                        value={novoFornecedorCnpjCpf}
                        onChange={(e) => setNovoFornecedorCnpjCpf(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md bg-white font-mono-num"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Histórico</label>
                <input
                  type="text"
                  required
                  placeholder="Descrição clara da receita ou despesa"
                  value={novoHistorico}
                  onChange={(e) => setNovoHistorico(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nº Documento / NF (opcional)
                  </label>
                  <input
                    type="text"
                    value={novoDocumento}
                    onChange={(e) => setNovoDocumento(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Link / Ref. Comprovante (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="URL ou nº recibo"
                    value={novoComprovante}
                    onChange={(e) => setNovoComprovante(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalNovo(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
                >
                  Salvar Lançamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(excluirId)}
        title="Excluir lançamento do caixa?"
        message="Esta ação remove o lançamento selecionado do livro caixa e ficará registrada na trilha de auditoria. Para estornar pagamentos de anuidades, utilize a opção Estorno na aba Anuidades."
        confirmLabel="Excluir lançamento"
        danger
        onCancel={() => setExcluirId(null)}
        onConfirm={() => {
          if (excluirId) excluirLancamento(excluirId);
          setExcluirId(null);
          setMensagem('Lançamento excluído do caixa.');
        }}
      />

      <ConfirmDialog
        open={confirmarImportacao}
        title={`Conciliar ${itensSelecionadosCount} lançamento(s) do extrato?`}
        message={`Os lançamentos serão gravados na conta "${extratoConta}" (centro de custo "${extratoCentroCusto}"). Entradas classificadas como Anuidade com associado vinculado baixarão automaticamente as anuidades em aberto pela regra FIFO.`}
        confirmLabel="Confirmar importação"
        onCancel={() => setConfirmarImportacao(false)}
        onConfirm={handleConfirmarImportacaoExtrato}
      />
    </div>
  );
};
