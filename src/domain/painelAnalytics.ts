import { Anuidade, Associado, CreditoAssociado, Lancamento, Parcela } from './types';
import { calcularStatusAnuidade, isAssociadoInadimplente } from './anuidadeRules';
import { resumirCreditosPendentes } from './creditoRules';
import { normalizeName } from './formatters';

export const MESES_CURTOS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

export const MESES_COMPLETOS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

export type FonteEvolucaoAnuidades = 'livro_caixa' | 'parcelas' | 'vazio';

export interface PontoMensalAnuidade {
  mesIndex: number; // 0..11
  mes: string; // 'Jan'..'Dez'
  mesCompleto: string; // 'Janeiro'..'Dezembro'
  arrecadadoCentavos: number;
  arrecadadoReais: number;
  acumuladoCentavos: number;
  acumuladoReais: number;
  anteriorCentavos: number;
  anteriorReais: number;
  acumuladoAnteriorCentavos: number;
  acumuladoAnteriorReais: number;
  quantidadePagamentos: number;
  quantidadeAnterior: number;
  percentualPrevistoAcumulado: number; // 0..100+
}

export interface EvolucaoMensalAnuidadesResumo {
  exercicio: number;
  exercicioAnterior: number;
  fonteDados: FonteEvolucaoAnuidades;
  fonteDadosAnterior: FonteEvolucaoAnuidades;
  possuiDados: boolean;
  possuiDadosAnterior: boolean;
  meses: PontoMensalAnuidade[];
  totalArrecadadoCentavos: number;
  totalAnteriorCentavos: number;
  totalPagamentos: number;
  previstoExercicioCentavos: number;
  percentualRealizado: number;
  mediaMensalCentavos: number;
  mediaMensalReais: number;
  mesesComMovimento: number;
  melhorMes: {
    mes: string;
    mesCompleto: string;
    valorCentavos: number;
    quantidadePagamentos: number;
  } | null;
  variacaoAnualPct: number | null;
}

interface SerieAnualInterna {
  valoresCentavos: number[];
  quantidades: number[];
  fonte: FonteEvolucaoAnuidades;
}

function isCategoriaAnuidade(categoria: string | undefined): boolean {
  if (!categoria) return false;
  const norm = normalizeName(categoria);
  return norm === 'anuidade' || norm === 'anuidades';
}

function extrairMesIndexISO(isoDate: string | undefined, anoEsperado: number): number {
  if (!isoDate || isoDate.length < 7) return -1;
  const ano = Number(isoDate.slice(0, 4));
  if (ano !== anoEsperado) return -1;
  const mes = Number(isoDate.slice(5, 7)) - 1;
  if (!Number.isInteger(mes) || mes < 0 || mes > 11) return -1;
  return mes;
}

function agregarSerieAnual(
  ano: number,
  lancamentos: Lancamento[],
  parcelas: Parcela[]
): SerieAnualInterna {
  const valoresCaixa = Array<number>(12).fill(0);
  const qtdCaixa = Array<number>(12).fill(0);
  let encontrouLancamentoAnuidade = false;

  for (const lanc of lancamentos) {
    if (!isCategoriaAnuidade(lanc.categoria)) continue;
    const mesIdx = extrairMesIndexISO(lanc.data, ano);
    if (mesIdx < 0) continue;

    if (lanc.tipo === 'Entrada') {
      valoresCaixa[mesIdx] += lanc.valor;
      qtdCaixa[mesIdx] += 1;
      encontrouLancamentoAnuidade = true;
    } else if (lanc.tipo === 'Saída' && lanc.origem === 'Estorno') {
      valoresCaixa[mesIdx] -= lanc.valor;
      qtdCaixa[mesIdx] = Math.max(0, qtdCaixa[mesIdx] - 1);
      encontrouLancamentoAnuidade = true;
    }
  }

  if (encontrouLancamentoAnuidade) {
    const valoresNormalizados = valoresCaixa.map((v) => Math.max(0, Math.round(v)));
    const total = valoresNormalizados.reduce((acc, v) => acc + v, 0);
    if (total > 0) {
      return {
        valoresCentavos: valoresNormalizados,
        quantidades: qtdCaixa,
        fonte: 'livro_caixa',
      };
    }
  }

  // Fallback para exercícios sem extrato bancário importado (ex.: 2024): usa baixas de parcelas pagas
  const valoresParcelas = Array<number>(12).fill(0);
  const qtdParcelas = Array<number>(12).fill(0);
  let encontrouParcelaPaga = false;

  for (const parcela of parcelas) {
    if (parcela.status !== 'Paga' || parcela.valorPago <= 0) continue;
    const mesIdx = extrairMesIndexISO(parcela.dataPagamento, ano);
    if (mesIdx < 0) continue;
    valoresParcelas[mesIdx] += parcela.valorPago;
    qtdParcelas[mesIdx] += 1;
    encontrouParcelaPaga = true;
  }

  if (encontrouParcelaPaga) {
    return {
      valoresCentavos: valoresParcelas.map((v) => Math.max(0, Math.round(v))),
      quantidades: qtdParcelas,
      fonte: 'parcelas',
    };
  }

  return {
    valoresCentavos: Array<number>(12).fill(0),
    quantidades: Array<number>(12).fill(0),
    fonte: 'vazio',
  };
}

