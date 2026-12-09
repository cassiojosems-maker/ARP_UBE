import { initializeApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  Auth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  Firestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  deleteDoc,
  collection,
  query,
  limit,
  orderBy,
  startAfter,
  where,
  documentId,
  writeBatch,
  runTransaction,
  QueryDocumentSnapshot,
  DocumentData,
  QueryConstraint,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  Anuidade,
  AppDataState,
  Associado,
  Auditoria,
  Cobranca,
  ConfigEntidade,
  ConfigExercicio,
  CreditoAssociado,
  Lancamento,
  PapelUsuario,
  Parcela,
  PlanoConta,
  UsuarioSistema,
  VinculoPendente,
} from '../domain/types';
import {
  extractFirebaseErrorCode,
  extractSanitizedErrorMessage,
  recordFirestoreDebug,
} from './firestoreDebugLog';
import {
  extrairEventosAssociado,
  filtrarAuditoria,
  FiltrosAuditoria,
} from '../domain/auditoriaExport';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let app: FirebaseApp | null = null;
export let db: Firestore | null = null;
export let auth: Auth | null = null;

export const isFirebaseConfigured = Boolean(
  firebaseConfig &&
    firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.projectId !== 'remixed-project-id'
);

export function getFirebaseDiagnosticsInfo() {
  return {
    configured: isFirebaseConfigured,
    sdkInitialized: Boolean(app && db && auth),
    projectId: firebaseConfig?.projectId || '',
    firestoreDatabaseId: firebaseConfig?.firestoreDatabaseId || '(default)',
    authDomain: firebaseConfig?.authDomain || '',
  };
}

if (isFirebaseConfigured) {
  const t0 = performance.now();
  try {
    app = initializeApp(firebaseConfig);
    db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    auth = getAuth(app);
    recordFirestoreDebug({
      categoria: 'init',
      operacao: 'initializeApp',
      caminho: `${firebaseConfig.projectId}/${firebaseConfig.firestoreDatabaseId || '(default)'}`,
      status: 'sucesso',
      duracaoMs: Math.round(performance.now() - t0),
      detalhe: 'SDK Firebase (Auth + Cloud Firestore) inicializado.',
    });
  } catch (error) {
    app = null;
    db = null;
    auth = null;
    recordFirestoreDebug({
      categoria: 'init',
      operacao: 'initializeApp',
      caminho: firebaseConfig?.projectId || 'firebase',
      status: 'erro',
      duracaoMs: Math.round(performance.now() - t0),
      codigoErro: extractFirebaseErrorCode(error),
      detalhe: `Falha ao inicializar Firebase SDK: ${extractSanitizedErrorMessage(error)}`,
    });
  }
} else {
  recordFirestoreDebug({
    categoria: 'init',
    operacao: 'initializeApp',
    caminho: 'firebase-applet-config.json',
    status: 'aviso',
    detalhe: 'Firebase não configurado; operando em Modo Local (localStorage).',
  });
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Startup connectivity check against Firestore (required by Firebase integration pattern).
 */
export async function testFirestoreConnection(): Promise<boolean> {
  if (!db) {
    recordFirestoreDebug({
      categoria: 'conexao',
      operacao: 'testFirestoreConnection',
      caminho: 'test/connection',
      status: 'aviso',
      detalhe: 'Instância do Firestore indisponível (SDK não inicializado).',
    });
    return false;
  }
  const t0 = performance.now();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    recordFirestoreDebug({
      categoria: 'conexao',
      operacao: 'testFirestoreConnection',
      caminho: 'test/connection',
      status: 'sucesso',
      duracaoMs: Math.round(performance.now() - t0),
      detalhe: 'Servidor Firestore respondeu ao ping direto (getDocFromServer).',
    });
    return true;
  } catch (error) {
    const duracaoMs = Math.round(performance.now() - t0);
    const code = extractFirebaseErrorCode(error);
    const msg = extractSanitizedErrorMessage(error);
    if (error instanceof Error && error.message.includes('the client is offline')) {
      recordFirestoreDebug({
        categoria: 'conexao',
        operacao: 'testFirestoreConnection',
        caminho: 'test/connection',
        status: 'erro',
        duracaoMs,
        codigoErro: code || 'unavailable',
        detalhe: `Cliente offline ou banco inacessível: ${msg}`,
      });
      return false;
    }
    // Permission denied on test/connection still confirms network connectivity to Firestore
    recordFirestoreDebug({
      categoria: 'conexao',
      operacao: 'testFirestoreConnection',
      caminho: 'test/connection',
      status: 'sucesso',
      duracaoMs,
      codigoErro: code,
      detalhe: `Servidor Firestore alcançável (regra negou test/connection conforme esperado: ${code || 'permission-denied'}).`,
    });
    return true;
  }
}

