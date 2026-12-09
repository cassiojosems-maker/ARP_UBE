import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  Anuidade,
  AppDataState,
  Associado,
  Auditoria,
  Cobranca,
  ConfigEntidade,
  ConfigExercicio,
  CreditoAssociado,
  FormaPagamento,
  Lancamento,
  PapelUsuario,
  Parcela,
  PlanoConta,
  UsuarioSistema,
  VinculoPendente,
} from '../domain/types';
import {
  alocarPagamentoFIFO,
  atualizarStatusAnuidades,
  calcularAnuidadeParaAssociado,
  calcularStatusAnuidade,
  exerciciosComAnuidadesPendentes,
  gerarParcelasComResiduo,
  gerarPreviaLoteAnuidades,
} from '../domain/anuidadeRules';
import {
  extrairPagadorDoHistorico,
  lancamentoJaVinculado,
  normalizarCpfCnpj,
  planejarAplicacao,
} from '../domain/conciliacaoAnuidades';
import {
  aplicarCreditoEmAnuidadeDomain,
  classificarOrigemCredito,
  criarCreditoAssociado,
  reclassificarCreditoComoDoacaoDomain,
  registrarDevolucaoCreditoDomain,
} from '../domain/creditoRules';
import {
  gerarIdParcelaImportada,
  ItemAvaliadoBaixaSugerida,
  montarAssociadoDePagamento,
} from '../domain/importarBaixasSugeridas';
import { hojeISO, normalizeName, sanitizeId } from '../domain/formatters';
import {
  CONFIG_ENTIDADE_INICIAL,
  CONFIG_EXERCICIOS_INICIAL,
  criarConfigExercicioPadrao,
  PLANO_CONTAS_INICIAL,
  USUARIOS_INICIAIS,
} from './defaults';
import {
  auth,
  carregarEstadoFirestore,
  criarDocumentoSeNaoExistirFirestore,
  excluirDocumentoFirestore,
  executarDiagnosticoFirestore,
  isFirebaseConfigured,
  loginComGoogle,
  logoutGoogle,
  migrarLocalParaFirestore,
  salvarDocumentoFirestore,
  testFirestoreConnection,
  verificarPapelUsuario,
} from './firebaseClient';
import {
  resumirEstadoFila,
  SyncQueueItem,
  SyncQueueManager,
  SyncQueueOperacao,
  SyncQueueStatusSummary,
} from './syncQueue';
import { montarRefsAuditoria } from '../domain/auditoriaExport';
import {
  anexarOrigemHistoricoParcela,
  formatarHistoricoExtratoParcela,
  formatarHistoricoPlanilhaAnuidade,
  sanitizarHistoricoParcela,
} from '../domain/parcelaHistorico';
import {
  processarRetornoAppsScript,
  ResultadoImportacaoRetornoAppsScript,
} from '../domain/cobrancaAppsScript';
import { formatBRL } from '../domain/formatters';
import {
  carregarSeedInicialUBEMS,
  mesclarAtualizacaoExtrato2026,
  SEED_DATA_VERSION,
} from './seedLoader';
import { ExtratoItemConciliacao, PagamentoAnuidadeImportado } from './csvParsers';

const STORAGE_KEY = 'ubems_financeiro_state_v1';
const SEED_VERSION_KEY = 'ubems_seed_version';

interface AuthState {
  ready: boolean;
  user: User | null;
  papel: PapelUsuario;
  autorizadoNuvem: boolean;
  modo: 'local' | 'firebase';
  erroAuth: string | null;
  firebaseConectado: boolean;
}

export interface PagamentoRegistradoInfo {
  reciboNumero: string;
  associado: Associado;
  valorCentavos: number;
  dataPagamento: string;
  formaPagamento: FormaPagamento;
  referencia: string;
  lancamento: Lancamento;
}

export interface RecusaConciliacao {
  lancamentoId: string;
  motivo: string;
}

export interface ResultadoConciliacaoAnuidades {
  baixados: number;
  vinculados: number;
  creditosCriados: number;
  isencoesRenunciadas: number;
  excedenteCentavos: number;
  recusados: RecusaConciliacao[];
}

export interface ResultadoImportacaoBaixasSugeridas {
  aplicadas: number;
  vinculadas: number;
  creditosCriados: number;
  ignoradas: number;
  recusadas: { idPagamento: string; motivo: string }[];
}

export interface ResultadoCriarAssociadoPagamento {
  associado: Associado;
  anuidadesGeradas: number;
  parcelasCriadas: number;
  creditosCriados: number;
}

interface AppStoreContextValue {
  state: AppDataState;
  loading: boolean;
  authState: AuthState;
  exercicioAtivo: number;
  setExercicioAtivo: (ano: number) => void;
  podeEscrever: boolean;
  isAdmin: boolean;
  usuarioAtualLabel: string;

  // Auth & Sync
  entrarComGoogle: () => Promise<void>;
  sairDaConta: () => Promise<void>;
  migrarParaNuvem: (onProgress?: (pct: number, label: string) => void) => Promise<number>;
  executarDiagnosticoNuvem: () => Promise<boolean>;
  recarregarDaNuvem: () => Promise<boolean>;
  recarregarSeedUBEMS: () => Promise<void>;
  syncQueueItems: SyncQueueItem[];
  syncStatus: SyncQueueStatusSummary;
  reenviarTodosSync: () => Promise<void>;
  reenviarItemSync: (id: string) => Promise<void>;
  descartarItemSync: (id: string) => void;
  exportarPendenciasSyncJSON: () => string;

  // Associados
  salvarAssociado: (assoc: Associado, isNovo?: boolean) => void;
  excluirAssociado: (matricula: string) => void;
  anonimizarAssociado: (matricula: string, justificativa: string) => void;
  vincularAliasAssociado: (matricula: string, aliases: string[]) => void;
  criarAssociadoPorPagamento: (params: {
    matricula: string;
    nomeCivil: string;
    nomeLiterario?: string;
    dataFiliacao: string;
    anoFiliacao: number | null;
    regraAnuidade?: 'NOVO_2024' | 'ANTERIOR_2024' | null;
    email?: string;
    telefone?: string;
    endereco?: string;
    aniversarioDDMM?: string;
    aliases?: string[];
    observacoes?: string;
    pagamentos?: {
      idPagamento?: string;
      lancamentoId?: string;
      data: string;
      valorCentavos: number;
      documento?: string;
      origem?: string;
      historico?: string;
    }[];
  }) => ResultadoCriarAssociadoPagamento;

  // Anuidades & Parcelas & Pagamentos & Créditos (Bloco C)
  gerarAnuidadesLote: (ano: number, origem?: 'manual' | 'automatica') => number;
  registrarPagamento: (params: {
    matricula: string;
    valorCentavos: number;
    dataPagamento: string;
    formaPagamento: FormaPagamento;
    contaDestino: string;
    documento?: string;
    historico?: string;
    alocacaoCustom?: { anuidadeId: string; valorCentavos: number }[];
    parcelaIdEspecifica?: string;
  }) => PagamentoRegistradoInfo;
  atualizarHistoricoParcela: (parcelaId: string, historico: string) => void;
  parcelarAnuidade: (params: {
    anuidadeId: string;
    numParcelas: number;
    primeiroVencimento: string;
  }) => void;
  criarAcordoMultiExercicio: (params: {
    matricula: string;
    anuidadeIds: string[];
    numParcelas: number;
    primeiroVencimento: string;
  }) => void;
  estornarPagamento: (parcelaId: string, motivo: string) => void;
  aplicarCreditoEmAnuidade: (creditoId: string, anuidadeId: string, decisao: string) => void;
  reclassificarCreditoDoacao: (creditoId: string, decisao: string) => void;
  registrarDevolucaoCredito: (
    creditoId: string,
    lancamentoSaidaId: string,
    decisao: string
  ) => void;

  // Caixa
  adicionarLancamento: (lanc: Omit<Lancamento, 'id'>) => void;
  excluirLancamento: (id: string) => void;
  atualizarCategoriaLancamento: (lancamentoId: string, novaCategoria: string) => void;
  importarExtratoConciliado: (
    itens: ExtratoItemConciliacao[],
    conta: string,
    centroCusto: string
  ) => { importados: number; anuidadesBaixadas: number; creditosCriados: number };
  importarCaixaHistoricoLote: (params: {
    lancamentos: Lancamento[];
    vinculosPendentes: VinculoPendente[];
    resumoLote: string;
  }) => { importados: number; duplicadosIgnorados: number; vinculosAdicionados: number };
  conciliarLancamentosAnuidade: (
    itens: { lancamentoId: string; matricula: string; memorizarPagador?: boolean }[]
  ) => ResultadoConciliacaoAnuidades;
  importarBaixasSugeridasLote: (
    itens: ItemAvaliadoBaixaSugerida[]
  ) => ResultadoImportacaoBaixasSugeridas;

  // Cobrança
  registrarCobranca: (cobranca: Cobranca, enviosEmailJsIncrementar?: number) => void;
  registrarExportacaoFilaAppsScript: (params: {
    quantidade: number;
    totalCentavos: number;
    exercicios: number[];
    nomeArquivo: string;
    anuidadesRecalculadas?: Anuidade[];
  }) => void;
  importarRetornoCobrancaAppsScript: (csvText: string) => ResultadoImportacaoRetornoAppsScript;

  // Vínculos & Importação
  resolverVinculoPendente: (vinculoId: string, matricula: string) => void;
  adicionarVinculosPendentes: (novos: VinculoPendente[]) => void;
  importarAssociadosEmLote: (novos: Associado[]) => { inseridos: number; atualizados: number };
  importarPagamentosAnuidadeLote: (
    pagamentos: PagamentoAnuidadeImportado[]
  ) => { alocados: number; pendentes: number };

  // Configurações & Usuários
  salvarConfigEntidade: (cfg: ConfigEntidade) => void;
  salvarConfigExercicio: (cfg: ConfigExercicio) => void;
  salvarPlanoContas: (plano: PlanoConta[]) => void;
  salvarUsuarioSistema: (usuario: UsuarioSistema) => void;
  restaurarBackupJSON: (backup: AppDataState) => void;
}

const AppStoreContext = createContext<AppStoreContextValue | null>(null);

const EMPTY_STATE: AppDataState = {
  associados: [],
  anuidades: [],
  parcelas: [],
  lancamentos: [],
  creditos: [],
  planoContas: PLANO_CONTAS_INICIAL,
  configExercicios: CONFIG_EXERCICIOS_INICIAL,
  configEntidade: CONFIG_ENTIDADE_INICIAL,
  cobrancas: [],
  vinculosPendentes: [],
  auditoria: [],
  usuarios: USUARIOS_INICIAIS,
};

function loadFromLocalStorage(): AppDataState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppDataState>;
    if (!parsed || !Array.isArray(parsed.associados)) return null;
    return {
      ...EMPTY_STATE,
      ...parsed,
      creditos: Array.isArray(parsed.creditos) ? parsed.creditos : [],
      configEntidade: { ...CONFIG_ENTIDADE_INICIAL, ...(parsed.configEntidade || {}) },
      configExercicios: { ...CONFIG_EXERCICIOS_INICIAL, ...(parsed.configExercicios || {}) },
      planoContas: parsed.planoContas?.length ? parsed.planoContas : PLANO_CONTAS_INICIAL,
      usuarios: parsed.usuarios?.length ? parsed.usuarios : USUARIOS_INICIAIS,
    };
  } catch {
    return null;
  }
}