function centavosParaReais(centavos: number): number {
  return Number((centavos / 100).toFixed(2));
}

/**
 * Calcula a evolução mensal e acumulada da arrecadação de anuidades de um exercício,
 * comparando com o exercício imediatamente anterior e com a meta prevista do exercício.
 */
export function calcularEvolucaoMensalAnuidades(params: {
  exercicio: number;
  lancamentos: Lancamento[];
  parcelas: Parcela[];
  anuidades: Anuidade[];
}): EvolucaoMensalAnuidadesResumo {
  const { exercicio, lancamentos, parcelas, anuidades } = params;
  const exercicioAnterior = exercicio - 1;

  const serieAtual = agregarSerieAnual(exercicio, lancamentos, parcelas);
  const serieAnterior = agregarSerieAnual(exercicioAnterior, lancamentos, parcelas);

  const previstoExercicioCentavos = anuidades
    .filter((a) => a.exercicio === exercicio)
    .reduce((acc, a) => acc + a.valorDevido, 0);

  let acumAtual = 0;
  let acumAnterior = 0;
  let melhorMes: EvolucaoMensalAnuidadesResumo['melhorMes'] = null;
  let mesesComMovimento = 0;
  let totalPagamentos = 0;

  const meses: PontoMensalAnuidade[] = MESES_CURTOS.map((mes, idx) => {
    const valAtual = serieAtual.valoresCentavos[idx];
    const valAnterior = serieAnterior.valoresCentavos[idx];
    const qtdAtual = serieAtual.quantidades[idx];
    const qtdAnterior = serieAnterior.quantidades[idx];

    acumAtual += valAtual;
    acumAnterior += valAnterior;
    totalPagamentos += qtdAtual;

    if (valAtual > 0) {
      mesesComMovimento++;
      if (!melhorMes || valAtual > melhorMes.valorCentavos) {
        melhorMes = {
          mes,
          mesCompleto: MESES_COMPLETOS[idx],
          valorCentavos: valAtual,
          quantidadePagamentos: qtdAtual,
        };
      }
    }

    const percentualPrevistoAcumulado =
      previstoExercicioCentavos > 0
        ? Number(((acumAtual / previstoExercicioCentavos) * 100).toFixed(1))
        : 0;

    return {
      mesIndex: idx,
      mes,
      mesCompleto: MESES_COMPLETOS[idx],
      arrecadadoCentavos: valAtual,
      arrecadadoReais: centavosParaReais(valAtual),
      acumuladoCentavos: acumAtual,
      acumuladoReais: centavosParaReais(acumAtual),
      anteriorCentavos: valAnterior,
      anteriorReais: centavosParaReais(valAnterior),
      acumuladoAnteriorCentavos: acumAnterior,
      acumuladoAnteriorReais: centavosParaReais(acumAnterior),
      quantidadePagamentos: qtdAtual,
      quantidadeAnterior: qtdAnterior,
      percentualPrevistoAcumulado,
    };
  });

  const totalArrecadadoCentavos = acumAtual;
  const totalAnteriorCentavos = acumAnterior;

  // Média mensal considerando os meses ativos (até o último mês com arrecadação no ano)
  let ultimoMesComValor = -1;
  for (let i = 11; i >= 0; i--) {
    if (serieAtual.valoresCentavos[i] > 0) {
      ultimoMesComValor = i;
      break;
    }
  }
  const divisorMedia = ultimoMesComValor >= 0 ? ultimoMesComValor + 1 : 0;
  const mediaMensalCentavos =
    divisorMedia > 0 ? Math.round(totalArrecadadoCentavos / divisorMedia) : 0;

  const percentualRealizado =
    previstoExercicioCentavos > 0
      ? Math.round((totalArrecadadoCentavos / previstoExercicioCentavos) * 100)
      : 0;

  const variacaoAnualPct =
    totalAnteriorCentavos > 0
      ? Number(
          (((totalArrecadadoCentavos - totalAnteriorCentavos) / totalAnteriorCentavos) * 100).toFixed(
            1
          )
        )
      : null;

  return {
    exercicio,
    exercicioAnterior,
    fonteDados: serieAtual.fonte,
    fonteDadosAnterior: serieAnterior.fonte,
    possuiDados: totalArrecadadoCentavos > 0,
    possuiDadosAnterior: totalAnteriorCentavos > 0,
    meses,
    totalArrecadadoCentavos,
    totalAnteriorCentavos,
    totalPagamentos,
    previstoExercicioCentavos,
    percentualRealizado,
    mediaMensalCentavos,
    mediaMensalReais: centavosParaReais(mediaMensalCentavos),
    mesesComMovimento,
    melhorMes,
    variacaoAnualPct,
  };
}

