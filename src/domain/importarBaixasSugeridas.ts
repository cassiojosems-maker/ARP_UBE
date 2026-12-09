import {
  encontrarBaixasSemLancamento,
  normalizarCpfCnpj,
  planejarAplicacao,
  PlanoAplicacaoConciliacao,
  pontuarCandidatos,
  CandidatoConciliacao,
} from './conciliacaoAnuidades';
import { gerarIdCredito } from './creditoRules';
import {
  formatBRL,
  formatDateBR,
  normalizeName,
  parseDateToISO,
  parseValorBR,
  sanitizeId,
} from './formatters';
import {
  Anuidade,
  Associado,
  CreditoAssociado,
  Lancamento,
  Parcela,
} from './types';

export type GrupoAcaoBaixaSugerida =
  | 'BAIXAR'
  | 'CREDITO'
  | 'REVISAR'
  | 'CADASTRAR/IDENTIFICAR'
  | 'CLASSIFICAR';

export interface LinhaPagamentoIdentificadoCSV {
  idPagamento: string;
  data: string; // YYYY-MM-DD
  valorCentavos: number;
  documento: string;
  origem: string; // 'planilha' | 'extrato' | 'extrato+planilha' | ...
  tipoReceita: string;
  nomePagador: string;
  matricula: string;
  nomeAssociado: string;
  confianca: string; // 'alta' | 'media' | 'baixa' | 'ambigua' | 'sem_match' | ''
  criterio: string;
  candidatos: string;
  alocacaoSugerida: string;
  excedenteCentavos: number;
  acaoRaw: string;
  grupoAcao: GrupoAcaoBaixaSugerida;
}

export type StatusAvaliacaoBaixa =
  | 'aplicavel_baixa'
  | 'aplicavel_vinculo'
  | 'aplicavel_credito'
  | 'ja_aplicado'
  | 'ja_baixado_equivalente'
  | 'somente_lista'
  | 'recusado';

export interface ItemAvaliadoBaixaSugerida {
  linha: LinhaPagamentoIdentificadoCSV;
  status: StatusAvaliacaoBaixa;
  podeAplicarEmLote: boolean;
  motivo: string;
  lancamentoCaixaExistente?: Lancamento;
  plano?: PlanoAplicacaoConciliacao;
  parcelasIdsPrevistas: string[];
  creditoIdPrevisto?: string;
}

export interface ResumoAvaliacaoLoteBaixas {
  itens: ItemAvaliadoBaixaSugerida[];
  porGrupo: Record<GrupoAcaoBaixaSugerida, ItemAvaliadoBaixaSugerida[]>;
  totalAplicaveisBaixa: number;
  totalAplicaveisVinculo: number;
  totalAplicaveisCredito: number;
  totalJaAplicados: number;
  totalSomenteLista: number;
  valorTotalAplicavelCentavos: number;
}

export interface CandidatoNovoAssociadoCSV {
  idCandidato: string;
  nomeProvisorio: string;
  nomesEncontrados: string;
  pagamentosResumo: string;
  pagamentosParseados: {
    data: string;
    valorCentavos: number;
    origem: string;
    documento: string;
  }[];
  totalPagoCentavos: number;
  primeiroPagamento: string; // YYYY-MM-DD
  dataFiliacaoProvisoria: string; // YYYY-MM-DD
  regraProvavel: string;
  hipotese: string;
  possivelDuplicado: string;
  camposFaltantes: string;
  acaoSugerida: string;
  naoCriarPorSugestao: boolean;
  candidatosDuplicadosLive: CandidatoConciliacao[];
}

/**
 * Decodifica ArrayBuffer tentando UTF-8 estrito e recuando para Windows-1252 se houver bytes inválidos.
 */
export function decodeTextBufferAuto(buffer: BufferSource): string {
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return utf8;
  } catch {
    try {
      return new TextDecoder('windows-1252').decode(buffer);
    } catch {
      return new TextDecoder('utf-8').decode(buffer);
    }
  }
}

/**
 * Parser genérico RFC-4180 que detecta separador (';' ou '\t') e suporta CR, LF, CRLF e BOM.
 */
