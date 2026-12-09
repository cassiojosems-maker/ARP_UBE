import {
  Associado,
  Lancamento,
  VinculoPendente,
} from '../domain/types';
import {
  formatBRL,
  normalizeName,
  parseValorBR,
  sanitizeId,
} from '../domain/formatters';
import { parseCSVMatrix } from './csvParsers';

export interface ArquivoCaixaHistoricoInput {
  nomeArquivo: string;
  conteudo: string;
}

export type TipoAnomaliaCaixaHistorico =
  | 'data_invalida'
  | 'ano_divergente'
  | 'divergencia_total_credito'
  | 'divergencia_total_debito'
  | 'divergencia_saldo_mes'
  | 'divergencia_encadeamento'
  | 'valor_aplicacao_invalido'
  | 'coluna_extra_ignorada';

export interface AnomaliaCaixaHistorico {
  id: string;
  tipo: TipoAnomaliaCaixaHistorico;
  severidade: 'revisao' | 'alerta' | 'info';
  ano: number;
  mes: number;
  mesNome: string;
  arquivo: string;
  itemId?: string;
  valorOriginal: string;
  sugestao?: string;
  mensagem: string;
}

export interface RegistroAplicacaoInformativo {
  ano: number;
  mes: number;
  mesNome: string;
  arquivo: string;
  data: string;
  descricao: string;
  valoresBrutos: string[];
  possuiAnomaliaTexto: boolean;
}

export interface ItemCaixaHistoricoPreview {
  id: string;
  arquivo: string;
  linhaArquivo: number;
  ano: number;
  mes: number;
  mesNome: string;
  dataOriginal: string;
  dataISO: string; // vazio se data_invalida (nunca corrigido sozinho!)
  dataSugeridaISO?: string;
  requerRevisaoData: boolean;
  motivoRevisaoData?: string;
  descricao: string;
  fonteOriginal: string;
  categoriaMapeada: string;
  tipo: 'Entrada' | 'Saída';
  valorCentavos: number;
  saldoLinhaDeclaradoCentavos: number;
  saldoCorrenteCentavos: number;
  documento: string;
  isAnuidade: boolean;
  matriculaVinculada?: string;
  nomeAssociadoVinculado?: string;
  confiancaVinculo?: 'exato' | 'provavel' | 'nao encontrado';
  duplicado: boolean;
  selecionado: boolean;
}

export interface ResumoMesCaixaHistorico {
  chaveAnoMes: string; // YYYY-MM
  ano: number;
  mes: number;
  mesNome: string;
  arquivo: string;
  diretoria: string[];
  saldoAnteriorCentavos: number;
  somaDebitosCentavos: number;
  somaCreditosCentavos: number;
  saldoCalculadoCentavos: number;
  totalDebitoDeclaradoCentavos: number | null;
  totalCreditoDeclaradoCentavos: number | null;
  saldoFinalDeclaradoCentavos: number | null;
  diferencaSaldoCentavos: number;
  diferencaCreditoTotalCentavos: number;
  diferencaDebitoTotalCentavos: number;
  qtdLancamentos: number;
  linhasDescartadasSemValor: number;
  saldosAplicacao: RegistroAplicacaoInformativo[];
  encadeamentoProximoMes?: {
    proximoAnoMes: string;
    proximoMesNome: string;
    saldoAnteriorProximoCentavos: number;
    diferencaCentavos: number;
    ok: boolean;
  };
}

export interface FonteMapeamentoResumo {
  fonteOriginal: string;
  fonteNormalizada: string;
  categoriaSugerida: string;
  tipoPredominante: 'Entrada' | 'Saída';
  ocorrencias: number;
}

export interface ResultadoParseCaixaHistorico {
  arquivosIgnorados: string[];
  meses: ResumoMesCaixaHistorico[];
  itens: ItemCaixaHistoricoPreview[];
  anomalias: AnomaliaCaixaHistorico[];
  saldosAplicacao: RegistroAplicacaoInformativo[];
  fontesEncontradas: FonteMapeamentoResumo[];
  vinculosPendentesSugeridos: VinculoPendente[];
  totalLinhasDescartadasSemValor: number;
  totalDuplicados: number;
  totalAnomaliasRevisao: number;
}

const MESES_POR_NOME: Record<string, { num: number; nome: string }> = {
  janeiro: { num: 1, nome: 'Janeiro' },
  jan: { num: 1, nome: 'Janeiro' },
  fevereiro: { num: 2, nome: 'Fevereiro' },
  fev: { num: 2, nome: 'Fevereiro' },
  marco: { num: 3, nome: 'Março' },
  mar: { num: 3, nome: 'Março' },
  abril: { num: 4, nome: 'Abril' },
  abr: { num: 4, nome: 'Abril' },
  maio: { num: 5, nome: 'Maio' },
  mai: { num: 5, nome: 'Maio' },
  junho: { num: 6, nome: 'Junho' },
  jun: { num: 6, nome: 'Junho' },
  julho: { num: 7, nome: 'Julho' },
  jul: { num: 7, nome: 'Julho' },
  agosto: { num: 8, nome: 'Agosto' },
  ago: { num: 8, nome: 'Agosto' },
  setembro: { num: 9, nome: 'Setembro' },
  set: { num: 9, nome: 'Setembro' },
  outubro: { num: 10, nome: 'Outubro' },
  out: { num: 10, nome: 'Outubro' },
  novembro: { num: 11, nome: 'Novembro' },
  nov: { num: 11, nome: 'Novembro' },
  dezembro: { num: 12, nome: 'Dezembro' },
  dez: { num: 12, nome: 'Dezembro' },
};

