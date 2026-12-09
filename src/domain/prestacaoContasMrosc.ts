import { CentroCustoConfig, Lancamento, MetaFomento } from './types';
import { formatDateBR, normalizeName } from './formatters';

export const RODAPE_LEGAL_MROSC_PADRAO =
  'Lei nº 13.019/2014, arts. 51 (conta específica), 53 (pagamentos por transferência eletrônica), 63 a 72 (prestação de contas); Decreto Municipal regulamentador aplicável.';

export interface PeriodoExecucaoFomento {
  inicio?: string; // YYYY-MM-DD
  fim?: string; // YYYY-MM-DD
  saldoInicialCentavos?: number;
  saldoExtratoInformadoCentavos?: number | null;
  rodapeLegal?: string;
}

export type AlertaMroscTipo =
  | 'fora_vigencia'
  | 'sem_rubrica'
  | 'sem_documento_fiscal'
  | 'conta_incorreta'
  | 'mistura_recursos'
  | 'pagamento_especie'
  | 'rubrica_estourada';

export interface AlertaMrosc {
  tipo: AlertaMroscTipo;
  severidade: 'alta' | 'media';
  lancamentoId?: string;
  rubricaId?: string;
  mensagem: string;
}

export interface ExecucaoRubricaMrosc {
  id: string;
  nome: string;
  previsto: number; // centavos
  executado: number; // centavos
  saldo: number; // centavos
  percentualExecutado: number; // 0..N (2 casas)
  estourada: boolean;
}

export interface PagamentoMrosc {
  lancamentoId: string;
  data: string; // YYYY-MM-DD
  favorecido: string;
  cpfCnpj: string;
  documentoFiscal: string;
  rubricaId: string;
  rubricaNome: string;
  conta: string;
  historico: string;
  valor: number; // centavos
}

export interface ResumoExecucaoFomento {
  valorPrevistoTotal: number;
  contrapartidaPrevista: number;
  repassesRecebidos: number;
  rendimentosAplicacao: number;
  totalEntradas: number;
  despesasPagas: number;
  despesasSemRubrica: number;
  saldoAtual: number;
  saldoADevolver: number;
}

export interface ConciliacaoContaFomento {
  contaEspecifica: string;
  saldoInicial: number;
  entradas: number;
  saidas: number;
  saldoFinalCalculado: number;
  saldoExtratoInformado: number | null;
  diferenca: number | null;
  conciliada: boolean | null;
}

export interface RelatorioExecucaoFomento {
  centro: CentroCustoConfig;
  periodo: {
    inicio: string;
    fim: string;
  };
  resumo: ResumoExecucaoFomento;
  execucaoRubricas: ExecucaoRubricaMrosc[];
  relacaoPagamentos: PagamentoMrosc[];
  conciliacaoConta: ConciliacaoContaFomento;
  alertas: AlertaMrosc[];
  execucaoObjeto: MetaFomento[];
  rodapeLegal: string;
}

function isRendimentoAplicacao(l: Lancamento): boolean {
  const norm = normalizeName(`${l.categoria} ${l.historico}`);
  return (
    norm.includes('rendimento') ||
    norm.includes('aplicac') ||
    norm.includes('receitas financ') ||
    norm.includes('remuneracao')
  );
}

function isPagamentoEmEspecie(l: Lancamento): boolean {
  const contaNorm = normalizeName(l.conta || '');
  const histNorm = normalizeName(l.historico || '');
  return (
    contaNorm.includes('especie') ||
    contaNorm.includes('dinheiro') ||
    histNorm.includes('em especie') ||
    histNorm.includes('pago em dinheiro') ||
    histNorm.includes('pagamento em dinheiro')
  );
}

/**
 * Gera o Relatório de Execução Financeira MROSC (Lei nº 13.019/2014) para um Termo de Fomento.
 * Função pura, valores em centavos.
 */