export const AppStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<AppDataState>(EMPTY_STATE);
  const [loading, setLoading] = useState(true);
  const [exercicioAtivo, setExercicioAtivo] = useState<number>(() => new Date().getFullYear());
  const [nuvemCarregada, setNuvemCarregada] = useState(false);
  const [authState, setAuthState] = useState<AuthState>({
    ready: false,
    user: null,
    papel: 'admin', // Em modo local, operador local tem acesso admin completo
    autorizadoNuvem: false,
    modo: 'local',
    erroAuth: null,
    firebaseConectado: false,
  });

  const [syncQueueItems, setSyncQueueItems] = useState<SyncQueueItem[]>([]);

  const stateRef = useRef(state);
  stateRef.current = state;

  const authRef = useRef(authState);
  authRef.current = authState;

  const syncQueueRef = useRef<SyncQueueManager | null>(null);
  if (!syncQueueRef.current) {
    syncQueueRef.current = new SyncQueueManager({
      executor: async (item) => {
        if (authRef.current.modo !== 'firebase' || !authRef.current.autorizadoNuvem) {
          throw new Error('Sessão Firebase não autenticada (unauthenticated)');
        }
        if (item.operacao === 'delete') {
          await excluirDocumentoFirestore(item.colecao, item.docId);
        } else if (item.operacao === 'create_if_absent') {
          await criarDocumentoSeNaoExistirFirestore(item.colecao, item.docId, item.dados);
        } else {
          await salvarDocumentoFirestore(item.colecao, item.docId, item.dados);
        }
      },
    });
  }

  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const agendarProcessamentoFila = useCallback(() => {
    const queue = syncQueueRef.current;
    if (!queue) return;
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (authRef.current.modo !== 'firebase' || !authRef.current.autorizadoNuvem) return;
    const delay = queue.nextScheduledDelayMs();
    if (delay === null) return;
    syncTimerRef.current = setTimeout(() => {
      syncTimerRef.current = null;
      if (authRef.current.modo !== 'firebase' || !authRef.current.autorizadoNuvem) return;
      void queue.processDue().finally(() => {
        agendarProcessamentoFila();
      });
    }, Math.max(50, delay));
  }, []);

  useEffect(() => {
    const queue = syncQueueRef.current;
    if (!queue) return;
    const unsub = queue.subscribe((items) => {
      setSyncQueueItems(items);
    });
    const onOnline = () => {
      if (authRef.current.modo === 'firebase' && authRef.current.autorizadoNuvem) {
        void queue.processDue().finally(() => agendarProcessamentoFila());
      }
    };
    window.addEventListener('online', onOnline);
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [agendarProcessamentoFila]);

  // Persistência local automática
  const persistLocal = useCallback((next: AppDataState) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignora quota localStorage excedida sem expor dados em logs
    }
  }, []);

  // Helper para sincronizar documento único na nuvem via fila persistente
  const syncDocIfCloud = useCallback(
    (col: string, docId: string, data: unknown, operacao: SyncQueueOperacao = 'set') => {
      if (authRef.current.modo === 'firebase' && authRef.current.autorizadoNuvem) {
        const queue = syncQueueRef.current;
        if (!queue) return;
        queue.enqueue({ colecao: col, docId, operacao, dados: data });
        agendarProcessamentoFila();
      }
    },
    [agendarProcessamentoFila]
  );

  const deleteDocIfCloud = useCallback(
    (col: string, docId: string) => {
      if (authRef.current.modo === 'firebase' && authRef.current.autorizadoNuvem) {
        const queue = syncQueueRef.current;
        if (!queue) return;
        queue.enqueue({ colecao: col, docId, operacao: 'delete' });
        agendarProcessamentoFila();
      }
    },
    [agendarProcessamentoFila]
  );

  // Helper para registrar trilha de auditoria (LGPD art. 37) passando sempre pela fila persistente
  const criarAuditoria = useCallback(
    (
      acao: string,
      colecao: string,
      docId: string,
      resumo: string,
      antes?: unknown,
      depois?: unknown,
      refs?: string
    ): Auditoria => {
      const userEmail = authRef.current.user?.email || 'Tesouraria Local';
      const uid = authRef.current.user?.uid || 'local_admin';
      const entry: Auditoria = {
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        quem: userEmail,
        uid,
        quando: new Date().toISOString(),
        acao,
        colecao,
        docId: sanitizeId(docId),
        resumo: resumo.slice(0, 480),
        refs: refs ? refs.slice(0, 500) : undefined,
        antes: antes ? JSON.stringify(antes).slice(0, 3800) : undefined,
        depois: depois ? JSON.stringify(depois).slice(0, 3800) : undefined,
      };
      if (authRef.current.modo === 'firebase' && authRef.current.autorizadoNuvem) {
        const queue = syncQueueRef.current;
        if (queue) {
          queue.enqueue({ colecao: 'auditoria', docId: entry.id, operacao: 'set', dados: entry });
          agendarProcessamentoFila();
        }
      }
      return entry;
    },
    [agendarProcessamentoFila]
  );

  // Boot inicial: localStorage ou seed dos CSVs reais da UBE-MS + teste conexão Firebase
  useEffect(() => {
    let active = true;
    async function init() {
      const saved = loadFromLocalStorage();
      if (saved && saved.associados.length > 0) {
        let refreshed: AppDataState = {
          ...saved,
          anuidades: atualizarStatusAnuidades(saved.anuidades, hojeISO()),
        };
        try {
          if (localStorage.getItem(SEED_VERSION_KEY) !== SEED_DATA_VERSION) {
            refreshed = await mesclarAtualizacaoExtrato2026(refreshed);
            persistLocal(refreshed);
            localStorage.setItem(SEED_VERSION_KEY, SEED_DATA_VERSION);
          }
        } catch {
          // Mantém dados locais em caso de erro de leitura dos CSVs de atualização
        }
        if (active) {
          setState(refreshed);
          setLoading(false);
        }
      } else {
        const seeded = await carregarSeedInicialUBEMS();
        if (active) {
          setState(seeded);
          persistLocal(seeded);
          try {
            localStorage.setItem(SEED_VERSION_KEY, SEED_DATA_VERSION);
          } catch {
            // noop
          }
          setLoading(false);
        }
      }

      if (isFirebaseConfigured) {
        const ok = await testFirestoreConnection();
        if (active) {
          setAuthState((prev) => ({ ...prev, firebaseConectado: ok }));
        }
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [persistLocal]);

  // Monitorar autenticação Firebase (Login Google)
  useEffect(() => {
    if (!auth) {
      setAuthState((prev) => ({ ...prev, ready: true, modo: 'local' }));
      return;
    }

    const unsub = onAuthStateChanged(auth, async (user) => {
      setNuvemCarregada(false);

      if (!user) {
        setAuthState((prev) => ({
          ...prev,
          ready: true,
          user: null,
          papel: 'admin',
          autorizadoNuvem: false,
          modo: 'local',
          erroAuth: null,
        }));
        return;
      }

      try {
        const papel = await verificarPapelUsuario(user);
        if (!papel) {
          setAuthState((prev) => ({
            ...prev,
            ready: true,
            user,
            papel: 'consulta',
            autorizadoNuvem: false,
            modo: 'local',
            erroAuth:
              'Sua conta Google não está cadastrada em Usuários autorizados pela diretoria da UBE-MS. Operando em Modo Local.',
          }));
          return;
        }

        setAuthState((prev) => ({
          ...prev,
          ready: true,
          user,
          papel,
          autorizadoNuvem: true,
          modo: 'firebase',
          erroAuth: null,
        }));

        const cloudData = await carregarEstadoFirestore();
        if (cloudData) {
          setState((prev) => {
            const merged: AppDataState = {
              ...prev,
              ...cloudData,
              creditos: cloudData.creditos ?? prev.creditos ?? [],
              anuidades: atualizarStatusAnuidades(cloudData.anuidades ?? prev.anuidades, hojeISO()),
              configEntidade: cloudData.configEntidade ?? prev.configEntidade,
              configExercicios: cloudData.configExercicios ?? prev.configExercicios,
              planoContas: cloudData.planoContas ?? prev.planoContas,
              usuarios: cloudData.usuarios ?? prev.usuarios,
            };
            persistLocal(merged);
            return merged;
          });
          setNuvemCarregada(true);
        }
        // Reprocessa itens pendentes na fila ao autenticar no Firebase
        const queue = syncQueueRef.current;
        if (queue && queue.getItems().length > 0) {
          void queue.processDue().finally(() => agendarProcessamentoFila());
        }
      } catch {
        setNuvemCarregada(false);
        setAuthState((prev) => ({
          ...prev,
          ready: true,
          user,
          autorizadoNuvem: false,
          modo: 'local',
          erroAuth: 'Não foi possível carregar os dados do Firestore. Mantendo modo local.',
        }));
      }
    });

    return () => unsub();
  }, [agendarProcessamentoFila, persistLocal]);

  const updateState = useCallback(
    (updater: (prev: AppDataState) => AppDataState) => {
      setState((prev) => {
        const next = updater(prev);
        persistLocal(next);
        return next;
      });
    },
    [persistLocal]
  );

  const entrarComGoogle = useCallback(async () => {
    await loginComGoogle();
  }, []);

  const sairDaConta = useCallback(async () => {
    await logoutGoogle();
  }, []);

  const migrarParaNuvem = useCallback(
    async (onProgress?: (pct: number, label: string) => void) => {
      const count = await migrarLocalParaFirestore(stateRef.current, onProgress);
      const aud = criarAuditoria(
        'MIGRACAO_NUVEM',
        'sistema',
        'firestore_sync',
        `Migração concluída: ${count} documentos enviados para o Cloud Firestore.`
      );
      updateState((prev) => ({ ...prev, auditoria: [aud, ...prev.auditoria].slice(0, 300) }));
      return count;
    },
    [criarAuditoria, updateState]
  );

  const executarDiagnosticoNuvem = useCallback(async () => {
    const ok = await executarDiagnosticoFirestore();
    setAuthState((prev) => ({ ...prev, firebaseConectado: ok }));
    return ok;
  }, []);

  const recarregarDaNuvem = useCallback(async () => {
    const cloudData = await carregarEstadoFirestore();
    if (!cloudData) return false;
    setState((prev) => {
      const merged: AppDataState = {
        ...prev,
        ...cloudData,
        creditos: cloudData.creditos ?? prev.creditos ?? [],
        anuidades: atualizarStatusAnuidades(cloudData.anuidades ?? prev.anuidades, hojeISO()),
        configEntidade: cloudData.configEntidade ?? prev.configEntidade,
        configExercicios: cloudData.configExercicios ?? prev.configExercicios,
        planoContas: cloudData.planoContas ?? prev.planoContas,
        usuarios: cloudData.usuarios ?? prev.usuarios,
      };
      persistLocal(merged);
      return merged;
    });
    setNuvemCarregada(true);
    return true;
  }, [persistLocal]);

  const recarregarSeedUBEMS = useCallback(async () => {
    setLoading(true);
    const seeded = await carregarSeedInicialUBEMS();
    setState(seeded);
    persistLocal(seeded);
    try {
      localStorage.setItem(SEED_VERSION_KEY, SEED_DATA_VERSION);
    } catch {
      // noop
    }
    setLoading(false);
  }, [persistLocal]);

  const reenviarTodosSync = useCallback(async () => {
    const queue = syncQueueRef.current;
    if (!queue) return;
    await queue.retryAll();
    agendarProcessamentoFila();
  }, [agendarProcessamentoFila]);

  const reenviarItemSync = useCallback(
    async (id: string) => {
      const queue = syncQueueRef.current;
      if (!queue) return;
      await queue.retryItem(id);
      agendarProcessamentoFila();
    },
    [agendarProcessamentoFila]
  );

  const descartarItemSync = useCallback(
    (id: string) => {
      if (authRef.current.papel !== 'admin') return;
      const queue = syncQueueRef.current;
      if (!queue) return;
      const removido = queue.discardItem(id);
      if (!removido) return;
      const aud = criarAuditoria(
        'DESCARTAR_PENDENCIA_SYNC',
        removido.colecao,
        removido.docId,
        `Admin descartou item pendente da fila (${removido.operacao} em ${removido.colecao}/${removido.docId}, tentativas: ${removido.tentativas}, erro: ${removido.ultimoErro || 'nenhum'}).`
      );
      updateState((prev) => ({
        ...prev,
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
    },
    [criarAuditoria, updateState]
  );

  const exportarPendenciasSyncJSON = useCallback(() => {
    return syncQueueRef.current ? syncQueueRef.current.exportJson() : '[]';
  }, []);

  // ---------------------------------------------------------------------------
  // Associados
  // ---------------------------------------------------------------------------
  const salvarAssociado = useCallback(
    (assoc: Associado, isNovo = false) => {
      const now = new Date().toISOString();
      const hoje = hojeISO();
      const anterior = stateRef.current.associados.find((a) => a.matricula === assoc.matricula);
      const atualizado: Associado = {
        ...assoc,
        criadoEm: anterior?.criadoEm || assoc.criadoEm || now,
        atualizadoEm: now,
      };

      const aud = criarAuditoria(
        isNovo ? 'CRIAR_ASSOCIADO' : 'EDITAR_ASSOCIADO',
        'associados',
        atualizado.matricula,
        `${isNovo ? 'Cadastro' : 'Atualização'} do associado ${atualizado.matricula} (${atualizado.nomeLiterario}).`,
        anterior ? { status: anterior.status, anoFiliacao: anterior.anoFiliacao, categoria: anterior.categoria } : undefined,
        { status: atualizado.status, anoFiliacao: atualizado.anoFiliacao, categoria: atualizado.categoria }
      );

      updateState((prev) => {
        const exists = prev.associados.some((a) => a.matricula === atualizado.matricula);
        const associados = exists
          ? prev.associados.map((a) => (a.matricula === atualizado.matricula ? atualizado : a))
          : [...prev.associados, atualizado];

        // Se data/ano de filiação ou categoria mudou, recalcula anuidades em aberto (NUNCA altera já pagas)
        const anuidades = prev.anuidades.map((an) => {
          if (an.matricula !== atualizado.matricula) return an;
          if (an.valorPago > 0) {
            return { ...an, nomeLiterario: atualizado.nomeLiterario };
          }
          const cfg =
            prev.configExercicios[an.exercicio] || criarConfigExercicioPadrao(an.exercicio);
          const recalc = calcularAnuidadeParaAssociado(atualizado, cfg, hoje);
          if (recalc.elegivel && recalc.anuidade) {
            syncDocIfCloud('anuidades', recalc.anuidade.id, recalc.anuidade);
            return recalc.anuidade;
          }
          return { ...an, nomeLiterario: atualizado.nomeLiterario };
        });

        return { ...prev, associados, anuidades, auditoria: [aud, ...prev.auditoria].slice(0, 300) };
      });

      syncDocIfCloud('associados', atualizado.matricula, atualizado);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const excluirAssociado = useCallback(
    (matricula: string) => {
      const aud = criarAuditoria(
        'EXCLUIR_ASSOCIADO',
        'associados',
        matricula,
        `Exclusão cadastral do associado ${matricula}.`
      );
      updateState((prev) => ({
        ...prev,
        associados: prev.associados.filter((a) => a.matricula !== matricula),
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
      deleteDocIfCloud('associados', matricula);
    },
    [criarAuditoria, deleteDocIfCloud, updateState]
  );

  const anonimizarAssociado = useCallback(
    (matricula: string, justificativa: string) => {
      const alvo = stateRef.current.associados.find((a) => a.matricula === matricula);
      if (!alvo) return;
      const anon: Associado = {
        ...alvo,
        nomeCivil: `Titular Anonimizado (${matricula})`,
        nomeLiterario: `Associado Desligado (${matricula})`,
        email: '',
        telefone: '',
        endereco: '',
        cpf: '',
        aniversarioDDMM: '',
        aliases: [],
        status: 'Desligado',
        anonimizado: true,
        observacoes: `Anonimizado conforme LGPD art. 18 em ${hojeISO()}. Motivo: ${justificativa}. Registros financeiros preservados para prestação de contas.`,
        atualizadoEm: new Date().toISOString(),
      };

      const aud = criarAuditoria(
        'ANONIMIZAR_LGPD',
        'associados',
        matricula,
        `Anonimização LGPD art. 18 aplicada à matrícula ${matricula} (financeiro preservado).`
      );

      updateState((prev) => ({
        ...prev,
        associados: prev.associados.map((a) => (a.matricula === matricula ? anon : a)),
        anuidades: prev.anuidades.map((an) =>
          an.matricula === matricula ? { ...an, nomeLiterario: anon.nomeLiterario } : an
        ),
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
      syncDocIfCloud('associados', matricula, anon);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const vincularAliasAssociado = useCallback(
    (matricula: string, aliases: string[]) => {
      const assoc = stateRef.current.associados.find((a) => a.matricula === matricula);
      if (!assoc) return;
      const limpos = aliases.map((s) => s.trim()).filter(Boolean);
      if (limpos.length === 0) return;

      const existentesNorm = new Set((assoc.aliases || []).map((a) => normalizeName(a)));
      const novosAliases = [...(assoc.aliases || [])];
      const adicionados: string[] = [];
      for (const al of limpos) {
        const n = normalizeName(al);
        if (!existentesNorm.has(n) && novosAliases.length < 30) {
          existentesNorm.add(n);
          novosAliases.push(al);
          adicionados.push(al);
        }
      }
      if (adicionados.length === 0) return;

      const atualizado: Associado = {
        ...assoc,
        aliases: novosAliases,
        atualizadoEm: new Date().toISOString(),
      };
      const refs = montarRefsAuditoria({ matricula });
      const aud = criarAuditoria(
        'VINCULAR_ALIAS',
        'associados',
        matricula,
        `Alias(es) ${adicionados.map((x) => `"${x}"`).join(', ')} vinculado(s) ao associado ${matricula} (${assoc.nomeLiterario}).`,
        undefined,
        undefined,
        refs
      );

      updateState((prev) => ({
        ...prev,
        associados: prev.associados.map((a) => (a.matricula === matricula ? atualizado : a)),
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
      syncDocIfCloud('associados', matricula, atualizado);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const criarAssociadoPorPagamento = useCallback(
    (params: {
      matricula: string;
      nomeCivil: string;
      nomeLiterario?: string;
      dataFiliacao: string;
      anoFiliacao: number | null;
      regraAnuidade?: 'NOVO_2024' | 'ANTERIOR_2024' | null;
      email?: string;
      telefone?: string;
      endereco?: string;
      aniversarioDDMM?: string;
      aliases?: string[];
      observacoes?: string;
      pagamentos?: {
        idPagamento?: string;
        lancamentoId?: string;
        data: string;
        valorCentavos: number;
        documento?: string;
        origem?: string;
        historico?: string;
      }[];
    }): ResultadoCriarAssociadoPagamento => {
      const hoje = hojeISO();
      const nowISO = new Date().toISOString();
      const anoAtual = Number(hoje.slice(0, 4)) || new Date().getFullYear();

      if (stateRef.current.associados.some((a) => a.matricula === params.matricula)) {
        throw new Error(`A matrícula ${params.matricula} já está em uso.`);
      }

      const novoAssoc = montarAssociadoDePagamento({
        matricula: params.matricula,
        nomeCivil: params.nomeCivil,
        nomeLiterario: params.nomeLiterario,
        dataFiliacao: params.dataFiliacao,
        anoFiliacao: params.anoFiliacao,
        regraAnuidade: params.regraAnuidade,
        email: params.email,
        telefone: params.telefone,
        endereco: params.endereco,
        aniversarioDDMM: params.aniversarioDDMM,
        aliases: params.aliases,
        observacoes: params.observacoes,
        nowISO,
      });

      // 1) Gera anuidades elegíveis de 2024 até o ano corrente
      const anuidadesNovasMap = new Map<string, Anuidade>();
      for (let ano = 2024; ano <= anoAtual; ano++) {
        const cfg =
          stateRef.current.configExercicios[ano] ||
          criarConfigExercicioPadrao(ano, stateRef.current.configEntidade.chavePixPadrao);
        const calc = calcularAnuidadeParaAssociado(novoAssoc, cfg, hoje);
        if (calc.elegivel && calc.anuidade) {
          anuidadesNovasMap.set(calc.anuidade.id, calc.anuidade);
        }
      }

      // 2) Aplica pagamentos vinculados (se houver) via planejarAplicacao
      const parcelasNovas: Parcela[] = [];
      const creditosNovos: CreditoAssociado[] = [];
      const lancamentosAtualizadosMap = new Map<string, Lancamento>();
      const associadosComNovo = [...stateRef.current.associados, novoAssoc];

      const pagamentosOrdenados = [...(params.pagamentos || [])].sort((a, b) =>
        a.data.localeCompare(b.data)
      );

      for (let idx = 0; idx < pagamentosOrdenados.length; idx++) {
        const pg = pagamentosOrdenados[idx];
        if (!pg.valorCentavos || pg.valorCentavos <= 0) continue;

        const lancExistente = pg.lancamentoId
          ? stateRef.current.lancamentos.find((l) => l.id === pg.lancamentoId)
          : undefined;
        const chaveId = pg.idPagamento || pg.lancamentoId || `pgnovo_${novoAssoc.matricula}_${idx + 1}`;
        const lancSintetico: Lancamento = lancExistente || {
          id: chaveId,
          data: pg.data,
          tipo: 'Entrada',
          conta: 'Conta Corrente BB',
          categoria: 'Anuidade',
          centroCusto: 'Institucional',
          historico: pg.historico || `Pagamento vinculado à criação de ficha (${pg.origem || 'planilha'})`,
          documento: pg.documento || '',
          valor: pg.valorCentavos,
          conciliado: true,
          origem: 'Import extrato',
        };

        const plano = planejarAplicacao(
          lancSintetico,
          novoAssoc.matricula,
          Array.from(anuidadesNovasMap.values()),
          parcelasNovas,
          new Set(),
          associadosComNovo
        );

        let primeiraParcelaId: string | undefined;
        for (const aloc of plano.alocacoes) {
          const an = anuidadesNovasMap.get(aloc.anuidadeId);
          if (!an) continue;
          an.valorPago = aloc.novoValorPago;
          an.saldo = aloc.novoSaldo;
          an.status = calcularStatusAnuidade(an.valorDevido, an.valorPago, an.dataVencimento, hoje);
          anuidadesNovasMap.set(an.id, an);

          const pId = pg.idPagamento
            ? gerarIdParcelaImportada(pg.idPagamento, an.exercicio)
            : sanitizeId(`conc_${chaveId}_${an.exercicio}`);
          const parcela: Parcela = {
            id: pId,
            anuidadeId: an.id,
            matricula: novoAssoc.matricula,
            exercicio: an.exercicio,
            numero: 1,
            totalParcelas: 1,
            vencimento: an.dataVencimento,
            valor: aloc.valorAlocado,
            valorPago: aloc.valorAlocado,
            dataPagamento: pg.data,
            formaPagamento: 'PIX',
            status: 'Paga',
            ...(lancExistente ? { lancamentoCaixaId: lancExistente.id } : {}),
            historico: (
              pg.historico ||
              `Baixa na criação de ficha por pagamento (${pg.origem || 'extrato/planilha'})`
            ).slice(0, 500),
          };
          parcelasNovas.push(parcela);
          if (!primeiraParcelaId) primeiraParcelaId = parcela.id;
        }

        if (plano.credito && plano.credito.valor > 0) {
          const cred = criarCreditoAssociado({
            chaveId,
            matricula: novoAssoc.matricula,
            data: pg.data,
            valorCentavos: plano.credito.valor,
            origem: plano.credito.origem,
            lancamentoId: lancExistente?.id,
            documento: pg.documento,
            exercicioReferencia: Number(pg.data.slice(0, 4)) || undefined,
            criadoEm: nowISO,
          });
          creditosNovos.push(cred);
        }

        if (lancExistente) {
          lancamentosAtualizadosMap.set(lancExistente.id, {
            ...lancExistente,
            parcelaId: primeiraParcelaId || lancExistente.parcelaId,
            nomeContraparte: lancExistente.nomeContraparte || novoAssoc.nomeCivil,
            conciliado: true,
          });
        }
      }

      const anuidadesCriadas = Array.from(anuidadesNovasMap.values());
      const refs = montarRefsAuditoria({
        matricula: novoAssoc.matricula,
        anuidadeIds: anuidadesCriadas.map((a) => a.id),
        parcelaIds: parcelasNovas.map((p) => p.id),
        lancamentoId: Array.from(lancamentosAtualizadosMap.keys())[0],
        creditoIds: creditosNovos.map((c) => c.id),
      });

      const aud = criarAuditoria(
        'CRIAR_ASSOCIADO_POR_PAGAMENTO',
        'associados',
        novoAssoc.matricula,
        `Ficha criada a partir de pagamento: ${novoAssoc.matricula} (${novoAssoc.nomeCivil}), ${anuidadesCriadas.length} anuidade(s), ${parcelasNovas.length} baixa(s), ${creditosNovos.length} crédito(s) pendente(s).`,
        undefined,
        undefined,
        refs
      );

      updateState((prev) => ({
        ...prev,
        associados: [...prev.associados, novoAssoc].sort((a, b) =>
          a.matricula.localeCompare(b.matricula)
        ),
        anuidades: [...prev.anuidades, ...anuidadesCriadas],
        parcelas: [...prev.parcelas, ...parcelasNovas],
        creditos: [...creditosNovos, ...(prev.creditos || [])],
        lancamentos:
          lancamentosAtualizadosMap.size > 0
            ? prev.lancamentos.map((l) => lancamentosAtualizadosMap.get(l.id) ?? l)
            : prev.lancamentos,
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      syncDocIfCloud('associados', novoAssoc.matricula, novoAssoc);
      for (const an of anuidadesCriadas) syncDocIfCloud('anuidades', an.id, an);
      for (const p of parcelasNovas) syncDocIfCloud('parcelas', p.id, p);
      for (const cr of creditosNovos) syncDocIfCloud('creditos', cr.id, cr);
      lancamentosAtualizadosMap.forEach((l) => syncDocIfCloud('lancamentos', l.id, l));

      return {
        associado: novoAssoc,
        anuidadesGeradas: anuidadesCriadas.length,
        parcelasCriadas: parcelasNovas.length,
        creditosCriados: creditosNovos.length,
      };
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  // ---------------------------------------------------------------------------
  // Anuidades, Parcelamento, Baixa FIFO e Estorno
  // ---------------------------------------------------------------------------
  const gerarAnuidadesLote = useCallback(
    (ano: number, origem: 'manual' | 'automatica' = 'manual'): number => {
      const hoje = hojeISO();
      const cfgExistia = Boolean(stateRef.current.configExercicios[ano]);
      const cfg =
        stateRef.current.configExercicios[ano] ||
        criarConfigExercicioPadrao(ano, stateRef.current.configEntidade.chavePixPadrao);
      const previa = gerarPreviaLoteAnuidades(
        stateRef.current.associados,
        stateRef.current.anuidades,
        cfg,
        hoje
      );
      if (previa.novasAnuidades.length === 0) return 0;

      const acaoAud =
        origem === 'automatica' ? 'GERAR_LOTE_ANUIDADES_AUTO' : 'GERAR_LOTE_ANUIDADES';
      const aud = criarAuditoria(
        acaoAud,
        'anuidades',
        `lote_${ano}`,
        `Geração ${origem === 'automatica' ? 'automática' : 'em lote'} do exercício ${ano}: ${previa.novasAnuidades.length} anuidades criadas (${previa.totalIsentos} isentos, ${previa.totalComDesconto50} com desconto 2º ano, ${previa.totalIntegrais} integrais).`
      );

      updateState((prev) => ({
        ...prev,
        configExercicios: { ...prev.configExercicios, [ano]: cfg },
        anuidades: [...prev.anuidades, ...previa.novasAnuidades],
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      if (!cfgExistia) {
        syncDocIfCloud(
          'configExercicios',
          String(ano),
          cfg,
          origem === 'automatica' ? 'create_if_absent' : 'set'
        );
      }
      const operacaoAnuidade: SyncQueueOperacao =
        origem === 'automatica' ? 'create_if_absent' : 'set';
      for (const an of previa.novasAnuidades) {
        syncDocIfCloud('anuidades', an.id, an, operacaoAnuidade);
      }
      return previa.novasAnuidades.length;
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const registrarPagamento = useCallback(
    (params: {
      matricula: string;
      valorCentavos: number;
      dataPagamento: string;
      formaPagamento: FormaPagamento;
      contaDestino: string;
      documento?: string;
      historico?: string;
      alocacaoCustom?: { anuidadeId: string; valorCentavos: number }[];
      parcelaIdEspecifica?: string;
    }): PagamentoRegistradoInfo => {
      const historicoParcela = sanitizarHistoricoParcela(params.historico);
      const hoje = hojeISO();
      const assoc = stateRef.current.associados.find((a) => a.matricula === params.matricula);
      if (!assoc) throw new Error('Associado não encontrado.');

      const anoPag = Number(params.dataPagamento.slice(0, 4)) || exercicioAtivo;
      const seqAtual = stateRef.current.configEntidade.sequenciaRecibos[String(anoPag)] || 0;
      const proximoSeq = seqAtual + 1;
      const reciboNumero = `REC-${anoPag}-${String(proximoSeq).padStart(4, '0')}`;

      const abertasAssoc = stateRef.current.anuidades.filter(
        (a) => a.matricula === params.matricula && a.saldo > 0 && a.status !== 'Isento'
      );

      const alocacoes =
        params.alocacaoCustom && params.alocacaoCustom.length > 0
          ? params.alocacaoCustom
              .filter((x) => x.valorCentavos > 0)
              .map((x) => {
                const an = stateRef.current.anuidades.find((a) => a.id === x.anuidadeId)!;
                const val = Math.min(x.valorCentavos, an.saldo);
                return {
                  anuidadeId: an.id,
                  exercicio: an.exercicio,
                  valorAlocado: val,
                  novoValorPago: an.valorPago + val,
                  novoSaldo: Math.max(0, an.saldo - val),
                };
              })
          : alocarPagamentoFIFO(params.valorCentavos, abertasAssoc).alocacoes;

      const anosRef = alocacoes.map((a) => a.exercicio).join(', ') || String(anoPag);
      const referencia = `Anuidade UBE-MS — exercício(s) ${anosRef}`;

      // Lançamento automático de entrada no caixa geral
      const lancId = `lanc_anuid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const novoLancamento: Lancamento = {
        id: lancId,
        data: params.dataPagamento,
        tipo: 'Entrada',
        conta: params.contaDestino || 'Conta Corrente BB',
        categoria: 'Anuidade',
        centroCusto: 'Institucional',
        historico: `${referencia} — ${assoc.nomeLiterario} (${assoc.matricula}) — ${reciboNumero}`,
        documento: params.documento || reciboNumero,
        nomeContraparte: assoc.nomeCivil,
        valor: params.valorCentavos,
        parcelaId: params.parcelaIdEspecifica,
        conciliado: true,
        origem: 'Baixa de parcela',
      };

      const novasParcelas: Parcela[] = [];
      const anuidadesAtualizadasMap = new Map<string, Anuidade>();

      for (const aloc of alocacoes) {
        const an = stateRef.current.anuidades.find((a) => a.id === aloc.anuidadeId);
        if (!an) continue;
        const novoStatus = calcularStatusAnuidade(
          an.valorDevido,
          aloc.novoValorPago,
          an.dataVencimento,
          hoje
        );
        const anUpd: Anuidade = {
          ...an,
          valorPago: aloc.novoValorPago,
          saldo: aloc.novoSaldo,
          status: novoStatus,
        };
        anuidadesAtualizadasMap.set(anUpd.id, anUpd);

        if (!params.parcelaIdEspecifica) {
          const pId = `pgto_${an.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          novasParcelas.push({
            id: pId,
            anuidadeId: an.id,
            matricula: assoc.matricula,
            exercicio: an.exercicio,
            numero: 1,
            totalParcelas: 1,
            vencimento: an.dataVencimento,
            valor: aloc.valorAlocado,
            valorPago: aloc.valorAlocado,
            dataPagamento: params.dataPagamento,
            formaPagamento: params.formaPagamento,
            status: 'Paga',
            lancamentoCaixaId: lancId,
            reciboNumero,
            ...(historicoParcela ? { historico: historicoParcela } : {}),
          });
        }
      }

      if (novasParcelas.length > 0 && !novoLancamento.parcelaId) {
        novoLancamento.parcelaId = novasParcelas[0].id;
      }

      // Bloco C: sobra de pagamento (excedente / 1º ano devido R$ 0 / sem anuidade) vira crédito pendente
      const totalAlocado = alocacoes.reduce((acc, a) => acc + a.valorAlocado, 0);
      const sobraCentavos = Math.max(0, params.valorCentavos - totalAlocado);
      let creditoCriado: CreditoAssociado | undefined;
      if (sobraCentavos > 0 && !params.parcelaIdEspecifica) {
        const anuidadesAssoc = stateRef.current.anuidades.filter(
          (a) => a.matricula === assoc.matricula
        );
        const origemCredito = classificarOrigemCredito({
          associado: assoc,
          anuidadesAssociado: anuidadesAssoc,
          dataPagamento: params.dataPagamento,
        });
        creditoCriado = criarCreditoAssociado({
          chaveId: lancId,
          matricula: assoc.matricula,
          data: params.dataPagamento,
          valorCentavos: sobraCentavos,
          origem: origemCredito,
          lancamentoId: lancId,
          documento: params.documento || reciboNumero,
          exercicioReferencia: anoPag,
        });
      }

      const parcelasRefs = params.parcelaIdEspecifica
        ? [params.parcelaIdEspecifica]
        : novasParcelas.map((p) => p.id);
      const refsBaixa = montarRefsAuditoria({
        matricula: assoc.matricula,
        anuidadeIds: alocacoes.map((a) => a.anuidadeId),
        parcelaIds: parcelasRefs,
        lancamentoId: novoLancamento.id,
        creditoId: creditoCriado?.id,
      });

      const aud = criarAuditoria(
        'BAIXA_PAGAMENTO',
        'parcelas',
        reciboNumero,
        `Recebimento ${reciboNumero} de ${assoc.nomeLiterario} (${assoc.matricula}): ${params.valorCentavos} centavos via ${params.formaPagamento}.${
          creditoCriado ? ` Crédito pendente criado: ${formatBRL(creditoCriado.valor)}.` : ''
        }`,
        undefined,
        undefined,
        refsBaixa
      );

      updateState((prev) => {
        const nextConfigEntidade: ConfigEntidade = {
          ...prev.configEntidade,
          sequenciaRecibos: {
            ...prev.configEntidade.sequenciaRecibos,
            [String(anoPag)]: proximoSeq,
          },
        };

        const anuidades = prev.anuidades.map((a) => anuidadesAtualizadasMap.get(a.id) ?? a);
        let parcelas = prev.parcelas;
        if (params.parcelaIdEspecifica) {
          parcelas = prev.parcelas.map((p) => {
            if (p.id !== params.parcelaIdEspecifica) return p;
            const pagoTotal = p.valorPago + params.valorCentavos;
            const upd: Parcela = {
              ...p,
              valorPago: pagoTotal,
              dataPagamento: params.dataPagamento,
              formaPagamento: params.formaPagamento,
              status: pagoTotal >= p.valor ? 'Paga' : p.status,
              lancamentoCaixaId: lancId,
              reciboNumero,
              ...(historicoParcela
                ? { historico: anexarOrigemHistoricoParcela(p.historico, historicoParcela) }
                : {}),
            };
            syncDocIfCloud('parcelas', upd.id, upd);
            return upd;
          });
        } else {
          parcelas = [...prev.parcelas, ...novasParcelas];
          for (const np of novasParcelas) syncDocIfCloud('parcelas', np.id, np);
        }

        syncDocIfCloud('config', 'entidade', nextConfigEntidade);
        return {
          ...prev,
          configEntidade: nextConfigEntidade,
          anuidades,
          parcelas,
          creditos: creditoCriado ? [creditoCriado, ...(prev.creditos || [])] : prev.creditos || [],
          lancamentos: [novoLancamento, ...prev.lancamentos],
          auditoria: [aud, ...prev.auditoria].slice(0, 300),
        };
      });

      anuidadesAtualizadasMap.forEach((an) => syncDocIfCloud('anuidades', an.id, an));
      syncDocIfCloud('lancamentos', novoLancamento.id, novoLancamento);
      if (creditoCriado) syncDocIfCloud('creditos', creditoCriado.id, creditoCriado);

      return {
        reciboNumero,
        associado: assoc,
        valorCentavos: params.valorCentavos,
        dataPagamento: params.dataPagamento,
        formaPagamento: params.formaPagamento,
        referencia,
        lancamento: novoLancamento,
      };
    },
    [criarAuditoria, exercicioAtivo, syncDocIfCloud, updateState]
  );

  const atualizarHistoricoParcela = useCallback(
    (parcelaId: string, historicoRaw: string) => {
      const parcelaAtual = stateRef.current.parcelas.find((p) => p.id === parcelaId);
      if (!parcelaAtual) return;

      const historicoLimpo = sanitizarHistoricoParcela(historicoRaw);
      const parcelaAtualizada: Parcela = {
        ...parcelaAtual,
        historico: historicoLimpo,
      };

      const refs = montarRefsAuditoria({
        matricula: parcelaAtual.matricula,
        anuidadeIds: [parcelaAtual.anuidadeId],
        parcelaIds: [parcelaAtual.id],
        lancamentoId: parcelaAtual.lancamentoCaixaId,
      });

      const aud = criarAuditoria(
        'ATUALIZAR_HISTORICO_PARCELA',
        'parcelas',
        parcelaId,
        historicoLimpo
          ? `Histórico da baixa (${parcelaAtual.matricula} · ${parcelaAtual.exercicio}) atualizado: "${historicoLimpo.slice(0, 180)}".`
          : `Histórico da baixa (${parcelaAtual.matricula} · ${parcelaAtual.exercicio}) limpo.`,
        undefined,
        undefined,
        refs
      );

      updateState((prev) => ({
        ...prev,
        parcelas: prev.parcelas.map((p) => (p.id === parcelaId ? parcelaAtualizada : p)),
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      syncDocIfCloud('parcelas', parcelaId, parcelaAtualizada);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const parcelarAnuidade = useCallback(
    (params: { anuidadeId: string; numParcelas: number; primeiroVencimento: string }) => {
      const an = stateRef.current.anuidades.find((a) => a.id === params.anuidadeId);
      if (!an || an.saldo <= 0) return;

      const acordoId = `parc_${an.id}_${Date.now()}`;
      const parcelasNovas = gerarParcelasComResiduo({
        totalCentavos: an.saldo,
        numParcelas: params.numParcelas,
        primeiroVencimentoISO: params.primeiroVencimento,
        anuidadeId: an.id,
        matricula: an.matricula,
        exercicio: an.exercicio,
        hojeISO: hojeISO(),
        acordoId,
      });

      const aud = criarAuditoria(
        'PARCELAR_ANUIDADE',
        'parcelas',
        acordoId,
        `Parcelamento de ${an.id} (${an.nomeLiterario}) em ${params.numParcelas}x a partir de ${params.primeiroVencimento}.`
      );

      updateState((prev) => ({
        ...prev,
        anuidades: prev.anuidades.map((a) => (a.id === an.id ? { ...a, acordoId } : a)),
        parcelas: [
          ...prev.parcelas.map((p) =>
            p.anuidadeId === an.id && p.status !== 'Paga' ? { ...p, status: 'Cancelada' as const } : p
          ),
          ...parcelasNovas,
        ],
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      syncDocIfCloud('anuidades', an.id, { ...an, acordoId });
      for (const p of parcelasNovas) syncDocIfCloud('parcelas', p.id, p);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const criarAcordoMultiExercicio = useCallback(
    (params: {
      matricula: string;
      anuidadeIds: string[];
      numParcelas: number;
      primeiroVencimento: string;
    }) => {
      const selecionadas = stateRef.current.anuidades.filter(
        (a) => params.anuidadeIds.includes(a.id) && a.saldo > 0
      );
      if (selecionadas.length === 0) return;

      const totalSaldo = selecionadas.reduce((acc, a) => acc + a.saldo, 0);
      const acordoId = `acordo_${params.matricula}_${Date.now()}`;
      const principal = selecionadas.sort((a, b) => a.exercicio - b.exercicio)[0];

      const parcelasAcordo = gerarParcelasComResiduo({
        totalCentavos: totalSaldo,
        numParcelas: params.numParcelas,
        primeiroVencimentoISO: params.primeiroVencimento,
        anuidadeId: principal.id,
        matricula: params.matricula,
        exercicio: principal.exercicio,
        hojeISO: hojeISO(),
        acordoId,
      });

      const aud = criarAuditoria(
        'ACORDO_PARCELAMENTO',
        'parcelas',
        acordoId,
        `Acordo multi-exercício (${selecionadas.map((s) => s.exercicio).join(', ')}) para ${params.matricula} em ${params.numParcelas}x.`
      );

      const idsSet = new Set(params.anuidadeIds);
      updateState((prev) => ({
        ...prev,
        anuidades: prev.anuidades.map((a) => (idsSet.has(a.id) ? { ...a, acordoId } : a)),
        parcelas: [
          ...prev.parcelas.map((p) =>
            idsSet.has(p.anuidadeId) && p.status !== 'Paga'
              ? { ...p, status: 'Cancelada' as const }
              : p
          ),
          ...parcelasAcordo,
        ],
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      for (const s of selecionadas) syncDocIfCloud('anuidades', s.id, { ...s, acordoId });
      for (const p of parcelasAcordo) syncDocIfCloud('parcelas', p.id, p);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const estornarPagamento = useCallback(
    (parcelaId: string, motivo: string) => {
      const parcela = stateRef.current.parcelas.find((p) => p.id === parcelaId);
      if (!parcela || parcela.valorPago <= 0) return;
      const hoje = hojeISO();

      const valorEstorno = parcela.valorPago;
      const lancOriginal = stateRef.current.lancamentos.find(
        (l) => l.id === parcela.lancamentoCaixaId
      );

      // Nunca apaga o registro; gera lançamento inverso no caixa
      const lancEstorno: Lancamento = {
        id: `estorno_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        data: hoje,
        tipo: 'Saída',
        conta: lancOriginal?.conta || 'Conta Corrente BB',
        categoria: 'Anuidade',
        centroCusto: 'Institucional',
        historico: `ESTORNO (${parcela.reciboNumero || parcela.id}) — Motivo: ${motivo}`,
        documento: parcela.reciboNumero || parcela.id,
        valor: valorEstorno,
        parcelaId: parcela.id,
        conciliado: true,
        origem: 'Estorno',
        estornoDeId: lancOriginal?.id,
      };

      const parcelaAtualizada: Parcela = {
        ...parcela,
        valorPago: 0,
        dataPagamento: '',
        status: 'Cancelada',
        motivoEstorno: motivo,
      };

      const refsEstorno = montarRefsAuditoria({
        matricula: parcela.matricula,
        anuidadeIds: [parcela.anuidadeId],
        parcelaIds: [parcela.id],
        lancamentoId: lancEstorno.id,
        estornoDeId: lancOriginal?.id,
      });

      const aud = criarAuditoria(
        'ESTORNO_PAGAMENTO',
        'parcelas',
        parcela.id,
        `Estorno de pagamento da parcela ${parcela.id} (${parcela.matricula}). Motivo: ${motivo}.`,
        undefined,
        undefined,
        refsEstorno
      );

      updateState((prev) => {
        const anuidades = prev.anuidades.map((an) => {
          if (an.id !== parcela.anuidadeId) return an;
          const novoValorPago = Math.max(0, an.valorPago - valorEstorno);
          const novoSaldo = Math.max(0, an.valorDevido - novoValorPago);
          const upd: Anuidade = {
            ...an,
            valorPago: novoValorPago,
            saldo: novoSaldo,
            status: calcularStatusAnuidade(an.valorDevido, novoValorPago, an.dataVencimento, hoje),
            motivoUltimoEstorno: motivo.trim().slice(0, 300),
          };
          syncDocIfCloud('anuidades', upd.id, upd);
          return upd;
        });

        return {
          ...prev,
          anuidades,
          parcelas: prev.parcelas.map((p) => (p.id === parcelaId ? parcelaAtualizada : p)),
          lancamentos: [lancEstorno, ...prev.lancamentos],
          auditoria: [aud, ...prev.auditoria].slice(0, 300),
        };
      });

      syncDocIfCloud('parcelas', parcelaAtualizada.id, parcelaAtualizada);
      syncDocIfCloud('lancamentos', lancEstorno.id, lancEstorno);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  // ---------------------------------------------------------------------------
  // Créditos do Associado (Bloco C) — sempre com decisão obrigatória e auditoria
  // ---------------------------------------------------------------------------
  const aplicarCreditoEmAnuidade = useCallback(
    (creditoId: string, anuidadeId: string, decisao: string) => {
      const credito = (stateRef.current.creditos || []).find((c) => c.id === creditoId);
      const anuidade = stateRef.current.anuidades.find((a) => a.id === anuidadeId);
      if (!credito) throw new Error('Crédito não encontrado.');
      if (!anuidade) throw new Error('Anuidade não encontrada.');

      const usuario = authRef.current.user?.email || 'Tesouraria Local';
      const { creditoAtualizado, anuidadeAtualizada, parcelaCriada, creditoResidual } =
        aplicarCreditoEmAnuidadeDomain({
          credito,
          anuidade,
          decisao,
          usuario,
          hojeISO: hojeISO(),
        });

      const refs = montarRefsAuditoria({
        matricula: credito.matricula,
        anuidadeIds: [anuidade.id],
        parcelaIds: [parcelaCriada.id],
        lancamentoId: credito.lancamentoId,
        creditoIds: creditoResidual
          ? [creditoAtualizado.id, creditoResidual.id]
          : [creditoAtualizado.id],
      });

      const aud = criarAuditoria(
        'APLICAR_CREDITO_ANUIDADE',
        'creditos',
        credito.id,
        `Crédito ${credito.id} (${formatBRL(parcelaCriada.valorPago)}) aplicado em ${anuidade.id} (${credito.matricula}). Motivo: ${decisao.trim().slice(0, 200)}`,
        { status: credito.status, saldoAnuidade: anuidade.saldo },
        { status: creditoAtualizado.status, saldoAnuidade: anuidadeAtualizada.saldo },
        refs
      );

      updateState((prev) => ({
        ...prev,
        creditos: [
          ...(creditoResidual ? [creditoResidual] : []),
          ...(prev.creditos || []).map((c) => (c.id === credito.id ? creditoAtualizado : c)),
        ],
        anuidades: prev.anuidades.map((a) => (a.id === anuidade.id ? anuidadeAtualizada : a)),
        parcelas: [...prev.parcelas, parcelaCriada],
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      syncDocIfCloud('creditos', creditoAtualizado.id, creditoAtualizado);
      if (creditoResidual) syncDocIfCloud('creditos', creditoResidual.id, creditoResidual);
      syncDocIfCloud('anuidades', anuidadeAtualizada.id, anuidadeAtualizada);
      syncDocIfCloud('parcelas', parcelaCriada.id, parcelaCriada);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const reclassificarCreditoDoacao = useCallback(
    (creditoId: string, decisao: string) => {
      const credito = (stateRef.current.creditos || []).find((c) => c.id === creditoId);
      if (!credito) throw new Error('Crédito não encontrado.');

      const lanc = credito.lancamentoId
        ? stateRef.current.lancamentos.find((l) => l.id === credito.lancamentoId)
        : undefined;
      const usuario = authRef.current.user?.email || 'Tesouraria Local';

      const { creditoAtualizado, lancamentoAtualizado } = reclassificarCreditoComoDoacaoDomain({
        credito,
        lancamento: lanc,
        decisao,
        usuario,
      });

      const refs = montarRefsAuditoria({
        matricula: credito.matricula,
        lancamentoId: lanc?.id,
        creditoId: credito.id,
      });

      const aud = criarAuditoria(
        'RECLASSIFICAR_CREDITO_DOACAO',
        'creditos',
        credito.id,
        `Crédito ${credito.id} (${formatBRL(credito.valor)}, ${credito.matricula}) reclassificado para "Contribuições e Doações". Motivo: ${decisao.trim().slice(0, 200)}`,
        { status: credito.status, categoriaLancamento: lanc?.categoria },
        { status: creditoAtualizado.status, categoriaLancamento: lancamentoAtualizado?.categoria },
        refs
      );

      updateState((prev) => ({
        ...prev,
        creditos: (prev.creditos || []).map((c) => (c.id === credito.id ? creditoAtualizado : c)),
        lancamentos: lancamentoAtualizado
          ? prev.lancamentos.map((l) => (l.id === lancamentoAtualizado.id ? lancamentoAtualizado : l))
          : prev.lancamentos,
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      syncDocIfCloud('creditos', creditoAtualizado.id, creditoAtualizado);
      if (lancamentoAtualizado) {
        syncDocIfCloud('lancamentos', lancamentoAtualizado.id, lancamentoAtualizado);
      }
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const registrarDevolucaoCredito = useCallback(
    (creditoId: string, lancamentoSaidaId: string, decisao: string) => {
      const credito = (stateRef.current.creditos || []).find((c) => c.id === creditoId);
      const lancSaida = stateRef.current.lancamentos.find((l) => l.id === lancamentoSaidaId);
      if (!credito) throw new Error('Crédito não encontrado.');
      if (!lancSaida) throw new Error('Selecione um lançamento de saída no Livro Caixa.');

      const usuario = authRef.current.user?.email || 'Tesouraria Local';
      const { creditoAtualizado } = registrarDevolucaoCreditoDomain({
        credito,
        lancamentoSaida: lancSaida,
        decisao,
        usuario,
      });

      const refs = montarRefsAuditoria({
        matricula: credito.matricula,
        lancamentoId: lancSaida.id,
        creditoId: credito.id,
      });

      const aud = criarAuditoria(
        'DEVOLVER_CREDITO_ASSOCIADO',
        'creditos',
        credito.id,
        `Devolução do crédito ${credito.id} (${formatBRL(credito.valor)}, ${credito.matricula}) vinculada à saída ${lancSaida.id}. Motivo: ${decisao.trim().slice(0, 200)}`,
        { status: credito.status },
        { status: creditoAtualizado.status },
        refs
      );

      updateState((prev) => ({
        ...prev,
        creditos: (prev.creditos || []).map((c) => (c.id === credito.id ? creditoAtualizado : c)),
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      syncDocIfCloud('creditos', creditoAtualizado.id, creditoAtualizado);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  // ---------------------------------------------------------------------------
  // Caixa Geral & Conciliação Extrato BB
  // ---------------------------------------------------------------------------
  const adicionarLancamento = useCallback(
    (lanc: Omit<Lancamento, 'id'>) => {
      const novo: Lancamento = {
        ...lanc,
        id: `lanc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      };
      const aud = criarAuditoria(
        'CRIAR_LANCAMENTO',
        'lancamentos',
        novo.id,
        `Lançamento ${novo.tipo} em ${novo.conta} (${novo.categoria}): ${novo.valor} centavos.`
      );
      updateState((prev) => ({
        ...prev,
        lancamentos: [novo, ...prev.lancamentos],
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
      syncDocIfCloud('lancamentos', novo.id, novo);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const excluirLancamento = useCallback(
    (id: string) => {
      const aud = criarAuditoria('EXCLUIR_LANCAMENTO', 'lancamentos', id, `Exclusão do lançamento ${id}.`);
      updateState((prev) => ({
        ...prev,
        lancamentos: prev.lancamentos.filter((l) => l.id !== id),
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
      deleteDocIfCloud('lancamentos', id);
    },
    [criarAuditoria, deleteDocIfCloud, updateState]
  );

  const atualizarCategoriaLancamento = useCallback(
    (lancamentoId: string, novaCategoria: string) => {
      const lanc = stateRef.current.lancamentos.find((l) => l.id === lancamentoId);
      const catLimpa = novaCategoria.trim();
      if (!lanc || !catLimpa || lanc.categoria === catLimpa) return;

      const atualizado: Lancamento = {
        ...lanc,
        categoria: catLimpa,
      };
      const refs = montarRefsAuditoria({ lancamentoId: lanc.id });
      const aud = criarAuditoria(
        'CLASSIFICAR_LANCAMENTO',
        'lancamentos',
        lanc.id,
        `Categoria do lançamento ${lanc.id} (${lanc.data}, ${formatBRL(lanc.valor)}) alterada de "${lanc.categoria}" para "${catLimpa}".`,
        { categoria: lanc.categoria },
        { categoria: catLimpa },
        refs
      );

      updateState((prev) => ({
        ...prev,
        lancamentos: prev.lancamentos.map((l) => (l.id === lanc.id ? atualizado : l)),
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
      syncDocIfCloud('lancamentos', atualizado.id, atualizado);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const importarExtratoConciliado = useCallback(
    (itens: ExtratoItemConciliacao[], conta: string, centroCusto: string) => {
      const selecionados = itens.filter((i) => i.selecionado && !i.duplicado);
      if (selecionados.length === 0) {
        return { importados: 0, anuidadesBaixadas: 0, creditosCriados: 0 };
      }

      const hoje = hojeISO();
      const nowISO = new Date().toISOString();
      const novosLanc: Lancamento[] = [];
      const novasParcelas: Parcela[] = [];
      const novosCreditos: CreditoAssociado[] = [];
      const anuidadesMap = new Map(stateRef.current.anuidades.map((a) => [a.id, { ...a }]));
      const anuidadesTocados = new Set<string>();
      let anuidadesBaixadas = 0;

      for (const item of selecionados) {
        const lancId = sanitizeId(item.id);
        const lanc: Lancamento = {
          id: lancId,
          data: item.data,
          tipo: item.tipo,
          conta,
          contaDestino: item.contaDestino,
          categoria: item.categoriaSugerida,
          classificacaoOriginal: item.classificacaoOriginal
            ? item.classificacaoOriginal.slice(0, 80)
            : undefined,
          centroCusto,
          historico: item.historico,
          documento: item.documento,
          cpfCnpjContraparte: item.cpfCnpjExtraido,
          nomeContraparte: item.nomePagadorExtraido,
          valor: item.valorCentavos,
          conciliado: true,
          origem: 'Import extrato',
        };
        novosLanc.push(lanc);

        // Se for entrada de Anuidade vinculada a matrícula, baixa via FIFO e converte sobra em crédito (Bloco C)
        if (
          item.tipo === 'Entrada' &&
          item.categoriaSugerida === 'Anuidade' &&
          item.matriculaSugerida
        ) {
          const anuidadesAssoc = Array.from(anuidadesMap.values()).filter(
            (a) => a.matricula === item.matriculaSugerida
          );
          const abertas = anuidadesAssoc.filter((a) => a.saldo > 0 && a.status !== 'Isento');
          const fifo = alocarPagamentoFIFO(item.valorCentavos, abertas);
          for (const aloc of fifo.alocacoes) {
            const an = anuidadesMap.get(aloc.anuidadeId)!;
            an.valorPago = aloc.novoValorPago;
            an.saldo = aloc.novoSaldo;
            an.status = calcularStatusAnuidade(an.valorDevido, an.valorPago, an.dataVencimento, hoje);
            anuidadesTocados.add(an.id);
            anuidadesBaixadas++;
            const novaParcela: Parcela = {
              id: sanitizeId(`extp_${lancId}_${an.exercicio}`),
              anuidadeId: an.id,
              matricula: an.matricula,
              exercicio: an.exercicio,
              numero: 1,
              totalParcelas: 1,
              vencimento: an.dataVencimento,
              valor: aloc.valorAlocado,
              valorPago: aloc.valorAlocado,
              dataPagamento: item.data,
              formaPagamento: 'PIX',
              status: 'Paga',
              lancamentoCaixaId: lancId,
              historico: formatarHistoricoExtratoParcela({
                conta,
                documento: item.documento,
                historicoLancamento: item.historico,
              }),
            };
            if (!lanc.parcelaId) {
              lanc.parcelaId = novaParcela.id;
            }
            novasParcelas.push(novaParcela);
          }

          if (fifo.excedenteCentavos > 0) {
            const assoc = stateRef.current.associados.find(
              (a) => a.matricula === item.matriculaSugerida
            );
            const origemCred = classificarOrigemCredito({
              associado: assoc,
              anuidadesAssociado: anuidadesAssoc,
              dataPagamento: item.data,
            });
            novosCreditos.push(
              criarCreditoAssociado({
                chaveId: lancId,
                matricula: item.matriculaSugerida,
                data: item.data,
                valorCentavos: fifo.excedenteCentavos,
                origem: origemCred,
                lancamentoId: lancId,
                documento: item.documento,
                exercicioReferencia: Number(item.data.slice(0, 4)) || undefined,
                criadoEm: nowISO,
              })
            );
          }
        }
      }

      const refsExtrato =
        novasParcelas.length > 0 || novosCreditos.length > 0
          ? montarRefsAuditoria({
              anuidadeIds: Array.from(anuidadesTocados),
              parcelaIds: novasParcelas.map((p) => p.id),
              lancamentoId: novasParcelas[0]?.lancamentoCaixaId || novosCreditos[0]?.lancamentoId,
              creditoIds: novosCreditos.map((c) => c.id),
            })
          : undefined;

      const aud = criarAuditoria(
        'IMPORTAR_EXTRATO',
        'lancamentos',
        `lote_${Date.now()}`,
        `Importação de extrato BB: ${novosLanc.length} lançamentos conciliados, ${anuidadesBaixadas} baixas de anuidade e ${novosCreditos.length} crédito(s) pendente(s).`,
        undefined,
        undefined,
        refsExtrato
      );

      updateState((prev) => ({
        ...prev,
        lancamentos: [...novosLanc, ...prev.lancamentos],
        anuidades: Array.from(anuidadesMap.values()),
        parcelas: [...prev.parcelas, ...novasParcelas],
        creditos: [...novosCreditos, ...(prev.creditos || [])],
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      for (const l of novosLanc) syncDocIfCloud('lancamentos', l.id, l);
      for (const anId of anuidadesTocados) {
        const an = anuidadesMap.get(anId);
        if (an) syncDocIfCloud('anuidades', an.id, an);
      }
      for (const p of novasParcelas) syncDocIfCloud('parcelas', p.id, p);
      for (const cr of novosCreditos) syncDocIfCloud('creditos', cr.id, cr);
      return {
        importados: novosLanc.length,
        anuidadesBaixadas,
        creditosCriados: novosCreditos.length,
      };
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const importarCaixaHistoricoLote = useCallback(
    (params: {
      lancamentos: Lancamento[];
      vinculosPendentes: VinculoPendente[];
      resumoLote: string;
    }) => {
      const existingKeys = new Set(
        stateRef.current.lancamentos.map(
          (l) => `${l.data}|${l.valor}|${normalizeName(l.historico).slice(0, 32)}`
        )
      );
      const novosLanc: Lancamento[] = [];
      let duplicadosIgnorados = 0;

      for (const l of params.lancamentos) {
        const key = `${l.data}|${l.valor}|${normalizeName(l.historico).slice(0, 32)}`;
        if (existingKeys.has(key)) {
          duplicadosIgnorados++;
          continue;
        }
        existingKeys.add(key);
        novosLanc.push({
          ...l,
          id: sanitizeId(l.id),
          origem: 'Import caixa histórico',
        });
      }

      const existingVinc = new Set(
        stateRef.current.vinculosPendentes.map((v) => normalizeName(v.nomeOrigem))
      );
      const novosVinc = params.vinculosPendentes.filter(
        (v) => !existingVinc.has(normalizeName(v.nomeOrigem))
      );

      if (novosLanc.length === 0 && novosVinc.length === 0) {
        return { importados: 0, duplicadosIgnorados, vinculosAdicionados: 0 };
      }

      const aud = criarAuditoria(
        'IMPORTAR_CAIXA_HISTORICO',
        'lancamentos',
        `hist_${Date.now()}`,
        `${params.resumoLote}: ${novosLanc.length} lançamento(s) importado(s), ${duplicadosIgnorados} duplicidade(s) ignorada(s) e ${novosVinc.length} vínculo(s) enviado(s) para conferência.`
      );

      updateState((prev) => ({
        ...prev,
        lancamentos: [...novosLanc, ...prev.lancamentos],
        vinculosPendentes: [...novosVinc, ...prev.vinculosPendentes],
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      for (const l of novosLanc) syncDocIfCloud('lancamentos', l.id, l);
      for (const v of novosVinc) syncDocIfCloud('vinculosPendentes', v.id, v);

      return {
        importados: novosLanc.length,
        duplicadosIgnorados,
        vinculosAdicionados: novosVinc.length,
      };
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const conciliarLancamentosAnuidade = useCallback(
    (
      itens: { lancamentoId: string; matricula: string; memorizarPagador?: boolean }[]
    ): ResultadoConciliacaoAnuidades => {
      const hoje = hojeISO();
      const nowISO = new Date().toISOString();

      const anuidadesMap = new Map(stateRef.current.anuidades.map((a) => [a.id, { ...a }]));
      const parcelasMap = new Map(stateRef.current.parcelas.map((p) => [p.id, { ...p }]));
      const lancamentosMap = new Map(stateRef.current.lancamentos.map((l) => [l.id, { ...l }]));
      const creditosMap = new Map((stateRef.current.creditos || []).map((c) => [c.id, { ...c }]));
      const associadosMap = new Map(
        stateRef.current.associados.map((a) => [
          a.matricula,
          { ...a, aliases: [...(a.aliases || [])] },
        ])
      );

      const anuidadesTocados = new Set<string>();
      const parcelasTocadas = new Set<string>();
      const lancamentosTocados = new Set<string>();
      const associadosTocados = new Set<string>();
      const creditosTocados = new Set<string>();
      const parcelasReservadas = new Set<string>();

      let baixados = 0;
      let vinculados = 0;
      let creditosCriados = 0;
      const isencoesRenunciadas = 0;
      let excedenteCentavos = 0;
      const recusados: RecusaConciliacao[] = [];
      const eventosAuditoriaConc: Auditoria[] = [];

      for (const item of itens) {
        const lanc = lancamentosMap.get(item.lancamentoId);
        if (!lanc) {
          recusados.push({
            lancamentoId: item.lancamentoId,
            motivo: 'Lançamento não encontrado no Caixa Geral.',
          });
          continue;
        }

        const parcelasAtuais = Array.from(parcelasMap.values());
        const creditosAtuais = Array.from(creditosMap.values());
        if (lancamentoJaVinculado(lanc, parcelasAtuais, creditosAtuais)) {
          recusados.push({
            lancamentoId: item.lancamentoId,
            motivo: 'Lançamento já está vinculado à ficha financeira ou convertido em crédito.',
          });
          continue;
        }

        const assoc = associadosMap.get(item.matricula);
        if (!assoc) {
          recusados.push({
            lancamentoId: item.lancamentoId,
            motivo: `Associado ${item.matricula} não encontrado no cadastro.`,
          });
          continue;
        }

        const plano = planejarAplicacao(
          lanc,
          item.matricula,
          Array.from(anuidadesMap.values()),
          parcelasAtuais,
          parcelasReservadas,
          Array.from(associadosMap.values())
        );

        if (
          plano.acao === 'baixar_fifo' &&
          plano.alocacoes.length === 0 &&
          (!plano.credito || plano.credito.valor <= 0)
        ) {
          recusados.push({
            lancamentoId: item.lancamentoId,
            motivo:
              'não tem anuidade em aberto nem sobra elegível para crédito. Nada foi baixado.',
          });
          continue;
        }

        const extraido = extrairPagadorDoHistorico(lanc.historico);
        const nomePagador = (lanc.nomeContraparte || '').trim() || extraido.nomePagador;
        const cpfCnpj = normalizarCpfCnpj(lanc.cpfCnpjContraparte) || extraido.cpfCnpj;

        let primeiraParcelaId: string | undefined;
        let creditoCriadoItem: CreditoAssociado | undefined;

        const origemExtratoConc = formatarHistoricoExtratoParcela({
          conta: lanc.conta,
          documento: lanc.documento,
          historicoLancamento: lanc.historico,
        });

        if (plano.acao === 'vincular_existente') {
          for (const pEx of plano.parcelasExistentes) {
            const atual = parcelasMap.get(pEx.id);
            if (!atual) continue;
            const updP: Parcela = {
              ...atual,
              lancamentoCaixaId: lanc.id,
              historico: anexarOrigemHistoricoParcela(atual.historico, origemExtratoConc),
            };
            parcelasMap.set(updP.id, updP);
            parcelasTocadas.add(updP.id);
            parcelasReservadas.add(updP.id);
            if (!primeiraParcelaId) primeiraParcelaId = updP.id;
          }
          vinculados++;
        } else {
          for (const aloc of plano.alocacoes) {
            const an = anuidadesMap.get(aloc.anuidadeId);
            if (!an) continue;
            an.valorPago = aloc.novoValorPago;
            an.saldo = aloc.novoSaldo;
            an.status = calcularStatusAnuidade(
              an.valorDevido,
              an.valorPago,
              an.dataVencimento,
              hoje
            );
            anuidadesMap.set(an.id, an);
            anuidadesTocados.add(an.id);

            const pId = sanitizeId(`conc_${lanc.id}_${an.exercicio}`);
            const novaParcela: Parcela = {
              id: pId,
              anuidadeId: an.id,
              matricula: assoc.matricula,
              exercicio: an.exercicio,
              numero: 1,
              totalParcelas: 1,
              vencimento: an.dataVencimento,
              valor: aloc.valorAlocado,
              valorPago: aloc.valorAlocado,
              dataPagamento: lanc.data,
              formaPagamento: 'PIX',
              status: 'Paga',
              lancamentoCaixaId: lanc.id,
              historico: origemExtratoConc,
            };
            parcelasMap.set(novaParcela.id, novaParcela);
            parcelasTocadas.add(novaParcela.id);
            if (!primeiraParcelaId) primeiraParcelaId = novaParcela.id;
          }

          if (plano.alocacoes.length > 0) {
            baixados++;
          }

          if (plano.credito && plano.credito.valor > 0) {
            creditoCriadoItem = criarCreditoAssociado({
              chaveId: lanc.id,
              matricula: assoc.matricula,
              data: lanc.data,
              valorCentavos: plano.credito.valor,
              origem: plano.credito.origem,
              lancamentoId: lanc.id,
              documento: lanc.documento,
              exercicioReferencia: Number(lanc.data.slice(0, 4)) || undefined,
              criadoEm: nowISO,
            });
            if (!creditosMap.has(creditoCriadoItem.id)) {
              creditosMap.set(creditoCriadoItem.id, creditoCriadoItem);
              creditosTocados.add(creditoCriadoItem.id);
              creditosCriados++;
            }
          }

          excedenteCentavos += plano.excedenteCentavos;
        }

        const lancUpd: Lancamento = {
          ...lanc,
          parcelaId: primeiraParcelaId || lanc.parcelaId,
          nomeContraparte: nomePagador || assoc.nomeCivil,
          cpfCnpjContraparte: cpfCnpj || lanc.cpfCnpjContraparte,
          conciliado: true,
        };
        lancamentosMap.set(lanc.id, lancUpd);
        lancamentosTocados.add(lanc.id);

        const anuidadeIdsItem =
          plano.acao === 'vincular_existente'
            ? plano.parcelasExistentes.map((p) => p.anuidadeId)
            : plano.alocacoes.map((a) => a.anuidadeId);
        const parcelaIdsItem =
          plano.acao === 'vincular_existente'
            ? plano.parcelasExistentes.map((p) => p.id)
            : plano.alocacoes.map((a) => sanitizeId(`conc_${lanc.id}_${a.exercicio}`));

        const tipoAcaoTexto =
          plano.acao === 'vincular_existente'
            ? 'vínculo existente'
            : plano.alocacoes.length > 0 && creditoCriadoItem
              ? 'baixa FIFO + crédito pendente'
              : creditoCriadoItem
                ? 'crédito pendente'
                : 'baixa FIFO';

        eventosAuditoriaConc.push(
          criarAuditoria(
            'CONCILIAR_ANUIDADES_CAIXA',
            'lancamentos',
            lanc.id,
            `Conciliação Caixa × Ficha (${tipoAcaoTexto}) para ${assoc.nomeLiterario} (${assoc.matricula}) no valor de ${formatBRL(lanc.valor)}.`,
            undefined,
            undefined,
            montarRefsAuditoria({
              matricula: assoc.matricula,
              anuidadeIds: anuidadeIdsItem,
              parcelaIds: parcelaIdsItem,
              lancamentoId: lanc.id,
              creditoId: creditoCriadoItem?.id,
            })
          )
        );

        // Aprendizado opcional (padrão ligado): memoriza alias e CPF do Pix
        if (item.memorizarPagador !== false) {
          let assocMudou = false;
          if (nomePagador) {
            const nomeNorm = normalizeName(nomePagador);
            const jaTem = (assoc.aliases || []).some((al) => normalizeName(al) === nomeNorm);
            if (!jaTem && (assoc.aliases || []).length < 30) {
              assoc.aliases = [...(assoc.aliases || []), nomePagador];
              assocMudou = true;
            }
          }
          if (cpfCnpj && !(assoc.cpf || '').trim()) {
            assoc.cpf = cpfCnpj;
            assocMudou = true;
          }
          if (assocMudou) {
            assoc.atualizadoEm = nowISO;
            associadosTocados.add(assoc.matricula);
          }
        }
      }

      if (baixados > 0 || vinculados > 0 || creditosCriados > 0) {
        const anuidadesFinais = Array.from(anuidadesMap.values());
        const parcelasFinais = Array.from(parcelasMap.values());
        const lancamentosFinais = Array.from(lancamentosMap.values());
        const associadosFinais = Array.from(associadosMap.values());
        const creditosFinais = Array.from(creditosMap.values());

        updateState((prev) => ({
          ...prev,
          anuidades: anuidadesFinais,
          parcelas: parcelasFinais,
          lancamentos: lancamentosFinais,
          associados: associadosFinais,
          creditos: creditosFinais,
          auditoria: [...eventosAuditoriaConc.reverse(), ...prev.auditoria].slice(0, 300),
        }));

        for (const id of anuidadesTocados) {
          const docData = anuidadesMap.get(id);
          if (docData) syncDocIfCloud('anuidades', id, docData);
        }
        for (const id of parcelasTocadas) {
          const docData = parcelasMap.get(id);
          if (docData) syncDocIfCloud('parcelas', id, docData);
        }
        for (const id of lancamentosTocados) {
          const docData = lancamentosMap.get(id);
          if (docData) syncDocIfCloud('lancamentos', id, docData);
        }
        for (const id of creditosTocados) {
          const docData = creditosMap.get(id);
          if (docData) syncDocIfCloud('creditos', id, docData);
        }
        for (const mat of associadosTocados) {
          const docData = associadosMap.get(mat);
          if (docData) syncDocIfCloud('associados', mat, docData);
        }
      }

      return {
        baixados,
        vinculados,
        creditosCriados,
        isencoesRenunciadas,
        excedenteCentavos,
        recusados,
      };
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  // Bloco E1: Importar baixas sugeridas (pagamentos_anuidade_identificados.csv) em lote idempotente
  const importarBaixasSugeridasLote = useCallback(
    (itens: ItemAvaliadoBaixaSugerida[]): ResultadoImportacaoBaixasSugeridas => {
      const hoje = hojeISO();
      const nowISO = new Date().toISOString();

      const anuidadesMap = new Map(stateRef.current.anuidades.map((a) => [a.id, { ...a }]));
      const parcelasMap = new Map(stateRef.current.parcelas.map((p) => [p.id, { ...p }]));
      const lancamentosMap = new Map(stateRef.current.lancamentos.map((l) => [l.id, { ...l }]));
      const creditosMap = new Map((stateRef.current.creditos || []).map((c) => [c.id, { ...c }]));
      const associadosArr = stateRef.current.associados;

      const anuidadesTocados = new Set<string>();
      const parcelasTocadas = new Set<string>();
      const lancamentosTocados = new Set<string>();
      const creditosTocados = new Set<string>();
      const matriculasTocados = new Set<string>();
      const parcelasReservadas = new Set<string>();

      let aplicadas = 0;
      let vinculadas = 0;
      let creditosCriados = 0;
      let ignoradas = 0;
      const recusadas: { idPagamento: string; motivo: string }[] = [];

      for (const item of itens) {
        const { linha, lancamentoCaixaExistente } = item;

        // Segurança estrita: apenas BAIXAR com confiança alta ou CREDITO podem ser aplicados em lote
        const elegivelGrupo =
          (linha.grupoAcao === 'BAIXAR' && linha.confianca === 'alta') ||
          linha.grupoAcao === 'CREDITO';
        if (!elegivelGrupo) {
          recusadas.push({
            idPagamento: linha.idPagamento,
            motivo: `Ação "${linha.acaoRaw}" (confiança ${linha.confianca || '—'}) não é elegível para lote.`,
          });
          continue;
        }
        if (!linha.matricula) {
          recusadas.push({
            idPagamento: linha.idPagamento,
            motivo: 'Linha sem matrícula definida.',
          });
          continue;
        }

        const credIdPrevisto = `cred_${sanitizeId(linha.idPagamento)}`.slice(0, 128);
        const jaTemParcelaImp = Array.from(parcelasMap.values()).some((p) =>
          p.id.startsWith(sanitizeId(`imp_${sanitizeId(linha.idPagamento)}_`))
        );
        if (jaTemParcelaImp || creditosMap.has(credIdPrevisto)) {
          ignoradas++;
          continue;
        }

        const lancRef: Lancamento = lancamentoCaixaExistente || {
          id: sanitizeId(`imp_ref_${linha.idPagamento}`),
          data: linha.data,
          tipo: 'Entrada',
          conta: 'Conta Corrente BB',
          categoria: 'Anuidade',
          centroCusto: 'Institucional',
          historico: `Importação baixas sugeridas (${linha.origem}) — ${linha.nomePagador || linha.nomeAssociado}`,
          documento: linha.documento,
          valor: linha.valorCentavos,
          conciliado: true,
          origem: 'Import extrato',
        };

        // Recalcula sempre com planejarAplicacao sobre o estado atual
        const plano = planejarAplicacao(
          lancRef,
          linha.matricula,
          Array.from(anuidadesMap.values()),
          Array.from(parcelasMap.values()),
          parcelasReservadas,
          associadosArr
        );

        const origemHistorico = `Importação baixas sugeridas (${linha.idPagamento} · ${linha.origem}${
          linha.documento ? ` · doc ${linha.documento}` : ''
        })`;

        if (plano.acao === 'vincular_existente') {
          let primeiraPId: string | undefined;
          for (const pEx of plano.parcelasExistentes) {
            const atual = parcelasMap.get(pEx.id);
            if (!atual) continue;
            parcelasReservadas.add(atual.id);
            if (lancamentoCaixaExistente && !atual.lancamentoCaixaId) {
              const updP: Parcela = {
                ...atual,
                lancamentoCaixaId: lancamentoCaixaExistente.id,
                historico: anexarOrigemHistoricoParcela(atual.historico, origemHistorico),
              };
              parcelasMap.set(updP.id, updP);
              parcelasTocadas.add(updP.id);
            }
            if (!primeiraPId) primeiraPId = atual.id;
          }
          if (lancamentoCaixaExistente) {
            const lAtual = lancamentosMap.get(lancamentoCaixaExistente.id);
            if (lAtual) {
              lancamentosMap.set(lAtual.id, {
                ...lAtual,
                parcelaId: primeiraPId || lAtual.parcelaId,
                conciliado: true,
              });
              lancamentosTocados.add(lAtual.id);
            }
          }
          matriculasTocados.add(linha.matricula);
          vinculadas++;
          continue;
        }

        let primeiraParcelaId: string | undefined;
        let tocouItem = false;

        for (const aloc of plano.alocacoes) {
          const an = anuidadesMap.get(aloc.anuidadeId);
          if (!an) continue;
          const pId = gerarIdParcelaImportada(linha.idPagamento, an.exercicio);
          if (parcelasMap.has(pId)) {
            ignoradas++;
            continue;
          }

          an.valorPago = aloc.novoValorPago;
          an.saldo = aloc.novoSaldo;
          an.status = calcularStatusAnuidade(an.valorDevido, an.valorPago, an.dataVencimento, hoje);
          anuidadesMap.set(an.id, an);
          anuidadesTocados.add(an.id);

          const novaParcela: Parcela = {
            id: pId,
            anuidadeId: an.id,
            matricula: linha.matricula,
            exercicio: an.exercicio,
            numero: 1,
            totalParcelas: 1,
            vencimento: an.dataVencimento,
            valor: aloc.valorAlocado,
            valorPago: aloc.valorAlocado,
            dataPagamento: linha.data,
            formaPagamento: 'PIX',
            status: 'Paga',
            ...(lancamentoCaixaExistente ? { lancamentoCaixaId: lancamentoCaixaExistente.id } : {}),
            historico: origemHistorico.slice(0, 500),
          };
          parcelasMap.set(novaParcela.id, novaParcela);
          parcelasTocadas.add(novaParcela.id);
          if (!primeiraParcelaId) primeiraParcelaId = novaParcela.id;
          tocouItem = true;
        }

        if (plano.credito && plano.credito.valor > 0) {
          const cred = criarCreditoAssociado({
            chaveId: linha.idPagamento,
            matricula: linha.matricula,
            data: linha.data,
            valorCentavos: plano.credito.valor,
            origem: plano.credito.origem,
            lancamentoId: lancamentoCaixaExistente?.id,
            documento: linha.documento,
            exercicioReferencia: Number(linha.data.slice(0, 4)) || undefined,
            criadoEm: nowISO,
          });
          if (!creditosMap.has(cred.id)) {
            creditosMap.set(cred.id, cred);
            creditosTocados.add(cred.id);
            creditosCriados++;
            tocouItem = true;
          }
        }

        // Nunca cria lançamento novo no caixa para origem só "planilha"; apenas vincula existente se encontrado
        if (lancamentoCaixaExistente && tocouItem) {
          const lAtual = lancamentosMap.get(lancamentoCaixaExistente.id);
          if (lAtual) {
            lancamentosMap.set(lAtual.id, {
              ...lAtual,
              parcelaId: primeiraParcelaId || lAtual.parcelaId,
              conciliado: true,
            });
            lancamentosTocados.add(lAtual.id);
          }
        }

        if (tocouItem) {
          matriculasTocados.add(linha.matricula);
          if (plano.alocacoes.length > 0) aplicadas++;
        } else {
          ignoradas++;
        }
      }

      if (aplicadas > 0 || vinculadas > 0 || creditosCriados > 0) {
        const refs = montarRefsAuditoria({
          matricula: matriculasTocados.size === 1 ? Array.from(matriculasTocados)[0] : undefined,
          anuidadeIds: Array.from(anuidadesTocados),
          parcelaIds: Array.from(parcelasTocadas),
          lancamentoId: Array.from(lancamentosTocados)[0],
          creditoIds: Array.from(creditosTocados),
        });

        const aud = criarAuditoria(
          'IMPORTAR_BAIXAS_RESUMO',
          'parcelas',
          `baixas_sug_${Date.now()}`,
          `Importação de baixas sugeridas: ${aplicadas} baixa(s) aplicada(s), ${vinculadas} vinculada(s) a existentes, ${creditosCriados} crédito(s) pendente(s), ${ignoradas} ignorada(s) (idempotência).`,
          undefined,
          undefined,
          refs
        );

        updateState((prev) => ({
          ...prev,
          anuidades: Array.from(anuidadesMap.values()),
          parcelas: Array.from(parcelasMap.values()),
          lancamentos: Array.from(lancamentosMap.values()),
          creditos: Array.from(creditosMap.values()),
          auditoria: [aud, ...prev.auditoria].slice(0, 300),
        }));

        for (const id of anuidadesTocados) {
          const d = anuidadesMap.get(id);
          if (d) syncDocIfCloud('anuidades', id, d);
        }
        for (const id of parcelasTocadas) {
          const d = parcelasMap.get(id);
          if (d) syncDocIfCloud('parcelas', id, d);
        }
        for (const id of lancamentosTocados) {
          const d = lancamentosMap.get(id);
          if (d) syncDocIfCloud('lancamentos', id, d);
        }
        for (const id of creditosTocados) {
          const d = creditosMap.get(id);
          if (d) syncDocIfCloud('creditos', id, d);
        }
      }

      return { aplicadas, vinculadas, creditosCriados, ignoradas, recusadas };
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  // ---------------------------------------------------------------------------
  // Cobrança
  // ---------------------------------------------------------------------------
  const registrarCobranca = useCallback(
    (cobranca: Cobranca, enviosEmailJsIncrementar = 0) => {
      const aud = criarAuditoria(
        'ENVIAR_COBRANCA',
        'cobrancas',
        cobranca.id,
        `Disparo de cobrança (${cobranca.provedorUsado}) para ${cobranca.destinatarios.length} destinatário(s).`
      );
      const mesAtual = hojeISO().slice(0, 7);

      updateState((prev) => {
        const cfg = prev.configEntidade.emailJsConfig;
        const baseEnvios = cfg.mesReferencia === mesAtual ? cfg.enviosMesAtual : 0;
        const nextEntidade: ConfigEntidade = {
          ...prev.configEntidade,
          emailJsConfig: {
            ...cfg,
            mesReferencia: mesAtual,
            enviosMesAtual: baseEnvios + enviosEmailJsIncrementar,
          },
        };
        syncDocIfCloud('config', 'entidade', nextEntidade);
        return {
          ...prev,
          configEntidade: nextEntidade,
          cobrancas: [cobranca, ...prev.cobrancas],
          auditoria: [aud, ...prev.auditoria].slice(0, 300),
        };
      });
      syncDocIfCloud('cobrancas', cobranca.id, cobranca);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const registrarExportacaoFilaAppsScript = useCallback(
    (params: {
      quantidade: number;
      totalCentavos: number;
      exercicios: number[];
      nomeArquivo: string;
      anuidadesRecalculadas?: Anuidade[];
    }) => {
      const exStr = params.exercicios.length > 0 ? params.exercicios.join(', ') : '—';
      const aud = criarAuditoria(
        'EXPORTAR_FILA_COBRANCA',
        'cobrancas',
        sanitizeId(params.nomeArquivo.replace(/\.csv$/i, '')),
        `Exportação da fila para Apps Script (${params.nomeArquivo}): ${params.quantidade} associado(s), total ${formatBRL(
          params.totalCentavos
        )} (${params.totalCentavos} centavos), exercícios: ${exStr}.`
      );

      updateState((prev) => ({
        ...prev,
        anuidades: params.anuidadesRecalculadas ?? prev.anuidades,
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
    },
    [criarAuditoria, updateState]
  );

  const importarRetornoCobrancaAppsScript = useCallback(
    (csvText: string): ResultadoImportacaoRetornoAppsScript => {
      const usuarioImportador =
        authState.user?.displayName || authState.user?.email || 'Tesouraria Local';
      const resultado = processarRetornoAppsScript({
        csvText,
        cobrancasExistentes: stateRef.current.cobrancas,
        associados: stateRef.current.associados,
        usuarioImportador,
      });

      const docId =
        resultado.novasCobrancas[0]?.id || `retorno_apps_${Date.now()}`;
      const aud = criarAuditoria(
        'IMPORTAR_RETORNO_COBRANCA',
        'cobrancas',
        docId,
        `Importação retorno Apps Script: ${resultado.totalEnviados} enviado(s), ${resultado.totalFalhas} falha(s), ${resultado.jaImportadas} linha(s) já importada(s), ${resultado.novasCobrancas.length} lote(s) criado(s).`,
        undefined,
        undefined,
        resultado.novasCobrancas.length > 0
          ? `lotes:${resultado.novasCobrancas.map((c) => c.id).join(',')}`.slice(0, 500)
          : undefined
      );

      updateState((prev) => ({
        ...prev,
        cobrancas:
          resultado.novasCobrancas.length > 0
            ? [...resultado.novasCobrancas, ...prev.cobrancas]
            : prev.cobrancas,
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      for (const cob of resultado.novasCobrancas) {
        syncDocIfCloud('cobrancas', cob.id, cob);
      }

      return resultado;
    },
    [authState.user, criarAuditoria, syncDocIfCloud, updateState]
  );

  // ---------------------------------------------------------------------------
  // Vínculos Pendentes & Importadores em Lote
  // ---------------------------------------------------------------------------
  const resolverVinculoPendente = useCallback(
    (vinculoId: string, matricula: string) => {
      const vinculo = stateRef.current.vinculosPendentes.find((v) => v.id === vinculoId);
      if (!vinculo) return;

      const aud = criarAuditoria(
        'VINCULAR_ALIAS',
        'vinculosPendentes',
        vinculoId,
        `Nome "${vinculo.nomeOrigem}" vinculado à matrícula ${matricula} e gravado em aliases.`
      );

      updateState((prev) => {
        const vinculosPendentes = prev.vinculosPendentes.map((v) =>
          v.id === vinculoId ? { ...v, resolvido: true, matriculaVinculada: matricula } : v
        );
        const associados = prev.associados.map((a) => {
          if (a.matricula !== matricula) return a;
          const set = new Set([...(a.aliases || []), vinculo.nomeOrigem]);
          const upd = { ...a, aliases: Array.from(set), atualizadoEm: new Date().toISOString() };
          syncDocIfCloud('associados', upd.matricula, upd);
          return upd;
        });
        return {
          ...prev,
          vinculosPendentes,
          associados,
          auditoria: [aud, ...prev.auditoria].slice(0, 300),
        };
      });
      syncDocIfCloud('vinculosPendentes', vinculoId, {
        ...vinculo,
        resolvido: true,
        matriculaVinculada: matricula,
      });
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const adicionarVinculosPendentes = useCallback(
    (novos: VinculoPendente[]) => {
      if (novos.length === 0) return;
      updateState((prev) => {
        const existingNames = new Set(prev.vinculosPendentes.map((v) => v.nomeOrigem.toLowerCase()));
        const filtrados = novos.filter((n) => !existingNames.has(n.nomeOrigem.toLowerCase()));
        for (const f of filtrados) syncDocIfCloud('vinculosPendentes', f.id, f);
        return { ...prev, vinculosPendentes: [...prev.vinculosPendentes, ...filtrados] };
      });
    },
    [syncDocIfCloud, updateState]
  );

  const importarAssociadosEmLote = useCallback(
    (novos: Associado[]) => {
      let inseridos = 0;
      let atualizados = 0;
      const aud = criarAuditoria(
        'IMPORTAR_ASSOCIADOS',
        'associados',
        `lote_${Date.now()}`,
        `Importação CSV de ${novos.length} associados.`
      );

      updateState((prev) => {
        const map = new Map(prev.associados.map((a) => [a.matricula, a]));
        for (const n of novos) {
          if (map.has(n.matricula)) {
            atualizados++;
            const ex = map.get(n.matricula)!;
            map.set(n.matricula, {
              ...ex,
              ...n,
              aliases: Array.from(new Set([...(ex.aliases || []), ...(n.aliases || [])])),
              atualizadoEm: new Date().toISOString(),
            });
          } else {
            inseridos++;
            map.set(n.matricula, n);
          }
          syncDocIfCloud('associados', n.matricula, map.get(n.matricula));
        }
        return {
          ...prev,
          associados: Array.from(map.values()).sort((a, b) => a.matricula.localeCompare(b.matricula)),
          auditoria: [aud, ...prev.auditoria].slice(0, 300),
        };
      });

      return { inseridos, atualizados };
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const importarPagamentosAnuidadeLote = useCallback(
    (pagamentos: PagamentoAnuidadeImportado[]) => {
      const hoje = hojeISO();
      let alocados = 0;
      let pendentes = 0;
      const anuidadesMap = new Map(stateRef.current.anuidades.map((a) => [a.id, { ...a }]));
      const novasParcelas: Parcela[] = [];
      const novosVinculos: VinculoPendente[] = [];

      for (const p of pagamentos) {
        if (!p.matricula) {
          pendentes++;
          novosVinculos.push({
            id: `vinc_imp_${sanitizeId(p.nomePlanilha)}`,
            nomeOrigem: p.nomePlanilha,
            origem: `Anuidades ${p.anoRecebimento}`,
            exercicios: String(p.anoRecebimento),
            matriculaSugerida: '',
            nomeSugerido: '',
            confianca: 'nao encontrado',
            resolvido: false,
          });
          continue;
        }
        const abertas = Array.from(anuidadesMap.values()).filter(
          (a) => a.matricula === p.matricula && a.saldo > 0 && a.status !== 'Isento'
        );
        const fifo = alocarPagamentoFIFO(p.valorCentavos, abertas);
        for (const aloc of fifo.alocacoes) {
          const an = anuidadesMap.get(aloc.anuidadeId)!;
          an.valorPago = aloc.novoValorPago;
          an.saldo = aloc.novoSaldo;
          an.status = calcularStatusAnuidade(an.valorDevido, an.valorPago, an.dataVencimento, hoje);
          alocados++;
          novasParcelas.push({
            id: `imp_an_${an.id}_${Date.now()}_${alocados}`,
            anuidadeId: an.id,
            matricula: an.matricula,
            exercicio: an.exercicio,
            numero: 1,
            totalParcelas: 1,
            vencimento: an.dataVencimento,
            valor: aloc.valorAlocado,
            valorPago: aloc.valorAlocado,
            dataPagamento: p.dataEstimada,
            formaPagamento: 'PIX',
            status: 'Paga',
            historico: formatarHistoricoPlanilhaAnuidade({
              anoRecebimento: p.anoRecebimento,
              mes: p.mes,
              nomePlanilha: p.nomePlanilha,
            }),
          });
        }
      }

      const aud = criarAuditoria(
        'IMPORTAR_ANUIDADES_FIFO',
        'anuidades',
        `fifo_${Date.now()}`,
        `Importação de pagamentos de anuidade: ${alocados} alocações FIFO aplicadas e ${pendentes} enviados para vínculos pendentes.`
      );

      updateState((prev) => {
        const existingVinculos = new Set(
          prev.vinculosPendentes.map((v) => v.nomeOrigem.toLowerCase())
        );
        const vinculosFiltrados = novosVinculos.filter(
          (v) => !existingVinculos.has(v.nomeOrigem.toLowerCase())
        );
        return {
          ...prev,
          anuidades: Array.from(anuidadesMap.values()),
          parcelas: [...prev.parcelas, ...novasParcelas],
          vinculosPendentes: [...prev.vinculosPendentes, ...vinculosFiltrados],
          auditoria: [aud, ...prev.auditoria].slice(0, 300),
        };
      });

      return { alocados, pendentes };
    },
    [criarAuditoria, updateState]
  );

  // ---------------------------------------------------------------------------
  // Configurações & Usuários
  // ---------------------------------------------------------------------------
  const salvarConfigEntidade = useCallback(
    (cfg: ConfigEntidade) => {
      const aud = criarAuditoria(
        'EDITAR_CONFIG_ENTIDADE',
        'config',
        'entidade',
        'Atualização das configurações institucionais da UBE-MS.'
      );
      updateState((prev) => ({
        ...prev,
        configEntidade: cfg,
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
      syncDocIfCloud('config', 'entidade', cfg);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const salvarConfigExercicio = useCallback(
    (cfg: ConfigExercicio) => {
      const aud = criarAuditoria(
        'EDITAR_CONFIG_EXERCICIO',
        'configExercicios',
        String(cfg.ano),
        `Parâmetros do exercício ${cfg.ano} atualizados.`
      );
      updateState((prev) => ({
        ...prev,
        configExercicios: { ...prev.configExercicios, [cfg.ano]: cfg },
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
      syncDocIfCloud('configExercicios', String(cfg.ano), cfg);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const salvarPlanoContas = useCallback(
    (plano: PlanoConta[]) => {
      const aud = criarAuditoria(
        'EDITAR_PLANO_CONTAS',
        'planoContas',
        'plano',
        `Plano de contas atualizado (${plano.length} rubricas).`
      );
      updateState((prev) => ({
        ...prev,
        planoContas: plano,
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));
      for (const pc of plano) syncDocIfCloud('planoContas', pc.id, pc);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const salvarUsuarioSistema = useCallback(
    (usuario: UsuarioSistema) => {
      const aud = criarAuditoria(
        'SALVAR_USUARIO',
        'usuarios',
        usuario.uid,
        `Usuário ${usuario.email} configurado com papel ${usuario.papel}.`
      );
      updateState((prev) => {
        const exists = prev.usuarios.some((u) => u.uid === usuario.uid);
        const usuarios = exists
          ? prev.usuarios.map((u) => (u.uid === usuario.uid ? usuario : u))
          : [...prev.usuarios, usuario];
        return { ...prev, usuarios, auditoria: [aud, ...prev.auditoria].slice(0, 300) };
      });
      syncDocIfCloud('usuarios', usuario.uid, usuario);
    },
    [criarAuditoria, syncDocIfCloud, updateState]
  );

  const restaurarBackupJSON = useCallback(
    (backup: AppDataState) => {
      const aud = criarAuditoria(
        'RESTAURAR_BACKUP',
        'sistema',
        'backup_json',
        `Backup JSON restaurado com ${backup.associados.length} associados.`
      );
      const next: AppDataState = {
        ...EMPTY_STATE,
        ...backup,
        auditoria: [aud, ...(backup.auditoria || [])].slice(0, 300),
      };
      setState(next);
      persistLocal(next);
    },
    [criarAuditoria, persistLocal]
  );

  const podeEscrever = authState.papel === 'admin' || authState.papel === 'tesouraria';
  const isAdmin = authState.papel === 'admin';
  const usuarioAtualLabel = authState.user?.email || 'Tesouraria (Modo Local)';

  // Geração automática de anuidades pendentes até o ano corrente (somente após carregar nuvem em modo firebase)
  useEffect(() => {
    if (loading) return;
    if (!authState.ready) return;
    if (!podeEscrever) return;
    if (state.associados.length === 0) return;
    if (state.configEntidade.gerarAnuidadesAutomaticamente === false) return;
    if (authState.modo === 'firebase' && !nuvemCarregada) return;

    const pendentes = exerciciosComAnuidadesPendentes(
      state.associados,
      state.anuidades,
      (ano) =>
        state.configExercicios[ano] ||
        criarConfigExercicioPadrao(ano, state.configEntidade.chavePixPadrao),
      hojeISO()
    );

    if (pendentes.length === 0) return;
    for (const item of pendentes) {
      gerarAnuidadesLote(item.ano, 'automatica');
    }
  }, [
    loading,
    authState.ready,
    authState.modo,
    podeEscrever,
    nuvemCarregada,
    state.associados,
    state.anuidades,
    state.configExercicios,
    state.configEntidade.gerarAnuidadesAutomaticamente,
    state.configEntidade.chavePixPadrao,
    gerarAnuidadesLote,
  ]);

  const syncStatus = resumirEstadoFila(syncQueueItems);

  return (
    <AppStoreContext.Provider
      value={{
        state,
        loading,
        authState,
        exercicioAtivo,
        setExercicioAtivo,
        podeEscrever,
        isAdmin,
        usuarioAtualLabel,
        entrarComGoogle,
        sairDaConta,
        migrarParaNuvem,
        executarDiagnosticoNuvem,
        recarregarDaNuvem,
        recarregarSeedUBEMS,
        syncQueueItems,
        syncStatus,
        reenviarTodosSync,
        reenviarItemSync,
        descartarItemSync,
        exportarPendenciasSyncJSON,
        salvarAssociado,
        excluirAssociado,
        anonimizarAssociado,
        vincularAliasAssociado,
        criarAssociadoPorPagamento,
        gerarAnuidadesLote,
        registrarPagamento,
        atualizarHistoricoParcela,
        parcelarAnuidade,
        criarAcordoMultiExercicio,
        estornarPagamento,
        aplicarCreditoEmAnuidade,
        reclassificarCreditoDoacao,
        registrarDevolucaoCredito,
        adicionarLancamento,
        excluirLancamento,
        atualizarCategoriaLancamento,
        importarExtratoConciliado,
        importarCaixaHistoricoLote,
        conciliarLancamentosAnuidade,
        importarBaixasSugeridasLote,
        registrarCobranca,
        registrarExportacaoFilaAppsScript,
        importarRetornoCobrancaAppsScript,
        resolverVinculoPendente,
        adicionarVinculosPendentes,
        importarAssociadosEmLote,
        importarPagamentosAnuidadeLote,
        salvarConfigEntidade,
        salvarConfigExercicio,
        salvarPlanoContas,
        salvarUsuarioSistema,
        restaurarBackupJSON,
      }}
    >
      {children}
    </AppStoreContext.Provider>
  );
};

export function useAppStore(): AppStoreContextValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error('useAppStore deve ser usado dentro de AppStoreProvider');
  return ctx;
}