export interface FatiaAdimplencia {
  id: 'em_dia' | 'inadimplentes';
  nome: 'Em dia' | 'Inadimplentes';
  quantidade: number;
  percentual: number;
  cor: string;
}

export interface ProporcaoAdimplenciaResumo {
  escopo: 'geral' | 'exercicio';
  exercicio?: number;
  possuiDados: boolean;
  ativosTotal: number;
  naoAtivosCount: number;
  emDiaCount: number;
  inadimplentesCount: number;
  emDiaPct: number;
  inadimplentesPct: number;
  saldoVencidoTotalCentavos: number;
  fatias: FatiaAdimplencia[];
}

/**
 * Calcula a proporção de associados ativos em dia versus inadimplentes
 * (com pelo menos uma anuidade vencida e saldo em aberto), no escopo geral
 * ou filtrado por um exercício específico.
 */
export function calcularProporcaoAdimplencia(params: {
  associados: Associado[];
  anuidades: Anuidade[];
  hojeISO: string;
  exercicio?: number;
}): ProporcaoAdimplenciaResumo {
  const { associados, anuidades, hojeISO, exercicio } = params;
  const escopo = exercicio !== undefined ? 'exercicio' : 'geral';

  const ativos = associados.filter((a) => a.status === 'Ativo');
  const naoAtivosCount = associados.length - ativos.length;
  const ativosSet = new Set(ativos.map((a) => a.matricula));

  const anuidadesEscopo =
    exercicio !== undefined
      ? anuidades.filter((a) => a.exercicio === exercicio)
      : anuidades;

  let inadimplentesCount = 0;
  for (const assoc of ativos) {
    if (isAssociadoInadimplente(assoc, anuidadesEscopo, hojeISO)) {
      inadimplentesCount++;
    }
  }

  const ativosTotal = ativos.length;
  const emDiaCount = Math.max(0, ativosTotal - inadimplentesCount);

  const emDiaPct = ativosTotal > 0 ? Math.round((emDiaCount / ativosTotal) * 100) : 0;
  const inadimplentesPct = ativosTotal > 0 ? 100 - emDiaPct : 0;

  let saldoVencidoTotalCentavos = 0;
  for (const an of anuidadesEscopo) {
    if (!ativosSet.has(an.matricula)) continue;
    if (an.saldo <= 0 || an.status === 'Isento') continue;
    const statusAtual = calcularStatusAnuidade(
      an.valorDevido,
      an.valorPago,
      an.dataVencimento,
      hojeISO,
      false
    );
    if (statusAtual === 'Vencida') {
      saldoVencidoTotalCentavos += an.saldo;
    }
  }

  const fatias: FatiaAdimplencia[] =
    ativosTotal > 0
      ? [
          {
            id: 'em_dia',
            nome: 'Em dia',
            quantidade: emDiaCount,
            percentual: emDiaPct,
            cor: '#047857',
          },
          {
            id: 'inadimplentes',
            nome: 'Inadimplentes',
            quantidade: inadimplentesCount,
            percentual: inadimplentesPct,
            cor: '#B91C1C',
          },
        ]
      : [];

  return {
    escopo,
    exercicio,
    possuiDados: ativosTotal > 0,
    ativosTotal,
    naoAtivosCount,
    emDiaCount,
    inadimplentesCount,
    emDiaPct,
    inadimplentesPct,
    saldoVencidoTotalCentavos,
    fatias,
  };
}

