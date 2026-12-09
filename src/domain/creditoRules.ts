import { calcularStatusAnuidade, MOTIVO_ISENCAO_1O_ANO } from './anuidadeRules';
import { formatBRL, sanitizeId } from './formatters';
import {
  Anuidade,
  Associado,
  CreditoAssociado,
  Lancamento,
  OrigemCreditoAssociado,
  Parcela,
  StatusCreditoAssociado,
} from './types';

export interface ResumoCreditosPendentes {
  totalCentavos: number;
  quantidadeCreditos: number;
  quantidadeAssociados: number;
  porMatricula: Record<string, number>;
}

/**
 * Gera ID determinístico e idempotente para um crédito: cred_<id> (máx 128 chars).
 */
export function gerarIdCredito(chave: string): string {
  const limpo = sanitizeId(chave);
  const base = limpo.startsWith('cred_') ? limpo : `cred_${limpo}`;
  return base.slice(0, 128);
}

/**
 * Determina a origem contábil/pedagógica de uma sobra de pagamento de anuidade.
 */
export function classificarOrigemCredito(params: {
  associado?: Associado;
  anuidadesAssociado: Anuidade[];
  dataPagamento: string;
}): OrigemCreditoAssociado {
  const { associado, anuidadesAssociado, dataPagamento } = params;
  const anoPag = Number((dataPagamento || '').slice(0, 4));

  if (associado && (!associado.anoFiliacao || anuidadesAssociado.length === 0)) {
    return 'sem_anuidade_gerada';
  }
  if (!associado && anuidadesAssociado.length === 0) {
    return 'sem_anuidade_gerada';
  }

  const anuidadeAnoPag = anuidadesAssociado.find((a) => a.exercicio === anoPag);
  const isPrimeiroAnoIsento =
    Boolean(
      associado &&
        associado.anoFiliacao === anoPag &&
        associado.regraAnuidade === 'NOVO_2024' &&
        !associado.renunciaIsencao1oAno
    ) ||
    Boolean(
      anuidadeAnoPag &&
        anuidadeAnoPag.valorDevido === 0 &&
        (anuidadeAnoPag.motivoDesconto === MOTIVO_ISENCAO_1O_ANO ||
          anuidadeAnoPag.status === 'Isento')
    );

  if (isPrimeiroAnoIsento) {
    return 'pagamento_1o_ano';
  }

  return 'excedente_pagamento';
}

export function criarCreditoAssociado(params: {
  chaveId: string;
  matricula: string;
  data: string;
  valorCentavos: number;
  origem: OrigemCreditoAssociado;
  lancamentoId?: string;
  documento?: string;
  exercicioReferencia?: number;
  criadoEm?: string;
}): CreditoAssociado {
  const valor = Math.round(params.valorCentavos);
  if (valor <= 0) {
    throw new Error('Valor do crédito deve ser maior que zero.');
  }
  const anoRef =
    params.exercicioReferencia ?? (Number((params.data || '').slice(0, 4)) || undefined);

  return {
    id: gerarIdCredito(params.chaveId),
    matricula: params.matricula.trim().slice(0, 32),
    data: (params.data || '').slice(0, 20),
    valor,
    origem: params.origem,
    ...(params.lancamentoId ? { lancamentoId: params.lancamentoId.slice(0, 128) } : {}),
    ...(params.documento ? { documento: params.documento.slice(0, 120) } : {}),
    ...(anoRef ? { exercicioReferencia: anoRef } : {}),
    status: 'pendente',
    criadoEm: (params.criadoEm || new Date().toISOString()).slice(0, 40),
  };
}

export function resumirCreditosPendentes(
  creditos: CreditoAssociado[]
): ResumoCreditosPendentes {
  const porMatricula: Record<string, number> = {};
  let totalCentavos = 0;
  let quantidadeCreditos = 0;

  for (const c of creditos) {
    if (c.status !== 'pendente' || c.valor <= 0) continue;
    totalCentavos += c.valor;
    quantidadeCreditos++;
    porMatricula[c.matricula] = (porMatricula[c.matricula] || 0) + c.valor;
  }

  return {
    totalCentavos,
    quantidadeCreditos,
    quantidadeAssociados: Object.keys(porMatricula).length,
    porMatricula,
  };
}

export function obterSaldoCreditoPendente(
  matricula: string,
  creditos: CreditoAssociado[]
): number {
  let total = 0;
  for (const c of creditos) {
    if (c.matricula === matricula && c.status === 'pendente' && c.valor > 0) {
      total += c.valor;
    }
  }
  return total;
}

export function formatarOrigemCredito(origem: OrigemCreditoAssociado): string {
  switch (origem) {
    case 'pagamento_1o_ano':
      return 'Pagamento no 1º ano (devido R$ 0)';
    case 'sem_anuidade_gerada':
      return 'Sem anuidade gerada';
    case 'excedente_pagamento':
    default:
      return 'Excedente de pagamento';
  }
}

export function formatarStatusCredito(status: StatusCreditoAssociado): string {
  switch (status) {
    case 'pendente':
      return 'Pendente';
    case 'aplicado':
      return 'Aplicado';
    case 'reclassificado':
      return 'Reclassificado (Doação)';
    case 'devolvido':
      return 'Devolvido';
    default:
      return status;
  }
}

export interface ResultadoAplicarCredito {
  creditoAtualizado: CreditoAssociado;
  anuidadeAtualizada: Anuidade;
  parcelaCriada: Parcela;
  creditoResidual?: CreditoAssociado;
}

/**
 * Aplica explicitamente um crédito pendente em uma anuidade aberta do mesmo associado.
 * Nunca é executado automaticamente; requer decisão fundamentada da tesouraria/admin.
 */
