import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  DownloadCloud,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '../../data/store';
import { getFirebaseDiagnosticsInfo } from '../../data/firebaseClient';
import {
  clearFirestoreDebugLogs,
  DebugCategoria,
  DebugStatus,
  FirestoreDebugEntry,
  formatarRelatorioDebugTexto,
  subscribeFirestoreDebug,
} from '../../data/firestoreDebugLog';

const CATEGORIA_LABEL: Record<DebugCategoria, string> = {
  init: 'SDK',
  conexao: 'Conexão',
  auth: 'Auth / RBAC',
  leitura: 'Leitura',
  escrita: 'Escrita',
  exclusao: 'Exclusão',
  migracao: 'Migração',
};

const STATUS_STYLE: Record<DebugStatus, string> = {
  sucesso: 'text-emerald-400',
  erro: 'text-red-400',
  aviso: 'text-amber-300',
  info: 'text-sky-300',
};

export const FirestoreDebugConsole: React.FC = () => {
  const { authState, executarDiagnosticoNuvem, recarregarDaNuvem } = useAppStore();
  const [logs, setLogs] = useState<FirestoreDebugEntry[]>([]);
  const [filtroStatus, setFiltroStatus] = useState<'todos' | DebugStatus>('todos');
  const [filtroCategoria, setFiltroCategoria] = useState<'todas' | DebugCategoria>('todas');
  const [busca, setBusca] = useState('');
  const [executandoTeste, setExecutandoTeste] = useState(false);
  const [recarregando, setRecarregando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  const diagInfo = useMemo(() => getFirebaseDiagnosticsInfo(), []);

  useEffect(() => {
    return subscribeFirestoreDebug(setLogs);
  }, []);

  const contadores = useMemo(() => {
    let sucesso = 0;
    let aviso = 0;
    let erro = 0;
    for (const l of logs) {
      if (l.status === 'sucesso') sucesso++;
      else if (l.status === 'aviso') aviso++;
      else if (l.status === 'erro') erro++;
    }
    return { total: logs.length, sucesso, aviso, erro };
  }, [logs]);

  const logsFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return logs.filter((l) => {
      if (filtroStatus !== 'todos' && l.status !== filtroStatus) return false;
      if (filtroCategoria !== 'todas' && l.categoria !== filtroCategoria) return false;
      if (q) {
        const hay = `${l.operacao} ${l.caminho} ${l.detalhe} ${l.codigoErro || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, filtroStatus, filtroCategoria, busca]);

  const handleTestarConexao = async () => {
    setExecutandoTeste(true);
    try {
      await executarDiagnosticoNuvem();
    } finally {
      setExecutandoTeste(false);
    }
  };

  const handleRecarregarNuvem = async () => {
    setRecarregando(true);
    try {
      await recarregarDaNuvem();
    } catch {
      // Erro já registrado no console de depuração pelo firebaseClient
    } finally {
      setRecarregando(false);
    }
  };

  const handleCopiarRelatorio = () => {
    const texto = formatarRelatorioDebugTexto(
      {
        projectId: diagInfo.projectId,
        firestoreDatabaseId: diagInfo.firestoreDatabaseId,
        configured: diagInfo.configured,
        sdkInitialized: diagInfo.sdkInitialized,
        authEmail: authState.user?.email || null,
        papel: authState.papel || 'nenhum',
        modo: authState.modo,
      },
      logs
    );
    void navigator.clipboard.writeText(texto);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 3000);
  };

  return (
    <div className="space-y-5">
      {/* Cartões de resumo do ambiente Firebase */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Projeto / Banco Firestore</div>
          <div className="text-sm font-bold text-[#0F2744] font-mono-num mt-1 truncate" title={diagInfo.projectId}>
            {diagInfo.projectId || 'Não configurado'}
          </div>
          <div
            className="text-[11px] text-slate-500 font-mono-num mt-0.5 truncate"
            title={diagInfo.firestoreDatabaseId}
          >
            DB: {diagInfo.firestoreDatabaseId}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Conectividade do Servidor</div>
          <div
            className={`text-sm font-bold mt-1 ${
              authState.firebaseConectado ? 'text-[#047857]' : 'text-[#B45309]'
            }`}
          >
            {authState.firebaseConectado ? 'Servidor alcançável' : 'Offline / Não testado'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            SDK: {diagInfo.sdkInitialized ? 'Inicializado' : 'Inativo'} • Modo: {authState.modo}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Sessão Firebase Auth</div>
          <div className="text-sm font-bold text-slate-900 mt-1 truncate">
            {authState.user ? authState.user.email : 'Sem login Google'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {authState.user
              ? `Papel: ${(authState.papel || 'não autorizado').toUpperCase()} • Verificado: ${
                  authState.user.emailVerified ? 'Sim' : 'Não'
                }`
              : 'Entre com Google na barra superior para sincronizar'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Eventos da Sessão</div>
          <div className="flex items-baseline gap-3 mt-1 font-mono-num text-sm font-bold">
            <span className="text-[#047857]">{contadores.sucesso} OK</span>
            <span className="text-[#B45309]">{contadores.aviso} AVISO</span>
            <span className="text-[#B91C1C]">{contadores.erro} ERRO</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {contadores.total} registro(s) técnicos capturados
          </div>
        </div>
      </div>

      {/* Barra de controles e filtros */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={executandoTeste}
            onClick={() => void handleTestarConexao()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Activity className="w-3.5 h-3.5" />
            {executandoTeste ? 'Testando...' : 'Testar conexão agora'}
          </button>

          {authState.user && (
            <button
              type="button"
              disabled={recarregando}
              onClick={() => void handleRecarregarNuvem()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <DownloadCloud className="w-3.5 h-3.5" />
              {recarregando ? 'Sincronizando...' : 'Recarregar da nuvem'}
            </button>
          )}

          <button
            type="button"
            onClick={handleCopiarRelatorio}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {copiado ? <Check className="w-3.5 h-3.5 text-[#047857]" /> : <Copy className="w-3.5 h-3.5" />}
            {copiado ? 'Relatório copiado' : 'Copiar relatório'}
          </button>

          <button
            type="button"
            onClick={clearFirestoreDebugLogs}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:text-[#B91C1C] hover:border-red-200 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Limpar console
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Filtrar caminho ou erro..."
              className="pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded-md w-48"
            />
          </div>

          <select
            value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value as 'todos' | DebugStatus)}
            aria-label="Filtrar por status do log"
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="todos">Todos os níveis</option>
            <option value="erro">Apenas erros</option>
            <option value="aviso">Avisos</option>
            <option value="sucesso">Sucesso</option>
            <option value="info">Info</option>
          </select>

          <select
            value={filtroCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value as 'todas' | DebugCategoria)}
            aria-label="Filtrar por categoria do log"
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="todas">Todas as categorias</option>
            <option value="conexao">Conexão</option>
            <option value="auth">Auth / RBAC</option>
            <option value="leitura">Leitura</option>
            <option value="escrita">Escrita</option>
            <option value="exclusao">Exclusão</option>
            <option value="migracao">Migração</option>
            <option value="init">SDK</option>
          </select>
        </div>
      </div>

      {/* Console de saída em tempo real */}
      <div className="bg-[#0B192C] text-slate-100 rounded-lg border border-slate-800 overflow-hidden">
        <div className="px-4 py-2.5 bg-[#07111F] border-b border-slate-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-mono text-slate-300">
            <Terminal className="w-4 h-4 text-sky-400" />
            <span>console://firestore-sync-audit</span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <RefreshCw className="w-3 h-3" />
            <span>Exibindo {logsFiltrados.length} de {logs.length} evento(s)</span>
          </div>
        </div>

        <div className="max-h-[440px] overflow-y-auto divide-y divide-slate-800/80 font-mono text-xs">
          {logsFiltrados.length === 0 ? (
            <div className="px-4 py-10 text-center text-slate-400">
              Nenhum evento técnico encontrado com os filtros atuais. Clique em &ldquo;Testar conexão agora&rdquo; para auditar o Firestore.
            </div>
          ) : (
            logsFiltrados.map((entry) => {
              const hora = new Date(entry.timestamp).toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });
              return (
                <div
                  key={entry.id}
                  className="px-4 py-2.5 hover:bg-white/[0.03] flex flex-col gap-1"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-slate-500 font-mono-num">{hora}</span>
                    <span className={`font-bold uppercase ${STATUS_STYLE[entry.status]}`}>
                      [{entry.status}]
                    </span>
                    <span className="text-slate-400">
                      {CATEGORIA_LABEL[entry.categoria]}
                    </span>
                    <span className="text-white font-semibold">{entry.operacao}</span>
                    <span className="text-sky-300">{entry.caminho}</span>
                    {entry.duracaoMs !== undefined && (
                      <span className="text-slate-400 font-mono-num ml-auto">
                        {entry.duracaoMs} ms
                      </span>
                    )}
                  </div>
                  <div className="text-slate-300 pl-0 sm:pl-16 leading-relaxed break-words">
                    {entry.codigoErro && (
                      <span className="text-amber-300 font-semibold mr-2">
                        [{entry.codigoErro}]
                      </span>
                    )}
                    {entry.detalhe}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Privacidade (LGPD): o console de depuração registra apenas eventos técnicos de conexão, autenticação, latência e códigos de retorno do Firestore nesta sessão do navegador — nenhum dado pessoal de associados é incluído nos logs.
      </p>
    </div>
  );
};