export interface ResumoInadimplenciaPorExercicio {
  exercicio: number;
  anuidadesCount: number;
  isentosCount: number;
  quitadasCount: number;
  inadimplentesCount: number;
  previstoCentavos: number;
  recebidoCentavos: number;
  saldoAbertoCentavos: number;
  taxaRecebimentoPct: number;
}

export interface FaixaAgingInadimplencia {
  id: '1_exercicio' | '2_exercicios' | '3_ou_mais';
  label: string;
  associadosCount: number;
  saldoTotalCentavos: number;
}

export interface ItemInadimplenteExecutivo {
  matricula: string;
  nomeLiterario: string;
  categoria: Associado['categoria'];
  exercicios: number[];
  saldoTotalCentavos: number;
  possuiEmail: boolean;
}

export interface ResumoExecutivoInadimplencia {
  exercicioReferencia: number;
  dataEmissaoISO: string;
  ativosTotal: number;
  inadimplentesTotal: number;
  emDiaTotal: number;
  taxaInadimplenciaPct: number;
  taxaAdimplenciaPct: number;
  previstoExercicioCentavos: number;
  recebidoExercicioCentavos: number;
  saldoAbertoExercicioCentavos: number;
  dividaExerciciosAnterioresCentavos: number;
  saldoVencidoTotalCentavos: number;
  saldoAbertoTotalCentavos: number;
  creditosPendentesCentavos: number;
  porExercicio: ResumoInadimplenciaPorExercicio[];
  faixasAging: FaixaAgingInadimplencia[];
  inadimplentesLista: ItemInadimplenteExecutivo[];
}

/**
 * Consolida os indicadores executivos de inadimplência (visão geral + por exercício + aging)
 * respeitando LGPD (sem CPF, telefone, endereço ou e-mail pessoal) e sem abater créditos pendentes.
 */
