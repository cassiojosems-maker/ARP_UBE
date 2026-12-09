export type SyncQueueOperacao = 'set' | 'create_if_absent' | 'delete';

export interface SyncQueueItem {
  id: string;
  colecao: string;
  docId: string;
  operacao: SyncQueueOperacao;
  dados?: unknown;
  tentativas: number;
  ultimoErro?: string;
  criadoEm: string;
  ultimaTentativaEm?: string;
  proximaTentativaEm?: number;
  parado?: boolean;
}

export interface SyncQueueStatusSummary {
  total: number;
  pendentes: number;
  comErro: number;
  status: 'sincronizado' | 'pendente' | 'erro';
}

export interface SyncQueueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SyncQueueOptions {
  storageKey?: string;
  storage?: SyncQueueStorageLike | null;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  rateLimitMs?: number;
  maxTentativas?: number;
  executor: (item: SyncQueueItem) => Promise<void>;
  onChange?: (items: SyncQueueItem[]) => void;
}

export const SYNC_QUEUE_STORAGE_KEY = 'ubems_firestore_sync_queue_v1';
export const MAX_AUTO_TENTATIVAS = 8;
export const BASE_BACKOFF_MS = 2_000;
export const MAX_BACKOFF_MS = 300_000; // 5 min
export const DEFAULT_RATE_LIMIT_MS = 100; // ~10 gravações/s

/**
 * Calcula o backoff exponencial em milissegundos:
 * 1ª falha: 2s, 2ª: 4s, 3ª: 8s, 4ª: 16s, 5ª: 32s, 6ª: 64s, 7ª: 128s, 8ª+: 256s (teto 5 min = 300s).
 */
export function calcularBackoffMs(tentativas: number): number {
  if (tentativas <= 0) return 0;
  const ms = BASE_BACKOFF_MS * Math.pow(2, tentativas - 1);
  return Math.min(MAX_BACKOFF_MS, ms);
}

/**
 * Traduz erros do Firestore para mensagens legíveis em português.
 */
export function traduzirErroFirestore(error: unknown): string {
  let raw = '';
  let code = '';

  if (error && typeof error === 'object' && 'code' in error) {
    const c = (error as { code?: unknown }).code;
    if (typeof c === 'string') code = c.toLowerCase();
  }

  if (error instanceof Error) {
    raw = error.message;
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed && typeof parsed.error === 'string') {
        raw = parsed.error;
      }
    } catch {
      // plain error message
    }
  } else {
    raw = String(error ?? '');
  }

  const lower = `${code} ${raw}`.toLowerCase();

  if (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions')
  ) {
    return 'Recusado pelas regras do Firestore (permission-denied)';
  }
  if (
    lower.includes('unavailable') ||
    lower.includes('offline') ||
    lower.includes('network') ||
    lower.includes('failed to fetch')
  ) {
    return 'Sem conexão com o servidor (unavailable)';
  }
  if (lower.includes('resource-exhausted') || lower.includes('quota exceeded')) {
    return 'Cota diária do Firestore excedida (resource-exhausted)';
  }
  if (lower.includes('unauthenticated')) {
    return 'Sessão expirada — faça login novamente (unauthenticated)';
  }
  if (lower.includes('deadline-exceeded') || lower.includes('timeout')) {
    return 'Tempo limite esgotado ao gravar na nuvem (deadline-exceeded)';
  }
  if (lower.includes('invalid-argument')) {
    return 'Dados rejeitados pelo Firestore (invalid-argument)';
  }

  const limpo = raw.trim().slice(0, 220);
  return limpo || 'Erro desconhecido ao gravar no Firestore';
}

function getDefaultStorage(): SyncQueueStorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // ignore in non-browser contexts
  }
  return null;
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function resumirEstadoFila(items: SyncQueueItem[]): SyncQueueStatusSummary {
  const total = items.length;
  const comErro = items.filter((it) => Boolean(it.parado)).length;
  const pendentes = total - comErro;
  const status: SyncQueueStatusSummary['status'] =
    comErro > 0 ? 'erro' : total > 0 ? 'pendente' : 'sincronizado';
  return { total, pendentes, comErro, status };
}

export class SyncQueueManager {
  private readonly storageKey: string;
  private readonly storage: SyncQueueStorageLike | null;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly rateLimitMs: number;
  private readonly maxTentativas: number;
  private readonly executor: (item: SyncQueueItem) => Promise<void>;
  private readonly listeners = new Set<(items: SyncQueueItem[]) => void>();
  private items: SyncQueueItem[] = [];
  private processing = false;
  private lastWriteAt = 0;

  constructor(options: SyncQueueOptions) {
    this.storageKey = options.storageKey ?? SYNC_QUEUE_STORAGE_KEY;
    this.storage = options.storage !== undefined ? options.storage : getDefaultStorage();
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? defaultSleep;
    this.rateLimitMs = options.rateLimitMs ?? DEFAULT_RATE_LIMIT_MS;
    this.maxTentativas = options.maxTentativas ?? MAX_AUTO_TENTATIVAS;
    this.executor = options.executor;
    if (options.onChange) this.listeners.add(options.onChange);
    this.items = this.load();
  }

