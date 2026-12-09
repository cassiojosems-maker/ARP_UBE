import {
  Anuidade,
  Associado,
  Cobranca,
  CreditoAssociado,
  DestinatarioCobranca,
} from './types';
import { atualizarStatusAnuidades } from './anuidadeRules';
import { obterSaldoCreditoPendente } from './creditoRules';
import {
  formatBRL,
  formatDateBR,
  hojeISO,
  parseValorBR,
  sanitizeId,
  TIMEZONE_UBE,
} from './formatters';

export const COLUNAS_FILA_APPS_SCRIPT = [
  'matricula',
  'nome_literario',
  'email',
  'exercicios',
  'valor_total',
  'detalhe_por_exercicio',
  'chave_pix',
  'prazo',
  'oposicao_comunicacao',
  'gerado_em',
] as const;

export interface LinhaFilaAppsScript {
  matricula: string;
  nome_literario: string;
  email: string;
  exercicios: string;
  valor_total: string;
  detalhe_por_exercicio: string;
  chave_pix: string;
  prazo: string;
  oposicao_comunicacao: 'true' | 'false';
  gerado_em: string;
  // Metadados internos (não entram no CSV)
  valorTotalCentavos: number;
  exerciciosNumeros: number[];
}

export interface AvisoOutroCanalItem {
  associado: Associado;
  anuidades: Anuidade[];
  exercicios: number[];
  saldoTotal: number;
  motivo: 'sem_email' | 'anonimizado' | 'oposicao_comunicacao';
}

export interface ObservacaoCreditoCobranca {
  matricula: string;
  nomeLiterario: string;
  creditoPendenteCentavos: number;
  saldoDevidoCentavos: number;
}

export interface ResultadoExportacaoFilaAppsScript {
  csv: string;
  nomeArquivo: string;
  linhas: LinhaFilaAppsScript[];
  contatarOutroCanal: AvisoOutroCanalItem[];
  observacoesCreditoTesouraria: ObservacaoCreditoCobranca[];
  totalCentavos: number;
  exerciciosUnicos: number[];
  anuidadesRecalculadas: Anuidade[];
}

export interface FalhaRetornoAppsScript {
  quando: string;
  matricula: string;
  email: string;
  detalhe: string;
}

export interface ResultadoImportacaoRetornoAppsScript {
  novasCobrancas: Cobranca[];
  totalEnviados: number;
  totalFalhas: number;
  falhasDetalhe: FalhaRetornoAppsScript[];
  jaImportadas: number;
  ignoradosTeste: number;
  chavesNovas: string[];
}

function escapeCsvCell(val: string): string {
  const s = String(val ?? '');
  if (s.includes(';') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function formatarBRLTexto(centavos: number): string {
  return formatBRL(centavos).replace(/\u00a0/g, ' ');
}

/**
 * Soma N dias a uma data YYYY-MM-DD (em UTC puro para não sofrer desvio de fuso).
 */
export function adicionarDiasISO(isoDate: string, dias: number): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() + dias);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function extrairPartesFusoUBE(referenceDate: Date): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
  offset: string;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE_UBE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'shortOffset',
    }).formatToParts(referenceDate);

    const get = (t: string, fallback: string) =>
      parts.find((p) => p.type === t)?.value ?? fallback;
    const rawHour = get('hour', '00');
    const hour = rawHour === '24' ? '00' : rawHour.padStart(2, '0');

    // Converte "GMT-4" ou "UTC-4" -> "-04:00"
    const tzName = get('timeZoneName', 'GMT-4');
    const m = tzName.match(/([+-])(\d{1,2})(?::?(\d{2}))?/);
    const offset = m
      ? `${m[1]}${m[2].padStart(2, '0')}:${(m[3] || '00').padStart(2, '0')}`
      : '-04:00';

    return {
      year: get('year', '2026'),
      month: get('month', '01').padStart(2, '0'),
      day: get('day', '01').padStart(2, '0'),
      hour,
      minute: get('minute', '00').padStart(2, '0'),
      second: get('second', '00').padStart(2, '0'),
      offset,
    };
  } catch {
    const iso = referenceDate.toISOString();
    return {
      year: iso.slice(0, 4),
      month: iso.slice(5, 7),
      day: iso.slice(8, 10),
      hour: iso.slice(11, 13),
      minute: iso.slice(14, 16),
      second: iso.slice(17, 19),
      offset: '-04:00',
    };
  }
}

