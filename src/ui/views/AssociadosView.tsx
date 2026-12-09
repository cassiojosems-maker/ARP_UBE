import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  Download,
  Edit3,
  FileText,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useAppStore } from '../../data/store';
import {
  Associado,
  CategoriaAssociado,
  RegraAnuidade,
  StatusAssociado,
} from '../../domain/types';
import {
  formatBRL,
  formatDateBR,
  hojeISO,
  maskCPF,
  normalizeName,
} from '../../domain/formatters';
import { isAssociadoInadimplente } from '../../domain/anuidadeRules';
import {
  CampoFocoFicha,
  gerarPendenciasCadastroCSV,
  GravidadePendencia,
  listarPendenciasCadastro,
} from '../../domain/pendenciasCadastro';
import { obterSaldoCreditoPendente } from '../../domain/creditoRules';
import { downloadCSVBR } from '../../data/csvParsers';
import { gerarPendenciasCadastroPDF } from '../../data/pdfGenerators';
import { StatusAssociadoLabel } from '../components/StatusText';

interface AssociadosViewProps {
  onAbrirFicha: (assoc: Associado) => void;
  onIrParaVinculos: () => void;
  abaInicial?: 'lista' | 'pendencias';
}

const PAGE_SIZE = 15;

export const AssociadosView: React.FC<AssociadosViewProps> = ({
  onAbrirFicha,
  onIrParaVinculos,
  abaInicial,
}) => {
  const { state, podeEscrever, isAdmin, usuarioAtualLabel, salvarAssociado } = useAppStore();
  const hoje = hojeISO();

  const [aba, setAba] = useState<'lista' | 'pendencias'>(abaInicial || 'lista');
  useEffect(() => {
    if (abaInicial) setAba(abaInicial);
  }, [abaInicial]);

  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<string>('todos');
  const [filtroCategoria, setFiltroCategoria] = useState<string>('todos');
  const [filtroRegra, setFiltroRegra] = useState<string>('todos');
  const [filtroSituacao, setFiltroSituacao] = useState<string>('todos');
  const [filtroSomenteCredito, setFiltroSomenteCredito] = useState(false);
  const [filtroGravidade, setFiltroGravidade] = useState<'TODAS' | GravidadePendencia>('TODAS');
  const [filtroSomenteCriadaPagamento, setFiltroSomenteCriadaPagamento] = useState(false);
  const [ordenacao, setOrdenacao] = useState<'matricula' | 'nomeLiterario' | 'anoFiliacao'>('matricula');
  const [ordemAsc, setOrdemAsc] = useState(true);
  const [pagina, setPagina] = useState(1);

  const [modalAberto, setModalAberto] = useState(false);
  const [editandoNovo, setEditandoNovo] = useState(false);
  const [form, setForm] = useState<Associado | null>(null);
  const [erroForm, setErroForm] = useState('');
  const [campoFocoInicial, setCampoFocoInicial] = useState<CampoFocoFicha | null>(null);

  const nomeCivilRef = useRef<HTMLInputElement | null>(null);
  const dataFiliacaoRef = useRef<HTMLInputElement | null>(null);
  const regraRef = useRef<HTMLSelectElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const telefoneRef = useRef<HTMLInputElement | null>(null);
  const enderecoRef = useRef<HTMLInputElement | null>(null);
  const aniversarioRef = useRef<HTMLInputElement | null>(null);
  const statusRef = useRef<HTMLSelectElement | null>(null);

  useEffect(() => {
    if (!modalAberto || !campoFocoInicial) return;
    const timer = setTimeout(() => {
      const targetMap: Record<CampoFocoFicha, HTMLElement | null> = {
        nomeCivil: nomeCivilRef.current,
        dataFiliacao: dataFiliacaoRef.current,
        regraAnuidade: regraRef.current,
        email: emailRef.current,
        telefone: telefoneRef.current,
        endereco: enderecoRef.current,
        aniversarioDDMM: aniversarioRef.current,
        status: statusRef.current,
      };
      const el = targetMap[campoFocoInicial];
      if (el) {
        el.focus();
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [modalAberto, campoFocoInicial]);

  const inadimplenciaMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const a of state.associados) {
      map.set(a.matricula, isAssociadoInadimplente(a, state.anuidades, hoje));
    }
    return map;
  }, [state.associados, state.anuidades, hoje]);

  const creditosPorMat = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of state.associados) {
      const saldo = obterSaldoCreditoPendente(a.matricula, state.creditos || []);
      if (saldo > 0) map.set(a.matricula, saldo);
    }
    return map;
  }, [state.associados, state.creditos]);

  const vinculosAbertos = useMemo(
    () => state.vinculosPendentes.filter((v) => !v.resolvido),
    [state.vinculosPendentes]
  );

  const pendenciasLista = useMemo(
    () => listarPendenciasCadastro(state.associados, state.anuidades, state.creditos || []),
    [state.associados, state.anuidades, state.creditos]
  );

  const pendenciasFiltradas = useMemo(
    () =>
      pendenciasLista.filter((item) => {
        if (filtroGravidade !== 'TODAS' && item.avaliacao.gravidade !== filtroGravidade) return false;
        if (filtroSomenteCriadaPagamento && !item.avaliacao.criadaPorPagamento) return false;
        return true;
      }),
    [pendenciasLista, filtroGravidade, filtroSomenteCriadaPagamento]
  );

  const totalPendencias = pendenciasLista.length;

  const filtrados = useMemo(() => {
    const q = normalizeName(busca);
    const lista = state.associados.filter((a) => {
      if (q) {
        const alvo = normalizeName(
          `${a.matricula} ${a.nomeCivil} ${a.nomeLiterario} ${a.email} ${(a.aliases || []).join(' ')}`
        );
        if (!alvo.includes(q)) return false;
      }
      if (filtroStatus !== 'todos' && a.status !== filtroStatus) return false;
      if (filtroCategoria !== 'todos' && a.categoria !== filtroCategoria) return false;
      if (filtroRegra !== 'todos' && (a.regraAnuidade || 'SEM_REGRA') !== filtroRegra) return false;
      if (filtroSituacao !== 'todos') {
        const inad = inadimplenciaMap.get(a.matricula) ?? false;
        if (filtroSituacao === 'inadimplente' && !inad) return false;
        if (filtroSituacao === 'adimplente' && inad) return false;
      }
      if (filtroSomenteCredito && !(creditosPorMat.get(a.matricula) ?? 0)) return false;
      return true;
    });

    lista.sort((a, b) => {
      let cmp = 0;
      if (ordenacao === 'matricula') cmp = a.matricula.localeCompare(b.matricula);
      else if (ordenacao === 'nomeLiterario') cmp = a.nomeLiterario.localeCompare(b.nomeLiterario);
      else cmp = (a.anoFiliacao ?? 0) - (b.anoFiliacao ?? 0);
      return ordemAsc ? cmp : -cmp;
    });

    return lista;
  }, [
    state.associados,
    busca,
    filtroStatus,
    filtroCategoria,
    filtroRegra,
    filtroSituacao,
    filtroSomenteCredito,
    creditosPorMat,
    ordenacao,
    ordemAsc,
    inadimplenciaMap,
  ]);

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / PAGE_SIZE));
  const paginaSegura = Math.min(pagina, totalPaginas);
  const paginados = filtrados.slice((paginaSegura - 1) * PAGE_SIZE, paginaSegura * PAGE_SIZE);

  const abrirNovo = () => {
    const maxNum = state.associados.reduce((max, a) => {
      const m = a.matricula.match(/(\d+)$/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    const proximaMat = `UBE-${String(maxNum + 1).padStart(4, '0')}`;
    const anoAtual = Number(hoje.slice(0, 4));
    setForm({
      matricula: proximaMat,
      nomeCivil: '',
      nomeLiterario: '',
      aniversarioDDMM: '',
      dataFiliacao: hoje,
      anoFiliacao: anoAtual,
      regraAnuidade: 'NOVO_2024',
      categoria: 'Efetivo',
      ataIsencao: '',
      status: 'Ativo',
      email: '',
      telefone: '',
      endereco: '',
      cpf: '',
      aliases: [],
      observacoes: '',
      oposicaoComunicacao: false,
      criadoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString(),
    });
    setEditandoNovo(true);
    setCampoFocoInicial(null);
    setErroForm('');
    setModalAberto(true);
  };

  const abrirEdicao = (assoc: Associado, focoInicial?: CampoFocoFicha | null) => {
    setForm({ ...assoc, aliases: [...(assoc.aliases || [])] });
    setEditandoNovo(false);
    setCampoFocoInicial(focoInicial || null);
    setErroForm('');
    setModalAberto(true);
  };

  const handleSalvar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.matricula.trim() || !form.nomeCivil.trim() || !form.nomeLiterario.trim()) {
      setErroForm('Matrícula, Nome Civil e Nome Literário são obrigatórios.');
      return;
    }
    if (form.categoria === 'Isento por deliberação' && !form.ataIsencao?.trim()) {
      setErroForm('Isenção por deliberação exige informar o número e a data da ata da diretoria.');
      return;
    }

    const anoCalc = form.dataFiliacao
      ? Number(form.dataFiliacao.slice(0, 4))
      : form.anoFiliacao;
    const regraCalc: RegraAnuidade = anoCalc
      ? anoCalc >= 2024
        ? 'NOVO_2024'
        : 'ANTERIOR_2024'
      : '';
    const regraFinal = form.regraAnuidade || regraCalc;

    const nomeCivilOk =
      form.nomeCivil.trim().length >= 4 && !/(?:\.{2,}|…)$/.test(form.nomeCivil.trim());
    const emailOk = Boolean(form.email && form.email.includes('@'));
    const filiacaoConfirmada = Boolean(form.dataFiliacaoConfirmada) && Boolean(anoCalc) && Boolean(regraFinal);
    const dadosEssenciaisOk = filiacaoConfirmada && nomeCivilOk && emailOk;

    salvarAssociado(
      {
        ...form,
        anoFiliacao: anoCalc ?? null,
        regraAnuidade: regraFinal,
        filiacaoProvisoria: form.filiacaoProvisoria ? !filiacaoConfirmada : false,
        dadosIncompletos: form.dadosIncompletos ? !dadosEssenciaisOk : false,
        pendenciasCadastro: dadosEssenciaisOk ? '' : form.pendenciasCadastro,
      },
      editandoNovo
    );
    setModalAberto(false);
  };

  const handleExportarPendenciasCSV = () => {
    const csv = gerarPendenciasCadastroCSV(state.associados, state.anuidades, state.creditos || []);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pendencias_cadastro_${hoje.replace(/-/g, '')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportarCSV = () => {
    downloadCSVBR(
      [
        'Matrícula',
        'Nome Civil',
        'Nome Literário',
        'Filiação',
        'Regra',
        'Categoria',
        'Status',
        'Situação Financeira',
        'E-mail',
      ],
      filtrados.map((a) => [
        a.matricula,
        a.nomeCivil,
        a.nomeLiterario,
        a.dataFiliacao ? formatDateBR(a.dataFiliacao) : String(a.anoFiliacao || ''),
        a.regraAnuidade || 'Pendente',
        a.categoria,
        a.status,
        inadimplenciaMap.get(a.matricula) ? 'Inadimplente' : 'Adimplente',
        a.email || '',
      ]),
      `Associados_UBE_MS_${hoje}.csv`
    );
  };

  const alternarOrdem = (campo: 'matricula' | 'nomeLiterario' | 'anoFiliacao') => {
    if (ordenacao === campo) setOrdemAsc(!ordemAsc);
    else {
      setOrdenacao(campo);
      setOrdemAsc(true);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Associados</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {state.associados.length} associados cadastrados · Chave primária por matrícula (UBE-MS).
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={exportarCSV}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Exportar CSV
          </button>
          {podeEscrever && (
            <button
              type="button"
              onClick={abrirNovo}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#0F2744] text-white rounded-md hover:bg-[#163357] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Novo associado
            </button>
          )}
        </div>
      </div>

      {/* Abas funcionais */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setAba('lista')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            aba === 'lista'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Cadastro geral ({state.associados.length})
        </button>
        <button
          type="button"
          onClick={() => setAba('pendencias')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            aba === 'pendencias'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Pendências de cadastro ({totalPendencias})
        </button>
      </div>

      {aba === 'pendencias' ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(['TODAS', 'CRÍTICA', 'ALTA', 'MÉDIA', 'BAIXA'] as const).map((grav) => (
                  <button
                    key={grav}
                    type="button"
                    onClick={() => setFiltroGravidade(grav)}
                    className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                      filtroGravidade === grav
                        ? 'bg-[#0F2744] text-white border-[#0F2744]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {grav === 'TODAS' ? `Todas (${pendenciasLista.length})` : grav}
                  </button>
                ))}
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filtroSomenteCriadaPagamento}
                  onChange={(e) => setFiltroSomenteCriadaPagamento(e.target.checked)}
                />
                Somente ficha criada a partir de pagamento
              </label>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportarPendenciasCSV}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  gerarPendenciasCadastroPDF(
                    pendenciasFiltradas,
                    state.configEntidade,
                    usuarioAtualLabel
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F2744] bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                PDF Diretoria (LGPD)
              </button>
            </div>
          </div>

          {vinculosAbertos.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex items-center justify-between gap-3 text-xs">
              <span className="text-amber-950">
                <strong>{vinculosAbertos.length}</strong> vínculo(s) de nome pendente(s) nas
                planilhas históricas aguardam confirmação na conciliação.
              </span>
              <button
                type="button"
                onClick={onIrParaVinculos}
                className="font-semibold text-[#0F2744] hover:underline whitespace-nowrap shrink-0"
              >
                Abrir fila de conciliação →
              </button>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                    <th className="py-2.5 px-4">Matrícula</th>
                    <th className="py-2.5 px-4">Associado</th>
                    <th className="py-2.5 px-4">Gravidade</th>
                    <th className="py-2.5 px-4">Campos faltantes</th>
                    <th className="py-2.5 px-4">Impacto</th>
                    <th className="py-2.5 px-4 text-right">Crédito pendente</th>
                    <th className="py-2.5 px-4 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendenciasFiltradas.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500 text-sm">
                        Nenhuma pendência cadastral encontrada para os filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    pendenciasFiltradas.map(({ associado, avaliacao }) => (
                      <tr key={associado.matricula} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono-num text-xs font-medium text-slate-700 whitespace-nowrap">
                          {associado.matricula}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{associado.nomeLiterario}</div>
                          <div className="text-xs text-slate-500">
                            {associado.nomeCivil}
                            {avaliacao.criadaPorPagamento ? ' · Ficha criada de pagamento' : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap text-xs font-bold">
                          <span
                            className={
                              avaliacao.gravidade === 'CRÍTICA'
                                ? 'text-[#B91C1C]'
                                : avaliacao.gravidade === 'ALTA'
                                ? 'text-[#B45309]'
                                : avaliacao.gravidade === 'MÉDIA'
                                ? 'text-[#0F2744]'
                                : 'text-slate-600'
                            }
                          >
                            {avaliacao.gravidade}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-700">
                          {avaliacao.campos.join(', ')}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">
                          {avaliacao.impactos.join(' · ')}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-xs font-semibold whitespace-nowrap">
                          {avaliacao.creditoPendenteCentavos > 0 ? (
                            <span className="text-[#0F2744]">
                              {formatBRL(avaliacao.creditoPendenteCentavos)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {podeEscrever && (
                            <button
                              type="button"
                              onClick={() => abrirEdicao(associado, avaliacao.campoPrioritario)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0F2744] rounded hover:bg-[#193B63] whitespace-nowrap"
                            >
                              Completar ficha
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
      ) : (
        <>
          {/* Filtros */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={busca}
                onChange={(e) => {
                  setBusca(e.target.value);
                  setPagina(1);
                }}
                placeholder="Buscar nome, matrícula ou e-mail..."
                aria-label="Buscar associado"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
              />
            </div>

            <select
              value={filtroStatus}
              onChange={(e) => {
                setFiltroStatus(e.target.value);
                setPagina(1);
              }}
              aria-label="Filtrar por status"
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="todos">Todos os status</option>
              <option value="Ativo">Ativo</option>
              <option value="Licenciado">Licenciado</option>
              <option value="Desligado">Desligado</option>
              <option value="A confirmar">A confirmar</option>
            </select>

            <select
              value={filtroCategoria}
              onChange={(e) => {
                setFiltroCategoria(e.target.value);
                setPagina(1);
              }}
              aria-label="Filtrar por categoria"
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="todos">Todas categorias</option>
              <option value="Efetivo">Efetivo</option>
              <option value="Honorário/Benemérito">Honorário/Benemérito</option>
              <option value="Isento por deliberação">Isento por deliberação</option>
            </select>

            <select
              value={filtroRegra}
              onChange={(e) => {
                setFiltroRegra(e.target.value);
                setPagina(1);
              }}
              aria-label="Filtrar por regra de anuidade"
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="todos">Todas as regras</option>
              <option value="NOVO_2024">Filiados ≥ 2024 (Regra A)</option>
              <option value="ANTERIOR_2024">Anterior a 2024 (Regra B)</option>
              <option value="SEM_REGRA">Sem data de filiação</option>
            </select>

            <select
              value={filtroSituacao}
              onChange={(e) => {
                setFiltroSituacao(e.target.value);
                setPagina(1);
              }}
              aria-label="Filtrar por situação financeira"
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="todos">Adimplência: todas</option>
              <option value="adimplente">Adimplente</option>
              <option value="inadimplente">Inadimplente</option>
            </select>

            <label className="lg:col-span-6 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={filtroSomenteCredito}
                onChange={(e) => {
                  setFiltroSomenteCredito(e.target.checked);
                  setPagina(1);
                }}
              />
              Somente associados com crédito pendente ({creditosPorMat.size})
            </label>
          </div>

          {/* Tabela */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => alternarOrdem('matricula')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        Matrícula <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => alternarOrdem('nomeLiterario')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        Nome literário / Civil <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => alternarOrdem('anoFiliacao')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        Filiação / Regra <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-4">Contato</th>
                    <th className="py-2.5 px-4">Status / Situação</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginados.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        Nenhum associado encontrado com os filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    paginados.map((a) => {
                      const inad = inadimplenciaMap.get(a.matricula) ?? false;
                      return (
                        <tr key={a.matricula} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono-num text-xs font-medium text-slate-700">
                            {a.matricula}
                          </td>
                          <td className="py-2.5 px-4">
                            <p className="font-medium text-slate-900">{a.nomeLiterario}</p>
                            <p className="text-xs text-slate-500">
                              {a.nomeCivil}
                              {a.cpf ? ` · CPF ${maskCPF(a.cpf, isAdmin)}` : ''}
                            </p>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            <p className="font-mono-num">
                              {a.dataFiliacao
                                ? formatDateBR(a.dataFiliacao)
                                : a.anoFiliacao ?? 'Sem data'}
                            </p>
                            <p className="text-slate-500">
                              {a.regraAnuidade === 'NOVO_2024'
                                ? 'Regra A (≥ 2024)'
                                : a.regraAnuidade === 'ANTERIOR_2024'
                                ? 'Regra B (< 2024)'
                                : 'Pendência'}
                              {a.categoria !== 'Efetivo' ? ` · ${a.categoria}` : ''}
                            </p>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            {a.email ? (
                              <p className="truncate max-w-[200px]">{a.email}</p>
                            ) : (
                              <p className="text-amber-700 inline-flex items-center gap-1">
                                <AlertCircle className="w-3 h-3" /> Sem e-mail
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-1.5 text-xs">
                              <StatusAssociadoLabel status={a.status} />
                              <span className="text-slate-300">·</span>
                              <span
                                className={
                                  inad
                                    ? 'text-red-700 font-semibold'
                                    : 'text-emerald-700 font-medium'
                                }
                              >
                                {inad ? 'Inadimplente' : 'Adimplente'}
                              </span>
                            </div>
                            {(creditosPorMat.get(a.matricula) ?? 0) > 0 && (
                              <div className="text-[11px] font-semibold text-[#0F2744] mt-0.5 font-mono-num">
                                Crédito: {formatBRL(creditosPorMat.get(a.matricula) ?? 0)}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => onAbrirFicha(a)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                Ficha
                              </button>
                              {podeEscrever && (
                                <button
                                  type="button"
                                  onClick={() => abrirEdicao(a)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  Editar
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

            {/* Paginação */}
            <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>
                Exibindo {paginados.length} de {filtrados.length} associados
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={paginaSegura <= 1}
                  onClick={() => setPagina(paginaSegura - 1)}
                  className="px-2.5 py-1 border border-slate-300 rounded disabled:opacity-40"
                >
                  Anterior
                </button>
                <span className="font-mono-num">
                  Página {paginaSegura} / {totalPaginas}
                </span>
                <button
                  type="button"
                  disabled={paginaSegura >= totalPaginas}
                  onClick={() => setPagina(paginaSegura + 1)}
                  className="px-2.5 py-1 border border-slate-300 rounded disabled:opacity-40"
                >
                  Próxima
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Modal de Cadastro / Edição de Associado */}
      {modalAberto && form && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-assoc-titulo"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="modal-assoc-titulo" className="text-base font-semibold text-slate-900">
                {editandoNovo
                  ? 'Cadastrar Novo Associado'
                  : `Editar Associado — ${form.matricula}`}
              </h2>
              <button
                type="button"
                onClick={() => setModalAberto(false)}
                aria-label="Fechar formulário de associado"
                className="text-slate-400 hover:text-slate-700 p-1 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvar} className="p-6 overflow-y-auto space-y-4">
              {erroForm && (
                <div className="p-3 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md">
                  {erroForm}
                </div>
              )}

              {(form.dadosIncompletos || form.filiacaoProvisoria) && (
                <div className="p-3 text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-md">
                  <strong>Ficha com dados provisórios/incompletos:</strong> confirme a data de
                  filiação abaixo e preencha nome civil completo e e-mail para remover a marcação.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="assoc-mat" className="block text-xs font-medium text-slate-700 mb-1">
                    Matrícula *
                  </label>
                  <input
                    id="assoc-mat"
                    type="text"
                    disabled={!editandoNovo}
                    value={form.matricula}
                    onChange={(e) => setForm({ ...form, matricula: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md disabled:bg-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="assoc-civil" className="block text-xs font-medium text-slate-700 mb-1">
                    Nome civil *
                  </label>
                  <input
                    ref={nomeCivilRef}
                    id="assoc-civil"
                    type="text"
                    value={form.nomeCivil}
                    onChange={(e) => setForm({ ...form, nomeCivil: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="assoc-lit" className="block text-xs font-medium text-slate-700 mb-1">
                    Nome literário *
                  </label>
                  <input
                    id="assoc-lit"
                    type="text"
                    value={form.nomeLiterario}
                    onChange={(e) => setForm({ ...form, nomeLiterario: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="assoc-aniv" className="block text-xs font-medium text-slate-700 mb-1">
                    Aniversário (DD/MM)
                  </label>
                  <input
                    ref={aniversarioRef}
                    id="assoc-aniv"
                    type="text"
                    placeholder="16/12"
                    value={form.aniversarioDDMM}
                    onChange={(e) => setForm({ ...form, aniversarioDDMM: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="assoc-datafil" className="block text-xs font-medium text-slate-700 mb-1">
                    Data de filiação
                  </label>
                  <input
                    ref={dataFiliacaoRef}
                    id="assoc-datafil"
                    type="date"
                    value={form.dataFiliacao}
                    onChange={(e) => {
                      const val = e.target.value;
                      const ano = val ? Number(val.slice(0, 4)) : form.anoFiliacao;
                      setForm({
                        ...form,
                        dataFiliacao: val,
                        anoFiliacao: ano,
                        regraAnuidade: ano ? (ano >= 2024 ? 'NOVO_2024' : 'ANTERIOR_2024') : '',
                      });
                    }}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="assoc-anofil" className="block text-xs font-medium text-slate-700 mb-1">
                    Ano de filiação
                  </label>
                  <input
                    id="assoc-anofil"
                    type="number"
                    min={1950}
                    max={2100}
                    value={form.anoFiliacao ?? ''}
                    onChange={(e) => {
                      const ano = e.target.value ? Number(e.target.value) : null;
                      setForm({
                        ...form,
                        anoFiliacao: ano,
                        regraAnuidade: ano ? (ano >= 2024 ? 'NOVO_2024' : 'ANTERIOR_2024') : '',
                      });
                    }}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="assoc-regra" className="block text-xs font-medium text-slate-700 mb-1">
                    Regra de anuidade
                  </label>
                  <select
                    ref={regraRef}
                    id="assoc-regra"
                    value={form.regraAnuidade}
                    onChange={(e) =>
                      setForm({ ...form, regraAnuidade: e.target.value as RegraAnuidade })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Sem regra (pendente)</option>
                    <option value="NOVO_2024">NOVO_2024 (1º isento, 2º 50%)</option>
                    <option value="ANTERIOR_2024">ANTERIOR_2024 (Integral)</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.dataFiliacaoConfirmada)}
                  onChange={(e) =>
                    setForm({ ...form, dataFiliacaoConfirmada: e.target.checked })
                  }
                />
                <span>
                  Data de filiação confirmada pela secretaria (necessário para concluir ficha
                  provisória e liberar cobrança regular)
                </span>
              </label>

              {form.regraAnuidade === 'NOVO_2024' && (
                <label className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                  <input
                    type="checkbox"
                    checked={Boolean(form.renunciaIsencao1oAno)}
                    onChange={(e) =>
                      setForm({ ...form, renunciaIsencao1oAno: e.target.checked })
                    }
                  />
                  <span>Optou por pagar o 1º ano (a isenção é opcional)</span>
                </label>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="assoc-cat" className="block text-xs font-medium text-slate-700 mb-1">
                    Categoria
                  </label>
                  <select
                    id="assoc-cat"
                    value={form.categoria}
                    onChange={(e) =>
                      setForm({ ...form, categoria: e.target.value as CategoriaAssociado })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Efetivo">Efetivo</option>
                    <option value="Honorário/Benemérito">Honorário/Benemérito</option>
                    <option value="Isento por deliberação">Isento por deliberação</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="assoc-status" className="block text-xs font-medium text-slate-700 mb-1">
                    Status cadastral
                  </label>
                  <select
                    ref={statusRef}
                    id="assoc-status"
                    value={form.status}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        status: e.target.value as StatusAssociado,
                        dataStatus:
                          e.target.value === 'Licenciado' || e.target.value === 'Desligado'
                            ? form.dataStatus || hoje
                            : '',
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Ativo">Ativo</option>
                    <option value="Licenciado">Licenciado</option>
                    <option value="Desligado">Desligado</option>
                    <option value="A confirmar">A confirmar</option>
                  </select>
                </div>
              </div>

              {form.categoria === 'Isento por deliberação' && (
                <div>
                  <label htmlFor="assoc-ata" className="block text-xs font-medium text-slate-700 mb-1">
                    Número e data da ata de deliberação *
                  </label>
                  <input
                    id="assoc-ata"
                    type="text"
                    value={form.ataIsencao || ''}
                    onChange={(e) => setForm({ ...form, ataIsencao: e.target.value })}
                    placeholder="Ex.: Ata nº 14/2026 de 12/03/2026"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="assoc-email" className="block text-xs font-medium text-slate-700 mb-1">
                    E-mail
                  </label>
                  <input
                    ref={emailRef}
                    id="assoc-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="assoc-tel" className="block text-xs font-medium text-slate-700 mb-1">
                    Telefone / WhatsApp
                  </label>
                  <input
                    ref={telefoneRef}
                    id="assoc-tel"
                    type="text"
                    value={form.telefone}
                    onChange={(e) => setForm({ ...form, telefone: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="assoc-cpf" className="block text-xs font-medium text-slate-700 mb-1">
                    CPF (opcional — LGPD)
                  </label>
                  <input
                    id="assoc-cpf"
                    type="text"
                    value={form.cpf || ''}
                    onChange={(e) => setForm({ ...form, cpf: e.target.value })}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="assoc-end" className="block text-xs font-medium text-slate-700 mb-1">
                  Endereço
                </label>
                <input
                  ref={enderecoRef}
                  id="assoc-end"
                  type="text"
                  value={form.endereco}
                  onChange={(e) => setForm({ ...form, endereco: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label htmlFor="assoc-obs" className="block text-xs font-medium text-slate-700 mb-1">
                  Observações
                </label>
                <textarea
                  id="assoc-obs"
                  rows={2}
                  value={form.observacoes}
                  onChange={(e) => setForm({ ...form, observacoes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={Boolean(form.oposicaoComunicacao)}
                  onChange={(e) => setForm({ ...form, oposicaoComunicacao: e.target.checked })}
                />
                Oposição à comunicação institucional (aniversário/correspondência — LGPD art. 7º, IX)
              </label>

              <p className="text-xs text-slate-500">
                Ao salvar com data de filiação atualizada, anuidades em aberto serão recalculadas
                automaticamente. Anuidades já pagas nunca são alteradas.
              </p>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalAberto(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-[#0F2744] text-white rounded-md hover:bg-[#163357]"
                >
                  Salvar associado
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