export async function loginComGoogle(): Promise<User> {
  if (!auth) {
    recordFirestoreDebug({
      categoria: 'auth',
      operacao: 'loginComGoogle',
      caminho: 'auth/google',
      status: 'erro',
      detalhe: 'Firebase Authentication não está configurado.',
    });
    throw new Error('Firebase Authentication não está configurado.');
  }
  const t0 = performance.now();
  recordFirestoreDebug({
    categoria: 'auth',
    operacao: 'loginComGoogle',
    caminho: 'auth/google',
    status: 'info',
    detalhe: 'Abrindo popup de autenticação com conta Google...',
  });
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, provider);
    recordFirestoreDebug({
      categoria: 'auth',
      operacao: 'loginComGoogle',
      caminho: `auth/uid/${result.user.uid}`,
      status: 'sucesso',
      duracaoMs: Math.round(performance.now() - t0),
      detalhe: `Login Google autenticado (${result.user.email || 'sem e-mail'}, verificado=${result.user.emailVerified}).`,
    });
    return result.user;
  } catch (error) {
    recordFirestoreDebug({
      categoria: 'auth',
      operacao: 'loginComGoogle',
      caminho: 'auth/google',
      status: 'erro',
      duracaoMs: Math.round(performance.now() - t0),
      codigoErro: extractFirebaseErrorCode(error),
      detalhe: `Falha no login Google: ${extractSanitizedErrorMessage(error)}`,
    });
    throw error;
  }
}

export async function logoutGoogle(): Promise<void> {
  if (!auth) return;
  const t0 = performance.now();
  await signOut(auth);
  recordFirestoreDebug({
    categoria: 'auth',
    operacao: 'logoutGoogle',
    caminho: 'auth/signOut',
    status: 'info',
    duracaoMs: Math.round(performance.now() - t0),
    detalhe: 'Sessão encerrada; retornando ao Modo Local.',
  });
}

export const BOOTSTRAP_ADMIN_EMAIL = 'cassiojosems@gmail.com';