export function parseDelimitedAuto(rawText: string, forceDelimiter?: ';' | '\t'): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const firstLineBreak = text.search(/[\r\n]/);
  const firstLine = firstLineBreak >= 0 ? text.slice(0, firstLineBreak) : text;
  const delimiter: ';' | '\t' =
    forceDelimiter ||
    ((firstLine.match(/\t/g) || []).length > (firstLine.match(/;/g) || []).length ? '\t' : ';');

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function parseValorFlexCentavos(raw: string): number {
  const s = (raw || '').trim();
  if (!s) return 0;
  // Formato decimal com ponto (ex.: "150.00" ou "300") sem vírgula
  if (/^-?\d+(?:\.\d{1,2})?$/.test(s)) {
    return Math.round(Math.abs(Number(s)) * 100);
  }
  return Math.max(0, parseValorBR(s).centavos);
}

export function classificarGrupoAcao(acaoRaw: string): GrupoAcaoBaixaSugerida {
  const norm = normalizeName(acaoRaw);
  if (norm === 'baixar') return 'BAIXAR';
  if (norm.startsWith('credito')) return 'CREDITO';
  if (norm.includes('cadastrar') || norm.includes('identificar')) return 'CADASTRAR/IDENTIFICAR';
  if (norm.includes('classificar')) return 'CLASSIFICAR';
  return 'REVISAR';
}

export function gerarIdParcelaImportada(idPagamento: string, exercicio: number): string {
  const sane = sanitizeId(idPagamento);
  return sanitizeId(`imp_${sane}_${exercicio}`).slice(0, 128);
}

export function parsePagamentosIdentificadosCSV(
  rawText: string
): LinhaPagamentoIdentificadoCSV[] {
  const matrix = parseDelimitedAuto(rawText, ';');
  if (matrix.length < 2) return [];

  const headers = matrix[0].map((h) => normalizeName(h).replace(/\s+/g, '_'));
  const col = (name: string, fallback: number) => {
    const idx = headers.indexOf(name);
    return idx >= 0 ? idx : fallback;
  };

  const iId = col('id_pagamento', 0);
  const iData = col('data', 1);
  const iValor = col('valor', 2);
  const iDoc = col('documento', 3);
  const iOrigem = col('origem', 4);
  const iTipo = col('tipo_receita', 5);
  const iPagador = col('nome_pagador', 6);
  const iMat = col('matricula', 7);
  const iNomeAssoc = col('nome_associado', 8);
  const iConf = col('confianca', 9);
  const iCrit = col('criterio', 10);
  const iCand = col('candidatos', 11);
  const iAloc = col('alocacao_sugerida', 12);
  const iExc = col('excedente', 13);
  const iAcao = col('acao', 14);

  const linhas: LinhaPagamentoIdentificadoCSV[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    const idPagamento = (row[iId] || '').trim();
    const dataRaw = (row[iData] || '').trim();
    const data = parseDateToISO(dataRaw) || dataRaw;
    const valorCentavos = parseValorFlexCentavos(row[iValor] || '');
    if (!idPagamento || !data || valorCentavos <= 0) continue;

    const acaoRaw = (row[iAcao] || '').trim() || 'REVISAR';
    linhas.push({
      idPagamento,
      data,
      valorCentavos,
      documento: (row[iDoc] || '').trim(),
      origem: (row[iOrigem] || '').trim(),
      tipoReceita: (row[iTipo] || '').trim(),
      nomePagador: (row[iPagador] || '').trim(),
      matricula: (row[iMat] || '').trim(),
      nomeAssociado: (row[iNomeAssoc] || '').trim(),
      confianca: (row[iConf] || '').trim().toLowerCase(),
      criterio: (row[iCrit] || '').trim(),
      candidatos: (row[iCand] || '').trim(),
      alocacaoSugerida: (row[iAloc] || '').trim(),
      excedenteCentavos: parseValorFlexCentavos(row[iExc] || ''),
      acaoRaw,
      grupoAcao: classificarGrupoAcao(acaoRaw),
    });
  }

  return linhas;
}

const normDoc = (d: string | undefined) => (d || '').replace(/[.\s\-/]/g, '').trim();

export function encontrarLancamentoEquivalente(
  linha: Pick<LinhaPagamentoIdentificadoCSV, 'data' | 'valorCentavos' | 'documento'>,
  lancamentos: Lancamento[]
): Lancamento | undefined {
  const docLimpo = normDoc(linha.documento);
  if (!docLimpo) return undefined;
  return lancamentos.find(
    (l) =>
      l.tipo === 'Entrada' &&
      l.data === linha.data &&
      l.valor === linha.valorCentavos &&
      normDoc(l.documento) === docLimpo
  );
}

