import { AlocacaoFIFOItem, alocarPagamentoFIFO } from './anuidadeRules';
import { classificarOrigemCredito } from './creditoRules';
import { normalizeName } from './formatters';
import {
  Anuidade,
  Associado,
  CreditoAssociado,
  Lancamento,
  OrigemCreditoAssociado,
  Parcela,
} from './types';

const PARTICULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

export type ConfiancaConciliacao = 'alta' | 'media' | 'baixa' | 'ambigua' | 'sem_match';

export interface PagadorExtraido {
  cpfCnpj: string;
  nomePagador: string;
}

export interface CandidatoConciliacao {
  matricula: string;
  nomeLiterario: string;
  nomeCivil: string;
  score: number;
  criterio: string;
}

export interface PlanoCreditoSugerido {
  valor: number;
  origem: OrigemCreditoAssociado;
}

export interface PlanoAplicacaoConciliacao {
  acao: 'vincular_existente' | 'baixar_fifo';
  parcelasExistentes: Parcela[];
  alocacoes: AlocacaoFIFOItem[];
  excedenteCentavos: number;
  credito?: PlanoCreditoSugerido;
}

export interface SugestaoConciliacao {
  lancamento: Lancamento;
  nomePagador: string;
  cpfCnpj: string;
  candidatos: CandidatoConciliacao[];
  confianca: ConfiancaConciliacao;
  matriculaSugerida?: string;
  plano?: PlanoAplicacaoConciliacao;
  exigeRevisao: boolean;
}

export interface ResultadoSugestaoConciliacao {
  sugestoes: SugestaoConciliacao[];
  jaVinculados: number;
  semNomePagador: number;
}

export interface OpcoesSugestaoConciliacao {
  exercicioInicial?: number;
  categorias?: string[];
}

export function normalizarCpfCnpj(raw: string | undefined): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length > 11 && digits.length <= 14) {
    const semZeros = digits.replace(/^0+/, '');
    if (semZeros.length <= 11) {
      return digits.slice(-11);
    }
  }
  return digits;
}

function limparNomeBanco(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/(?:\.{2,}|…)+\s*$/g, '')
    .trim();
}

/**
 * Lê o padrão DD/MM HH:MM <11-14 dígitos> <NOME> no histórico bancário (extrato BB),
 * devolve o CPF/CNPJ (sem zeros à esquerda quando tiver 11 dígitos) e o nome sem ... ou … no fim.
 */
export function extrairPagadorDoHistorico(historico: string): PagadorExtraido {
  if (!historico) return { cpfCnpj: '', nomePagador: '' };
  const match = historico.match(/\b\d{2}\/\d{2}\s+\d{2}:\d{2}\s+(\d{11,14})\s+(.+?)\s*$/);
  if (!match) return { cpfCnpj: '', nomePagador: '' };

  const rawDoc = match[1];
  const cpfCnpj = normalizarCpfCnpj(rawDoc);
  const nomePagador = limparNomeBanco(match[2]);
  return { cpfCnpj, nomePagador };
}

function tokensInformativos(norm: string): string[] {
  return norm
    .split(' ')
    .filter((t) => t.length > 0 && !PARTICULAS.has(t));
}

/**
 * Pontua correspondência de nome truncado do extrato BB (~14–20 caracteres)
 * contra o nome completo (civil ou literário) do associado.
 */
export function scorePrefixoTruncado(nomeBanco: string, nomeCompleto: string): number {
  const b = normalizeName(limparNomeBanco(nomeBanco));
  const c = normalizeName(nomeCompleto);
  if (!b || !c) return 0;

  const bTokens = b.split(' ').filter(Boolean);
  const bInfo = tokensInformativos(b);
  if (bInfo.length === 0) return 0;

  // 1) Prefixo literal
  if (c.startsWith(b)) {
    // Evita falso positivo de 1 palavra curta sendo prefixo de outro nome (ex.: "ana" em "anabela")
    const prefixoSeguro =
      bTokens.length >= 2 || c === b || c.startsWith(`${b} `) || b.length >= 10;
    if (prefixoSeguro) {
      if (bInfo.length >= 2) return 1;
      return 0.8;
    }
  }

  // 2) Tokens informativos em ordem (pulando partículas), primeiro nome igual,
  //    último token pode ser parcial e letra isolada vale como abreviação (ex.: "James Jorge B. Flores")
  const cInfo = tokensInformativos(c);
  if (bInfo.length >= 2 && cInfo.length >= bInfo.length && bInfo[0] === cInfo[0]) {
    let ci = 1;
    let matchedAll = true;
    for (let bi = 1; bi < bInfo.length; bi++) {
      const token = bInfo[bi];
      const isUltimo = bi === bInfo.length - 1;
      const isAbreviacao = token.length === 1;
      let found = false;
      while (ci < cInfo.length) {
        const candToken = cInfo[ci];
        ci++;
        if (isUltimo || isAbreviacao ? candToken.startsWith(token) : candToken === token) {
          found = true;
          break;
        }
      }
      if (!found) {
        matchedAll = false;
        break;
      }
    }
    if (matchedAll) return 0.85;
  }

  return 0;
}

