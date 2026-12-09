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
  gerarParcelasComResiduo,
  gerarPreviaLoteAnuidades,
} from '../domain/anuidadeRules';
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

  // Associados
  salvarAssociado: (assoc: Associado, isNovo?: boolean) => void;
  excluirAssociado: (matricula: string) => void;
  anonimizarAssociado: (matricula: string, justificativa: string) => void;

  // Anuidades & Parcelas & Pagamentos
  gerarAnuidadesLote: (ano: number) => number;
  registrarPagamento: (params: {
    matricula: string;
    valorCentavos: number;
    dataPagamento: string;
    formaPagamento: FormaPagamento;
    contaDestino: string;
    documento?: string;
    alocacaoCustom?: { anuidadeId: string; valorCentavos: number }[];
    parcelaIdEspecifica?: string;
  }) => PagamentoRegistradoInfo;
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

  // Caixa
  adicionarLancamento: (lanc: Omit<Lancamento, 'id'>) => void;
  excluirLancamento: (id: string) => void;
  importarExtratoConciliado: (
    itens: ExtratoItemConciliacao[],
    conta: string,
    centroCusto: string
  ) => { importados: number; anuidadesBaixadas: number };
  importarCaixaHistoricoLote: (params: {
    lancamentos: Lancamento[];
    vinculosPendentes: VinculoPendente[];
    resumoLote: string;
  }) => { importados: number; duplicadosIgnorados: number; vinculosAdicionados: number };

  // Cobrança
  registrarCobranca: (cobranca: Cobranca, enviosEmailJsIncrementar?: number) => void;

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
  const [exercicioAtivo, setExercicioAtivo] = useState<number>(2026);
  const [authState, setAuthState] = useState<AuthState>({
    ready: false,
    user: null,
    papel: 'admin', // Em modo local, operador local tem acesso admin completo
    autorizadoNuvem: false,
    modo: 'local',
    erroAuth: null,
    firebaseConectado: false,
  });

  const stateRef = useRef(state);
  stateRef.current = state;

  const authRef = useRef(authState);
  authRef.current = authState;

  // Persistência local automática
  const persistLocal = useCallback((next: AppDataState) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignora quota localStorage excedida sem expor dados em logs
    }
  }, []);

  // Helper para registrar trilha de auditoria (LGPD art. 37)
  const criarAuditoria = useCallback(
    (acao: string, colecao: string, docId: string, resumo: string, antes?: unknown, depois?: unknown): Auditoria => {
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
        antes: antes ? JSON.stringify(antes).slice(0, 3800) : undefined,
        depois: depois ? JSON.stringify(depois).slice(0, 3800) : undefined,
      };
      if (authRef.current.modo === 'firebase' && authRef.current.autorizadoNuvem) {
        void salvarDocumentoFirestore('auditoria', entry.id, entry).catch(() => {});
      }
      return entry;
    },
    []
  );

  // Helper para sincronizar documento único quando em modo Firebase
  const syncDocIfCloud = useCallback((col: string, docId: string, data: unknown) => {
    if (authRef.current.modo === 'firebase' && authRef.current.autorizadoNuvem) {
      void salvarDocumentoFirestore(col, docId, data).catch(() => {});
    }
  }, []);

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
              anuidades: atualizarStatusAnuidades(cloudData.anuidades ?? prev.anuidades, hojeISO()),
              configEntidade: cloudData.configEntidade ?? prev.configEntidade,
              configExercicios: cloudData.configExercicios ?? prev.configExercicios,
              planoContas: cloudData.planoContas ?? prev.planoContas,
              usuarios: cloudData.usuarios ?? prev.usuarios,
            };
            persistLocal(merged);
            return merged;
          });
        }
      } catch {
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
  }, [persistLocal]);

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
        anuidades: atualizarStatusAnuidades(cloudData.anuidades ?? prev.anuidades, hojeISO()),
        configEntidade: cloudData.configEntidade ?? prev.configEntidade,
        configExercicios: cloudData.configExercicios ?? prev.configExercicios,
        planoContas: cloudData.planoContas ?? prev.planoContas,
        usuarios: cloudData.usuarios ?? prev.usuarios,
      };
      persistLocal(merged);
      return merged;
    });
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
      if (authRef.current.modo === 'firebase' && authRef.current.autorizadoNuvem) {
        void excluirDocumentoFirestore('associados', matricula).catch(() => {});
      }
    },
    [criarAuditoria, updateState]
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

  // ---------------------------------------------------------------------------
  // Anuidades, Parcelamento, Baixa FIFO e Estorno
  // ---------------------------------------------------------------------------
  const gerarAnuidadesLote = useCallback(
    (ano: number): number => {
      const hoje = hojeISO();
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

      const aud = criarAuditoria(
        'GERAR_LOTE_ANUIDADES',
        'anuidades',
        `lote_${ano}`,
        `Geração em lote do exercício ${ano}: ${previa.novasAnuidades.length} anuidades criadas (${previa.totalIsentos} isentos, ${previa.totalComDesconto50} com desconto 2º ano, ${previa.totalIntegrais} integrais).`
      );

      updateState((prev) => ({
        ...prev,
        configExercicios: { ...prev.configExercicios, [ano]: cfg },
        anuidades: [...prev.anuidades, ...previa.novasAnuidades],
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      for (const an of previa.novasAnuidades) {
        syncDocIfCloud('anuidades', an.id, an);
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
      alocacaoCustom?: { anuidadeId: string; valorCentavos: number }[];
      parcelaIdEspecifica?: string;
    }): PagamentoRegistradoInfo => {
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
          });
        }
      }

      if (novasParcelas.length > 0 && !novoLancamento.parcelaId) {
        novoLancamento.parcelaId = novasParcelas[0].id;
      }

      const aud = criarAuditoria(
        'BAIXA_PAGAMENTO',
        'parcelas',
        reciboNumero,
        `Recebimento ${reciboNumero} de ${assoc.nomeLiterario} (${assoc.matricula}): ${params.valorCentavos} centavos via ${params.formaPagamento}.`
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
          lancamentos: [novoLancamento, ...prev.lancamentos],
          auditoria: [aud, ...prev.auditoria].slice(0, 300),
        };
      });

      anuidadesAtualizadasMap.forEach((an) => syncDocIfCloud('anuidades', an.id, an));
      syncDocIfCloud('lancamentos', novoLancamento.id, novoLancamento);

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

      const aud = criarAuditoria(
        'ESTORNO_PAGAMENTO',
        'parcelas',
        parcela.id,
        `Estorno de pagamento da parcela ${parcela.id} (${parcela.matricula}). Motivo: ${motivo}.`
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
      if (authRef.current.modo === 'firebase' && authRef.current.autorizadoNuvem) {
        void excluirDocumentoFirestore('lancamentos', id).catch(() => {});
      }
    },
    [criarAuditoria, updateState]
  );

  const importarExtratoConciliado = useCallback(
    (itens: ExtratoItemConciliacao[], conta: string, centroCusto: string) => {
      const selecionados = itens.filter((i) => i.selecionado && !i.duplicado);
      if (selecionados.length === 0) return { importados: 0, anuidadesBaixadas: 0 };

      const hoje = hojeISO();
      const novosLanc: Lancamento[] = [];
      const novasParcelas: Parcela[] = [];
      const anuidadesMap = new Map(stateRef.current.anuidades.map((a) => [a.id, { ...a }]));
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

        // Se for entrada de Anuidade vinculada a matrícula, baixa automaticamente via FIFO
        if (
          item.tipo === 'Entrada' &&
          item.categoriaSugerida === 'Anuidade' &&
          item.matriculaSugerida
        ) {
          const abertas = Array.from(anuidadesMap.values()).filter(
            (a) => a.matricula === item.matriculaSugerida && a.saldo > 0 && a.status !== 'Isento'
          );
          const fifo = alocarPagamentoFIFO(item.valorCentavos, abertas);
          for (const aloc of fifo.alocacoes) {
            const an = anuidadesMap.get(aloc.anuidadeId)!;
            an.valorPago = aloc.novoValorPago;
            an.saldo = aloc.novoSaldo;
            an.status = calcularStatusAnuidade(an.valorDevido, an.valorPago, an.dataVencimento, hoje);
            anuidadesBaixadas++;
            novasParcelas.push({
              id: `extp_${lancId}_${an.exercicio}`,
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
            });
          }
        }
      }

      const aud = criarAuditoria(
        'IMPORTAR_EXTRATO',
        'lancamentos',
        `lote_${Date.now()}`,
        `Importação de extrato BB: ${novosLanc.length} lançamentos conciliados e ${anuidadesBaixadas} baixas de anuidade.`
      );

      updateState((prev) => ({
        ...prev,
        lancamentos: [...novosLanc, ...prev.lancamentos],
        anuidades: Array.from(anuidadesMap.values()),
        parcelas: [...prev.parcelas, ...novasParcelas],
        auditoria: [aud, ...prev.auditoria].slice(0, 300),
      }));

      for (const l of novosLanc) syncDocIfCloud('lancamentos', l.id, l);
      return { importados: novosLanc.length, anuidadesBaixadas };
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
        salvarAssociado,
        excluirAssociado,
        anonimizarAssociado,
        gerarAnuidadesLote,
        registrarPagamento,
        parcelarAnuidade,
        criarAcordoMultiExercicio,
        estornarPagamento,
        adicionarLancamento,
        excluirLancamento,
        importarExtratoConciliado,
        importarCaixaHistoricoLote,
        registrarCobranca,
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