/**
 * Recalcula TODAS as linhas de pagamentos_anuidade_identificados.csv contra o estado atual
 * (anuidades, parcelas, creditos, lancamentos, associados) usando planejarAplicacao.
 * A coluna alocacao_sugerida do CSV é apenas referência.
 */
export function avaliarLoteBaixasSugeridas(params: {
  linhas: LinhaPagamentoIdentificadoCSV[];
  associados: Associado[];
  anuidades: Anuidade[];
  parcelas: Parcela[];
  creditos: CreditoAssociado[];
  lancamentos: Lancamento[];
}): ResumoAvaliacaoLoteBaixas {
  const { linhas, associados, anuidades, parcelas, creditos, lancamentos } = params;

  const anuidadesSimMap = new Map<string, Anuidade>(anuidades.map((a) => [a.id, { ...a }]));
  const parcelasReservadas = new Set<string>();
  const creditosIdsExistentes = new Set(creditos.map((c) => c.id));
  const lancamentosComCredito = new Set(
    creditos.filter((c) => c.lancamentoId).map((c) => c.lancamentoId!)
  );

  const itens: ItemAvaliadoBaixaSugerida[] = [];
  const porGrupo: Record<GrupoAcaoBaixaSugerida, ItemAvaliadoBaixaSugerida[]> = {
    BAIXAR: [],
    CREDITO: [],
    REVISAR: [],
    'CADASTRAR/IDENTIFICAR': [],
    CLASSIFICAR: [],
  };

  let totalAplicaveisBaixa = 0;
  let totalAplicaveisVinculo = 0;
  let totalAplicaveisCredito = 0;
  let totalJaAplicados = 0;
  let totalSomenteLista = 0;
  let valorTotalAplicavelCentavos = 0;

  // Ordenar por data para simular FIFO de forma determinística
  const ordenadas = [...linhas].sort(
    (a, b) => a.data.localeCompare(b.data) || a.idPagamento.localeCompare(b.idPagamento)
  );

  for (const linha of ordenadas) {
    const idSane = sanitizeId(linha.idPagamento);
    const credId = gerarIdCredito(linha.idPagamento);
    const lancExistente = encontrarLancamentoEquivalente(linha, lancamentos);

    // 1. Checagem de idempotência (reimportação do mesmo CSV)
    const jaTemParcelaImp = parcelas.some((p) => p.id.startsWith(`imp_${idSane}_`));
    const jaTemCreditoImp = creditosIdsExistentes.has(credId);
    const jaTemLancVinculado = Boolean(
      lancExistente &&
        (parcelas.some((p) => p.lancamentoCaixaId === lancExistente.id) ||
          lancamentosComCredito.has(lancExistente.id))
    );

    if (jaTemParcelaImp || jaTemCreditoImp || jaTemLancVinculado) {
      const item: ItemAvaliadoBaixaSugerida = {
        linha,
        status: 'ja_aplicado',
        podeAplicarEmLote: false,
        motivo: jaTemParcelaImp
          ? 'Já aplicado anteriormente (parcela imp_* existente).'
          : jaTemCreditoImp
          ? 'Já aplicado anteriormente (crédito cred_* existente).'
          : 'Lançamento de caixa correspondente já vinculado à ficha ou a crédito.',
        lancamentoCaixaExistente: lancExistente,
        parcelasIdsPrevistas: [],
      };
      itens.push(item);
      porGrupo[linha.grupoAcao].push(item);
      totalJaAplicados++;
      continue;
    }

    // 2. Grupos apenas informativos (REVISAR, CADASTRAR/IDENTIFICAR, CLASSIFICAR)
    if (
      linha.grupoAcao === 'REVISAR' ||
      linha.grupoAcao === 'CADASTRAR/IDENTIFICAR' ||
      linha.grupoAcao === 'CLASSIFICAR'
    ) {
      const item: ItemAvaliadoBaixaSugerida = {
        linha,
        status: 'somente_lista',
        podeAplicarEmLote: false,
        motivo:
          linha.grupoAcao === 'CADASTRAR/IDENTIFICAR'
            ? 'Associado não localizado — criar ficha (E2) ou vincular na conciliação (D3).'
            : linha.grupoAcao === 'CLASSIFICAR'
            ? 'Verificar se é Anuidade ou Venda no Livro Caixa antes de baixar.'
            : 'Requer revisão manual na fila de conciliação (D3).',
        lancamentoCaixaExistente: lancExistente,
        parcelasIdsPrevistas: [],
      };
      itens.push(item);
      porGrupo[linha.grupoAcao].push(item);
      totalSomenteLista++;
      continue;
    }

    // 3. Validação de elegibilidade para lote (BAIXAR só com confiança alta; CREDITO exige matrícula)
    if (linha.grupoAcao === 'BAIXAR' && linha.confianca !== 'alta') {
      const item: ItemAvaliadoBaixaSugerida = {
        linha,
        status: 'somente_lista',
        podeAplicarEmLote: false,
        motivo: `Confiança "${linha.confianca || 'indefinida'}": apenas confiança alta pode ser aplicada em lote.`,
        lancamentoCaixaExistente: lancExistente,
        parcelasIdsPrevistas: [],
      };
      itens.push(item);
      porGrupo[linha.grupoAcao].push(item);
      totalSomenteLista++;
      continue;
    }

    const assoc = associados.find((a) => a.matricula === linha.matricula);
    if (!assoc) {
      const item: ItemAvaliadoBaixaSugerida = {
        linha,
        status: 'recusado',
        podeAplicarEmLote: false,
        motivo: `Matrícula "${linha.matricula || 'vazia'}" não encontrada no cadastro atual.`,
        lancamentoCaixaExistente: lancExistente,
        parcelasIdsPrevistas: [],
      };
      itens.push(item);
      porGrupo[linha.grupoAcao].push(item);
      continue;
    }

    // Montar lançamento sintético para planejarAplicacao (nunca será salvo se origem for só 'planilha')
    const lancSintetico: Lancamento = lancExistente || {
      id: `sint_${idSane}`,
      data: linha.data,
      tipo: 'Entrada',
      conta: 'Conta Corrente BB',
      categoria: 'Anuidade',
      centroCusto: 'Institucional',
      historico: `${linha.origem} — ${linha.nomePagador}`,
      documento: linha.documento,
      valor: linha.valorCentavos,
      conciliado: false,
      origem: 'Import extrato',
    };

    const plano = planejarAplicacao(
      lancSintetico,
      assoc.matricula,
      Array.from(anuidadesSimMap.values()),
      parcelas,
      parcelasReservadas,
      associados
    );

    if (plano.acao === 'vincular_existente') {
      for (const p of plano.parcelasExistentes) parcelasReservadas.add(p.id);
      if (lancExistente) {
        const item: ItemAvaliadoBaixaSugerida = {
          linha,
          status: 'aplicavel_vinculo',
          podeAplicarEmLote: true,
          motivo: `Vincular à baixa existente (${plano.parcelasExistentes.map((p) => p.id).join(', ')}) sem duplicar.`,
          lancamentoCaixaExistente: lancExistente,
          plano,
          parcelasIdsPrevistas: plano.parcelasExistentes.map((p) => p.id),
        };
        itens.push(item);
        porGrupo[linha.grupoAcao].push(item);
        totalAplicaveisVinculo++;
      } else {
        // Já existe parcela equivalente no mesmo mês/valor e não há lançamento novo para vincular
        const item: ItemAvaliadoBaixaSugerida = {
          linha,
          status: 'ja_baixado_equivalente',
          podeAplicarEmLote: false,
          motivo: `Baixa equivalente já existe na ficha (${plano.parcelasExistentes.map((p) => p.id).join(', ')}). Ignorado para não duplicar.`,
          plano,
          parcelasIdsPrevistas: plano.parcelasExistentes.map((p) => p.id),
        };
        itens.push(item);
        porGrupo[linha.grupoAcao].push(item);
        totalJaAplicados++;
      }
      continue;
    }

    // Também checar baixa equivalente já vinculada (ex.: ext2026_* já com lancamentoCaixaId diferente)
    const mesLinha = linha.data.slice(0, 7);
    const parcelaEquivalenteJaVinculada = parcelas.find(
      (p) =>
        p.matricula === assoc.matricula &&
        p.status === 'Paga' &&
        p.valorPago === linha.valorCentavos &&
        p.dataPagamento.slice(0, 7) === mesLinha &&
        !parcelasReservadas.has(p.id)
    );
    if (parcelaEquivalenteJaVinculada) {
      parcelasReservadas.add(parcelaEquivalenteJaVinculada.id);
      const item: ItemAvaliadoBaixaSugerida = {
        linha,
        status: 'ja_baixado_equivalente',
        podeAplicarEmLote: false,
        motivo: `Baixa equivalente já lançada (${parcelaEquivalenteJaVinculada.id} em ${formatDateBR(parcelaEquivalenteJaVinculada.dataPagamento)}). Ignorado.`,
        lancamentoCaixaExistente: lancExistente,
        parcelasIdsPrevistas: [parcelaEquivalenteJaVinculada.id],
      };
      itens.push(item);
      porGrupo[linha.grupoAcao].push(item);
      totalJaAplicados++;
      continue;
    }

    // Simular baixa FIFO nas anuidades em aberto
    for (const aloc of plano.alocacoes) {
      const simAn = anuidadesSimMap.get(aloc.anuidadeId);
      if (simAn) {
        simAn.valorPago = aloc.novoValorPago;
        simAn.saldo = aloc.novoSaldo;
      }
    }

    const temBaixa = plano.alocacoes.length > 0;
    const temCredito = Boolean(plano.credito && plano.credito.valor > 0);
    const parcelasPrevistas = plano.alocacoes.map((a) =>
      gerarIdParcelaImportada(linha.idPagamento, a.exercicio)
    );

    if (temBaixa) {
      const descAloc = plano.alocacoes
        .map((a) => `${a.exercicio}: ${formatBRL(a.valorAlocado)}`)
        .join(', ');
      const descCred = temCredito
        ? ` + crédito ${formatBRL(plano.credito!.valor)} (${plano.credito!.origem})`
        : '';
      const item: ItemAvaliadoBaixaSugerida = {
        linha,
        status: 'aplicavel_baixa',
        podeAplicarEmLote: true,
        motivo: `Baixa FIFO (${descAloc})${descCred}`,
        lancamentoCaixaExistente: lancExistente,
        plano,
        parcelasIdsPrevistas: parcelasPrevistas,
        creditoIdPrevisto: temCredito ? credId : undefined,
      };
      itens.push(item);
      porGrupo[linha.grupoAcao].push(item);
      totalAplicaveisBaixa++;
      if (temCredito) totalAplicaveisCredito++;
      valorTotalAplicavelCentavos += linha.valorCentavos;
    } else if (temCredito) {
      const item: ItemAvaliadoBaixaSugerida = {
        linha,
        status: 'aplicavel_credito',
        podeAplicarEmLote: true,
        motivo: `Sem anuidade aberta — vira crédito pendente ${formatBRL(plano.credito!.valor)} (${plano.credito!.origem}).`,
        lancamentoCaixaExistente: lancExistente,
        plano,
        parcelasIdsPrevistas: [],
        creditoIdPrevisto: credId,
      };
      itens.push(item);
      porGrupo[linha.grupoAcao].push(item);
      totalAplicaveisCredito++;
      valorTotalAplicavelCentavos += linha.valorCentavos;
    } else {
      const item: ItemAvaliadoBaixaSugerida = {
        linha,
        status: 'recusado',
        podeAplicarEmLote: false,
        motivo: 'Sem alocação ou crédito aplicável.',
        lancamentoCaixaExistente: lancExistente,
        plano,
        parcelasIdsPrevistas: [],
      };
      itens.push(item);
      porGrupo[linha.grupoAcao].push(item);
    }
  }

  return {
    itens,
    porGrupo,
    totalAplicaveisBaixa,
    totalAplicaveisVinculo,
    totalAplicaveisCredito,
    totalJaAplicados,
    totalSomenteLista,
    valorTotalAplicavelCentavos,
  };
}