export function gerarRelatorioExecucaoFomento(
  centro: CentroCustoConfig,
  lancamentos: Lancamento[],
  periodo: PeriodoExecucaoFomento = {}
): RelatorioExecucaoFomento {
  const inicio = periodo.inicio ?? centro.vigenciaInicio ?? '';
  const fim = periodo.fim ?? centro.vigenciaFim ?? '';
  const saldoInicial = periodo.saldoInicialCentavos ?? 0;
  const contaEspecifica = (centro.contaSegregada || '').trim();

  const dentroPeriodo = (data: string) => {
    if (inicio && data < inicio) return false;
    if (fim && data > fim) return false;
    return true;
  };

  const lancsPeriodo = lancamentos.filter((l) => dentroPeriodo(l.data));
  const lancsTermo = lancsPeriodo
    .filter((l) => l.centroCusto === centro.nome)
    .sort((a, b) => a.data.localeCompare(b.data));

  const rubricasConfig = centro.rubricas ?? [];
  const rubricasMap = new Map(rubricasConfig.map((r) => [r.id, r]));
  const executadoPorRubrica = new Map<string, number>();

  let repassesRecebidos = 0;
  let rendimentosAplicacao = 0;
  let despesasPagas = 0;
  let despesasSemRubrica = 0;

  const relacaoPagamentos: PagamentoMrosc[] = [];
  const alertas: AlertaMrosc[] = [];

  for (const l of lancsTermo) {
    // Alerta de conta incorreta: lançamento do termo fora da conta específica
    if (contaEspecifica && l.conta !== contaEspecifica) {
      alertas.push({
        tipo: 'conta_incorreta',
        severidade: 'alta',
        lancamentoId: l.id,
        mensagem: `Lançamento de ${formatDateBR(l.data)} (${l.historico}) registrado na conta "${l.conta}", diferente da conta específica "${contaEspecifica}".`,
      });
    }

    if (l.tipo === 'Entrada') {
      if (isRendimentoAplicacao(l)) {
        rendimentosAplicacao += l.valor;
      } else {
        repassesRecebidos += l.valor;
      }
      continue;
    }

    if (l.tipo === 'Saída') {
      despesasPagas += l.valor;

      const rubrica = l.rubricaId ? rubricasMap.get(l.rubricaId) : undefined;
      if (rubrica) {
        executadoPorRubrica.set(rubrica.id, (executadoPorRubrica.get(rubrica.id) ?? 0) + l.valor);
      } else {
        despesasSemRubrica += l.valor;
        alertas.push({
          tipo: 'sem_rubrica',
          severidade: 'media',
          lancamentoId: l.id,
          mensagem: `Despesa de ${formatDateBR(l.data)} ("${l.historico}") sem rubrica vinculada do Plano de Trabalho.`,
        });
      }

      const docFiscal = (l.numeroDocumentoFiscal || l.documento || '').trim();
      if (!docFiscal) {
        alertas.push({
          tipo: 'sem_documento_fiscal',
          severidade: 'media',
          lancamentoId: l.id,
          mensagem: `Despesa de ${formatDateBR(l.data)} ("${l.historico}") sem número de documento fiscal (NF/recibo).`,
        });
      }

      // Alerta fora da vigência
      const antesVigencia = Boolean(centro.vigenciaInicio && l.data < centro.vigenciaInicio);
      const aposVigencia = Boolean(centro.vigenciaFim && l.data > centro.vigenciaFim);
      if (antesVigencia || aposVigencia) {
        alertas.push({
          tipo: 'fora_vigencia',
          severidade: 'alta',
          lancamentoId: l.id,
          mensagem: `Despesa em ${formatDateBR(l.data)} ("${l.historico}") está fora da vigência do termo (${formatDateBR(centro.vigenciaInicio)} a ${formatDateBR(centro.vigenciaFim)}).`,
        });
      }

      // Alerta pagamento em espécie (art. 53 da Lei 13.019/2014)
      if (isPagamentoEmEspecie(l)) {
        alertas.push({
          tipo: 'pagamento_especie',
          severidade: 'alta',
          lancamentoId: l.id,
          mensagem: `Despesa em ${formatDateBR(l.data)} ("${l.historico}") registrada em espécie/dinheiro. O MROSC exige transferência eletrônica, salvo exceção justificada.`,
        });
      }

      relacaoPagamentos.push({
        lancamentoId: l.id,
        data: l.data,
        favorecido: (l.nomeContraparte || '').trim() || '—',
        cpfCnpj: (l.fornecedorCnpjCpf || l.cpfCnpjContraparte || '').trim() || '—',
        documentoFiscal: docFiscal || '—',
        rubricaId: rubrica?.id || '',
        rubricaNome: rubrica?.nome || 'Sem rubrica',
        conta: l.conta,
        historico: l.historico,
        valor: l.valor,
      });
    }
  }

  // Alerta de mistura de recursos: lançamento de outro centro pago/movimentado pela conta específica do termo
  if (contaEspecifica) {
    for (const l of lancsPeriodo) {
      if (l.centroCusto !== centro.nome && l.conta === contaEspecifica) {
        alertas.push({
          tipo: 'mistura_recursos',
          severidade: 'alta',
          lancamentoId: l.id,
          mensagem: `Mistura de recursos: lançamento de ${formatDateBR(l.data)} do centro "${l.centroCusto}" ("${l.historico}") movimentado na conta específica do termo ("${contaEspecifica}").`,
        });
      }
    }
  }

  // Execução por rubrica
  const execucaoRubricas: ExecucaoRubricaMrosc[] = rubricasConfig.map((r) => {
    const executado = executadoPorRubrica.get(r.id) ?? 0;
    const saldo = r.valorPrevisto - executado;
    const percentualExecutado =
      r.valorPrevisto > 0
        ? Math.round((executado / r.valorPrevisto) * 10000) / 100
        : executado > 0
        ? 100
        : 0;
    const estourada = executado > r.valorPrevisto;
    if (estourada) {
      alertas.push({
        tipo: 'rubrica_estourada',
        severidade: 'alta',
        rubricaId: r.id,
        mensagem: `Rubrica "${r.nome}" ultrapassou 100% do previsto (${percentualExecutado.toFixed(1)}%). Remanejamento exige aditivo ou autorização do concedente.`,
      });
    }
    return {
      id: r.id,
      nome: r.nome,
      previsto: r.valorPrevisto,
      executado,
      saldo,
      percentualExecutado,
      estourada,
    };
  });

  // Conciliação da conta específica
  let entradasConta = 0;
  let saidasConta = 0;

  if (contaEspecifica) {
    for (const l of lancsPeriodo) {
      if (l.tipo === 'Entrada' && l.conta === contaEspecifica) {
        entradasConta += l.valor;
      } else if (l.tipo === 'Saída' && l.conta === contaEspecifica) {
        saidasConta += l.valor;
      } else if (l.tipo === 'Transferência') {
        if (l.conta === contaEspecifica) saidasConta += l.valor;
        if (l.contaDestino === contaEspecifica) entradasConta += l.valor;
      }
    }
  } else {
    entradasConta = repassesRecebidos + rendimentosAplicacao;
    saidasConta = despesasPagas;
  }

  const saldoFinalCalculado = saldoInicial + entradasConta - saidasConta;
  const saldoExtratoInformado =
    periodo.saldoExtratoInformadoCentavos !== undefined &&
    periodo.saldoExtratoInformadoCentavos !== null
      ? periodo.saldoExtratoInformadoCentavos
      : null;
  const diferenca =
    saldoExtratoInformado !== null ? saldoFinalCalculado - saldoExtratoInformado : null;
  const conciliada = diferenca !== null ? diferenca === 0 : null;

  const totalEntradas = repassesRecebidos + rendimentosAplicacao;
  const saldoAtual = saldoInicial + totalEntradas - despesasPagas;
  const saldoADevolver = Math.max(0, saldoAtual);

  const valorPrevistoTotal =
    centro.valorTotal ??
    (centro.parcelasRepasse && centro.parcelasRepasse.length > 0
      ? centro.parcelasRepasse.reduce((acc, p) => acc + p.valor, 0)
      : rubricasConfig.reduce((acc, r) => acc + r.valorPrevisto, 0));

  return {
    centro,
    periodo: { inicio, fim },
    resumo: {
      valorPrevistoTotal,
      contrapartidaPrevista: centro.contrapartida ?? 0,
      repassesRecebidos,
      rendimentosAplicacao,
      totalEntradas,
      despesasPagas,
      despesasSemRubrica,
      saldoAtual,
      saldoADevolver,
    },
    execucaoRubricas,
    relacaoPagamentos,
    conciliacaoConta: {
      contaEspecifica: contaEspecifica || 'Não definida',
      saldoInicial,
      entradas: entradasConta,
      saidas: saidasConta,
      saldoFinalCalculado,
      saldoExtratoInformado,
      diferenca,
      conciliada,
    },
    alertas,
    execucaoObjeto: centro.metas ?? [],
    rodapeLegal:
      periodo.rodapeLegal?.trim() ||
      centro.rodapeLegalMrosc?.trim() ||
      RODAPE_LEGAL_MROSC_PADRAO,
  };
}

