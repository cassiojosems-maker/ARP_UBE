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
  writeBatch,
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

  const fetchCol = async <T,>(colName: string, maxDocs = 500): Promise<T[]> => {
    const colT0 = performance.now();
    try {
      const q = query(collection(db!, colName), limit(maxDocs));
      const snap = await getDocs(q);
      recordFirestoreDebug({
        categoria: 'leitura',
        operacao: 'getDocs',
        caminho: colName,
        status: 'sucesso',
        duracaoMs: Math.round(performance.now() - colT0),
        detalhe: `${snap.size} documento(s) lido(s).`,
      });
      return snap.docs.map((d) => d.data() as T);
    } catch (error) {
      recordFirestoreDebug({
        categoria: 'leitura',
        operacao: 'getDocs',
        caminho: colName,
        status: 'erro',
        duracaoMs: Math.round(performance.now() - colT0),
        codigoErro: extractFirebaseErrorCode(error),
        detalhe: `Falha ao listar coleção ${colName}: ${extractSanitizedErrorMessage(error)}`,
      });
      handleFirestoreError(error, OperationType.LIST, colName);
    }
  };

  const [
    associados,
    anuidades,
    parcelas,
    lancamentos,
    planoContas,
    configExerciciosArr,
    cobrancas,
    vinculosPendentes,
    auditoria,
  ] = await Promise.all([
    fetchCol<Associado>('associados', 500),
    fetchCol<Anuidade>('anuidades', 1000),
    fetchCol<Parcela>('parcelas', 1000),
    fetchCol<Lancamento>('lancamentos', 1500),
    fetchCol<PlanoConta>('planoContas', 200),
    fetchCol<ConfigExercicio>('configExercicios', 50),
    fetchCol<Cobranca>('cobrancas', 200),
    fetchCol<VinculoPendente>('vinculosPendentes', 300),
    fetchCol<Auditoria>('auditoria', 300),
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
    usuarios = await fetchCol<UsuarioSistema>('usuarios', 100);
  } catch {
    // Perfis não-admin não listam coleção usuarios (esperado pelas rules)
    recordFirestoreDebug({
      categoria: 'leitura',
      operacao: 'getDocs',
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
    detalhe: `Sincronização inicial concluída: ${associados.length} associados, ${anuidades.length} anuidades, ${lancamentos.length} lançamentos.`,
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
  for (const v of state.vinculosPendentes) {
    ops.push({ col: 'vinculosPendentes', id: v.id, data: v });
  }
  for (const c of state.cobrancas) {
    ops.push({ col: 'cobrancas', id: c.id, data: c });
  }

  const chunkSize = 350;
  const totalChunks = Math.max(1, Math.ceil(ops.length / chunkSize));
  let totalWritten = 0;

  recordFirestoreDebug({
    categoria: 'migracao',
    operacao: 'migrarLocalParaFirestore',
    caminho: `batch_migration (${ops.length} docs)`,
    status: 'info',
    detalhe: `Iniciando envio em ${totalChunks} lote(s) de até ${chunkSize} documentos.`,
  });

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
          `Migrando registros (${totalWritten}/${ops.length})...`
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
      handleFirestoreError(error, OperationType.WRITE, 'batch_migration');
    }
  }

  return totalWritten;
}