export function calcularResumoExecutivoInadimplencia(params: {
  associados: Associado[];
  anuidades: Anuidade[];
  exercicioReferencia: number;
  hojeISO: string;
  creditos?: CreditoAssociado[];
}): ResumoExecutivoInadimplencia {
  const { associados, anuidades, exercicioReferencia, hojeISO, creditos = [] } = params;

  const ativos = associados.filter((a) => a.status === 'Ativo');
  const ativosMap = new Map(ativos.map((a) => [a.matricula, a]));

  let inadimplentesTotal = 0;
  for (const assoc of ativos) {
    if (isAssociadoInadimplente(assoc, anuidades, hojeISO)) {
      inadimplentesTotal++;
    }
  }
  const ativosTotal = ativos.length;
  const emDiaTotal = Math.max(0, ativosTotal - inadimplentesTotal);
  const taxaInadimplenciaPct =
    ativosTotal > 0 ? Math.round((inadimplentesTotal / ativosTotal) * 100) : 0;
  const taxaAdimplenciaPct = ativosTotal > 0 ? 100 - taxaInadimplenciaPct : 100;

  let previstoExercicioCentavos = 0;
  let recebidoExercicioCentavos = 0;
  let saldoAbertoExercicioCentavos = 0;
  let dividaExerciciosAnterioresCentavos = 0;
  let saldoVencidoTotalCentavos = 0;
  let saldoAbertoTotalCentavos = 0;

  const porExMap = new Map<
    number,
    {
      anuidadesCount: number;
      isentosCount: number;
      quitadasCount: number;
      inadimplentesCount: number;
      previstoCentavos: number;
      recebidoCentavos: number;
      saldoAbertoCentavos: number;
    }
  >();

  const debitoPorAtivo = new Map<string, { saldoTotal: number; exercicios: number[] }>();

  for (const an of anuidades) {
    const bucket = porExMap.get(an.exercicio) || {
      anuidadesCount: 0,
      isentosCount: 0,
      quitadasCount: 0,
      inadimplentesCount: 0,
      previstoCentavos: 0,
      recebidoCentavos: 0,
      saldoAbertoCentavos: 0,
    };

    const statusReal =
      an.status === 'Isento'
        ? 'Isento'
        : calcularStatusAnuidade(an.valorDevido, an.valorPago, an.dataVencimento, hojeISO, false);

    bucket.anuidadesCount += 1;
    bucket.previstoCentavos += an.valorDevido;
    bucket.recebidoCentavos += an.valorPago;
    bucket.saldoAbertoCentavos += an.saldo;

    if (statusReal === 'Isento') bucket.isentosCount += 1;
    else if (statusReal === 'Quitada') bucket.quitadasCount += 1;
    else if (an.saldo > 0 && statusReal === 'Vencida') bucket.inadimplentesCount += 1;

    porExMap.set(an.exercicio, bucket);

    if (an.exercicio === exercicioReferencia) {
      previstoExercicioCentavos += an.valorDevido;
      recebidoExercicioCentavos += an.valorPago;
      saldoAbertoExercicioCentavos += an.saldo;
    } else if (an.exercicio < exercicioReferencia) {
      dividaExerciciosAnterioresCentavos += an.saldo;
    }

    if (an.saldo > 0 && statusReal !== 'Isento') {
      saldoAbertoTotalCentavos += an.saldo;
      if (statusReal === 'Vencida') {
        saldoVencidoTotalCentavos += an.saldo;
      }

      if (ativosMap.has(an.matricula) && statusReal === 'Vencida') {
        const atual = debitoPorAtivo.get(an.matricula) || { saldoTotal: 0, exercicios: [] };
        atual.saldoTotal += an.saldo;
        if (!atual.exercicios.includes(an.exercicio)) {
          atual.exercicios.push(an.exercicio);
        }
        debitoPorAtivo.set(an.matricula, atual);
      }
    }
  }

  const porExercicio: ResumoInadimplenciaPorExercicio[] = Array.from(porExMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([exercicio, d]) => ({
      exercicio,
      ...d,
      taxaRecebimentoPct:
        d.previstoCentavos > 0 ? Math.round((d.recebidoCentavos / d.previstoCentavos) * 100) : 100,
    }));

  const inadimplentesLista: ItemInadimplenteExecutivo[] = Array.from(debitoPorAtivo.entries())
    .map(([matricula, info]) => {
      const assoc = ativosMap.get(matricula)!;
      return {
        matricula,
        nomeLiterario: assoc.nomeLiterario || assoc.nomeCivil,
        categoria: assoc.categoria,
        exercicios: [...info.exercicios].sort((a, b) => a - b),
        saldoTotalCentavos: info.saldoTotal,
        possuiEmail: Boolean(assoc.email && assoc.email.includes('@')),
      };
    })
    .sort((a, b) =>
      b.saldoTotalCentavos !== a.saldoTotalCentavos
        ? b.saldoTotalCentavos - a.saldoTotalCentavos
        : a.matricula.localeCompare(b.matricula)
    );

  const faixa1: FaixaAgingInadimplencia = {
    id: '1_exercicio',
    label: '1 exercício vencido',
    associadosCount: 0,
    saldoTotalCentavos: 0,
  };
  const faixa2: FaixaAgingInadimplencia = {
    id: '2_exercicios',
    label: '2 exercícios vencidos',
    associadosCount: 0,
    saldoTotalCentavos: 0,
  };
  const faixa3: FaixaAgingInadimplencia = {
    id: '3_ou_mais',
    label: '3+ exercícios vencidos',
    associadosCount: 0,
    saldoTotalCentavos: 0,
  };

  for (const item of inadimplentesLista) {
    if (item.exercicios.length === 1) {
      faixa1.associadosCount += 1;
      faixa1.saldoTotalCentavos += item.saldoTotalCentavos;
    } else if (item.exercicios.length === 2) {
      faixa2.associadosCount += 1;
      faixa2.saldoTotalCentavos += item.saldoTotalCentavos;
    } else {
      faixa3.associadosCount += 1;
      faixa3.saldoTotalCentavos += item.saldoTotalCentavos;
    }
  }

  const resumoCreditos = resumirCreditosPendentes(creditos);

  return {
    exercicioReferencia,
    dataEmissaoISO: hojeISO,
    ativosTotal,
    inadimplentesTotal,
    emDiaTotal,
    taxaInadimplenciaPct,
    taxaAdimplenciaPct,
    previstoExercicioCentavos,
    recebidoExercicioCentavos,
    saldoAbertoExercicioCentavos,
    dividaExerciciosAnterioresCentavos,
    saldoVencidoTotalCentavos,
    saldoAbertoTotalCentavos,
    creditosPendentesCentavos: resumoCreditos.totalCentavos,
    porExercicio,
    faixasAging: [faixa1, faixa2, faixa3],
    inadimplentesLista,
  };
}