export function aplicarCreditoEmAnuidadeDomain(params: {
  credito: CreditoAssociado;
  anuidade: Anuidade;
  decisao: string;
  usuario: string;
  hojeISO: string;
  nowISO?: string;
}): ResultadoAplicarCredito {
  const { credito, anuidade, usuario, hojeISO } = params;
  const decisao = params.decisao.trim();
  const nowISO = (params.nowISO || new Date().toISOString()).slice(0, 40);

  if (credito.status !== 'pendente') {
    throw new Error('Somente créditos com status pendente podem ser aplicados.');
  }
  if (!decisao) {
    throw new Error('Informe o motivo/decisão para aplicar o crédito.');
  }
  if (credito.matricula !== anuidade.matricula) {
    throw new Error('O crédito e a anuidade pertencem a matrículas diferentes.');
  }
  if (anuidade.saldo <= 0 || anuidade.status === 'Isento') {
    throw new Error('A anuidade escolhida não possui saldo em aberto.');
  }

  const valorAplicado = Math.min(credito.valor, anuidade.saldo);
  const residual = credito.valor - valorAplicado;
  const novoValorPago = anuidade.valorPago + valorAplicado;
  const novoSaldo = Math.max(0, anuidade.valorDevido - novoValorPago);
  const novoStatus = calcularStatusAnuidade(
    anuidade.valorDevido,
    novoValorPago,
    anuidade.dataVencimento,
    hojeISO
  );

  const anuidadeAtualizada: Anuidade = {
    ...anuidade,
    valorPago: novoValorPago,
    saldo: novoSaldo,
    status: novoStatus,
  };

  const parcelaId = sanitizeId(`${credito.id}_an_${anuidade.exercicio}`).slice(0, 128);
  const parcelaCriada: Parcela = {
    id: parcelaId,
    anuidadeId: anuidade.id,
    matricula: anuidade.matricula,
    exercicio: anuidade.exercicio,
    numero: 1,
    totalParcelas: 1,
    vencimento: anuidade.dataVencimento,
    valor: valorAplicado,
    valorPago: valorAplicado,
    dataPagamento: credito.data,
    formaPagamento: 'PIX',
    status: 'Paga',
    ...(credito.lancamentoId ? { lancamentoCaixaId: credito.lancamentoId } : {}),
    historico: `Aplicação de crédito ${credito.id} (${formatBRL(valorAplicado)}): ${decisao}`.slice(
      0,
      500
    ),
  };

  const creditoAtualizado: CreditoAssociado = {
    ...credito,
    status: 'aplicado',
    anuidadeAplicadaId: anuidade.id,
    decisao: decisao.slice(0, 300),
    decididoPor: usuario.slice(0, 200),
    decididoEm: nowISO,
  };

  const creditoResidual: CreditoAssociado | undefined =
    residual > 0
      ? criarCreditoAssociado({
          chaveId: `${credito.id}_res_${anuidade.exercicio}`,
          matricula: credito.matricula,
          data: credito.data,
          valorCentavos: residual,
          origem: 'excedente_pagamento',
          lancamentoId: credito.lancamentoId,
          documento: credito.documento,
          exercicioReferencia: credito.exercicioReferencia,
          criadoEm: nowISO,
        })
      : undefined;

  return {
    creditoAtualizado,
    anuidadeAtualizada,
    parcelaCriada,
    creditoResidual,
  };
}

export function reclassificarCreditoComoDoacaoDomain(params: {
  credito: CreditoAssociado;
  lancamento?: Lancamento;
  decisao: string;
  usuario: string;
  nowISO?: string;
}): {
  creditoAtualizado: CreditoAssociado;
  lancamentoAtualizado?: Lancamento;
} {
  const { credito, lancamento, usuario } = params;
  const decisao = params.decisao.trim();
  const nowISO = (params.nowISO || new Date().toISOString()).slice(0, 40);

  if (credito.status !== 'pendente') {
    throw new Error('Somente créditos pendentes podem ser reclassificados.');
  }
  if (!decisao) {
    throw new Error('Informe o motivo/decisão para reclassificar o crédito.');
  }

  const creditoAtualizado: CreditoAssociado = {
    ...credito,
    status: 'reclassificado',
    decisao: decisao.slice(0, 300),
    decididoPor: usuario.slice(0, 200),
    decididoEm: nowISO,
  };

  const lancamentoAtualizado: Lancamento | undefined = lancamento
    ? {
        ...lancamento,
        categoria: 'Contribuições e Doações',
      }
    : undefined;

  return { creditoAtualizado, lancamentoAtualizado };
}

export function registrarDevolucaoCreditoDomain(params: {
  credito: CreditoAssociado;
  lancamentoSaida: Lancamento;
  decisao: string;
  usuario: string;
  nowISO?: string;
}): { creditoAtualizado: CreditoAssociado } {
  const { credito, lancamentoSaida, usuario } = params;
  const decisao = params.decisao.trim();
  const nowISO = (params.nowISO || new Date().toISOString()).slice(0, 40);

  if (credito.status !== 'pendente') {
    throw new Error('Somente créditos pendentes podem registrar devolução.');
  }
  if (!decisao) {
    throw new Error('Informe o motivo/decisão da devolução.');
  }
  if (lancamentoSaida.tipo !== 'Saída') {
    throw new Error('O lançamento informado para devolução deve ser uma Saída no Livro Caixa.');
  }

  const textoDecisao = `${decisao} [Saída caixa: ${lancamentoSaida.id} em ${lancamentoSaida.data}, ${formatBRL(lancamentoSaida.valor)}]`.slice(
    0,
    300
  );

  return {
    creditoAtualizado: {
      ...credito,
      status: 'devolvido',
      decisao: textoDecisao,
      decididoPor: usuario.slice(0, 200),
      decididoEm: nowISO,
    },
  };
}