export async function verificarPapelUsuario(user: User): Promise<PapelUsuario | null> {
  if (!db) return null;
  const t0 = performance.now();
  if (user.emailVerified && user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL) {
    recordFirestoreDebug({
      categoria: 'auth',
      operacao: 'verificarPapelUsuario',
      caminho: `usuarios/${user.uid}`,
      status: 'sucesso',
      duracaoMs: Math.round(performance.now() - t0),
      detalhe: 'Papel admin concedido via conta bootstrap verificada.',
    });
    return 'admin';
  }
  const path = `usuarios/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'usuarios', user.uid));
    const duracaoMs = Math.round(performance.now() - t0);
    if (!snap.exists()) {
      recordFirestoreDebug({
        categoria: 'auth',
        operacao: 'verificarPapelUsuario',
        caminho: path,
        status: 'aviso',
        duracaoMs,
        detalhe: 'Documento de permissão RBAC não encontrado em usuarios/{uid}.',
      });
      return null;
    }
    const data = snap.data() as UsuarioSistema;
    if (!data.ativo) {
      recordFirestoreDebug({
        categoria: 'auth',
        operacao: 'verificarPapelUsuario',
        caminho: path,
        status: 'aviso',
        duracaoMs,
        detalhe: `Usuário encontrado com papel "${data.papel}", porém marcado como inativo.`,
      });
      return null;
    }
    recordFirestoreDebug({
      categoria: 'auth',
      operacao: 'verificarPapelUsuario',
      caminho: path,
      status: 'sucesso',
      duracaoMs,
      detalhe: `Permissão RBAC confirmada no Firestore: papel="${data.papel}".`,
    });
    return data.papel;
  } catch (error) {
    recordFirestoreDebug({
      categoria: 'auth',
      operacao: 'verificarPapelUsuario',
      caminho: path,
      status: 'erro',
      duracaoMs: Math.round(performance.now() - t0),
      codigoErro: extractFirebaseErrorCode(error),
      detalhe: `Erro ao consultar RBAC em ${path}: ${extractSanitizedErrorMessage(error)}`,
    });
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

const PAGE_SIZE_LEITURA = 500;

export async function carregarEstadoFirestore(): Promise<Partial<AppDataState> | null> {
  if (!db || !auth?.currentUser) {
    recordFirestoreDebug({
      categoria: 'leitura',
      operacao: 'carregarEstadoFirestore',
      caminho: 'firestore/all',
      status: 'aviso',
      detalhe: 'Leitura ignorada: usuário não autenticado no Firebase.',
    });
    return null;
  }

  const t0 = performance.now();

  // Leitura completa paginada (orderBy(documentId()) + startAfter, páginas de 500) sem truncar
  const fetchAllPaginated = async <T,>(colName: string): Promise<T[]> => {
    const colT0 = performance.now();
    const resultado: T[] = [];
    let paginas = 0;
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

    try {
      while (true) {
        const constraints: QueryConstraint[] = [
          orderBy(documentId()),
          ...(cursor ? [startAfter(cursor)] : []),
          limit(PAGE_SIZE_LEITURA),
        ];
        const snap = await getDocs(query(collection(db!, colName), ...constraints));
        paginas++;
        for (const d of snap.docs) {
          resultado.push(d.data() as T);
        }
        if (snap.size < PAGE_SIZE_LEITURA) break;
        cursor = snap.docs[snap.docs.length - 1];
      }

      recordFirestoreDebug({
        categoria: 'leitura',
        operacao: 'getDocs(paginado)',
        caminho: colName,
        status: 'sucesso',
        duracaoMs: Math.round(performance.now() - colT0),
        detalhe: `${resultado.length} documento(s) lido(s) em ${paginas} página(s) (leitura completa).`,
      });
      return resultado;
    } catch (error) {
      recordFirestoreDebug({
        categoria: 'leitura',
        operacao: 'getDocs(paginado)',
        caminho: colName,
        status: 'erro',
        duracaoMs: Math.round(performance.now() - colT0),
        codigoErro: extractFirebaseErrorCode(error),
        detalhe: `Falha ao listar coleção ${colName}: ${extractSanitizedErrorMessage(error)}`,
      });
      handleFirestoreError(error, OperationType.LIST, colName);
    }
  };

  // Cache local da auditoria: 300 eventos mais recentes (consulta completa é paginada na tela de Auditoria)
  const fetchAuditoriaRecente = async (): Promise<Auditoria[]> => {
    const colT0 = performance.now();
    try {
      const q = query(collection(db!, 'auditoria'), orderBy('quando', 'desc'), limit(300));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => d.data() as Auditoria);
      recordFirestoreDebug({
        categoria: 'leitura',
        operacao: 'getDocs(cache-300)',
        caminho: 'auditoria',
        status: 'sucesso',
        duracaoMs: Math.round(performance.now() - colT0),
        detalhe: `${list.length} evento(s) recente(s) carregado(s) no cache local.`,
      });
      return list;
    } catch (error) {
      recordFirestoreDebug({
        categoria: 'leitura',
        operacao: 'getDocs(cache-300)',
        caminho: 'auditoria',
        status: 'erro',
        duracaoMs: Math.round(performance.now() - colT0),
        codigoErro: extractFirebaseErrorCode(error),
        detalhe: `Falha ao ler auditoria recente: ${extractSanitizedErrorMessage(error)}`,
      });
      handleFirestoreError(error, OperationType.LIST, 'auditoria');
    }
  };

  const [
    associados,
    anuidades,
    parcelas,
    lancamentos,
    creditos,
    planoContas,
    configExerciciosArr,
    cobrancas,
    vinculosPendentes,
    auditoria,
  ] = await Promise.all([
    fetchAllPaginated<Associado>('associados'),
    fetchAllPaginated<Anuidade>('anuidades'),
    fetchAllPaginated<Parcela>('parcelas'),
    fetchAllPaginated<Lancamento>('lancamentos'),
    fetchAllPaginated<CreditoAssociado>('creditos'),
    fetchAllPaginated<PlanoConta>('planoContas'),
    fetchAllPaginated<ConfigExercicio>('configExercicios'),
    fetchAllPaginated<Cobranca>('cobrancas'),
    fetchAllPaginated<VinculoPendente>('vinculosPendentes'),
    fetchAuditoriaRecente(),
  ]);

  let configEntidade: ConfigEntidade | undefined;
  const cfgT0 = performance.now();
  try {
    const cfgSnap = await getDoc(doc(db, 'config', 'entidade'));
    if (cfgSnap.exists()) {
      configEntidade = cfgSnap.data() as ConfigEntidade;
    }
    recordFirestoreDebug({
      categoria: 'leitura',
      operacao: 'getDoc',
      caminho: 'config/entidade',
      status: 'sucesso',
      duracaoMs: Math.round(performance.now() - cfgT0),
      detalhe: cfgSnap.exists()
        ? 'Configuração institucional carregada da nuvem.'
        : 'Documento config/entidade ainda não existe na nuvem.',
    });
  } catch (error) {
    recordFirestoreDebug({
      categoria: 'leitura',
      operacao: 'getDoc',
      caminho: 'config/entidade',
      status: 'erro',
      duracaoMs: Math.round(performance.now() - cfgT0),
      codigoErro: extractFirebaseErrorCode(error),
      detalhe: `Erro ao ler config/entidade: ${extractSanitizedErrorMessage(error)}`,
    });
    handleFirestoreError(error, OperationType.GET, 'config/entidade');
  }

  let usuarios: UsuarioSistema[] = [];
  try {
    usuarios = await fetchAllPaginated<UsuarioSistema>('usuarios');
  } catch {
    // Perfis não-admin não listam coleção usuarios (esperado pelas rules)
    recordFirestoreDebug({
      categoria: 'leitura',
      operacao: 'getDocs(paginado)',
      caminho: 'usuarios',
      status: 'aviso',
      detalhe: 'Leitura de usuarios/ restrita ao perfil admin pelas regras de segurança.',
    });
    usuarios = [];
  }

  const totalDuracao = Math.round(performance.now() - t0);

  if (associados.length === 0 && lancamentos.length === 0 && !configEntidade) {
    recordFirestoreDebug({
      categoria: 'leitura',
      operacao: 'carregarEstadoFirestore',
      caminho: 'firestore/all',
      status: 'aviso',
      duracaoMs: totalDuracao,
      detalhe:
        'Banco Firestore está vazio (0 associados e sem config/entidade). Use "Migrar dados locais para Firestore" para enviar a base inicial.',
    });
    return null;
  }

  recordFirestoreDebug({
    categoria: 'leitura',
    operacao: 'carregarEstadoFirestore',
    caminho: 'firestore/all',
    status: 'sucesso',
    duracaoMs: totalDuracao,
    detalhe: `Leitura completa concluída: ${associados.length} associados, ${anuidades.length} anuidades, ${parcelas.length} parcelas, ${lancamentos.length} lançamentos, ${creditos.length} créditos, ${cobrancas.length} cobranças, ${vinculosPendentes.length} vínculos, ${auditoria.length} eventos de auditoria (cache).`,
  });

  const configExercicios: Record<number, ConfigExercicio> = {};
  for (const ce of configExerciciosArr) {
    configExercicios[ce.ano] = ce;
  }

  return {
    associados,
    anuidades,
    parcelas,
    lancamentos,
    creditos,
    planoContas: planoContas.length > 0 ? planoContas : undefined,
    configExercicios: Object.keys(configExercicios).length > 0 ? configExercicios : undefined,
    configEntidade,
    cobrancas,
    vinculosPendentes,
    auditoria,
    usuarios: usuarios.length > 0 ? usuarios : undefined,
  };
}

export async function salvarDocumentoFirestore(
  colName: string,
  docId: string,
  data: unknown
): Promise<void> {
  if (!db || !auth?.currentUser) return;
  const path = `${colName}/${docId}`;
  const t0 = performance.now();
  try {
    await setDoc(doc(db, colName, docId), stripUndefined(data));
    recordFirestoreDebug({
      categoria: 'escrita',
      operacao: 'setDoc',
      caminho: path,
      status: 'sucesso',
      duracaoMs: Math.round(performance.now() - t0),
      detalhe: 'Documento gravado e sincronizado no Firestore.',
    });
  } catch (error) {
    recordFirestoreDebug({
      categoria: 'escrita',
      operacao: 'setDoc',
      caminho: path,
      status: 'erro',
      duracaoMs: Math.round(performance.now() - t0),
      codigoErro: extractFirebaseErrorCode(error),
      detalhe: `Falha ao gravar ${path}: ${extractSanitizedErrorMessage(error)}`,
    });
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface TransacaoCondicionalDeps {
  exists: () => Promise<boolean>;
  write: (sanitizedData: unknown) => Promise<void> | void;
  onAlreadyExists?: (path: string) => void;
}

/**
 * Núcleo testável da criação condicional (usado por criarDocumentoSeNaoExistirFirestore):
 * grava somente se o documento ainda não existir; se já existir, não grava e registra aviso.
 */
export async function executarCriacaoCondicional(
  deps: TransacaoCondicionalDeps,
  colName: string,
  docId: string,
  data: unknown
): Promise<{ criado: boolean }> {
  const path = `${colName}/${docId}`;
  const jaExiste = await deps.exists();
  if (jaExiste) {
    if (deps.onAlreadyExists) deps.onAlreadyExists(path);
    return { criado: false };
  }
  await deps.write(stripUndefined(data));
  return { criado: true };
}

/**
 * Cria o documento na nuvem via runTransaction apenas se ainda não existir.
 * Impede que a geração automática sobrescreva anuidades já existentes ou pagas na nuvem.
 */
export async function criarDocumentoSeNaoExistirFirestore(
  colName: string,
  docId: string,
  data: unknown
): Promise<{ criado: boolean }> {
  if (!db || !auth?.currentUser) return { criado: false };
  const path = `${colName}/${docId}`;
  const t0 = performance.now();
  try {
    const res = await runTransaction(db, async (tx) => {
      const ref = doc(db!, colName, docId);
      return executarCriacaoCondicional(
        {
          exists: async () => {
            const snap = await tx.get(ref);
            return snap.exists();
          },
          write: (sanitized) => {
            tx.set(ref, sanitized as DocumentData);
          },
          onAlreadyExists: (p) => {
            recordFirestoreDebug({
              categoria: 'escrita',
              operacao: 'runTransaction(create_if_absent)',
              caminho: p,
              status: 'aviso',
              duracaoMs: Math.round(performance.now() - t0),
              detalhe:
                'Documento já existe no Firestore; criação automática ignorada para não sobrescrever dado existente.',
            });
          },
        },
        colName,
        docId,
        data
      );
    });

    if (res.criado) {
      recordFirestoreDebug({
        categoria: 'escrita',
        operacao: 'runTransaction(create_if_absent)',
        caminho: path,
        status: 'sucesso',
        duracaoMs: Math.round(performance.now() - t0),
        detalhe: 'Documento criado condicionalmente no Firestore (não existia).',
      });
    }
    return res;
  } catch (error) {
    recordFirestoreDebug({
      categoria: 'escrita',
      operacao: 'runTransaction(create_if_absent)',
      caminho: path,
      status: 'erro',
      duracaoMs: Math.round(performance.now() - t0),
      codigoErro: extractFirebaseErrorCode(error),
      detalhe: `Falha na criação condicional de ${path}: ${extractSanitizedErrorMessage(error)}`,
    });
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function excluirDocumentoFirestore(colName: string, docId: string): Promise<void> {
  if (!db || !auth?.currentUser) return;
  const path = `${colName}/${docId}`;
  const t0 = performance.now();
  try {
    await deleteDoc(doc(db, colName, docId));
    recordFirestoreDebug({
      categoria: 'exclusao',
      operacao: 'deleteDoc',
      caminho: path,
      status: 'sucesso',
      duracaoMs: Math.round(performance.now() - t0),
      detalhe: 'Documento removido no Firestore.',
    });
  } catch (error) {
    recordFirestoreDebug({
      categoria: 'exclusao',
      operacao: 'deleteDoc',
      caminho: path,
      status: 'erro',
      duracaoMs: Math.round(performance.now() - t0),
      codigoErro: extractFirebaseErrorCode(error),
      detalhe: `Falha ao excluir ${path}: ${extractSanitizedErrorMessage(error)}`,
    });
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface ConsultaAuditoriaResultado {
  itens: Auditoria[];
  ultimoDoc: QueryDocumentSnapshot<DocumentData> | null;
  temMais: boolean;
}

/**
 * Consulta paginada da coleção imutável auditoria no Firestore (orderBy('quando', 'desc'), páginas de 100).
 * Filtra período no servidor (mesmo campo `quando`, sem exigir índice composto) e demais filtros por página.
 */
export async function consultarAuditoriaFirestore(params: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  filtros?: FiltrosAuditoria;
}): Promise<ConsultaAuditoriaResultado> {
  if (!db || !auth?.currentUser) {
    return { itens: [], ultimoDoc: null, temMais: false };
  }

  const pageSize = params.pageSize ?? 100;
  const filtros = params.filtros ?? {};
  const acumulados: Auditoria[] = [];
  let cursorAtual: QueryDocumentSnapshot<DocumentData> | null = params.cursor ?? null;
  let temMais = false;
  let iteracoes = 0;
  const maxIteracoes = 10;

  // Janela generosa em UTC (+/- 1 dia) para cobrir o fuso America/Campo_Grande sem perder bordas
  const isoInicio = filtros.dataInicio
    ? new Date(`${filtros.dataInicio}T00:00:00-04:00`).toISOString()
    : undefined;
  const isoFim = filtros.dataFim
    ? new Date(`${filtros.dataFim}T23:59:59.999-04:00`).toISOString()
    : undefined;

  while (acumulados.length < pageSize && iteracoes < maxIteracoes) {
    iteracoes++;
    const constraints: QueryConstraint[] = [];
    if (isoInicio) constraints.push(where('quando', '>=', isoInicio));
    if (isoFim) constraints.push(where('quando', '<=', isoFim));
    constraints.push(orderBy('quando', 'desc'));
    if (cursorAtual) constraints.push(startAfter(cursorAtual));
    constraints.push(limit(pageSize));

    const snap = await getDocs(query(collection(db, 'auditoria'), ...constraints));
    if (snap.empty) {
      temMais = false;
      break;
    }

    const bruto = snap.docs.map((d) => d.data() as Auditoria);
    const filtrados = filtrarAuditoria(bruto, filtros);
    acumulados.push(...filtrados);
    cursorAtual = snap.docs[snap.docs.length - 1];
    temMais = snap.size === pageSize;

    if (!temMais) break;
  }

  return {
    itens: acumulados,
    ultimoDoc: cursorAtual,
    temMais,
  };
}

/**
 * Consulta toda a trilha de auditoria no Firestore para uma matrícula específica (busca em docId, refs e resumo).
 */
export async function consultarAuditoriaPorMatriculaFirestore(
  matricula: string
): Promise<Auditoria[]> {
  if (!db || !auth?.currentUser || !matricula.trim()) return [];
  const encontrados: Auditoria[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  const batchLimit = 500;
  const maxPaginas = 12;

  for (let p = 0; p < maxPaginas; p++) {
    const constraints: QueryConstraint[] = [
      orderBy('quando', 'desc'),
      ...(cursor ? [startAfter(cursor)] : []),
      limit(batchLimit),
    ];
    const snap = await getDocs(query(collection(db, 'auditoria'), ...constraints));
    if (snap.empty) break;
    const docs = snap.docs.map((d) => d.data() as Auditoria);
    encontrados.push(...extrairEventosAssociado(docs, matricula));
    if (snap.size < batchLimit) break;
    cursor = snap.docs[snap.docs.length - 1];
  }

  return encontrados.sort((a, b) => b.quando.localeCompare(a.quando));
}

/**
 * Grava um lote de operações em chunks de até 400 operações por writeBatch.
 */
export async function salvarLoteFirestore(
  ops: { col: string; id: string; data: unknown }[],
  onProgress?: (percent: number, label: string) => void
): Promise<number> {
  if (!db || !auth?.currentUser || ops.length === 0) return 0;

  const chunkSize = 400;
  const totalChunks = Math.max(1, Math.ceil(ops.length / chunkSize));
  let totalWritten = 0;

  for (let i = 0; i < ops.length; i += chunkSize) {
    const chunkIndex = Math.floor(i / chunkSize) + 1;
    const chunk = ops.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(doc(db, op.col, op.id), stripUndefined(op.data));
    }
    const batchT0 = performance.now();
    try {
      await batch.commit();
      totalWritten += chunk.length;
      recordFirestoreDebug({
        categoria: 'migracao',
        operacao: 'batch.commit',
        caminho: `lote ${chunkIndex}/${totalChunks}`,
        status: 'sucesso',
        duracaoMs: Math.round(performance.now() - batchT0),
        detalhe: `${chunk.length} documento(s) gravado(s) (${totalWritten}/${ops.length}).`,
      });
      if (onProgress) {
        onProgress(
          Math.min(100, Math.round((totalWritten / ops.length) * 100)),
          `Gravando lote (${totalWritten}/${ops.length})...`
        );
      }
    } catch (error) {
      recordFirestoreDebug({
        categoria: 'migracao',
        operacao: 'batch.commit',
        caminho: `lote ${chunkIndex}/${totalChunks}`,
        status: 'erro',
        duracaoMs: Math.round(performance.now() - batchT0),
        codigoErro: extractFirebaseErrorCode(error),
        detalhe: `Falha no lote ${chunkIndex}/${totalChunks}: ${extractSanitizedErrorMessage(error)}`,
      });
      handleFirestoreError(error, OperationType.WRITE, 'batch_write');
    }
  }

  return totalWritten;
}

/**
 * Executa uma bateria completa de diagnóstico de conexão, autenticação e leitura real no Firestore.
 */
export async function executarDiagnosticoFirestore(): Promise<boolean> {
  recordFirestoreDebug({
    categoria: 'conexao',
    operacao: 'diagnosticoCompleto',
    caminho: firebaseConfig?.firestoreDatabaseId || '(default)',
    status: 'info',
    detalhe: 'Iniciando bateria de diagnóstico manual (rede, autenticação e leitura)...',
  });

  const online = await testFirestoreConnection();

  if (!auth?.currentUser) {
    recordFirestoreDebug({
      categoria: 'auth',
      operacao: 'diagnosticoSessao',
      caminho: 'auth/currentUser',
      status: 'aviso',
      detalhe:
        'Nenhum usuário autenticado no Firebase Auth. Faça login com Google para testar leitura e escrita autenticadas.',
    });
    return online;
  }

  try {
    await verificarPapelUsuario(auth.currentUser);
  } catch {
    // Already logged inside verificarPapelUsuario
  }

  if (db) {
    const t0 = performance.now();
    try {
      const snap = await getDocs(query(collection(db, 'associados'), limit(1)));
      recordFirestoreDebug({
        categoria: 'leitura',
        operacao: 'diagnosticoLeitura',
        caminho: 'associados (limit 1)',
        status: 'sucesso',
        duracaoMs: Math.round(performance.now() - t0),
        detalhe: `Leitura autenticada bem-sucedida (${snap.size} documento de amostra retornado).`,
      });
    } catch (error) {
      recordFirestoreDebug({
        categoria: 'leitura',
        operacao: 'diagnosticoLeitura',
        caminho: 'associados (limit 1)',
        status: 'erro',
        duracaoMs: Math.round(performance.now() - t0),
        codigoErro: extractFirebaseErrorCode(error),
        detalhe: `Leitura autenticada recusada: ${extractSanitizedErrorMessage(error)}`,
      });
    }
  }

  return online;
}

/**
 * Migra o estado completo do modo local (localStorage) para o Cloud Firestore em lotes de 350 operações.
 */
export async function migrarLocalParaFirestore(
  state: AppDataState,
  onProgress?: (percent: number, label: string) => void
): Promise<number> {
  if (!db || !auth?.currentUser) {
    recordFirestoreDebug({
      categoria: 'migracao',
      operacao: 'migrarLocalParaFirestore',
      caminho: 'batch_migration',
      status: 'erro',
      detalhe: 'Migração bloqueada: faça login com Google antes de sincronizar com a nuvem.',
    });
    throw new Error('Faça login com Google antes de migrar para o Firestore.');
  }

  const ops: { col: string; id: string; data: unknown }[] = [];

  ops.push({ col: 'config', id: 'entidade', data: state.configEntidade });
  for (const ce of Object.values(state.configExercicios)) {
    ops.push({ col: 'configExercicios', id: String(ce.ano), data: ce });
  }
  for (const pc of state.planoContas) {
    ops.push({ col: 'planoContas', id: pc.id, data: pc });
  }
  for (const a of state.associados) {
    ops.push({ col: 'associados', id: a.matricula, data: a });
  }
  for (const an of state.anuidades) {
    ops.push({ col: 'anuidades', id: an.id, data: an });
  }
  for (const p of state.parcelas) {
    ops.push({ col: 'parcelas', id: p.id, data: p });
  }
  for (const l of state.lancamentos) {
    ops.push({ col: 'lancamentos', id: l.id, data: l });
  }
  for (const cr of state.creditos || []) {
    ops.push({ col: 'creditos', id: cr.id, data: cr });
  }
  for (const v of state.vinculosPendentes) {
    ops.push({ col: 'vinculosPendentes', id: v.id, data: v });
  }
  for (const c of state.cobrancas) {
    ops.push({ col: 'cobrancas', id: c.id, data: c });
  }

  const chunkSize = 400;
  const totalChunks = Math.max(1, Math.ceil(ops.length / chunkSize));

  recordFirestoreDebug({
    categoria: 'migracao',
    operacao: 'migrarLocalParaFirestore',
    caminho: `batch_migration (${ops.length} docs)`,
    status: 'info',
    detalhe: `Iniciando envio em ${totalChunks} lote(s) de até ${chunkSize} documentos.`,
  });

  return salvarLoteFirestore(ops, onProgress);
}