/**
 * Coeficiente de Dice por bigramas de caracteres (último recurso de conciliação).
 */
export function similaridadeDice(a: string, b: string): number {
  const na = normalizeName(limparNomeBanco(a));
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length < 2 || nb.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < na.length - 1; i++) {
    const bg = na.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }

  let intersecao = 0;
  for (let i = 0; i < nb.length - 1; i++) {
    const bg = nb.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      intersecao++;
      bigramsA.set(bg, count - 1);
    }
  }

  return (2 * intersecao) / (na.length - 1 + (nb.length - 1));
}

/**
 * Pontua associados candidatos para um pagador do extrato (ignora anonimizados).
 */
export function pontuarCandidatos(
  nomePagador: string,
  cpf: string,
  associados: Associado[]
): CandidatoConciliacao[] {
  const cpfLimpo = normalizarCpfCnpj(cpf);
  const nomeLimpo = limparNomeBanco(nomePagador);
  const nomeNorm = normalizeName(nomeLimpo);

  const candidatos: CandidatoConciliacao[] = [];

  for (const assoc of associados) {
    if (assoc.anonimizado) continue;

    let bestScore = 0;
    let bestCriterio = '';

    // 1) CPF idêntico ao cadastro = 1
    if (cpfLimpo) {
      const cpfAssoc = normalizarCpfCnpj(assoc.cpf);
      if (cpfAssoc && cpfAssoc === cpfLimpo) {
        bestScore = 1;
        bestCriterio = 'CPF idêntico';
      }
    }

    // 2) Alias já confirmado = 0.99
    if (bestScore < 0.99 && nomeNorm && Array.isArray(assoc.aliases)) {
      const hasAlias = assoc.aliases.some(
        (al) => normalizeName(limparNomeBanco(al)) === nomeNorm
      );
      if (hasAlias) {
        bestScore = 0.99;
        bestCriterio = 'Alias confirmado';
      }
    }

    // 3) Prefixo truncado (nome civil ou literário)
    if (bestScore < 1 && nomeNorm) {
      const sCivil = scorePrefixoTruncado(nomeLimpo, assoc.nomeCivil);
      const sLit = scorePrefixoTruncado(nomeLimpo, assoc.nomeLiterario);
      const sPrefixo = Math.max(sCivil, sLit);
      if (sPrefixo > bestScore) {
        bestScore = sPrefixo;
        if (sPrefixo >= 1) bestCriterio = 'Prefixo do nome';
        else if (sPrefixo >= 0.85) bestCriterio = 'Tokens em ordem';
        else bestCriterio = 'Prefixo parcial';
      }
    }

    // 4) Dice (último recurso): compara com o nome cortado no mesmo comprimento, entra se >= 0.75, max 0.7
    if (bestScore === 0 && nomeNorm.length >= 4) {
      const civilCortado = normalizeName(assoc.nomeCivil).slice(0, nomeNorm.length);
      const litCortado = normalizeName(assoc.nomeLiterario).slice(0, nomeNorm.length);
      const dice = Math.max(
        similaridadeDice(nomeNorm, civilCortado),
        similaridadeDice(nomeNorm, litCortado)
      );
      if (dice >= 0.75) {
        bestScore = Math.min(0.7, Number((dice * 0.7).toFixed(4)));
        bestCriterio = 'Similaridade (Dice)';
      }
    }

    if (bestScore > 0) {
      candidatos.push({
        matricula: assoc.matricula,
        nomeLiterario: assoc.nomeLiterario || assoc.nomeCivil,
        nomeCivil: assoc.nomeCivil,
        score: bestScore,
        criterio: bestCriterio,
      });
    }
  }

  candidatos.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.nomeLiterario.localeCompare(b.nomeLiterario, 'pt-BR');
  });

  return candidatos;
}

