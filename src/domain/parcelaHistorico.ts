import { Lancamento, Parcela } from './types';

/** Limite sincronizado com firebase-blueprint.json e firestore.rules (Parcela.historico). */
export const PARCELA_HISTORICO_MAX_LEN = 500;

export function sanitizarHistoricoParcela(raw: string | undefined | null): string {
  if (!raw) return '';
  return String(raw).replace(/\s+/g, ' ').trim().slice(0, PARCELA_HISTORICO_MAX_LEN);
}

export function formatarHistoricoPlanilhaAnuidade(params: {
  anoRecebimento: number;
  mes: number;
  nomePlanilha: string;
}): string {
  const mm = String(params.mes).padStart(2, '0');
  const nome = params.nomePlanilha.trim();
  return sanitizarHistoricoParcela(
    `Planilha Anuidades ${params.anoRecebimento} · Mês ${mm}/${params.anoRecebimento} · Nome na planilha: ${nome}`
  );
}

export function formatarHistoricoExtratoParcela(params: {
  conta?: string;
  documento?: string;
  historicoLancamento: string;
}): string {
  const partes: string[] = [];
  if (params.conta?.trim()) {
    partes.push(`Extrato ${params.conta.trim()}`);
  } else {
    partes.push('Extrato bancário');
  }
  if (params.documento?.trim()) {
    partes.push(`Doc. ${params.documento.trim()}`);
  }
  if (params.historicoLancamento?.trim()) {
    partes.push(params.historicoLancamento.trim());
  }
  return sanitizarHistoricoParcela(partes.join(' · '));
}

/**
 * Anexa uma nova nota de origem (ex.: vínculo bancário posterior) sem duplicar nem perder
 * o histórico já registrado da planilha financeira original.
 */
export function anexarOrigemHistoricoParcela(
  historicoAtual: string | undefined,
  novaOrigem: string | undefined
): string {
  const atual = sanitizarHistoricoParcela(historicoAtual);
  const novo = sanitizarHistoricoParcela(novaOrigem);
  if (!novo) return atual;
  if (!atual) return novo;
  if (atual.toLowerCase().includes(novo.toLowerCase())) return atual;
  return sanitizarHistoricoParcela(`${atual} | ${novo}`);
}

/**
 * Retorna o texto de histórico/origem para exibição na Ficha Financeira e no PDF.
 * Prioriza o campo salvo na própria parcela e, se vazio, aproveita o histórico do lançamento
 * vinculado no Caixa Geral para dar visibilidade imediata aos registros antigos.
 */
export function obterHistoricoExibicaoParcela(
  parcela: Parcela,
  lancamentoVinculado?: Lancamento
): string {
  const proprio = sanitizarHistoricoParcela(parcela.historico);
  if (proprio) return proprio;
  if (lancamentoVinculado?.historico) {
    return formatarHistoricoExtratoParcela({
      conta: lancamentoVinculado.conta,
      documento: lancamentoVinculado.documento,
      historicoLancamento: lancamentoVinculado.historico,
    });
  }
  return '';
}