/**
 * Formata data/hora em ISO 8601 com fuso da UBE-MS (ex.: 2026-12-09T16:40:00-04:00).
 */
export function formatarISOComFusoUBE(referenceDate: Date = new Date()): string {
  const p = extrairPartesFusoUBE(referenceDate);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${p.offset}`;
}

/**
 * Gera nome do arquivo no padrão fila_cobranca_AAAAMMDD_HHMM.csv.
 */
export function gerarNomeArquivoFilaAppsScript(referenceDate: Date = new Date()): string {
  const p = extrairPartesFusoUBE(referenceDate);
  return `fila_cobranca_${p.year}${p.month}${p.day}_${p.hour}${p.minute}.csv`;
}

/**
 * Monta e exporta a fila CSV de cobranças para o Google Apps Script (Gmail UBE-MS).
 * - Recalcula saldos e status antes de montar a fila (atualizarStatusAnuidades).
 * - Nunca inclui CPF, endereço nem telefone (LGPD, art. 6º, III).
 * - Exclui anonimizados e associados sem e-mail (listando-os junto com oposição no aviso "contatar por outro canal").
 */
export function gerarFilaCobrancaAppsScript(params: {
  associados: Associado[];
  anuidades: Anuidade[];
  cobrancas: Cobranca[];
  creditos?: CreditoAssociado[];
  exercicioRef: number;
  incluirAnteriores: boolean;
  diasTravaCobranca: number;
  permitirRecobrancaTravados: boolean;
  chavePix: string;
  hojeISO: string;
  geradoEmDate?: Date;
  desmarcados?: Set<string>;
  filtroIndividualMat?: string;
}): ResultadoExportacaoFilaAppsScript {
  const {
    associados,
    anuidades,
    cobrancas,
    creditos = [],
    exercicioRef,
    incluirAnteriores,
    diasTravaCobranca,
    permitirRecobrancaTravados,
    chavePix,
    hojeISO: hoje,
    geradoEmDate = new Date(),
    desmarcados,
    filtroIndividualMat,
  } = params;

  // 1. Recalcular saldos e status para não cobrar quem já quitou
  const anuidadesRecalculadas = atualizarStatusAnuidades(anuidades, hoje);

  // 2. Última cobrança por matrícula (para trava de diasTravaCobranca)
  const ultimaCobrancaPorMatricula = new Map<string, string>();
  for (const c of cobrancas) {
    for (const d of c.destinatarios) {
      if (d.status === 'enviado' || d.status === 'enviado_manual') {
        const prev = ultimaCobrancaPorMatricula.get(d.matricula);
        if (!prev || c.data > prev) {
          ultimaCobrancaPorMatricula.set(d.matricula, c.data);
        }
      }
    }
  }

  const hojeMs = new Date(`${hoje}T12:00:00`).getTime();
  const prazoFormatado = formatDateBR(adicionarDiasISO(hoje, 15));
  const geradoEmISO = formatarISOComFusoUBE(geradoEmDate);

  const linhas: LinhaFilaAppsScript[] = [];
  const contatarOutroCanal: AvisoOutroCanalItem[] = [];
  const observacoesCreditoTesouraria: ObservacaoCreditoCobranca[] = [];

  for (const assoc of associados) {
    if (assoc.status !== 'Ativo') continue;
    if (filtroIndividualMat && assoc.matricula !== filtroIndividualMat) continue;

    const anuidadesDevidas = anuidadesRecalculadas
      .filter((a) => {
        if (a.matricula !== assoc.matricula) return false;
        if (a.saldo <= 0) return false;
        if (a.status !== 'Vencida' && a.status !== 'Em aberto' && a.status !== 'Parcial') {
          return false;
        }
        if (incluirAnteriores) return a.exercicio <= exercicioRef;
        return a.exercicio === exercicioRef;
      })
      .sort((a, b) => a.exercicio - b.exercicio);

    if (anuidadesDevidas.length === 0) continue;

    const ultimaData = ultimaCobrancaPorMatricula.get(assoc.matricula);
    let travadoRecente = false;
    if (ultimaData) {
      const diffMs = hojeMs - new Date(ultimaData).getTime();
      const diasDesde = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
      travadoRecente = diasDesde < diasTravaCobranca;
    }

    if (travadoRecente && !permitirRecobrancaTravados && !filtroIndividualMat) continue;
    if (!filtroIndividualMat && desmarcados?.has(assoc.matricula)) continue;

    const saldoTotal = anuidadesDevidas.reduce((acc, a) => acc + a.saldo, 0);
    const exerciciosNumeros = anuidadesDevidas.map((a) => a.exercicio);

    // Crédito pendente NÃO entra na cobrança nem abate automaticamente o valor devido;
    // aparece apenas como observação separada para revisão da tesouraria.
    const creditoPendente = obterSaldoCreditoPendente(assoc.matricula, creditos);
    if (creditoPendente > 0) {
      observacoesCreditoTesouraria.push({
        matricula: assoc.matricula,
        nomeLiterario: (assoc.nomeLiterario || assoc.nomeCivil || '').trim(),
        creditoPendenteCentavos: creditoPendente,
        saldoDevidoCentavos: saldoTotal,
      });
    }

    if (assoc.anonimizado) {
      contatarOutroCanal.push({
        associado: assoc,
        anuidades: anuidadesDevidas,
        exercicios: exerciciosNumeros,
        saldoTotal,
        motivo: 'anonimizado',
      });
      continue;
    }

    const emailLimpo = (assoc.email || '').trim();
    if (!emailLimpo || !emailLimpo.includes('@')) {
      contatarOutroCanal.push({
        associado: assoc,
        anuidades: anuidadesDevidas,
        exercicios: exerciciosNumeros,
        saldoTotal,
        motivo: 'sem_email',
      });
      continue;
    }

    if (assoc.oposicaoComunicacao) {
      contatarOutroCanal.push({
        associado: assoc,
        anuidades: anuidadesDevidas,
        exercicios: exerciciosNumeros,
        saldoTotal,
        motivo: 'oposicao_comunicacao',
      });
    }

    const detalhePorExercicio = anuidadesDevidas
      .map(
        (a) =>
          `${a.exercicio}: ${formatarBRLTexto(a.saldo)} (venc. ${formatDateBR(a.dataVencimento)})`
      )
      .join('\n');

    linhas.push({
      matricula: assoc.matricula,
      nome_literario: (assoc.nomeLiterario || assoc.nomeCivil || '').trim(),
      email: emailLimpo,
      exercicios: exerciciosNumeros.join(', '),
      valor_total: formatarBRLTexto(saldoTotal),
      detalhe_por_exercicio: detalhePorExercicio,
      chave_pix: (chavePix || '').trim(),
      prazo: prazoFormatado,
      oposicao_comunicacao: assoc.oposicaoComunicacao ? 'true' : 'false',
      gerado_em: geradoEmISO,
      valorTotalCentavos: saldoTotal,
      exerciciosNumeros,
    });
  }

  linhas.sort((a, b) => b.valorTotalCentavos - a.valorTotalCentavos);
  contatarOutroCanal.sort((a, b) => b.saldoTotal - a.saldoTotal);

  const csvLinhas: string[] = [
    COLUNAS_FILA_APPS_SCRIPT.join(';'),
    ...linhas.map((l) =>
      [
        l.matricula,
        l.nome_literario,
        l.email,
        l.exercicios,
        l.valor_total,
        l.detalhe_por_exercicio,
        l.chave_pix,
        l.prazo,
        l.oposicao_comunicacao,
        l.gerado_em,
      ]
        .map(escapeCsvCell)
        .join(';')
    ),
  ];

  const totalCentavos = linhas.reduce((acc, l) => acc + l.valorTotalCentavos, 0);
  const exerciciosUnicos = Array.from(
    new Set(linhas.flatMap((l) => l.exerciciosNumeros))
  ).sort((a, b) => a - b);

  return {
    csv: `\uFEFF${csvLinhas.join('\r\n')}`,
    nomeArquivo: gerarNomeArquivoFilaAppsScript(geradoEmDate),
    linhas,
    contatarOutroCanal,
    observacoesCreditoTesouraria,
    totalCentavos,
    exerciciosUnicos,
    anuidadesRecalculadas,
  };
}

/**
 * Parser RFC-4180 para CSV com separador ';' (suporta BOM UTF-8, aspas duplas e quebras de linha em células).
 */
export function parseCSVSemicolonRFC4180(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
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
    } else if (ch === ';') {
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

export function montarChaveIdempotenciaRetorno(chaveEnvio: string, quando: string): string {
  return `${chaveEnvio.trim()}|${quando.trim()}`;
}

function extrairDataEnvioYYYYMMDD(quandoRaw: string, fallbackISO: string): {
  dataKey: string;
  isoTimestamp: string;
} {
  const s = quandoRaw.trim();
  // Padrão ISO: 2026-12-09T16:40:00-04:00 ou 2026-12-09 16:40:00
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?(.*))?$/);
  if (isoMatch) {
    const dataKey = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    const parsed = new Date(s.includes('T') ? s : s.replace(' ', 'T'));
    const isoTimestamp = Number.isNaN(parsed.getTime())
      ? `${dataKey}T12:00:00.000Z`
      : parsed.toISOString();
    return { dataKey, isoTimestamp };
  }

  // Padrão BR: 09/12/2026 16:40(:00)
  const brMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (brMatch) {
    const d = brMatch[1].padStart(2, '0');
    const m = brMatch[2].padStart(2, '0');
    const y = brMatch[3];
    const hh = (brMatch[4] || '12').padStart(2, '0');
    const mm = (brMatch[5] || '00').padStart(2, '0');
    const ss = (brMatch[6] || '00').padStart(2, '0');
    const dataKey = `${y}-${m}-${d}`;
    const parsed = new Date(`${dataKey}T${hh}:${mm}:${ss}-04:00`);
    const isoTimestamp = Number.isNaN(parsed.getTime())
      ? `${dataKey}T12:00:00.000Z`
      : parsed.toISOString();
    return { dataKey, isoTimestamp };
  }

  const parsedFallback = new Date(s);
  if (!Number.isNaN(parsedFallback.getTime())) {
    return {
      dataKey: hojeISO(parsedFallback),
      isoTimestamp: parsedFallback.toISOString(),
    };
  }

  return {
    dataKey: fallbackISO,
    isoTimestamp: `${fallbackISO}T12:00:00.000Z`,
  };
}

/**
 * Processa o CSV de retorno do Apps Script (`retorno_cobranca_*.csv`):
 * Colunas: quando;matricula;email;exercicios;valor_total;status;detalhe;chave_envio
 * - Considera apenas status = enviado ou falhou (ignora teste).
 * - Idempotente por chave_envio + quando (consultando chavesImportadas existentes).
 * - Agrupa por data de envio e cria registros de Cobranca com provedorUsado = 'apps_script'.
 */
export function processarRetornoAppsScript(params: {
  csvText: string;
  cobrancasExistentes: Cobranca[];
  associados: Associado[];
  usuarioImportador: string;
  now?: Date;
}): ResultadoImportacaoRetornoAppsScript {
  const {
    csvText,
    cobrancasExistentes,
    associados,
    usuarioImportador,
    now = new Date(),
  } = params;

  const matrix = parseCSVSemicolonRFC4180(csvText);
  if (matrix.length < 2) {
    return {
      novasCobrancas: [],
      totalEnviados: 0,
      totalFalhas: 0,
      falhasDetalhe: [],
      jaImportadas: 0,
      ignoradosTeste: 0,
      chavesNovas: [],
    };
  }

  const headers = matrix[0].map((h) =>
    h
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
  );

  const colIdx = (nome: string, fallback: number) => {
    const idx = headers.indexOf(nome);
    return idx >= 0 ? idx : fallback;
  };

  const iQuando = colIdx('quando', 0);
  const iMatricula = colIdx('matricula', 1);
  const iEmail = colIdx('email', 2);
  const iExercicios = colIdx('exercicios', 3);
  const iValorTotal = colIdx('valor_total', 4);
  const iStatus = colIdx('status', 5);
  const iDetalhe = colIdx('detalhe', 6);
  const iChaveEnvio = colIdx('chave_envio', 7);

  const chavesConhecidas = new Set<string>();
  for (const c of cobrancasExistentes) {
    for (const k of c.chavesImportadas || []) {
      chavesConhecidas.add(k);
    }
  }

  const assocMap = new Map(associados.map((a) => [a.matricula, a]));
  const fallbackISO = hojeISO(now);

  interface GrupoData {
    dataKey: string;
    isoTimestamp: string;
    destinatarios: DestinatarioCobranca[];
    chaves: string[];
  }

  const gruposPorData = new Map<string, GrupoData>();
  let totalEnviados = 0;
  let totalFalhas = 0;
  let jaImportadas = 0;
  let ignoradosTeste = 0;
  const falhasDetalhe: FalhaRetornoAppsScript[] = [];
  const chavesNovas: string[] = [];

  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    const quando = (row[iQuando] || '').trim();
    const matricula = (row[iMatricula] || '').trim();
    const email = (row[iEmail] || '').trim();
    const exerciciosRaw = (row[iExercicios] || '').trim();
    const valorRaw = (row[iValorTotal] || '').trim();
    const statusRaw = (row[iStatus] || '').trim().toLowerCase();
    const detalhe = (row[iDetalhe] || '').trim();
    const chaveEnvio = (row[iChaveEnvio] || '').trim();

    if (!matricula && !email) continue;

    if (statusRaw === 'teste') {
      ignoradosTeste++;
      continue;
    }
    if (statusRaw !== 'enviado' && statusRaw !== 'falhou') {
      continue;
    }

    const chaveIdem = montarChaveIdempotenciaRetorno(
      chaveEnvio || `${matricula}_${exerciciosRaw}`,
      quando
    );

    if (chavesConhecidas.has(chaveIdem)) {
      jaImportadas++;
      continue;
    }
    chavesConhecidas.add(chaveIdem);
    chavesNovas.push(chaveIdem);

    const { dataKey, isoTimestamp } = extrairDataEnvioYYYYMMDD(quando, fallbackISO);
    const valorCentavos = Math.max(0, parseValorBR(valorRaw).centavos);
    const exercicios = Array.from(
      new Set((exerciciosRaw.match(/\d{4}/g) || []).map(Number))
    ).sort((a, b) => a - b);

    const assoc = assocMap.get(matricula);
    const nomeLiterario = assoc ? assoc.nomeLiterario || assoc.nomeCivil : matricula;

    const dest: DestinatarioCobranca = {
      matricula,
      nomeLiterario,
      email,
      valorTotal: valorCentavos,
      exercicios,
      status: statusRaw === 'enviado' ? 'enviado' : 'falhou',
      erro: statusRaw === 'falhou' ? detalhe || 'Falha no envio via Apps Script' : undefined,
    };

    if (statusRaw === 'enviado') {
      totalEnviados++;
    } else {
      totalFalhas++;
      falhasDetalhe.push({
        quando,
        matricula,
        email,
        detalhe: detalhe || 'Falha reportada sem detalhe',
      });
    }

    let grupo = gruposPorData.get(dataKey);
    if (!grupo) {
      grupo = {
        dataKey,
        isoTimestamp,
        destinatarios: [],
        chaves: [],
      };
      gruposPorData.set(dataKey, grupo);
    } else if (isoTimestamp > grupo.isoTimestamp) {
      grupo.isoTimestamp = isoTimestamp;
    }

    grupo.destinatarios.push(dest);
    grupo.chaves.push(chaveIdem);
  }

  const ts = now.getTime();
  const gruposOrdenados = Array.from(gruposPorData.values()).sort((a, b) =>
    b.dataKey.localeCompare(a.dataKey)
  );

  const novasCobrancas: Cobranca[] = gruposOrdenados.map((g, idx) => {
    const exerciciosCobrados = Array.from(
      new Set(g.destinatarios.flatMap((d) => d.exercicios))
    ).sort((a, b) => a - b);
    return {
      id: sanitizeId(`cob_apps_${g.dataKey.replace(/-/g, '')}_${ts}_${idx + 1}`),
      data: g.isoTimestamp,
      usuario: usuarioImportador,
      exerciciosCobrados,
      destinatarios: g.destinatarios,
      provedorUsado: 'apps_script',
      chavesImportadas: g.chaves,
    };
  });

  return {
    novasCobrancas,
    totalEnviados,
    totalFalhas,
    falhasDetalhe,
    jaImportadas,
    ignoradosTeste,
    chavesNovas,
  };
}