export function classificarConfianca(candidatos: CandidatoConciliacao[]): ConfiancaConciliacao {
  if (candidatos.length === 0) return 'sem_match';
  if (candidatos.length >= 2 && candidatos[0].score - candidatos[1].score < 0.1) {
    return 'ambigua';
  }
  if (candidatos[0].score >= 0.99) return 'alta';
  if (candidatos[0].score >= 0.8) return 'media';
  return 'baixa';
}

export function lancamentoJaVinculado(
  l: Lancamento,
  parcelas: Parcela[],
  creditos: CreditoAssociado[] = []
): boolean {
  if (l.origem === 'Baixa de parcela' || l.origem === 'Estorno') {
    return true;
  }
  if (l.parcelaId && parcelas.some((p) => p.id === l.parcelaId)) {
    return true;
  }
  if (parcelas.some((p) => p.lancamentoCaixaId === l.id)) {
    return true;
  }
  return creditos.some((c) => c.lancamentoId === l.id);
}

/**
 * Procura parcelas Pagas do associado, sem lancamentoCaixaId, no mesmo mês (YYYY-MM),
 * cuja soma (agrupada por data) ou valor único seja igual a l.valor.
 */
export function encontrarBaixasSemLancamento(
  matricula: string,
  l: Lancamento,
  parcelas: Parcela[],
  reservadas: Set<string> = new Set()
): Parcela[] {
  const mesLanc = l.data.slice(0, 7);
  const elegiveis = parcelas.filter(
    (p) =>
      p.matricula === matricula &&
      p.status === 'Paga' &&
      !p.lancamentoCaixaId &&
      !reservadas.has(p.id) &&
      Boolean(p.dataPagamento) &&
      p.dataPagamento.slice(0, 7) === mesLanc
  );

  if (elegiveis.length === 0) return [];

  // 1) Parcela única com valor exato (prioriza mesma data de pagamento)
  const exataMesmaData = elegiveis.find(
    (p) => p.dataPagamento === l.data && p.valorPago === l.valor
  );
  if (exataMesmaData) return [exataMesmaData];

  const exataMesmoMes = elegiveis.find((p) => p.valorPago === l.valor);
  if (exataMesmoMes) return [exataMesmoMes];

  // 2) Soma agrupada por dataPagamento igual a l.valor
  const porData = new Map<string, Parcela[]>();
  for (const p of elegiveis) {
    const arr = porData.get(p.dataPagamento) || [];
    arr.push(p);
    porData.set(p.dataPagamento, arr);
  }

  const grupoMesmaData = porData.get(l.data);
  if (grupoMesmaData && grupoMesmaData.reduce((acc, p) => acc + p.valorPago, 0) === l.valor) {
    return grupoMesmaData;
  }

  for (const [, grupo] of porData.entries()) {
    if (grupo.reduce((acc, p) => acc + p.valorPago, 0) === l.valor) {
      return grupo;
    }
  }

  return [];
}

/**
 * Planeja a aplicação de um lançamento de caixa na ficha financeira de um associado.
 * - Se já houver baixa sem lançamento no mesmo mês/valor: 'vincular_existente' (evita dupla contagem).
 * - Caso contrário: 'baixar_fifo' nas anuidades abertas (do exercício mais antigo ao mais novo).
 * - Qualquer sobra (1º ano devido R$ 0, sem anuidade gerada ou excedente acima do saldo) vira
 *   sugestão de crédito pendente (nunca altera valorDevido nem aplica automaticamente).
 */
