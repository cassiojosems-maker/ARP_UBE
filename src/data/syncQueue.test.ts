import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularBackoffMs,
  MAX_AUTO_TENTATIVAS,
  SyncQueueManager,
  SyncQueueStorageLike,
  traduzirErroFirestore,
} from './syncQueue';
import { executarCriacaoCondicional } from './firebaseClient';

function createMemoryStorage(): SyncQueueStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

test('SyncQueueManager mantém item em caso de erro e remove ao ter sucesso', async () => {
  const storage = createMemoryStorage();
  let currentNow = 1_700_000_000_000;
  let shouldFail = true;

  const manager = new SyncQueueManager({
    storage,
    now: () => currentNow,
    sleep: async () => {},
    rateLimitMs: 0,
    executor: async () => {
      if (shouldFail) {
        const err = Object.assign(new Error('Missing or insufficient permissions'), {
          code: 'permission-denied',
        });
        throw err;
      }
    },
  });

  manager.enqueue({
    colecao: 'anuidades',
    docId: 'UBE-0001_2026',
    operacao: 'set',
    dados: { id: 'UBE-0001_2026', valorPago: 30000 },
  });

  const res1 = await manager.processDue();
  assert.equal(res1.sucesso, 0);
  assert.equal(res1.falhas, 1);

  const itemsAfterErr = manager.getItems();
  assert.equal(itemsAfterErr.length, 1);
  assert.equal(itemsAfterErr[0].tentativas, 1);
  assert.match(itemsAfterErr[0].ultimoErro || '', /regras do Firestore/i);
  assert.equal(itemsAfterErr[0].parado, false);

  // Avança relógio além do 1º backoff (2s) e libera sucesso
  shouldFail = false;
  currentNow += 2_500;

  const res2 = await manager.processDue();
  assert.equal(res2.sucesso, 1);
  assert.equal(res2.falhas, 0);
  assert.equal(manager.getItems().length, 0);
  assert.equal(manager.getSummary().status, 'sincronizado');
});

test('SyncQueueManager aplica backoff exponencial crescente e para após 8 tentativas automáticas', async () => {
  const storage = createMemoryStorage();
  let currentNow = 1_700_000_000_000;

  const manager = new SyncQueueManager({
    storage,
    now: () => currentNow,
    sleep: async () => {},
    rateLimitMs: 0,
    executor: async () => {
      const err = Object.assign(new Error('Client is offline'), { code: 'unavailable' });
      throw err;
    },
  });

  manager.enqueue({
    colecao: 'auditoria',
    docId: 'aud_1',
    operacao: 'set',
    dados: { id: 'aud_1' },
  });

  const expectedBackoffs = [2_000, 4_000, 8_000, 16_000, 32_000, 64_000, 128_000];

  for (let attempt = 1; attempt <= MAX_AUTO_TENTATIVAS; attempt++) {
    const res = await manager.processDue();
    assert.equal(res.falhas, 1, `Falha esperada na tentativa ${attempt}`);

    const [item] = manager.getItems();
    assert.equal(item.tentativas, attempt);
    assert.match(item.ultimoErro || '', /sem conexão/i);

    if (attempt < MAX_AUTO_TENTATIVAS) {
      assert.equal(item.parado, false);
      const expectedDelay = expectedBackoffs[attempt - 1];
      assert.equal(calcularBackoffMs(attempt), expectedDelay);
      assert.equal(item.proximaTentativaEm, currentNow + expectedDelay);

      // Antes do prazo não deve reprocessar
      currentNow += expectedDelay - 1;
      const premature = await manager.processDue();
      assert.equal(premature.falhas, 0);
      assert.equal(manager.getItems()[0].tentativas, attempt);

      // Ao completar o backoff, fica elegível
      currentNow += 1;
    } else {
      // Na 8ª tentativa, para aguardando ação manual
      assert.equal(item.parado, true);
      assert.equal(item.proximaTentativaEm, undefined);
      assert.equal(manager.getSummary().status, 'erro');
      assert.equal(manager.getSummary().comErro, 1);
    }
  }

  // Mesmo avançando 1 hora, item parado não é reprocessado automaticamente
  currentNow += 3_600_000;
  const afterStopped = await manager.processDue();
  assert.equal(afterStopped.sucesso, 0);
  assert.equal(afterStopped.falhas, 0);
  assert.equal(manager.getItems()[0].tentativas, MAX_AUTO_TENTATIVAS);
});

test('calcularBackoffMs respeita teto de 5 minutos e traduzirErroFirestore formata mensagens legíveis', () => {
  assert.equal(calcularBackoffMs(1), 2_000);
  assert.equal(calcularBackoffMs(2), 4_000);
  assert.equal(calcularBackoffMs(3), 8_000);
  assert.equal(calcularBackoffMs(9), 300_000);
  assert.equal(calcularBackoffMs(15), 300_000);

  assert.match(
    traduzirErroFirestore({ code: 'permission-denied' }),
    /recusado pelas regras do Firestore/i
  );
  assert.match(traduzirErroFirestore({ code: 'unavailable' }), /sem conexão/i);
});

test('executarCriacaoCondicional não grava e registra aviso quando documento já existe', async () => {
  let gravacoes = 0;
  const avisos: string[] = [];

  const resExistente = await executarCriacaoCondicional(
    {
      exists: async () => true,
      write: async () => {
        gravacoes++;
      },
      onAlreadyExists: (path) => avisos.push(path),
    },
    'anuidades',
    'UBE-0001_2026',
    { id: 'UBE-0001_2026', valorPago: 0 }
  );

  assert.equal(resExistente.criado, false);
  assert.equal(gravacoes, 0);
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0], 'anuidades/UBE-0001_2026');

  const resNovo = await executarCriacaoCondicional(
    {
      exists: async () => false,
      write: async () => {
        gravacoes++;
      },
      onAlreadyExists: (path) => avisos.push(path),
    },
    'anuidades',
    'UBE-0002_2026',
    { id: 'UBE-0002_2026', valorPago: 0 }
  );

  assert.equal(resNovo.criado, true);
  assert.equal(gravacoes, 1);
  assert.equal(avisos.length, 1);
});