function parsePagamentosResumoCandidato(resumo: string): {
  data: string;
  valorCentavos: number;
  origem: string;
  documento: string;
}[] {
  if (!resumo.trim()) return [];
  const partes = resumo.split(';').map((s) => s.trim()).filter(Boolean);
  const res: { data: string; valorCentavos: number; origem: string; documento: string }[] = [];
  for (const p of partes) {
    const m = p.match(
      /^(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})\s+([\d.,]+)\s+([^\s]+)(?:\s+doc\s+([0-9.\-/]+))?/i
    );
    if (!m) continue;
    const data = parseDateToISO(m[1]) || m[1];
    const valorCentavos = parseValorFlexCentavos(m[2]);
    if (valorCentavos <= 0) continue;
    res.push({
      data,
      valorCentavos,
      origem: m[3] || 'planilha',
      documento: (m[4] || '').trim(),
    });
  }
  return res;
}

/**
 * Parser de novos_associados_candidatos.csv (suporta delimitador ';' ou '\t', UTF-8 ou Windows-1252).
 * Já executa checagem de duplicados ao vivo via pontuarCandidatos(score >= 0.5).
 */
export function parseNovosAssociadosCandidatosCSV(
  rawText: string,
  associadosAtuais: Associado[]
): CandidatoNovoAssociadoCSV[] {
  const matrix = parseDelimitedAuto(rawText);
  if (matrix.length < 2) return [];

  const headers = matrix[0].map((h) => normalizeName(h).replace(/\s+/g, '_'));
  const colStarts = (prefix: string, fallback: number) => {
    const idx = headers.findIndex((h) => h === prefix || h.startsWith(prefix));
    return idx >= 0 ? idx : fallback;
  };

  const iId = colStarts('id_candidato', 0);
  const iNome = colStarts('nome_provisorio', 1);
  const iNomesEnc = colStarts('nomes_encontrados', 2);
  const iPags = colStarts('pagamentos', 3);
  const iTotal = colStarts('total_pago', 4);
  const iPrim = colStarts('primeiro_pagamento', 5);
  const iFil = colStarts('data_filiacao_provisoria', 6);
  const iRegra = colStarts('regra_provavel', 7);
  const iHip = colStarts('hipotese', 8);
  const iDup = colStarts('possivel_duplicado', 9);
  const iFalt = colStarts('campos_faltantes', 10);
  const iAcao = colStarts('acao_sugerida', 11);

  const lista: CandidatoNovoAssociadoCSV[] = [];

  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    const idCandidato = (row[iId] || '').trim();
    const nomeProvisorio = (row[iNome] || '').trim();
    if (!nomeProvisorio) continue;

    const pagamentosResumo = (row[iPags] || '').trim();
    const primeiroRaw = (row[iPrim] || '').trim();
    const filRaw = (row[iFil] || '').trim();
    const possivelDuplicado = (row[iDup] || '').trim();
    const acaoSugerida = (row[iAcao] || '').trim();

    const nomesEncontradosStr = (row[iNomesEnc] || '').trim();
    const duplicadosMap = new Map<string, CandidatoConciliacao>();
    for (const c of pontuarCandidatos(nomeProvisorio, '', associadosAtuais)) {
      if (c.score >= 0.5) duplicadosMap.set(c.matricula, c);
    }
    for (const aliasVar of nomesEncontradosStr.split('|').map((s) => s.trim()).filter(Boolean)) {
      for (const c of pontuarCandidatos(aliasVar, '', associadosAtuais)) {
        if (c.score >= 0.5 && !duplicadosMap.has(c.matricula)) {
          duplicadosMap.set(c.matricula, c);
        }
      }
    }
    const matsMencionadas = `${possivelDuplicado} ${acaoSugerida}`.match(/UBE-\d{4}/gi) || [];
    for (const m of matsMencionadas) {
      const matUpper = m.toUpperCase();
      if (!duplicadosMap.has(matUpper)) {
        const assoc = associadosAtuais.find((a) => a.matricula.toUpperCase() === matUpper);
        if (assoc) {
          duplicadosMap.set(assoc.matricula, {
            matricula: assoc.matricula,
            nomeLiterario: assoc.nomeLiterario,
            nomeCivil: assoc.nomeCivil,
            score: 0.9,
            criterio: 'possível duplicado indicado na planilha',
          });
        }
      }
    }
    const duplicadosLive = Array.from(duplicadosMap.values()).sort((a, b) => b.score - a.score);

    const naoCriarPorSugestao =
      normalizeName(idCandidato).includes('nao criar') ||
      normalizeName(acaoSugerida).includes('nao criar') ||
      normalizeName(acaoSugerida).includes('vincular');

    lista.push({
      idCandidato: idCandidato || `CAND-${r}`,
      nomeProvisorio,
      nomesEncontrados: (row[iNomesEnc] || '').trim(),
      pagamentosResumo,
      pagamentosParseados: parsePagamentosResumoCandidato(pagamentosResumo),
      totalPagoCentavos: parseValorFlexCentavos(row[iTotal] || ''),
      primeiroPagamento: parseDateToISO(primeiroRaw) || primeiroRaw,
      dataFiliacaoProvisoria: parseDateToISO(filRaw) || filRaw || parseDateToISO(primeiroRaw) || '',
      regraProvavel: (row[iRegra] || '').trim(),
      hipotese: (row[iHip] || '').trim(),
      possivelDuplicado,
      camposFaltantes: (row[iFalt] || '').trim(),
      acaoSugerida,
      naoCriarPorSugestao,
      candidatosDuplicadosLive: duplicadosLive,
    });
  }

  return lista;
}

