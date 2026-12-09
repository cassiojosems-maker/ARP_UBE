import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Link2,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '../../data/store';
import { AppDataState, Associado } from '../../domain/types';
import { formatBRL, formatDateBR, hojeISO, normalizeName } from '../../domain/formatters';
import {
  downloadCSVBR,
  PagamentoAnuidadeImportado,
  parseAnuidadesMensaisCSV,
  parseAssociadosLimpoCSV,
  parseDeParaNomesCSV,
  parseParcelamentosCSV,
} from '../../data/csvParsers';
import { gerarRelacaoInadimplentesPDF } from '../../data/pdfGenerators';
import { ATTACHED_CSV_PATHS } from '../../data/seedLoader';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ImportadorCaixaHistoricoPanel } from '../components/ImportadorCaixaHistoricoPanel';
import { ImportarBaixasSugeridasPanel } from '../components/ImportarBaixasSugeridasPanel';

type TipoImportacao =
  | 'associados'
  | 'de_para'
  | 'anuidades'
  | 'parcelamentos'
  | 'caixa_historico';

interface ImportarExportarViewProps {
  onAbrirConciliacaoD3?: () => void;
}

export const ImportarExportarView: React.FC<ImportarExportarViewProps> = ({
  onAbrirConciliacaoD3,
}) => {
  const {
    state,
    exercicioAtivo,
    podeEscrever,
    isAdmin,
    resolverVinculoPendente,
    adicionarVinculosPendentes,
    importarAssociadosEmLote,
    importarPagamentosAnuidadeLote,
    restaurarBackupJSON,
    recarregarSeedUBEMS,
  } = useAppStore();

  const [aba, setAba] = useState<'importar' | 'baixas_sugeridas' | 'vinculos' | 'exportar'>(
    'importar'
  );
  const [tipoImport, setTipoImport] = useState<TipoImportacao>('associados');
  const [anoAnuidadeImport, setAnoAnuidadeImport] = useState<number>(2025);
  const [csvNome, setCsvNome] = useState('');
  const [csvRaw, setCsvRaw] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [confirmImportOpen, setConfirmImportOpen] = useState(false);

  // Vínculos pendentes
  const [buscaVinculo, setBuscaVinculo] = useState('');
  const [selecaoVinculo, setSelecaoVinculo] = useState<Record<string, string>>({});

  // Backup JSON
  const [backupPendente, setBackupPendente] = useState<AppDataState | null>(null);
  const [confirmResetSeed, setConfirmResetSeed] = useState(false);

  const pendentesNaoResolvidos = useMemo(
    () => state.vinculosPendentes.filter((v) => !v.resolvido),
    [state.vinculosPendentes]
  );

  const pendentesFiltrados = useMemo(() => {
    const q = normalizeName(buscaVinculo);
    return pendentesNaoResolvidos.filter((v) => {
      if (!q) return true;
      return normalizeName(`${v.nomeOrigem} ${v.nomeSugerido} ${v.exercicios}`).includes(q);
    });
  }, [pendentesNaoResolvidos, buscaVinculo]);

  // Aliases conhecidos para preview de anuidades/parcelamentos
  const aliasesConhecidos = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of state.associados) {
      for (const al of a.aliases || []) {
        map[normalizeName(al)] = a.matricula;
      }
    }
    return map;
  }, [state.associados]);

  // Prévia dinâmica do arquivo carregado
  const previaImport = useMemo(() => {
    if (!csvRaw) return null;
    if (tipoImport === 'associados') {
      const parsed = parseAssociadosLimpoCSV(csvRaw);
      const existentes = new Set(state.associados.map((a) => a.matricula));
      const novos = parsed.filter((a) => !existentes.has(a.matricula)).length;
      const atualizacoes = parsed.length - novos;
      return {
        tipo: 'associados' as const,
        total: parsed.length,
        resumo: `${parsed.length} associados identificados (${novos} novos, ${atualizacoes} atualizações por matrícula).`,
        associados: parsed,
      };
    }
    if (tipoImport === 'de_para') {
      const parsed = parseDeParaNomesCSV(csvRaw);
      return {
        tipo: 'de_para' as const,
        total: Object.keys(parsed.aliasesExatos).length + parsed.vinculosPendentes.length,
        resumo: `${Object.keys(parsed.aliasesExatos).length} vínculos exatos + ${parsed.vinculosPendentes.length} itens enviados à fila de Vínculos Pendentes.`,
        dePara: parsed,
      };
    }
    if (tipoImport === 'anuidades') {
      const parsed = parseAnuidadesMensaisCSV(
        csvRaw,
        anoAnuidadeImport,
        state.associados,
        aliasesConhecidos
      );
      const vinculados = parsed.pagamentos.filter((p) => p.matricula).length;
      const semVinculo = parsed.pagamentos.length - vinculados;
      return {
        tipo: 'anuidades' as const,
        total: parsed.pagamentos.length,
        resumo: `${parsed.pagamentos.length} recebimento(s) mensais lidos para ${anoAnuidadeImport} (${vinculados} prontos para alocação FIFO, ${semVinculo} sem vínculo irão para pendentes).`,
        pagamentos: parsed.pagamentos,
      };
    }
    if (tipoImport === 'parcelamentos') {
      const parsed = parseParcelamentosCSV(csvRaw, state.associados, aliasesConhecidos);
      const totalParcelas = parsed.reduce((acc, a) => acc + a.parcelas.length, 0);
      return {
        tipo: 'parcelamentos' as const,
        total: parsed.length,
        resumo: `${parsed.length} acordo(s) de parcelamento identificados totalizando ${totalParcelas} parcelas registradas.`,
        acordos: parsed,
      };
    }
    return null;
  }, [csvRaw, tipoImport, anoAnuidadeImport, state.associados, aliasesConhecidos]);

  const handleUploadCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvNome(file.name);
    const reader = new FileReader();
    reader.onload = () => setCsvRaw(String(reader.result || ''));
    reader.readAsText(file, 'utf-8');
  };

  const handleCarregarAnexo = async (url: string, nome: string, tipo: TipoImportacao, ano = 2025) => {
    setTipoImport(tipo);
    setAnoAnuidadeImport(ano);
    setCsvNome(nome);
    const res = await fetch(url);
    const txt = await res.text();
    setCsvRaw(txt);
  };

  const handleExecutarImportacao = () => {
    setConfirmImportOpen(false);
    if (!previaImport) return;

    if (previaImport.tipo === 'associados') {
      const res = importarAssociadosEmLote(previaImport.associados);
      setMensagem(
        `Importação de associados concluída: ${res.inseridos} novo(s) e ${res.atualizados} atualizado(s).`
      );
    } else if (previaImport.tipo === 'de_para') {
      adicionarVinculosPendentes(previaImport.dePara.vinculosPendentes);
      setMensagem(
        `Tabela De-Para processada: ${previaImport.dePara.vinculosPendentes.length} registro(s) enviados para conferência em Vínculos Pendentes.`
      );
    } else if (previaImport.tipo === 'anuidades') {
      const res = importarPagamentosAnuidadeLote(previaImport.pagamentos);
      setMensagem(
        `Pagamentos de anuidade processados: ${res.alocados} alocação(ões) FIFO realizadas e ${res.pendentes} nome(s) enviados para Vínculos Pendentes.`
      );
    } else if (previaImport.tipo === 'parcelamentos') {
      const pagamentos: PagamentoAnuidadeImportado[] = [];
      for (const ac of previaImport.acordos) {
        for (const p of ac.parcelas) {
          if (p.valorPagoCentavos > 0) {
            pagamentos.push({
              nomePlanilha: ac.nomePlanilha,
              matricula: ac.matricula,
              mes: Number(p.dataPagamento.slice(5, 7)) || 1,
              anoRecebimento: ac.exercicio,
              dataEstimada: p.dataPagamento || `${ac.exercicio}-01-15`,
              valorCentavos: p.valorPagoCentavos,
              confianca: ac.matricula ? 'exato' : 'pendente',
            });
          }
        }
      }
      const res = importarPagamentosAnuidadeLote(pagamentos);
      setMensagem(
        `Parcelamentos importados: ${res.alocados} parcela(s) paga(s) alocada(s) e ${res.pendentes} pendente(s) de vínculo.`
      );
    }

    setCsvRaw('');
    setCsvNome('');
  };

  // Relação de inadimplentes (LGPD: sem CPF, telefone nem endereço)
  const relacaoInadimplentes = useMemo(() => {
    return state.associados
      .filter((a) => a.status === 'Ativo')
      .map((a) => {
        const abertas = state.anuidades
          .filter(
            (an) =>
              an.matricula === a.matricula &&
              an.saldo > 0 &&
              an.status !== 'Isento' &&
              an.exercicio <= exercicioAtivo
          )
          .sort((x, y) => x.exercicio - y.exercicio);
        return {
          matricula: a.matricula,
          nomeLiterario: a.nomeLiterario || a.nomeCivil,
          exercicios: abertas.map((x) => x.exercicio).join(', '),
          saldoTotal: abertas.reduce((acc, x) => acc + x.saldo, 0),
        };
      })
      .filter((l) => l.saldoTotal > 0)
      .sort((a, b) => b.saldoTotal - a.saldoTotal);
  }, [state.associados, state.anuidades, exercicioAtivo]);

  const handleExportarAssociadosCSV = () => {
    const headers = [
      'Matrícula',
      'Nome Civil',
      'Nome Literário',
      'Data Filiação',
      'Ano Filiação',
      'Regra',
      'Categoria',
      'Status',
      'E-mail',
      'Pendências',
    ];
    const rows = state.associados.map((a) => [
      a.matricula,
      a.nomeCivil,
      a.nomeLiterario,
      a.dataFiliacao ? formatDateBR(a.dataFiliacao) : '',
      a.anoFiliacao ?? '',
      a.regraAnuidade,
      a.categoria,
      a.status,
      a.email,
      a.pendenciasCadastro || '',
    ]);
    downloadCSVBR(headers, rows, `Associados_UBE_MS_${hojeISO()}.csv`);
  };

  const handleExportarAnuidadesCSV = () => {
    const headers = [
      'Matrícula',
      'Nome Literário',
      'Exercício',
      'Valor Integral',
      'Desconto (%)',
      'Motivo',
      'Valor Devido',
      'Valor Pago',
      'Saldo',
      'Vencimento',
      'Status',
    ];
    const rows = state.anuidades
      .filter((a) => a.exercicio === exercicioAtivo)
      .map((a) => [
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
      ]);
    downloadCSVBR(headers, rows, `Anuidades_UBE_MS_${exercicioAtivo}.csv`);
  };

  const handleExportarInadimplentesCSV = () => {
    // LGPD: sem CPF, telefone nem endereço
    const headers = ['Matrícula', 'Nome Literário', 'Exercícios em Aberto', 'Saldo Devedor (R$)'];
    const rows = relacaoInadimplentes.map((l) => [
      l.matricula,
      l.nomeLiterario,
      l.exercicios,
      (l.saldoTotal / 100).toFixed(2).replace('.', ','),
    ]);
    downloadCSVBR(headers, rows, `Inadimplentes_UBE_MS_${exercicioAtivo}.csv`);
  };

  const handleDownloadBackupJSON = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Backup_UBE_MS_${hojeISO()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleUploadBackupJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as AppDataState;
        if (!Array.isArray(parsed.associados) || !Array.isArray(parsed.anuidades)) {
          setMensagem('Arquivo JSON inválido: estrutura esperada de backup UBE-MS não encontrada.');
          return;
        }
        setBackupPendente(parsed);
      } catch {
        setMensagem('Não foi possível ler o arquivo JSON selecionado.');
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F2744] tracking-tight">
          Importação, Vínculos &amp; Exportação
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Migre planilhas CSV da UBE-MS com conferência prévia, resolva nomes divergentes e gere relatórios para prestação de contas.
        </p>
      </div>

      {mensagem && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900">
          <span>{mensagem}</span>
          <button type="button" onClick={() => setMensagem('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-abas */}
      <div className="border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
        <button
          type="button"
          onClick={() => setAba('importar')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 ${
            aba === 'importar'
              ? 'border-[#0F2744] text-[#0F2744]'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Upload className="w-4 h-4" />
          Importar CSVs
        </button>
        <button
          type="button"
          onClick={() => setAba('baixas_sugeridas')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 ${
            aba === 'baixas_sugeridas'
              ? 'border-[#0F2744] text-[#0F2744]'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          Baixas sugeridas &amp; Candidatos
        </button>
        <button
          type="button"
          onClick={() => setAba('vinculos')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 ${
            aba === 'vinculos'
              ? 'border-[#0F2744] text-[#0F2744]'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Link2 className="w-4 h-4" />
          Vínculos Pendentes ({pendentesNaoResolvidos.length})
        </button>
        <button
          type="button"
          onClick={() => setAba('exportar')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 ${
            aba === 'exportar'
              ? 'border-[#0F2744] text-[#0F2744]'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Download className="w-4 h-4" />
          Exportar &amp; Backup
        </button>
      </div>

      {aba === 'baixas_sugeridas' && (
        <ImportarBaixasSugeridasPanel
          onAbrirConciliacaoD3={onAbrirConciliacaoD3}
          onMensagem={(msg) => setMensagem(msg)}
        />
      )}

      {/* ABA 1: IMPORTAR CSVs */}
      {aba === 'importar' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  1. Tipo de Planilha CSV
                </label>
                <select
                  value={tipoImport}
                  onChange={(e) => {
                    setTipoImport(e.target.value as TipoImportacao);
                    setCsvRaw('');
                    setCsvNome('');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="associados">Cadastro de Associados (associados_limpo.csv)</option>
                  <option value="de_para">Tabela De-Para de Nomes (de_para_nomes_anuidades.csv)</option>
                  <option value="anuidades">Anuidades Recebidas por Mês (alocação FIFO)</option>
                  <option value="parcelamentos">Parcelamentos Históricos (Parcelamentos.csv)</option>
                  <option value="caixa_historico">Livro Caixa Histórico (2022 e 2023 — CAIXA UBE)</option>
                </select>
              </div>

              {tipoImport === 'anuidades' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Ano de recebimento da planilha
                  </label>
                  <select
                    value={anoAnuidadeImport}
                    onChange={(e) => setAnoAnuidadeImport(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value={2024}>2024</option>
                    <option value={2025}>2025</option>
                    <option value={2026}>2026</option>
                  </select>
                </div>
              )}

              {tipoImport !== 'caixa_historico' && (
                <div className="flex items-end">
                  <label className="inline-flex items-center justify-center gap-2 w-full px-4 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] cursor-pointer">
                    <Upload className="w-4 h-4" />
                    Escolher arquivo .CSV
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      onChange={handleUploadCSV}
                      className="hidden"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Atalhos para os arquivos anexados da UBE-MS */}
            <div className="pt-3 border-t border-slate-100">
              <div className="text-xs font-medium text-slate-500 mb-2">
                Ou carregue um dos arquivos oficiais da UBE-MS já incluídos no sistema para prévia:
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleCarregarAnexo(
                      ATTACHED_CSV_PATHS.associados,
                      'associados_limpo.csv',
                      'associados'
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200"
                >
                  associados_limpo.csv
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleCarregarAnexo(
                      ATTACHED_CSV_PATHS.dePara,
                      'de_para_nomes_anuidades.csv',
                      'de_para'
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200"
                >
                  de_para_nomes_anuidades.csv
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleCarregarAnexo(
                      ATTACHED_CSV_PATHS.anuidades2025,
                      'Anuidades 2025.csv',
                      'anuidades',
                      2025
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200"
                >
                  Anuidades 2025.csv
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleCarregarAnexo(
                      ATTACHED_CSV_PATHS.parcelamentos2025,
                      'Parcelamentos 2025.csv',
                      'parcelamentos'
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200"
                >
                  Parcelamentos 2025.csv
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTipoImport('caixa_historico');
                    setCsvRaw('');
                    setCsvNome('');
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#0F2744] bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                >
                  Livro Caixa Histórico 2022 e 2023 (CAIXA UBE)
                </button>
              </div>
            </div>
          </div>

          {tipoImport === 'caixa_historico' && (
            <ImportadorCaixaHistoricoPanel onImportSuccess={(msg) => setMensagem(msg)} />
          )}

          {tipoImport !== 'caixa_historico' && previaImport && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Prévia do arquivo: {csvNome}
                  </div>
                  <div className="text-sm font-semibold text-[#0F2744] mt-0.5">
                    {previaImport.resumo}
                  </div>
                </div>

                {podeEscrever && (
                  <button
                    type="button"
                    disabled={previaImport.total === 0}
                    onClick={() => setConfirmImportOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Confirmar Importação
                  </button>
                )}
              </div>

              {previaImport.tipo === 'associados' && (
                <div className="overflow-x-auto max-h-64 border border-slate-200 rounded">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">Matrícula</th>
                        <th className="px-3 py-2">Nome Literário</th>
                        <th className="px-3 py-2">Ano Filiação</th>
                        <th className="px-3 py-2">Regra</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {previaImport.associados.slice(0, 15).map((a: Associado) => (
                        <tr key={a.matricula}>
                          <td className="px-3 py-1.5 font-mono-num">{a.matricula}</td>
                          <td className="px-3 py-1.5">{a.nomeLiterario}</td>
                          <td className="px-3 py-1.5 font-mono-num">{a.anoFiliacao || '—'}</td>
                          <td className="px-3 py-1.5">{a.regraAnuidade || 'Pendente'}</td>
                          <td className="px-3 py-1.5">{a.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ABA 2: VÍNCULOS PENDENTES */}
      {aba === 'vinculos' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex items-start gap-3 text-sm text-amber-900">
            <AlertCircle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
            <div>
              <strong>Regra de confiabilidade:</strong> nomes das planilhas de anuidades com confiança{' '}
              <em>provável</em> ou <em>não encontrado</em> nunca são vinculados automaticamente. Ao confirmar o associado abaixo, o nome é salvo nos <strong>aliases</strong> do cadastro para reconhecimento imediato nas próximas importações.
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-semibold text-[#0F2744]">
                Fila de Vínculos Pendentes ({pendentesNaoResolvidos.length})
              </div>
              <input
                type="text"
                value={buscaVinculo}
                onChange={(e) => setBuscaVinculo(e.target.value)}
                placeholder="Filtrar nome na planilha..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-60"
              />
            </div>

            {pendentesFiltrados.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-slate-500">
                Todos os vínculos pendentes foram resolvidos.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Nome na Planilha</th>
                      <th className="px-4 py-2.5">Exercícios</th>
                      <th className="px-4 py-2.5">Confiança</th>
                      <th className="px-4 py-2.5">Associado Oficial (Cadastro)</th>
                      <th className="px-4 py-2.5 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pendentesFiltrados.map((v) => {
                      const matAtual = selecaoVinculo[v.id] ?? v.matriculaSugerida ?? '';
                      return (
                        <tr key={v.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-medium text-slate-900">
                            {v.nomeOrigem}
                            <div className="text-xs text-slate-500">{v.origem}</div>
                          </td>
                          <td className="px-4 py-2.5 font-mono-num text-xs text-slate-700">
                            {v.exercicios || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-xs">
                            <span
                              className={
                                v.confianca === 'provavel'
                                  ? 'text-[#B45309] font-semibold'
                                  : 'text-[#B91C1C] font-semibold'
                              }
                            >
                              {v.confianca === 'provavel' ? 'Provável' : 'Não encontrado'}
                            </span>
                            {v.nomeSugerido && (
                              <div className="text-[11px] text-slate-500">
                                Sugestão: {v.nomeSugerido}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            <select
                              value={matAtual}
                              onChange={(e) =>
                                setSelecaoVinculo((prev) => ({ ...prev, [v.id]: e.target.value }))
                              }
                              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white w-full max-w-[260px]"
                            >
                              <option value="">— Selecionar associado —</option>
                              {state.associados.map((a) => (
                                <option key={a.matricula} value={a.matricula}>
                                  {a.nomeLiterario} ({a.matricula})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            {podeEscrever && (
                              <button
                                type="button"
                                disabled={!matAtual}
                                onClick={() => {
                                  resolverVinculoPendente(v.id, matAtual);
                                  setMensagem(
                                    `Vínculo confirmado: "${v.nomeOrigem}" gravado como alias da matrícula ${matAtual}.`
                                  );
                                }}
                                className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F2744] rounded hover:bg-[#193B63] disabled:opacity-40 whitespace-nowrap shrink-0"
                              >
                                Confirmar vínculo
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 3: EXPORTAR & BACKUP */}
      {aba === 'exportar' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-base font-bold text-[#0F2744] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4" />
              Exportações para Prestação de Contas (CSV / PDF)
            </h2>
            <p className="text-xs text-slate-600">
              Todos os arquivos CSV seguem o padrão brasileiro (UTF-8 com BOM, separador ponto-e-vírgula e vírgula decimal) para abertura direta no Excel.
            </p>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={handleExportarAssociadosCSV}
                className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100"
              >
                <span>Cadastro Completo de Associados ({state.associados.length})</span>
                <Download className="w-4 h-4 text-[#0F2744]" />
              </button>

              <button
                type="button"
                onClick={handleExportarAnuidadesCSV}
                className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100"
              >
                <span>Anuidades do Exercício {exercicioAtivo} (CSV)</span>
                <Download className="w-4 h-4 text-[#0F2744]" />
              </button>

              <button
                type="button"
                onClick={handleExportarInadimplentesCSV}
                className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100"
              >
                <span>
                  Relação de Inadimplentes até {exercicioAtivo} — CSV (LGPD: sem CPF/tel.)
                </span>
                <Download className="w-4 h-4 text-[#0F2744]" />
              </button>

              <button
                type="button"
                onClick={() =>
                  gerarRelacaoInadimplentesPDF(
                    relacaoInadimplentes,
                    exercicioAtivo,
                    state.configEntidade
                  )
                }
                className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
              >
                <span>
                  Relação de Inadimplentes até {exercicioAtivo} — PDF ({relacaoInadimplentes.length})
                </span>
                <FileText className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-base font-bold text-[#0F2744] flex items-center gap-2">
              <Database className="w-4 h-4" />
              Backup Integral &amp; Restauração (JSON)
            </h2>
            <p className="text-xs text-slate-600">
              Permite salvar uma cópia completa de todas as coleções (associados, anuidades, parcelas, caixa, configurações e trilha de auditoria).
            </p>

            {isAdmin ? (
              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadBackupJSON}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
                >
                  <Download className="w-4 h-4" />
                  Baixar Backup Completo (.JSON)
                </button>

                <label className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  Restaurar a partir de arquivo .JSON
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={handleUploadBackupJSON}
                    className="hidden"
                  />
                </label>

                <div className="pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setConfirmResetSeed(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C] hover:underline"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Recarregar base inicial dos CSVs originais da UBE-MS
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs text-slate-600">
                Apenas administradores da diretoria podem exportar ou restaurar o backup integral em JSON.
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmImportOpen}
        title="Confirmar importação da planilha CSV?"
        message={previaImport?.resumo || 'Os dados lidos serão incorporados ao sistema.'}
        confirmLabel="Importar dados"
        onCancel={() => setConfirmImportOpen(false)}
        onConfirm={handleExecutarImportacao}
      />

      <ConfirmDialog
        open={Boolean(backupPendente)}
        title="Restaurar backup completo JSON?"
        message={`Esta ação substituirá os dados atuais pelos ${backupPendente?.associados.length ?? 0} associados e lançamentos contidos no arquivo selecionado.`}
        confirmLabel="Substituir e restaurar"
        danger
        onCancel={() => setBackupPendente(null)}
        onConfirm={() => {
          if (backupPendente) {
            restaurarBackupJSON(backupPendente);
            setMensagem('Backup JSON restaurado com sucesso.');
          }
          setBackupPendente(null);
        }}
      />

      <ConfirmDialog
        open={confirmResetSeed}
        title="Recarregar base inicial dos CSVs da UBE-MS?"
        message="Os dados locais serão reinicializados a partir dos arquivos CSV anexados da UBE-MS (96 associados, de-para, anuidades 2024–2026 e extratos BB)."
        confirmLabel="Recarregar base"
        danger
        onCancel={() => setConfirmResetSeed(false)}
        onConfirm={() => {
          setConfirmResetSeed(false);
          void recarregarSeedUBEMS();
          setMensagem('Base inicial UBE-MS recarregada.');
        }}
      />
    </div>
  );
};