  private load(): SyncQueueItem[] {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as SyncQueueItem[]) : [];
    } catch {
      return [];
    }
  }

  private save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.items));
    } catch {
      // ignora quota excedida no localStorage
    }
  }

  private notify(): void {
    const snapshot = this.getItems();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  subscribe(listener: (items: SyncQueueItem[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.getItems());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getItems(): SyncQueueItem[] {
    return this.items.map((it) => ({ ...it }));
  }

  getSummary(): SyncQueueStatusSummary {
    return resumirEstadoFila(this.items);
  }

  exportJson(): string {
    return JSON.stringify(
      {
        exportadoEm: new Date(this.now()).toISOString(),
        total: this.items.length,
        itens: this.items,
      },
      null,
      2
    );
  }

  enqueue(params: {
    colecao: string;
    docId: string;
    operacao?: SyncQueueOperacao;
    dados?: unknown;
  }): SyncQueueItem {
    const operacao: SyncQueueOperacao = params.operacao ?? 'set';
    const currentNow = this.now();
    const existingIdx = this.items.findIndex(
      (it) => it.colecao === params.colecao && it.docId === params.docId
    );

    if (existingIdx >= 0) {
      const existing = this.items[existingIdx];
      // Nunca rebaixa uma gravação explícita ('set') para 'create_if_absent'
      const operacaoFinal: SyncQueueOperacao =
        existing.operacao === 'set' && operacao === 'create_if_absent' ? 'set' : operacao;
      const dadosFinais =
        operacaoFinal === 'delete'
          ? undefined
          : existing.operacao === 'set' && operacao === 'create_if_absent'
          ? existing.dados
          : params.dados;

      const updated: SyncQueueItem = {
        ...existing,
        operacao: operacaoFinal,
        dados: dadosFinais,
        tentativas: 0,
        parado: false,
        proximaTentativaEm: currentNow,
      };
      this.items[existingIdx] = updated;
      this.save();
      this.notify();
      return { ...updated };
    }

    const item: SyncQueueItem = {
      id: `sq_${currentNow}_${Math.random().toString(36).slice(2, 7)}`,
      colecao: params.colecao,
      docId: params.docId,
      operacao,
      dados: operacao === 'delete' ? undefined : params.dados,
      tentativas: 0,
      criadoEm: new Date(currentNow).toISOString(),
      proximaTentativaEm: currentNow,
      parado: false,
    };
    this.items.push(item);
    this.save();
    this.notify();
    return { ...item };
  }

  private async aguardarRateLimit(): Promise<void> {
    if (this.rateLimitMs <= 0) return;
    const elapsed = this.now() - this.lastWriteAt;
    if (this.lastWriteAt > 0 && elapsed < this.rateLimitMs) {
      await this.sleep(this.rateLimitMs - elapsed);
    }
    this.lastWriteAt = this.now();
  }

  async processItem(id: string): Promise<boolean> {
    const idx = this.items.findIndex((it) => it.id === id);
    if (idx < 0) return false;

    const item = { ...this.items[idx] };
    await this.aguardarRateLimit();

    try {
      await this.executor(item);
      // Remove apenas se o item ainda estiver presente e sem nova versão sobrescrita
      this.items = this.items.filter((it) => it.id !== id);
      this.save();
      this.notify();
      return true;
    } catch (error) {
      const currentIdx = this.items.findIndex((it) => it.id === id);
      if (currentIdx < 0) return false;
      const current = this.items[currentIdx];
      const novasTentativas = current.tentativas + 1;
      const agora = this.now();
      const atingiuLimite = novasTentativas >= this.maxTentativas;
      const backoff = atingiuLimite ? undefined : agora + calcularBackoffMs(novasTentativas);

      this.items[currentIdx] = {
        ...current,
        tentativas: novasTentativas,
        ultimoErro: traduzirErroFirestore(error),
        ultimaTentativaEm: new Date(agora).toISOString(),
        proximaTentativaEm: backoff,
        parado: atingiuLimite,
      };
      this.save();
      this.notify();
      return false;
    }
  }

  async processDue(options?: { forceManual?: boolean }): Promise<{
    sucesso: number;
    falhas: number;
  }> {
    if (this.processing) return { sucesso: 0, falhas: 0 };
    this.processing = true;
    let sucesso = 0;
    let falhas = 0;

    try {
      const agora = this.now();
      if (options?.forceManual) {
        this.items = this.items.map((it) => ({
          ...it,
          parado: false,
          tentativas: 0,
          proximaTentativaEm: agora,
        }));
        this.save();
        this.notify();
      }

      const elegiveis = this.items
        .filter((it) => {
          if (it.parado) return false;
          const nextAt = it.proximaTentativaEm ?? 0;
          return nextAt <= this.now();
        })
        .map((it) => it.id);

      for (const id of elegiveis) {
        const ok = await this.processItem(id);
        if (ok) sucesso++;
        else falhas++;
      }
    } finally {
      this.processing = false;
    }

    return { sucesso, falhas };
  }

  async retryItem(id: string): Promise<boolean> {
    const idx = this.items.findIndex((it) => it.id === id);
    if (idx < 0) return false;
    this.items[idx] = {
      ...this.items[idx],
      parado: false,
      tentativas: 0,
      proximaTentativaEm: this.now(),
    };
    this.save();
    this.notify();
    return this.processItem(id);
  }

  async retryAll(): Promise<{ sucesso: number; falhas: number }> {
    return this.processDue({ forceManual: true });
  }

  discardItem(id: string): SyncQueueItem | null {
    const alvo = this.items.find((it) => it.id === id) || null;
    if (!alvo) return null;
    this.items = this.items.filter((it) => it.id !== id);
    this.save();
    this.notify();
    return { ...alvo };
  }

  nextScheduledDelayMs(): number | null {
    const agora = this.now();
    let minDelay: number | null = null;
    for (const it of this.items) {
      if (it.parado) continue;
      const target = it.proximaTentativaEm ?? agora;
      const diff = Math.max(0, target - agora);
      if (minDelay === null || diff < minDelay) {
        minDelay = diff;
      }
    }
    return minDelay;
  }
}