/**
 * Gera a próxima matrícula UBE-XXXX livre, nunca reutilizando matrículas existentes.
 */
export function gerarProximaMatricula(associados: Associado[]): string {
  const existentes = new Set(associados.map((a) => a.matricula.toUpperCase()));
  let maxNum = 0;
  for (const a of associados) {
    const m = a.matricula.match(/^UBE-(\d+)$/i);
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  let next = maxNum + 1;
  while (existentes.has(`UBE-${String(next).padStart(4, '0')}`)) {
    next++;
  }
  return `UBE-${String(next).padStart(4, '0')}`;
}

/**
 * Monta objeto Associado pré-preenchido com selos de dados incompletos e filiação provisória.
 */
export function montarAssociadoDePagamento(params: {
  matricula: string;
  nomeCivil: string;
  nomeLiterario?: string;
  dataFiliacao: string;
  anoFiliacao?: number | null;
  regraAnuidade?: 'NOVO_2024' | 'ANTERIOR_2024' | null;
  cpf?: string;
  aliases?: string[];
  dataPagamentoOrigem?: string;
  origemPagamento?: string;
  email?: string;
  telefone?: string;
  endereco?: string;
  aniversarioDDMM?: string;
  observacoes?: string;
  nowISO?: string;
}): Associado {
  const nowISO = (params.nowISO || new Date().toISOString()).slice(0, 40);
  const anoFil =
    params.anoFiliacao ??
    (params.dataFiliacao && /^\d{4}/.test(params.dataFiliacao)
      ? Number(params.dataFiliacao.slice(0, 4))
      : null);

  const regraAnuidade =
    params.regraAnuidade ??
    (anoFil !== null ? (anoFil >= 2024 ? 'NOVO_2024' : 'ANTERIOR_2024') : '');

  const aliasesLimpos = Array.from(
    new Set((params.aliases || []).map((s) => s.trim()).filter(Boolean))
  ).slice(0, 30);

  const dataOrig = params.dataPagamentoOrigem || params.dataFiliacao || nowISO.slice(0, 10);
  const dataBR = formatDateBR(dataOrig) || dataOrig;
  const origemTxt = params.origemPagamento || 'extrato/planilha';
  const pendencia = `Ficha criada a partir de pagamento em ${dataBR} (${origemTxt}). Dados incompletos. Filiação provisória.`.slice(
    0,
    300
  );

  return {
    matricula: params.matricula.trim().slice(0, 32),
    nomeCivil: params.nomeCivil.trim().slice(0, 200),
    nomeLiterario: (params.nomeLiterario || params.nomeCivil).trim().slice(0, 200),
    aniversarioDDMM: (params.aniversarioDDMM || '').trim().slice(0, 10),
    dataFiliacao: (params.dataFiliacao || '').slice(0, 20),
    anoFiliacao: anoFil,
    regraAnuidade,
    categoria: 'Efetivo',
    status: 'Ativo',
    email: (params.email || '').trim().slice(0, 200),
    telefone: (params.telefone || '').trim().slice(0, 60),
    endereco: (params.endereco || '').trim().slice(0, 350),
    cpf: normalizarCpfCnpj(params.cpf) || undefined,
    aliases: aliasesLimpos,
    pendenciasCadastro: pendencia,
    dadosIncompletos: true,
    filiacaoProvisoria: true,
    dataFiliacaoConfirmada: false,
    observacoes: (params.observacoes || '').trim().slice(0, 1000),
    criadoEm: nowISO,
    atualizadoEm: nowISO,
  };
}
