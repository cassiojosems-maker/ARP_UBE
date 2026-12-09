import { Associado, ConfigEntidade, Lancamento, Parcela } from './types';
import { formatBRL, formatDateBR, hojeISO } from './formatters';

export const UBE_LOGO_PATH = '/assets/aistudio/image_d4d6ae77.png';
export const UBE_LOGO_ASPECT_RATIO = 1536 / 943; // ~1.6288

export interface DadosReciboUBE {
  reciboNumero: string;
  nomeCivil: string;
  nomeLiterario?: string;
  matricula?: string;
  valorCentavos: number;
  dataPagamentoISO: string;
  formaPagamento: string;
  contaDestino?: string;
  documentoComprovante?: string;
  referencia: string;
  observacao?: string;
  entidade: ConfigEntidade;
  usuarioEmissor: string;
  cidadeUf?: string;
  modoDemonstracao?: boolean;
}

const UNIDADES = [
  '',
  'um',
  'dois',
  'três',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
];

const DEZ_A_DEZENOVE = [
  'dez',
  'onze',
  'doze',
  'treze',
  'quatorze',
  'quinze',
  'dezesseis',
  'dezessete',
  'dezoito',
  'dezenove',
];

const DEZENAS = [
  '',
  '',
  'vinte',
  'trinta',
  'quarenta',
  'cinquenta',
  'sessenta',
  'setenta',
  'oitenta',
  'noventa',
];

const CENTENAS = [
  '',
  'cento',
  'duzentos',
  'trezentos',
  'quatrocentos',
  'quinhentos',
  'seiscentos',
  'setecentos',
  'oitocentos',
  'novecentos',
];

const MESES_EXTENSO = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

function inteiroAte999PorExtenso(n: number): string {
  if (n <= 0) return '';
  if (n === 100) return 'cem';

  const c = Math.floor(n / 100);
  const resto = n % 100;
  const partes: string[] = [];

  if (c > 0) partes.push(CENTENAS[c]);

  if (resto >= 10 && resto <= 19) {
    partes.push(DEZ_A_DEZENOVE[resto - 10]);
  } else {
    const d = Math.floor(resto / 10);
    const u = resto % 10;
    if (d > 0) partes.push(DEZENAS[d]);
    if (u > 0) partes.push(UNIDADES[u]);
  }

  return partes.join(' e ');
}

function inteiroPorExtenso(n: number): string {
  if (n === 0) return 'zero';

  const milhoes = Math.floor(n / 1_000_000);
  const milhares = Math.floor((n % 1_000_000) / 1_000);
  const resto = n % 1_000;

  const blocos: string[] = [];

  if (milhoes > 0) {
    const ext = inteiroAte999PorExtenso(milhoes);
    blocos.push(milhoes === 1 ? 'um milhão' : `${ext} milhões`);
  }

  if (milhares > 0) {
    if (milhares === 1) {
      blocos.push('um mil');
    } else {
      blocos.push(`${inteiroAte999PorExtenso(milhares)} mil`);
    }
  }

  if (resto > 0) {
    blocos.push(inteiroAte999PorExtenso(resto));
  }

  if (blocos.length === 1) return blocos[0];

  // Regra clássica em português: usa "e" antes do último bloco quando resto < 100 ou múltiplo de 100
  if (resto > 0 && (resto < 100 || resto % 100 === 0)) {
    const iniciais = blocos.slice(0, -1).join(', ');
    return `${iniciais} e ${blocos[blocos.length - 1]}`;
  }

  return blocos.join(', ');
}

/**
 * Converte um valor em centavos (inteiro) para valor monetário por extenso em português do Brasil.
 * Ex.: 30000 -> "trezentos reais"; 15050 -> "cento e cinquenta reais e cinquenta centavos".
 */
export function valorPorExtensoBRL(centavos: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(centavos) ? centavos : 0));
  if (safe === 0) return 'zero real';

  const reais = Math.floor(safe / 100);
  const cents = safe % 100;

  const partes: string[] = [];

  if (reais > 0) {
    const extReais = inteiroPorExtenso(reais);
    const usaDe = reais >= 1_000_000 && reais % 1_000_000 === 0;
    const unidadeReais = reais === 1 ? 'real' : usaDe ? 'de reais' : 'reais';
    partes.push(`${extReais} ${unidadeReais}`);
  }

  if (cents > 0) {
    const extCents = inteiroAte999PorExtenso(cents);
    const unidadeCents = cents === 1 ? 'centavo' : 'centavos';
    partes.push(`${extCents} ${unidadeCents}`);
  }

  return partes.join(' e ');
}

/**
 * Converte YYYY-MM-DD para "DD de mês de AAAA".
 */