/**
 * Tabela padrão DE → PARA (FONTE → Plano de Contas UBE-MS), editável na prévia antes de gravar.
 */
export const MAPA_FONTE_PADRAO_CAIXA_HISTORICO: Record<string, string> = {
  anuidade: 'Anuidade',
  anuidades: 'Anuidade',
  doacao: 'Contribuições e Doações',
  contribuicao: 'Contribuições e Doações',
  'venda piuna': 'Venda de livros e Piúna',
  'venda de livros': 'Venda de livros e Piúna',
  livros: 'Venda de livros e Piúna',
  tarifa: 'Tarifas bancárias',
  tarifas: 'Tarifas bancárias',
  tarif: 'Tarifas bancárias',
  multa: 'Tributos e taxas públicas',
  impostos: 'Tributos e taxas públicas',
  imposto: 'Tributos e taxas públicas',
  darf: 'Tributos e taxas públicas',
  contador: 'Contador',
  contabilidade: 'Contador',
  piuna: 'Gráfica e Impressões Digitais',
  'piuna n 03': 'Serviços de Editoração e Design',
  'piuna no 03': 'Serviços de Editoração e Design',
  'piuna 03': 'Serviços de Editoração e Design',
  '34a noite': 'Produção de Eventos',
  '34 noite': 'Produção de Eventos',
  '35a noite': 'Produção de Eventos',
  festivides: 'Produção de Eventos',
  festividades: 'Produção de Eventos',
  evento: 'Produção de Eventos',
  eventos: 'Produção de Eventos',
  'mat expediente': 'Material de Expediente/Oficinas',
  'material expediente': 'Material de Expediente/Oficinas',
  informatica: 'Domínio - Site - Provedores',
  site: 'Domínio - Site - Provedores',
  computador: 'Material de Expediente/Oficinas',
  encadernacao: 'Gráfica e Impressões Digitais',
  grafica: 'Gráfica e Impressões Digitais',
  combustivel: 'Transporte - Fretes',
  transporte: 'Transporte - Fretes',
  conserto: 'Móveis e Equipamentos',
  manutencao: 'Móveis e Equipamentos',
  diversos: 'Produção de Eventos',
  diverss: 'Produção de Eventos',
  rendimentos: 'Receitas Financ. - Aplicações',
  rendimento: 'Receitas Financ. - Aplicações',
  aplicacao: 'Receitas Financ. - Aplicações',
  juros: 'Receitas Financ. - Aplicações',
  cartorio: 'Cartório',
  correios: 'Correios',
  marketing: 'Marketing',
  lanches: 'Lanches e Coffee Break',
  homenagens: 'Homenagens',
};

export function isArquivoRascunho(nomeArquivo: string): boolean {
  return /_rascunho\.csv$/i.test(nomeArquivo.trim()) || /_planilha2\.csv$/i.test(nomeArquivo.trim());
}

export function sugerirCategoriaFonteCaixaHistorico(
  fonteOriginal: string,
  tipo: 'Entrada' | 'Saída',
  mapaCustom?: Record<string, string>
): string {
  const norm = normalizeName(fonteOriginal);
  if (mapaCustom && mapaCustom[norm]) return mapaCustom[norm];
  if (MAPA_FONTE_PADRAO_CAIXA_HISTORICO[norm]) return MAPA_FONTE_PADRAO_CAIXA_HISTORICO[norm];

  // Heurísticas por substring quando houver grafia nova
  if (norm.includes('anuid')) return 'Anuidade';
  if (norm.includes('tarif')) return 'Tarifas bancárias';
  if (norm.includes('doac')) return 'Contribuições e Doações';
  if (norm.includes('venda') && norm.includes('piuna')) return 'Venda de livros e Piúna';
  if (norm.includes('piuna') && norm.includes('03')) return 'Serviços de Editoração e Design';
  if (norm.includes('piuna') || norm.includes('grafic') || norm.includes('encadern')) {
    return 'Gráfica e Impressões Digitais';
  }
  if (norm.includes('rendim') || norm.includes('aplicac') || norm.includes('juros')) {
    return 'Receitas Financ. - Aplicações';
  }
  if (norm.includes('impost') || norm.includes('multa') || norm.includes('darf')) {
    return 'Tributos e taxas públicas';
  }
  if (norm.includes('contad')) return 'Contador';
  if (norm.includes('noite') || norm.includes('festa') || norm.includes('festiv')) {
    return 'Produção de Eventos';
  }
  if (norm.includes('combust') || norm.includes('fret')) return 'Transporte - Fretes';
  if (norm.includes('expedient') || norm.includes('computad')) return 'Material de Expediente/Oficinas';
  if (norm.includes('informat') || norm.includes('site') || norm.includes('domini')) {
    return 'Domínio - Site - Provedores';
  }
  if (norm.includes('consert')) return 'Móveis e Equipamentos';
  if (norm.includes('cartor')) return 'Cartório';
  if (norm.includes('correi')) return 'Correios';
  if (norm.includes('lanche') || norm.includes('coquetel') || norm.includes('jantar')) {
    return 'Lanches e Coffee Break';
  }
  return tipo === 'Entrada' ? 'Contribuições e Doações' : 'Produção de Eventos';
}