function escCsv(val: string | number): string {
  const s = String(val ?? '');
  if (s.includes(';') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function fmtNum(centavos: number): string {
  return (centavos / 100).toFixed(2).replace('.', ',');
}

export function gerarRelatorioMroscCSV(rel: RelatorioExecucaoFomento): string {
  const linhas: string[][] = [];

  linhas.push(['RELATÓRIO DE EXECUÇÃO FINANCEIRA — MROSC']);
  linhas.push(['Termo / Projeto', rel.centro.nome]);
  linhas.push(['Número do Termo', rel.centro.numeroTermo || '—']);
  linhas.push(['Órgão Concedente', rel.centro.orgaoConcedente || '—']);
  linhas.push(['Objeto', rel.centro.objeto || '—']);
  linhas.push([
    'Período',
    `${formatDateBR(rel.periodo.inicio)} a ${formatDateBR(rel.periodo.fim)}`,
  ]);
  linhas.push([]);

  linhas.push(['RESUMO FINANCEIRO', 'Valor (R$)']);
  linhas.push(['Recursos previstos', fmtNum(rel.resumo.valorPrevistoTotal)]);
  linhas.push(['Contrapartida prevista', fmtNum(rel.resumo.contrapartidaPrevista)]);
  linhas.push(['Repasses recebidos', fmtNum(rel.resumo.repassesRecebidos)]);
  linhas.push(['Rendimentos de aplicação', fmtNum(rel.resumo.rendimentosAplicacao)]);
  linhas.push(['Total de entradas', fmtNum(rel.resumo.totalEntradas)]);
  linhas.push(['Despesas pagas', fmtNum(rel.resumo.despesasPagas)]);
  linhas.push(['Saldo atual', fmtNum(rel.resumo.saldoAtual)]);
  linhas.push(['Saldo a devolver ao fim da vigência', fmtNum(rel.resumo.saldoADevolver)]);
  linhas.push([]);

  linhas.push(['EXECUÇÃO POR RUBRICA', 'Previsto (R$)', 'Executado (R$)', 'Saldo (R$)', '% Executado', 'Situação']);
  for (const r of rel.execucaoRubricas) {
    linhas.push([
      r.nome,
      fmtNum(r.previsto),
      fmtNum(r.executado),
      fmtNum(r.saldo),
      `${r.percentualExecutado.toFixed(2).replace('.', ',')}%`,
      r.estourada ? 'Acima de 100% (requer aditivo/autorização)' : 'Regular',
    ]);
  }
  if (rel.resumo.despesasSemRubrica > 0) {
    linhas.push([
      'Despesas sem rubrica vinculada',
      '0,00',
      fmtNum(rel.resumo.despesasSemRubrica),
      fmtNum(-rel.resumo.despesasSemRubrica),
      '—',
      'Pendente de classificação',
    ]);
  }
  linhas.push([]);

  linhas.push([
    'RELAÇÃO DE PAGAMENTOS',
    'Favorecido',
    'CPF/CNPJ',
    'Documento Fiscal',
    'Rubrica',
    'Histórico',
    'Valor (R$)',
  ]);
  for (const p of rel.relacaoPagamentos) {
    linhas.push([
      formatDateBR(p.data),
      p.favorecido,
      p.cpfCnpj,
      p.documentoFiscal,
      p.rubricaNome,
      p.historico,
      fmtNum(p.valor),
    ]);
  }
  linhas.push([]);

  linhas.push(['CONCILIAÇÃO DA CONTA ESPECÍFICA', rel.conciliacaoConta.contaEspecifica]);
  linhas.push(['Saldo inicial', fmtNum(rel.conciliacaoConta.saldoInicial)]);
  linhas.push(['(+) Entradas', fmtNum(rel.conciliacaoConta.entradas)]);
  linhas.push(['(-) Saídas', fmtNum(rel.conciliacaoConta.saidas)]);
  linhas.push(['(=) Saldo final calculado', fmtNum(rel.conciliacaoConta.saldoFinalCalculado)]);
  linhas.push([
    'Saldo informado do extrato',
    rel.conciliacaoConta.saldoExtratoInformado !== null
      ? fmtNum(rel.conciliacaoConta.saldoExtratoInformado)
      : 'Não informado',
  ]);
  linhas.push([
    'Diferença',
    rel.conciliacaoConta.diferenca !== null ? fmtNum(rel.conciliacaoConta.diferenca) : '—',
  ]);
  linhas.push([]);

  if (rel.execucaoObjeto.length > 0) {
    linhas.push(['EXECUÇÃO DO OBJETO (METAS)', 'Indicador', 'Previsto', 'Realizado', 'Justificativa']);
    for (const m of rel.execucaoObjeto) {
      linhas.push([
        m.descricao,
        m.indicador,
        m.previsto,
        m.realizado || '—',
        m.justificativa || '—',
      ]);
    }
    linhas.push([]);
  }

  linhas.push(['Base legal', rel.rodapeLegal]);

  return `\uFEFF${linhas.map((row) => row.map(escCsv).join(';')).join('\r\n')}`;
}