export function formatarDataExtensoBR(isoDate: string | undefined | null): string {
  if (!isoDate) return '—';
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return formatDateBR(isoDate);
  const ano = Number(match[1]);
  const mesIdx = Number(match[2]) - 1;
  const dia = match[3];
  const mesNome = MESES_EXTENSO[mesIdx];
  if (!mesNome) return formatDateBR(isoDate);
  return `${dia} de ${mesNome} de ${ano}`;
}

/**
 * Monta o texto declaratório oficial do recibo UBE-MS, respeitando a LGPD
 * (não expõe telefone nem endereço residencial do associado).
 */
export function montarTextoReciboUBE(dados: DadosReciboUBE): string {
  const valorFmt = formatBRL(dados.valorCentavos).replace(/\u00a0/g, ' ');
  const valorExtenso = valorPorExtensoBRL(dados.valorCentavos);
  const dataFmt = formatDateBR(dados.dataPagamentoISO);

  const identificacaoPartes: string[] = [];
  if (
    dados.nomeLiterario &&
    dados.nomeLiterario.trim() &&
    dados.nomeLiterario.trim().toLowerCase() !== dados.nomeCivil.trim().toLowerCase()
  ) {
    identificacaoPartes.push(`nome literário ${dados.nomeLiterario.trim()}`);
  }
  if (dados.matricula && dados.matricula.trim()) {
    identificacaoPartes.push(`matrícula ${dados.matricula.trim()}`);
  }

  const identificacao =
    identificacaoPartes.length > 0 ? ` (${identificacaoPartes.join(' · ')})` : '';

  const comprovanteTrecho = dados.documentoComprovante?.trim()
    ? `, conforme comprovante nº ${dados.documentoComprovante.trim()}`
    : '';

  return `Recebemos de ${dados.nomeCivil.trim()}${identificacao} a importância de ${valorFmt} (${valorExtenso}), recebida em ${dataFmt}, por meio de ${dados.formaPagamento}${comprovanteTrecho}, referente a ${dados.referencia.trim()}, pelo que firmamos o presente recibo dando plena e geral quitação para os devidos fins.`;
}

export function montarDadosReciboDeParcela(params: {
  parcela: Parcela;
  associado?: Associado;
  lancamento?: Lancamento;
  entidade: ConfigEntidade;
  usuarioEmissor: string;
}): DadosReciboUBE {
  const { parcela, associado, lancamento, entidade, usuarioEmissor } = params;
  const valorCentavos = parcela.valorPago > 0 ? parcela.valorPago : parcela.valor;
  const numeroParcelaTxt =
    parcela.totalParcelas > 1
      ? `Anuidade ${parcela.exercicio} — Parcela ${parcela.numero}/${parcela.totalParcelas}`
      : `Anuidade do exercício ${parcela.exercicio} (cota única)`;

  return {
    reciboNumero:
      parcela.reciboNumero ||
      `REC-${parcela.exercicio}-${parcela.id.slice(-4).toUpperCase()}`,
    nomeCivil: associado?.nomeCivil || parcela.matricula,
    nomeLiterario: associado?.nomeLiterario || undefined,
    matricula: parcela.matricula,
    valorCentavos,
    dataPagamentoISO: parcela.dataPagamento || hojeISO(),
    formaPagamento: parcela.formaPagamento || 'PIX',
    contaDestino: lancamento?.conta || 'Conta Corrente BB',
    documentoComprovante:
      lancamento?.documento && lancamento.documento !== parcela.reciboNumero
        ? lancamento.documento
        : undefined,
    referencia: numeroParcelaTxt,
    entidade,
    usuarioEmissor,
    cidadeUf: 'Campo Grande — MS',
  };
}

export function criarReciboModelo(params: {
  entidade: ConfigEntidade;
  usuarioEmissor: string;
  associadoExemplo?: Associado;
  exercicio?: number;
  valorIntegralCentavos?: number;
}): DadosReciboUBE {
  const ano = params.exercicio ?? new Date().getFullYear();
  const seqAtual = params.entidade.sequenciaRecibos[String(ano)] || 0;
  const proximoNumero = `REC-${ano}-${String(seqAtual + 1).padStart(4, '0')}`;

  return {
    reciboNumero: proximoNumero,
    nomeCivil: params.associadoExemplo?.nomeCivil || 'Maria Helena da Silva',
    nomeLiterario: params.associadoExemplo?.nomeLiterario || 'Helena Pantanal',
    matricula: params.associadoExemplo?.matricula || 'UBE-0001',
    valorCentavos: params.valorIntegralCentavos ?? 30000,
    dataPagamentoISO: hojeISO(),
    formaPagamento: 'PIX',
    contaDestino: params.entidade.contasBancarias[0]?.nome || 'Conta Corrente BB',
    referencia: `Anuidade estatutária do exercício ${ano} (cota única)`,
    entidade: params.entidade,
    usuarioEmissor: params.usuarioEmissor,
    cidadeUf: 'Campo Grande — MS',
    modoDemonstracao: true,
  };
}