interface AnaliseDataHistorica {
  dataISO: string;
  valida: boolean;
  anoDivergente: boolean;
  dataSugeridaISO?: string;
  motivo?: string;
}

/**
 * Analisa estritamente a data de um lançamento histórico sem corrigir automaticamente anomalias.
 * Retorna `dataISO = ''` para datas malformadas (ex.: 03/102022, 26/04;2022, 11/07/20221)
 * e sinaliza `anoDivergente = true` quando a data é válida mas o ano diverge do cabeçalho (ex.: 21/03/2021 em MAR/2022).
 */
function analisarDataHistorica(
  raw: string,
  anoAba: number,
  mesAba: number
): AnaliseDataHistorica {
  const trimmed = raw.trim();
  const estrita = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (estrita) {
    const d = Number(estrita[1]);
    const m = Number(estrita[2]);
    const y = Number(estrita[3]);
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (y !== anoAba) {
        return {
          dataISO: iso,
          valida: true,
          anoDivergente: true,
          dataSugeridaISO: `${anoAba}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
          motivo: `Data "${trimmed}" tem ano ${y}, divergente da aba (${String(mesAba).padStart(2, '0')}/${anoAba}). Revisar antes de confirmar.`,
        };
      }
      return { dataISO: iso, valida: true, anoDivergente: false };
    }
  }

  // Padrões conhecidos de erro de digitação (somente sugestão — NUNCA aplicado automaticamente)
  // Ex.: 03/102022 -> DD/MMYYYY
  const semBarraAno = trimmed.match(/^(\d{2})\/(\d{2})(\d{4})$/);
  if (semBarraAno) {
    return {
      dataISO: '',
      valida: false,
      anoDivergente: false,
      dataSugeridaISO: `${semBarraAno[3]}-${semBarraAno[2]}-${semBarraAno[1]}`,
      motivo: `Data malformada "${trimmed}" (barra ausente antes do ano). Confirmar sugestão manualmente.`,
    };
  }

  // Ex.: 26/04;2022 -> ponto-e-vírgula no lugar da barra
  const pontoVirgula = trimmed.match(/^(\d{2})\/(\d{2})[;.,-](\d{4})$/);
  if (pontoVirgula) {
    return {
      dataISO: '',
      valida: false,
      anoDivergente: false,
      dataSugeridaISO: `${pontoVirgula[3]}-${pontoVirgula[2]}-${pontoVirgula[1]}`,
      motivo: `Data malformada "${trimmed}" (caractere ";" no lugar de "/"). Confirmar sugestão manualmente.`,
    };
  }

  // Ex.: 11/07/20221 -> dígito extra no ano
  const ano5Digitos = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})\d+$/);
  if (ano5Digitos) {
    return {
      dataISO: '',
      valida: false,
      anoDivergente: false,
      dataSugeridaISO: `${ano5Digitos[3]}-${ano5Digitos[2]}-${ano5Digitos[1]}`,
      motivo: `Data malformada "${trimmed}" (ano com mais de 4 dígitos). Confirmar sugestão manualmente.`,
    };
  }

  return {
    dataISO: '',
    valida: false,
    anoDivergente: false,
    dataSugeridaISO: `${anoAba}-${String(mesAba).padStart(2, '0')}-01`,
    motivo: `Data não reconhecida "${trimmed}". Informar data manualmente na revisão.`,
  };
}

function casarAssociadoAnuidade(
  nomeDescricao: string,
  associados: Associado[],
  aliasesExatos: Record<string, string>
): {
  matricula?: string;
  nomeAssociado?: string;
  confianca: 'exato' | 'provavel' | 'nao encontrado';
} {
  const norm = normalizeName(nomeDescricao);
  if (!norm) return { confianca: 'nao encontrado' };

  // 1) Alias exato do de-para / cadastro
  const viaAlias = aliasesExatos[norm];
  if (viaAlias) {
    const assoc = associados.find((a) => a.matricula === viaAlias);
    if (assoc) {
      return { matricula: assoc.matricula, nomeAssociado: assoc.nomeLiterario, confianca: 'exato' };
    }
  }

  // 2) Match exato com nome civil, literário ou aliases salvos no associado
  for (const a of associados) {
    const candidatos = [a.nomeCivil, a.nomeLiterario, ...(a.aliases || [])].map(normalizeName);
    if (candidatos.includes(norm)) {
      return { matricula: a.matricula, nomeAssociado: a.nomeLiterario, confianca: 'exato' };
    }
  }

  // 3) Match provável (nunca vincula automaticamente — vai para fila de Vínculos Pendentes)
  const tokens = norm.split(' ').filter((t) => t.length >= 3);
  let melhor: { assoc: Associado; score: number } | null = null;
  for (const a of associados) {
    const alvo = normalizeName(`${a.nomeCivil} ${a.nomeLiterario}`);
    const hits = tokens.filter((t) => alvo.includes(t)).length;
    if (tokens.length > 0 && hits >= Math.min(2, tokens.length)) {
      const score = hits / tokens.length;
      if (!melhor || score > melhor.score) {
        melhor = { assoc: a, score };
      }
    }
  }

  if (melhor) {
    return {
      matricula: melhor.assoc.matricula,
      nomeAssociado: melhor.assoc.nomeLiterario,
      confianca: 'provavel',
    };
  }

  return { confianca: 'nao encontrado' };
}

/**
 * Divide um CSV concatenado (vários meses colados em sequência) em blocos mensais individuais.
 * Se o arquivo já for de um único mês, retorna um array com 1 bloco.
 */
function dividirBlocosMensais(rawText: string): string[] {
  const cleaned = rawText.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/);
  const startIndices: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const norm = normalizeName(lines[i]);
    if (
      norm.includes('uniao brasileira de escritores') &&
      i + 1 < lines.length &&
      normalizeName(lines[i + 1]).includes('controle mensal de caixa')
    ) {
      startIndices.push(i);
    }
  }

  if (startIndices.length <= 1) return [cleaned];

  const blocos: string[] = [];
  for (let idx = 0; idx < startIndices.length; idx++) {
    const start = startIndices[idx];
    const end = idx + 1 < startIndices.length ? startIndices[idx + 1] : lines.length;
    blocos.push(lines.slice(start, end).join('\n'));
  }
  return blocos;
}

/**
 * Detecta valores numéricos malformados no bloco de aplicação (ex.: "13.804.32" em NOV/2022).
 */
function possuiNumeroMalformado(cell: string): boolean {
  const t = cell.trim();
  if (!t) return false;
  // Dois ou mais pontos onde o último segmento tem 2 dígitos (ex: 13.804.32 em vez de 13.804,32)
  return /^\d{1,3}(\.\d{3})+\.\d{1,2}$/.test(t);
}

/**
 * Parser completo do Módulo de Migração Histórica — Livro Caixa 2022 e 2023 (CAIXA UBE - YYYY_*.csv).
 * Nunca grava diretamente: gera prévia completa, mapa DE → PARA, relatório de conferência mensal
 * com encadeamento (DEZ/2022 → JAN/2023), anomalias para revisão humana e vínculos pendentes.
 */
export function parseCaixaHistoricoCSVs(params: {
  arquivos: ArquivoCaixaHistoricoInput[];
  associados: Associado[];
  aliasesExatos: Record<string, string>;
  lancamentosExistentes: Lancamento[];
  mapaFonteCustom?: Record<string, string>;
}): ResultadoParseCaixaHistorico {
  const { arquivos, associados, aliasesExatos, lancamentosExistentes, mapaFonteCustom } = params;

  const arquivosIgnorados: string[] = [];
  const meses: ResumoMesCaixaHistorico[] = [];
  const itens: ItemCaixaHistoricoPreview[] = [];
  const anomalias: AnomaliaCaixaHistorico[] = [];
  const saldosAplicacaoTodos: RegistroAplicacaoInformativo[] = [];
  const fontesMap = new Map<
    string,
    { fonteOriginal: string; entradas: number; saidas: number; ocorrencias: number }
  >();
  const vinculosPendentesMap = new Map<string, VinculoPendente>();

  // Chaves de duplicidade (mesma data + valor + documento OU mesma data + valor + histórico normalizado)
  const dupKeysDoc = new Set<string>();
  const dupKeysHist = new Set<string>();
  for (const l of lancamentosExistentes) {
    const docClean = (l.documento || '').trim().toUpperCase();
    if (docClean) dupKeysDoc.add(`${l.data}|${l.valor}|${docClean}`);
    dupKeysHist.add(`${l.data}|${l.valor}|${normalizeName(l.historico).slice(0, 32)}`);
  }

  let seqAnomalia = 1;
  let totalLinhasDescartadasSemValor = 0;

  for (const arq of arquivos) {
    if (isArquivoRascunho(arq.nomeArquivo)) {
      arquivosIgnorados.push(arq.nomeArquivo);
      continue;
    }

    const blocos = dividirBlocosMensais(arq.conteudo);

    for (let bIdx = 0; bIdx < blocos.length; bIdx++) {
      const rows = parseCSVMatrix(blocos[bIdx], ';');
      if (rows.length < 8) continue;

      // Cabeçalho institucional (linhas 1..5): extrai ano e diretoria
      let ano = 0;
      const diretoria: string[] = [];
      let mesNum = 0;
      let mesNome = '';
      let saldoAnteriorCentavos = 0;

      const headerIdx = rows.findIndex(
        (r) =>
          normalizeName(r[0] || '') === 'data' &&
          normalizeName(r[1] || '').includes('descri') &&
          normalizeName(r[2] || '').includes('fonte')
      );
      if (headerIdx < 0) continue;

      for (let i = 0; i < headerIdx; i++) {
        const linhaTexto = rows[i].join(' ').trim();
        const normLinha = normalizeName(linhaTexto);

        const matchAno = linhaTexto.match(/20\d{2}/);
        if (normLinha.includes('controle mensal') && matchAno) {
          ano = Number(matchAno[0]);
        }
        if (
          normLinha.startsWith('presidente') ||
          normLinha.startsWith('vice presidente') ||
          normLinha.startsWith('tesoureiro')
        ) {
          diretoria.push(rows[i][0] || linhaTexto);
        }

        // Detecta nome do mês (ex.: JANEIRO, MARÇO, DEZEMBRO)
        const c0Norm = normalizeName(rows[i][0] || '');
        if (!mesNum && MESES_POR_NOME[c0Norm]) {
          mesNum = MESES_POR_NOME[c0Norm].num;
          mesNome = MESES_POR_NOME[c0Norm].nome;
        }

        // Detecta SALDO ANT. (R$) (rótulo na col E, valor na F — ou qualquer coluna consecutiva)
        for (let c = 0; c < rows[i].length; c++) {
          if (normalizeName(rows[i][c] || '').includes('saldo ant')) {
            const valCell = rows[i][c + 1] ?? rows[i][5] ?? '';
            saldoAnteriorCentavos = parseValorBR(valCell).centavos;
          }
        }
      }

      if (!ano) {
        const matchArqAno = arq.nomeArquivo.match(/20\d{2}/);
        ano = matchArqAno ? Number(matchArqAno[0]) : 2022;
      }
      if (!mesNum) {
        const normNomeArq = normalizeName(arq.nomeArquivo);
        for (const [k, info] of Object.entries(MESES_POR_NOME)) {
          if (normNomeArq.includes(k)) {
            mesNum = info.num;
            mesNome = info.nome;
            break;
          }
        }
      }
      if (!mesNum) {
        mesNum = 1;
        mesNome = 'Janeiro';
      }

      const nomeArquivoBloco =
        blocos.length > 1
          ? `${arq.nomeArquivo} (${mesNome.slice(0, 3).toUpperCase()}/${ano})`
          : arq.nomeArquivo;

      // Localiza linha TOTAL (fim dos lançamentos e início do bloco opcional de aplicação)
      let totalIdx = rows.findIndex(
        (r, idx) => idx > headerIdx && normalizeName(r[0] || '') === 'total'
      );
      if (totalIdx < 0) totalIdx = rows.length;

      let saldoCorrente = saldoAnteriorCentavos;
      let somaDebitos = 0;
      let somaCreditos = 0;
      let qtdLancamentosMes = 0;
      let descartadasMes = 0;
      let seqLinhaMes = 0;

      // Regra (a): lê somente entre headerIdx + 1 e totalIdx - 1
      for (let i = headerIdx + 1; i < totalIdx; i++) {
        const r = rows[i];
        const dataRaw = (r[0] || '').trim();
        const descricao = (r[1] || '').trim();
        const fonte = (r[2] || '').trim();
        const debitoCent = parseValorBR(r[3]).centavos;
        const creditoCent = parseValorBR(r[4]).centavos;
        const saldoLinhaDecl = parseValorBR(r[5]).centavos;

        // Verifica colunas extras soltas além da coluna F (ex.: "4" na coluna I de MAI/2022)
        const extras = r
          .slice(6)
          .map((c, idxCol) => ({ col: String.fromCharCode(65 + 6 + idxCol), val: c.trim() }))
          .filter((x) => x.val.length > 0);
        if (extras.length > 0 && (dataRaw || descricao)) {
          anomalias.push({
            id: `anom_${seqAnomalia++}`,
            tipo: 'coluna_extra_ignorada',
            severidade: 'info',
            ano,
            mes: mesNum,
            mesNome,
            arquivo: nomeArquivoBloco,
            valorOriginal: extras.map((e) => `Col ${e.col}: "${e.val}"`).join(', '),
            mensagem: `Coluna extra ignorada na linha ${i + 1} (${descricao || dataRaw}): ${extras
              .map((e) => `coluna ${e.col} = "${e.val}"`)
              .join(', ')}.`,
          });
        }

        // Linha completamente vazia ou placeholder ";;;;;0"
        if (!dataRaw && !descricao && debitoCent === 0 && creditoCent === 0) {
          continue;
        }

        // Linhas sem valor (ex.: Rendimentos aplicação vazios em JUN/2022) -> descartar
        if (debitoCent <= 0 && creditoCent <= 0) {
          descartadasMes++;
          totalLinhasDescartadasSemValor++;
          continue;
        }

        seqLinhaMes++;
        qtdLancamentosMes++;
        const tipo: 'Entrada' | 'Saída' = creditoCent > 0 ? 'Entrada' : 'Saída';
        const valorCentavos = creditoCent > 0 ? creditoCent : debitoCent;

        if (tipo === 'Entrada') {
          somaCreditos += valorCentavos;
          saldoCorrente += valorCentavos;
        } else {
          somaDebitos += valorCentavos;
          saldoCorrente -= valorCentavos;
        }

        // Analisa data sem corrigir sozinho anomalias
        const analiseData = analisarDataHistorica(dataRaw, ano, mesNum);
        const itemId = `cxh_${ano}_${String(mesNum).padStart(2, '0')}_${String(seqLinhaMes).padStart(3, '0')}_${sanitizeId(
          descricao.slice(0, 16)
        )}`;

        if (!analiseData.valida || analiseData.anoDivergente) {
          anomalias.push({
            id: `anom_${seqAnomalia++}`,
            tipo: !analiseData.valida ? 'data_invalida' : 'ano_divergente',
            severidade: 'revisao',
            ano,
            mes: mesNum,
            mesNome,
            arquivo: nomeArquivoBloco,
            itemId,
            valorOriginal: dataRaw,
            sugestao: analiseData.dataSugeridaISO,
            mensagem: `${descricao} (${formatBRL(valorCentavos)}): ${analiseData.motivo}`,
          });
        }

        // Mapeamento FONTE → Plano de Contas
        const fonteNorm = normalizeName(fonte);
        const categoriaMapeada = sugerirCategoriaFonteCaixaHistorico(fonte, tipo, mapaFonteCustom);
        if (fonte) {
          const prevF = fontesMap.get(fonteNorm) || {
            fonteOriginal: fonte,
            entradas: 0,
            saidas: 0,
            ocorrencias: 0,
          };
          prevF.ocorrencias++;
          if (tipo === 'Entrada') prevF.entradas++;
          else prevF.saidas++;
          fontesMap.set(fonteNorm, prevF);
        }

        // Regra (d): DESCRIÇÃO com FONTE Anuidade -> de-para / Vínculos Pendentes
        const isAnuidade = tipo === 'Entrada' && normalizeName(categoriaMapeada) === 'anuidade';
        let matriculaVinculada: string | undefined;
        let nomeAssociadoVinculado: string | undefined;
        let confiancaVinculo: 'exato' | 'provavel' | 'nao encontrado' | undefined;

        if (isAnuidade) {
          const match = casarAssociadoAnuidade(descricao, associados, aliasesExatos);
          confiancaVinculo = match.confianca;
          if (match.confianca === 'exato') {
            matriculaVinculada = match.matricula;
            nomeAssociadoVinculado = match.nomeAssociado;
          } else {
            const keyPend = normalizeName(descricao);
            if (keyPend && !vinculosPendentesMap.has(keyPend)) {
              vinculosPendentesMap.set(keyPend, {
                id: `vinc_cxh_${ano}_${sanitizeId(descricao)}`,
                nomeOrigem: descricao,
                origem: `Livro Caixa Histórico ${ano}`,
                exercicios: String(ano),
                matriculaSugerida: match.matricula || '',
                nomeSugerido: match.nomeAssociado || '',
                confianca: match.confianca,
                resolvido: false,
              });
            }
          }
        }

        const documento = `CX-${ano}-${String(mesNum).padStart(2, '0')}-${String(seqLinhaMes).padStart(
          3,
          '0'
        )}`;

        const dataParaDup = analiseData.dataISO || analiseData.dataSugeridaISO || '';
        const duplicado =
          Boolean(dataParaDup) &&
          (dupKeysDoc.has(`${dataParaDup}|${valorCentavos}|${documento}`) ||
            dupKeysHist.has(`${dataParaDup}|${valorCentavos}|${normalizeName(descricao).slice(0, 32)}`));

        itens.push({
          id: itemId,
          arquivo: nomeArquivoBloco,
          linhaArquivo: i + 1,
          ano,
          mes: mesNum,
          mesNome,
          dataOriginal: dataRaw,
          dataISO: analiseData.dataISO,
          dataSugeridaISO: analiseData.dataSugeridaISO,
          requerRevisaoData: !analiseData.valida || analiseData.anoDivergente,
          motivoRevisaoData: analiseData.motivo,
          descricao,
          fonteOriginal: fonte,
          categoriaMapeada,
          tipo,
          valorCentavos,
          saldoLinhaDeclaradoCentavos: saldoLinhaDecl,
          saldoCorrenteCentavos: saldoCorrente,
          documento,
          isAnuidade,
          matriculaVinculada,
          nomeAssociadoVinculado,
          confiancaVinculo,
          duplicado,
          selecionado: !duplicado,
        });
      }

      // Conferência da linha TOTAL
      let totalDebitoDecl: number | null = null;
      let totalCreditoDecl: number | null = null;
      let saldoFinalDecl: number | null = null;

      if (totalIdx < rows.length) {
        const rTot = rows[totalIdx];
        totalDebitoDecl = rTot[3] ? parseValorBR(rTot[3]).centavos : 0;
        totalCreditoDecl = rTot[4] ? parseValorBR(rTot[4]).centavos : 0;
        saldoFinalDecl = rTot[5] ? parseValorBR(rTot[5]).centavos : null;
      }

      const saldoCalculado = saldoAnteriorCentavos - somaDebitos + somaCreditos;
      const difSaldo = saldoFinalDecl !== null ? saldoCalculado - saldoFinalDecl : 0;
      const difCredito = totalCreditoDecl !== null ? somaCreditos - totalCreditoDecl : 0;
      const difDebito = totalDebitoDecl !== null ? somaDebitos - totalDebitoDecl : 0;

      if (difCredito !== 0 && totalCreditoDecl !== null) {
        anomalias.push({
          id: `anom_${seqAnomalia++}`,
          tipo: 'divergencia_total_credito',
          severidade: 'alerta',
          ano,
          mes: mesNum,
          mesNome,
          arquivo: nomeArquivoBloco,
          valorOriginal: formatBRL(totalCreditoDecl),
          sugestao: formatBRL(somaCreditos),
          mensagem: `${mesNome}/${ano}: célula Crédito do TOTAL informa ${formatBRL(
            totalCreditoDecl
          )}, mas a soma real das linhas é ${formatBRL(somaCreditos)} (${
            difSaldo === 0
              ? `o saldo final declarado ${formatBRL(saldoFinalDecl ?? 0)} fecha exatamente com ${formatBRL(
                  somaCreditos
                )}`
              : `diferença de ${formatBRL(Math.abs(difCredito))}`
          }).`,
        });
      }

      if (difDebito !== 0 && totalDebitoDecl !== null) {
        anomalias.push({
          id: `anom_${seqAnomalia++}`,
          tipo: 'divergencia_total_debito',
          severidade: 'alerta',
          ano,
          mes: mesNum,
          mesNome,
          arquivo: nomeArquivoBloco,
          valorOriginal: formatBRL(totalDebitoDecl),
          sugestao: formatBRL(somaDebitos),
          mensagem: `${mesNome}/${ano}: célula Débito do TOTAL informa ${formatBRL(
            totalDebitoDecl
          )}, mas a soma real das linhas é ${formatBRL(somaDebitos)}.`,
        });
      }

      if (difSaldo !== 0 && saldoFinalDecl !== null) {
        anomalias.push({
          id: `anom_${seqAnomalia++}`,
          tipo: 'divergencia_saldo_mes',
          severidade: 'alerta',
          ano,
          mes: mesNum,
          mesNome,
          arquivo: nomeArquivoBloco,
          valorOriginal: formatBRL(saldoFinalDecl),
          sugestao: formatBRL(saldoCalculado),
          mensagem: `${mesNome}/${ano}: saldo calculado (SALDO ANT. − ΣDébitos + ΣCréditos) = ${formatBRL(
            saldoCalculado
          )} diverge do saldo da linha TOTAL (${formatBRL(saldoFinalDecl)}) em ${formatBRL(
            Math.abs(difSaldo)
          )}.`,
        });
      }

      // Bloco informativo de aplicação abaixo da linha TOTAL (NÃO vira lançamento)
      const saldosAplicacaoMes: RegistroAplicacaoInformativo[] = [];
      for (let i = totalIdx + 1; i < rows.length; i++) {
        const r = rows[i];
        const preenchidas = r.map((c) => c.trim()).filter(Boolean);
        if (preenchidas.length === 0) continue;

        const normLine = normalizeName(preenchidas.join(' '));
        if (
          normLine.includes('fundo de investimentos') ||
          (normLine.includes('saldo simples') && !/\d/.test(preenchidas.join(' ')))
        ) {
          continue;
        }

        const celulaMalformada = r.find((c) => possuiNumeroMalformado(c));
        if (celulaMalformada) {
          anomalias.push({
            id: `anom_${seqAnomalia++}`,
            tipo: 'valor_aplicacao_invalido',
            severidade: 'alerta',
            ano,
            mes: mesNum,
            mesNome,
            arquivo: nomeArquivoBloco,
            valorOriginal: celulaMalformada.trim(),
            mensagem: `${mesNome}/${ano} (bloco informativo de aplicação): valor em texto malformado "${celulaMalformada.trim()}" na linha ${
              i + 1
            } (apenas informativo, não lançado no caixa).`,
          });
        }

        const dataBloco = (r[0] || '').trim();
        const descBloco = (r[1] || '').trim() || (normLine.includes('saldo de investimento') ? dataBloco : 'Saldo de aplicação');
        const valoresBrutos = r
          .slice(2)
          .map((c) => c.trim())
          .filter(Boolean);

        if (valoresBrutos.length > 0) {
          const reg: RegistroAplicacaoInformativo = {
            ano,
            mes: mesNum,
            mesNome,
            arquivo: nomeArquivoBloco,
            data: /\d{2}\/\d{2}\/\d{4}/.test(dataBloco) ? dataBloco : '',
            descricao: descBloco,
            valoresBrutos,
            possuiAnomaliaTexto: Boolean(celulaMalformada),
          };
          saldosAplicacaoMes.push(reg);
          saldosAplicacaoTodos.push(reg);
        }
      }

      meses.push({
        chaveAnoMes: `${ano}-${String(mesNum).padStart(2, '0')}`,
        ano,
        mes: mesNum,
        mesNome,
        arquivo: nomeArquivoBloco,
        diretoria,
        saldoAnteriorCentavos,
        somaDebitosCentavos: somaDebitos,
        somaCreditosCentavos: somaCreditos,
        saldoCalculadoCentavos: saldoCalculado,
        totalDebitoDeclaradoCentavos: totalDebitoDecl,
        totalCreditoDeclaradoCentavos: totalCreditoDecl,
        saldoFinalDeclaradoCentavos: saldoFinalDecl,
        diferencaSaldoCentavos: difSaldo,
        diferencaCreditoTotalCentavos: difCredito,
        diferencaDebitoTotalCentavos: difDebito,
        qtdLancamentos: qtdLancamentosMes,
        linhasDescartadasSemValor: descartadasMes,
        saldosAplicacao: saldosAplicacaoMes,
      });
    }
  }

  // Ordena meses cronologicamente e confere encadeamento (incluindo DEZ/2022 → JAN/2023)
  meses.sort((a, b) => a.chaveAnoMes.localeCompare(b.chaveAnoMes));

  for (let i = 0; i < meses.length - 1; i++) {
    const atual = meses[i];
    const proximo = meses[i + 1];
    // Verifica se é o mês imediatamente seguinte (ou virada de ano DEZ -> JAN)
    const esperadoProxAno = atual.mes === 12 ? atual.ano + 1 : atual.ano;
    const esperadoProxMes = atual.mes === 12 ? 1 : atual.mes + 1;
    if (proximo.ano !== esperadoProxAno || proximo.mes !== esperadoProxMes) continue;

    const baseSaldoAtual = atual.saldoFinalDeclaradoCentavos ?? atual.saldoCalculadoCentavos;
    const diferenca = proximo.saldoAnteriorCentavos - baseSaldoAtual;
    const ok = diferenca === 0;

    atual.encadeamentoProximoMes = {
      proximoAnoMes: proximo.chaveAnoMes,
      proximoMesNome: `${proximo.mesNome}/${proximo.ano}`,
      saldoAnteriorProximoCentavos: proximo.saldoAnteriorCentavos,
      diferencaCentavos: diferenca,
      ok,
    };

    if (!ok) {
      anomalias.push({
        id: `anom_${seqAnomalia++}`,
        tipo: 'divergencia_encadeamento',
        severidade: 'alerta',
        ano: atual.ano,
        mes: atual.mes,
        mesNome: atual.mesNome,
        arquivo: atual.arquivo,
        valorOriginal: `${atual.mesNome}/${atual.ano}: ${formatBRL(baseSaldoAtual)}`,
        sugestao: `${proximo.mesNome}/${proximo.ano} (SALDO ANT.): ${formatBRL(
          proximo.saldoAnteriorCentavos
        )}`,
        mensagem: `Encadeamento ${atual.mesNome}/${atual.ano} (${formatBRL(
          baseSaldoAtual
        )}) → ${proximo.mesNome}/${proximo.ano} (SALDO ANT. ${formatBRL(
          proximo.saldoAnteriorCentavos
        )}): divergência de ${formatBRL(Math.abs(diferenca))} (relatório informativo — não bloqueia a importação).`,
      });
    }
  }

  // Ordena lançamentos por ano/mês e linha original
  itens.sort((a, b) => {
    if (a.ano !== b.ano) return a.ano - b.ano;
    if (a.mes !== b.mes) return a.mes - b.mes;
    return a.linhaArquivo - b.linhaArquivo;
  });

  const fontesEncontradas: FonteMapeamentoResumo[] = Array.from(fontesMap.entries())
    .map(([fonteNormalizada, info]) => {
      const tipoPredominante: 'Entrada' | 'Saída' =
        info.entradas >= info.saidas ? 'Entrada' : 'Saída';
      return {
        fonteOriginal: info.fonteOriginal,
        fonteNormalizada,
        categoriaSugerida: sugerirCategoriaFonteCaixaHistorico(
          info.fonteOriginal,
          tipoPredominante,
          mapaFonteCustom
        ),
        tipoPredominante,
        ocorrencias: info.ocorrencias,
      };
    })
    .sort((a, b) => b.ocorrencias - a.ocorrencias || a.fonteOriginal.localeCompare(b.fonteOriginal));

  return {
    arquivosIgnorados,
    meses,
    itens,
    anomalias,
    saldosAplicacao: saldosAplicacaoTodos,
    fontesEncontradas,
    vinculosPendentesSugeridos: Array.from(vinculosPendentesMap.values()),
    totalLinhasDescartadasSemValor,
    totalDuplicados: itens.filter((i) => i.duplicado).length,
    totalAnomaliasRevisao: anomalias.filter((a) => a.severidade === 'revisao').length,
  };
}
