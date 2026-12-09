export type DebugCategoria =
  | 'init'
  | 'conexao'
  | 'auth'
  | 'leitura'
  | 'escrita'
  | 'exclusao'
  | 'migracao';

export type DebugStatus = 'info' | 'sucesso' | 'aviso' | 'erro';

export interface FirestoreDebugEntry {
  id: string;
  timestamp: string;
  categoria: DebugCategoria;
  operacao: string;
  caminho: string;
  status: DebugStatus;
  duracaoMs?: number;
  codigoErro?: string;
  detalhe: string;
}

const SESSION_KEY = 'ubems_firestore_debug_logs_v1';
const MAX_LOGS = 250;

type Listener = (entries: FirestoreDebugEntry[]) => void;

const listeners = new Set<Listener>();
let entries: FirestoreDebugEntry[] = loadSessionLogs();

function loadSessionLogs(): FirestoreDebugEntry[] {
  try {
    if (typeof sessionStorage === 'undefined') return [];
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_LOGS) : [];
  } catch {
    return [];
  }
}

function saveSessionLogs(list: FirestoreDebugEntry[]): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(list.slice(0, MAX_LOGS)));
  } catch {
    // Ignore storage quota errors
  }
}

function notify(): void {
  const snapshot = [...entries];
  listeners.forEach((fn) => fn(snapshot));
}

export function extractFirebaseErrorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) return code.trim();
  }
  if (error instanceof Error) {
    const m = error.message.match(/\(([a-z0-9-]+\/[a-z0-9-]+)\)/i);
    if (m) return m[1];
    if (error.message.includes('Missing or insufficient permissions')) return 'permission-denied';
    if (error.message.includes('client is offline')) return 'unavailable/offline';
  }
  return undefined;
}

export function extractSanitizedErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed && typeof parsed.error === 'string') return parsed.error.slice(0, 300);
    } catch {
      // Plain error message
    }
    return error.message.slice(0, 300);
  }
  return String(error).slice(0, 300);
}

export function recordFirestoreDebug(
  entry: Omit<FirestoreDebugEntry, 'id' | 'timestamp'>
): FirestoreDebugEntry {
  const full: FirestoreDebugEntry = {
    ...entry,
    id: `dbg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
  };
  entries = [full, ...entries].slice(0, MAX_LOGS);
  saveSessionLogs(entries);
  notify();
  return full;
}

export function getFirestoreDebugLogs(): FirestoreDebugEntry[] {
  return [...entries];
}

export function clearFirestoreDebugLogs(): void {
  entries = [];
  saveSessionLogs(entries);
  notify();
}

export function subscribeFirestoreDebug(listener: Listener): () => void {
  listeners.add(listener);
  listener([...entries]);
  return () => {
    listeners.delete(listener);
  };
}

export function formatarRelatorioDebugTexto(
  info: {
    projectId: string;
    firestoreDatabaseId: string;
    configured: boolean;
    sdkInitialized: boolean;
    authEmail: string | null;
    papel: string;
    modo: string;
  },
  logs: FirestoreDebugEntry[]
): string {
  const header = [
    '=== RELATÓRIO DE DEPURAÇÃO FIRESTORE — UBE-MS ===',
    `Gerado em: ${new Date().toLocaleString('pt-BR')}`,
    `Projeto: ${info.projectId || '(não configurado)'}`,
    `Database ID: ${info.firestoreDatabaseId || '(default)'}`,
    `Configurado: ${info.configured ? 'Sim' : 'Não'} | SDK Inicializado: ${info.sdkInitialized ? 'Sim' : 'Não'}`,
    `Modo Atual: ${info.modo} | Sessão Auth: ${info.authEmail || 'Nenhuma'} | Papel: ${info.papel}`,
    `Total de eventos capturados: ${logs.length}`,
    '--------------------------------------------------',
  ].join('\n');

  const body = logs
    .map((l) => {
      const hora = new Date(l.timestamp).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const ms = l.duracaoMs !== undefined ? ` (${l.duracaoMs}ms)` : '';
      const code = l.codigoErro ? ` [${l.codigoErro}]` : '';
      return `[${hora}] [${l.status.toUpperCase()}] [${l.categoria}] ${l.operacao} -> ${l.caminho}${ms}${code}: ${l.detalhe}`;
    })
    .join('\n');

  return `${header}\n${body || '(Nenhum evento registrado nesta sessão)'}`;
}