export function planejarAplicacao(
  l: Lancamento,
  matricula: string,
  anuidades: Anuidade[],
  parcelas: Parcela[],
  reservadas: Set<string> = new Set(),
  associados?: Associado[]
): PlanoAplicacaoConciliacao {
  const existentes = encontrarBaixasSemLancamento(matricula, l, parcelas, reservadas);
  if (existentes.length > 0) {
    return {
      acao: 'vincular_existente',
      parcelasExistentes: existentes,
      alocacoes: [],
      excedenteCentavos: 0,
    };
  }

  const anuidadesAssoc = anuidades.filter((a) => a.matricula === matricula);
  const fifo = alocarPagamentoFIFO(l.valor, anuidadesAssoc);

  let credito: PlanoCreditoSugerido | undefined;
  if (fifo.excedenteCentavos > 0) {
    const associado = associados?.find((a) => a.matricula === matricula);
    const origem = classificarOrigemCredito({
      associado,
      anuidadesAssociado: anuidadesAssoc,
      dataPagamento: l.data,
    });
    credito = {
      valor: fifo.excedenteCentavos,
      origem,
    };
  }

  return {
    acao: 'baixar_fifo',
    parcelasExistentes: [],
    alocacoes: fifo.alocacoes,
    excedenteCentavos: fifo.excedenteCentavos,
    ...(credito ? { credito } : {}),
  };
}

/**
 * Gera sugestões de conciliação Caixa Geral × Ficha Financeira sem aplicar nada automaticamente.
 * Simula a atualização de saldo somente para sugestões de confiança alta, evitando que dois Pix
 * do mesmo associado apontem para a mesma anuidade.
 */
export function sugerirConciliacaoAnuidades(
  lancamentos: Lancamento[],
  associados: Associado[],
  anuidades: Anuidade[],
  parcelas: Parcela[],
  opcoes: OpcoesSugestaoConciliacao = {},
  creditos: CreditoAssociado[] = []
): ResultadoSugestaoConciliacao {
  const exercicioInicial = opcoes.exercicioInicial ?? 2024;
  const categoriasNorm = new Set(
    (opcoes.categorias ?? ['Anuidade']).map((c) => normalizeName(c))
  );

  const entradasOrdenadas = lancamentos
    .filter(
      (l) =>
        l.tipo === 'Entrada' &&
        categoriasNorm.has(normalizeName(l.categoria)) &&
        Number(l.data.slice(0, 4)) >= exercicioInicial
    )
    .sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id));

  let jaVinculados = 0;
  let semNomePagador = 0;
  const sugestoes: SugestaoConciliacao[] = [];

  const anuidadesSimMap = new Map<string, Anuidade>(
    anuidades.map((a) => [a.id, { ...a }])
  );
  const parcelasReservadas = new Set<string>();

  for (const l of entradasOrdenadas) {
    if (lancamentoJaVinculado(l, parcelas, creditos)) {
      jaVinculados++;
      continue;
    }

    const extraido = extrairPagadorDoHistorico(l.historico);
    const nomePagador = limparNomeBanco(l.nomeContraparte || '') || extraido.nomePagador;
    const cpfCnpj = normalizarCpfCnpj(l.cpfCnpjContraparte) || extraido.cpfCnpj;

    if (!nomePagador && !cpfCnpj) {
      semNomePagador++;
      continue;
    }

    const candidatosTodos = pontuarCandidatos(nomePagador, cpfCnpj, associados);
    const confianca = classificarConfianca(candidatosTodos);
    const candidatos = candidatosTodos.slice(0, 5);
    const matriculaSugerida =
      confianca === 'alta' || confianca === 'media' || confianca === 'baixa'
        ? candidatos[0]?.matricula
        : undefined;

    let plano: PlanoAplicacaoConciliacao | undefined;
    if (matriculaSugerida) {
      plano = planejarAplicacao(
        l,
        matriculaSugerida,
        Array.from(anuidadesSimMap.values()),
        parcelas,
        parcelasReservadas,
        associados
      );

      // Simula apenas para sugestões de confiança alta
      if (confianca === 'alta') {
        if (plano.acao === 'vincular_existente') {
          for (const p of plano.parcelasExistentes) {
            parcelasReservadas.add(p.id);
          }
        } else {
          for (const aloc of plano.alocacoes) {
            const simAn = anuidadesSimMap.get(aloc.anuidadeId);
            if (simAn) {
              simAn.valorPago = aloc.novoValorPago;
              simAn.saldo = aloc.novoSaldo;
            }
          }
        }
      }
    }

    sugestoes.push({
      lancamento: l,
      nomePagador,
      cpfCnpj,
      candidatos,
      confianca,
      matriculaSugerida,
      plano,
      exigeRevisao: confianca !== 'alta',
    });
  }

  return {
    sugestoes,
    jaVinculados,
    semNomePagador,
  };
}
