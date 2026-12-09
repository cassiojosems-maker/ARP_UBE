import {
  Anuidade,
  Associado,
  ConfigExercicio,
  Lancamento,
  Parcela,
  PlanoConta,
  StatusAnuidade,
  StatusParcela,
} from './types';
import { addMonthsISO, formatBRL, formatDateBR } from './formatters';

export const MOTIVO_ISENCAO_1O_ANO = 'Isenção 1º ano';
export const MOTIVO_ISENCAO_1O_ANO_RENUNCIADA =
  'Isenção 1º ano não utilizada (optou por pagar)';

export interface CalculoAnuidadeResultado {
  elegivel: boolean;
  motivoInelegibilidade?: string;
  anuidade?: Anuidade;
}

/**
 * Calcula o status atual de uma anuidade com base em valorDevido, valorPago, saldo e dataVencimento.
 */
export function calcularStatusAnuidade(
  valorDevido: number,
  valorPago: number,
  dataVencimentoISO: string,
  hojeISO: string,
  isIsentoExplicit = false
): StatusAnuidade {
  if (isIsentoExplicit || valorDevido <= 0) {
    return 'Isento';
  }
  const saldo = Math.max(0, valorDevido - valorPago);
  if (saldo === 0) {
    return 'Quitada';
  }
  if (hojeISO > dataVencimentoISO) {
    return 'Vencida';
  }
  if (valorPago > 0 && saldo > 0) {
    return 'Parcial';
  }
  return 'Em aberto';
}

/**
 * Calcula o status de uma parcela individual.
 */
export function calcularStatusParcela(
  parcela: Pick<Parcela, 'valor' | 'valorPago' | 'vencimento' | 'status'>,
  hojeISO: string
): StatusParcela {
  if (parcela.status === 'Cancelada') return 'Cancelada';
  if (parcela.valorPago >= parcela.valor && parcela.valor > 0) return 'Paga';
  if (hojeISO > parcela.vencimento) return 'Vencida';
  return 'A vencer';
}

/**
 * Aplica as regras estatutárias da UBE-MS para um associado em um exercício específico:
 * - Sem data/ano de filiação: não gera (vai para pendências de cadastro).
 * - Licenciado / Desligado: não gera a partir da data/ano do status.
 * - Honorário/Benemérito ou Isento por deliberação: isento (R$ 0,00).
 * - Regra A (NOVO_2024):
 *     1º exercício (anoFiliacao === exercicio): Isento (100% desconto)
 *     2º exercício (exercicio === anoFiliacao + 1): percentualDesconto2oAno (padrão 50%)
 *     3º exercício em diante: Valor integral
 * - Regra B (ANTERIOR_2024):
 *     Valor integral em todos os exercícios >= config.exercicioInicialCobranca (padrão 2024)
 */
export function calcularAnuidadeParaAssociado(
  associado: Associado,
  config: ConfigExercicio,
  hojeISO: string
): CalculoAnuidadeResultado {
  if (associado.status === 'A confirmar') {
    return { elegivel: false, motivoInelegibilidade: 'Status a confirmar' };
  }

  if (associado.status === 'Licenciado' || associado.status === 'Desligado') {
    const anoStatus = associado.dataStatus ? Number(associado.dataStatus.slice(0, 4)) : config.ano;
    if (config.ano >= anoStatus) {
      return {
        elegivel: false,
        motivoInelegibilidade: `Associado ${associado.status.toLowerCase()}`,
      };
    }
  }

  const anoFiliacao =
    associado.anoFiliacao ??
    (associado.dataFiliacao && /^\d{4}/.test(associado.dataFiliacao)
      ? Number(associado.dataFiliacao.slice(0, 4))
      : null);

  if (!anoFiliacao) {
    return { elegivel: false, motivoInelegibilidade: 'Sem data de filiação (Pendência de cadastro)' };
  }

  // Se o exercício for anterior à filiação do associado, não se aplica
  if (config.ano < anoFiliacao) {
    return { elegivel: false, motivoInelegibilidade: 'Exercício anterior à filiação' };
  }

  const id = `${associado.matricula}_${config.ano}`;
  const valorIntegral = Math.max(0, Math.round(config.valorIntegral));

  // Isenções estatutárias ou por deliberação
  if (associado.categoria === 'Honorário/Benemérito' || associado.categoria === 'Isento por deliberação') {
    const motivo =
      associado.categoria === 'Isento por deliberação'
        ? associado.ataIsencao
          ? `Deliberação (${associado.ataIsencao})`
          : 'Deliberação da diretoria'
        : 'Honorário/Benemérito';
    return {
      elegivel: true,
      anuidade: {
        id,
        matricula: associado.matricula,
        nomeLiterario: associado.nomeLiterario || associado.nomeCivil,
        exercicio: config.ano,
        valorIntegral,
        percentualDesconto: 100,
        motivoDesconto: motivo,
        valorDevido: 0,
        valorPago: 0,
        saldo: 0,
        dataVencimento: config.dataVencimento,
        status: 'Isento',
      },
    };
  }

  const regraEfetiva =
    associado.regraAnuidade || (anoFiliacao >= 2024 ? 'NOVO_2024' : 'ANTERIOR_2024');

  let percentualDesconto = 0;
  let motivoDesconto = '';

  if (regraEfetiva === 'NOVO_2024') {
    const anosDesdeFiliacao = config.ano - anoFiliacao;
    if (anosDesdeFiliacao === 0) {
      if (associado.renunciaIsencao1oAno) {
        percentualDesconto = 0;
        motivoDesconto = MOTIVO_ISENCAO_1O_ANO_RENUNCIADA;
      } else {
        percentualDesconto = 100;
        motivoDesconto = MOTIVO_ISENCAO_1O_ANO;
      }
    } else if (anosDesdeFiliacao === 1) {
      percentualDesconto = Math.min(100, Math.max(0, config.percentualDesconto2oAno));
      motivoDesconto = `${percentualDesconto}% 2º ano`;
    } else {
      percentualDesconto = 0;
      motivoDesconto = '';
    }
  } else {
    // Regra B (ANTERIOR_2024)
    const inicioCobranca = config.exercicioInicialCobranca ?? 2024;
    if (config.ano < inicioCobranca) {
      return {
        elegivel: false,
        motivoInelegibilidade: `Exercício anterior ao início de cobrança (${inicioCobranca})`,
      };
    }
    percentualDesconto = 0;
    motivoDesconto = '';
  }

  const valorDesconto = Math.round((valorIntegral * percentualDesconto) / 100);
  const valorDevido = Math.max(0, valorIntegral - valorDesconto);
  const isIsento = valorDevido === 0;
  const status = calcularStatusAnuidade(valorDevido, 0, config.dataVencimento, hojeISO, isIsento);

  return {
    elegivel: true,
    anuidade: {
      id,
      matricula: associado.matricula,
      nomeLiterario: associado.nomeLiterario || associado.nomeCivil,
      exercicio: config.ano,
      valorIntegral,
      percentualDesconto,
      motivoDesconto,
      valorDevido,
      valorPago: 0,
      saldo: valorDevido,
      dataVencimento: config.dataVencimento,
      status,
    },
  };
}

export interface PreviewGeracaoLote {
  novasAnuidades: Anuidade[];
  jaExistentes: number;
  ignoradosSemData: Associado[];
  ignoradosOutros: { associado: Associado; motivo: string }[];
  totalPrevistoCentavos: number;
  totalIsentos: number;
  totalComDesconto50: number;
  totalIntegrais: number;
}

/**
 * Prévia idempotente da geração em lote de anuidades de um exercício.
 */
export function gerarPreviaLoteAnuidades(
  associados: Associado[],
  anuidadesExistentes: Anuidade[],
  config: ConfigExercicio,
  hojeISO: string
): PreviewGeracaoLote {
  const existentesSet = new Set(
    anuidadesExistentes.filter((a) => a.exercicio === config.ano).map((a) => a.matricula)
  );

  const novasAnuidades: Anuidade[] = [];
  const ignoradosSemData: Associado[] = [];
  const ignoradosOutros: { associado: Associado; motivo: string }[] = [];
  let jaExistentes = 0;

  for (const assoc of associados) {
    if (existentesSet.has(assoc.matricula)) {
      jaExistentes++;
      continue;
    }

    const res = calcularAnuidadeParaAssociado(assoc, config, hojeISO);
    if (res.elegivel && res.anuidade) {
      novasAnuidades.push(res.anuidade);
    } else if (res.motivoInelegibilidade?.includes('Sem data de filiação')) {
      ignoradosSemData.push(assoc);
    } else {
      ignoradosOutros.push({
        associado: assoc,
        motivo: res.motivoInelegibilidade || 'Não elegível',
      });
    }
  }

  return {
    novasAnuidades,
    jaExistentes,
    ignoradosSemData,
    ignoradosOutros,
    totalPrevistoCentavos: novasAnuidades.reduce((acc, a) => acc + a.valorDevido, 0),
    totalIsentos: novasAnuidades.filter((a) => a.status === 'Isento').length,
    totalComDesconto50: novasAnuidades.filter(
      (a) => a.percentualDesconto > 0 && a.percentualDesconto < 100
    ).length,
    totalIntegrais: novasAnuidades.filter((a) => a.percentualDesconto === 0 && a.valorDevido > 0)
      .length,
  };
}

export interface ExercicioAnuidadePendente {
  ano: number;
  quantidade: number;
}

/**
 * Percorre do exercício inicial até o ano de hojeISO e devolve os exercícios
 * que ainda possuem anuidades elegíveis pendentes de geração.
 */
export function exerciciosComAnuidadesPendentes(
  associados: Associado[],
  anuidadesExistentes: Anuidade[],
  obterConfig: (ano: number) => ConfigExercicio,
  hojeISO: string,
  exercicioInicial = 2024
): ExercicioAnuidadePendente[] {
  const anoAtual = Number(hojeISO.slice(0, 4));
  if (!Number.isFinite(anoAtual) || anoAtual < exercicioInicial) {
    return [];
  }

  const pendentes: ExercicioAnuidadePendente[] = [];
  for (let ano = exercicioInicial; ano <= anoAtual; ano++) {
    const cfg = obterConfig(ano);
    const previa = gerarPreviaLoteAnuidades(associados, anuidadesExistentes, cfg, hojeISO);
    if (previa.novasAnuidades.length > 0) {
      pendentes.push({ ano, quantidade: previa.novasAnuidades.length });
    }
  }
  return pendentes;
}

/**
 * Divide um total em centavos em N parcelas mensais, colocando o resíduo de centavos na ÚLTIMA parcela.
 */
export function gerarParcelasComResiduo(params: {
  totalCentavos: number;
  numParcelas: number;
  primeiroVencimentoISO: string;
  anuidadeId: string;
  matricula: string;
  exercicio: number;
  hojeISO: string;
  acordoId?: string;
  idPrefix?: string;
}): Parcela[] {
  const {
    totalCentavos,
    numParcelas,
    primeiroVencimentoISO,
    anuidadeId,
    matricula,
    exercicio,
    hojeISO,
    acordoId,
    idPrefix,
  } = params;

  const n = Math.max(1, Math.floor(numParcelas));
  const total = Math.max(0, Math.round(totalCentavos));
  const valorBase = Math.floor(total / n);
  const residuo = total - valorBase * n;

  const prefix = idPrefix || (acordoId ? `ac_${acordoId}` : `parc_${anuidadeId}`);
  const parcelas: Parcela[] = [];

  for (let i = 1; i <= n; i++) {
    const valor = i === n ? valorBase + residuo : valorBase;
    const vencimento = addMonthsISO(primeiroVencimentoISO, i - 1);
    const status: StatusParcela = hojeISO > vencimento ? 'Vencida' : 'A vencer';
    parcelas.push({
      id: `${prefix}_${String(i).padStart(2, '0')}de${String(n).padStart(2, '0')}`,
      anuidadeId,
      acordoId,
      matricula,
      exercicio,
      numero: i,
      totalParcelas: n,
      vencimento,
      valor,
      valorPago: 0,
      dataPagamento: '',
      formaPagamento: '',
      status,
    });
  }

  return parcelas;
}

export interface AlocacaoFIFOItem {
  anuidadeId: string;
  exercicio: number;
  saldoAnterior: number;
  valorAlocado: number;
  novoValorPago: number;
  novoSaldo: number;
}

export interface ResultadoAlocacaoFIFO {
  alocacoes: AlocacaoFIFOItem[];
  excedenteCentavos: number;
}

/**
 * Aloca um valor recebido (em centavos) nas anuidades abertas do associado pela regra FIFO
 * (do exercício mais antigo para o mais recente).
 */
export function alocarPagamentoFIFO(
  valorRecebidoCentavos: number,
  anuidadesAssociado: Anuidade[]
): ResultadoAlocacaoFIFO {
  let restante = Math.max(0, Math.round(valorRecebidoCentavos));
  const ordenadas = [...anuidadesAssociado]
    .filter((a) => a.saldo > 0 && a.status !== 'Isento')
    .sort((a, b) => a.exercicio - b.exercicio);

  const alocacoes: AlocacaoFIFOItem[] = [];

  for (const anuidade of ordenadas) {
    if (restante <= 0) break;
    const valorAlocado = Math.min(restante, anuidade.saldo);
    if (valorAlocado > 0) {
      alocacoes.push({
        anuidadeId: anuidade.id,
        exercicio: anuidade.exercicio,
        saldoAnterior: anuidade.saldo,
        valorAlocado,
        novoValorPago: anuidade.valorPago + valorAlocado,
        novoSaldo: Math.max(0, anuidade.saldo - valorAlocado),
      });
      restante -= valorAlocado;
    }
  }

  return {
    alocacoes,
    excedenteCentavos: restante,
  };
}

/**
 * Verifica se um associado ativo está inadimplente (possui saldo > 0 em qualquer anuidade vencida).
 */
export function isAssociadoInadimplente(
  associado: Associado,
  anuidades: Anuidade[],
  hojeISO: string
): boolean {
  if (associado.status !== 'Ativo') return false;
  return anuidades.some((a) => {
    if (a.matricula !== associado.matricula) return false;
    if (a.saldo <= 0 || a.status === 'Isento') return false;
    const statusAtual = calcularStatusAnuidade(
      a.valorDevido,
      a.valorPago,
      a.dataVencimento,
      hojeISO,
      false
    );
    return statusAtual === 'Vencida';
  });
}

/**
 * Recalcula status de anuidades (sem alterar valores já pagos).
 */
export function atualizarStatusAnuidades(anuidades: Anuidade[], hojeISO: string): Anuidade[] {
  return anuidades.map((a) => {
    const saldo = Math.max(0, a.valorDevido - a.valorPago);
    const status = calcularStatusAnuidade(
      a.valorDevido,
      a.valorPago,
      a.dataVencimento,
      hojeISO,
      a.valorDevido === 0
    );
    return { ...a, saldo, status };
  });
}

export interface TemplateCobrancaVars {
  nome_literario: string;
  exercicios: string;
  valor_total: string;
  detalhe_por_exercicio: string;
  chave_pix: string;
  prazo: string;
}

export function renderizarTemplateCobranca(
  template: string,
  vars: TemplateCobrancaVars
): string {
  return template
    .replace(/\{\{\s*nome_literario\s*\}\}/g, vars.nome_literario)
    .replace(/\{\{\s*exercicios\s*\}\}/g, vars.exercicios)
    .replace(/\{\{\s*valor_total\s*\}\}/g, vars.valor_total)
    .replace(/\{\{\s*detalhe_por_exercicio\s*\}\}/g, vars.detalhe_por_exercicio)
    .replace(/\{\{\s*chave_pix\s*\}\}/g, vars.chave_pix)
    .replace(/\{\{\s*prazo\s*\}\}/g, vars.prazo);
}

export function montarMensagemWhatsApp(
  associado: Associado,
  anuidadesEmAberto: Anuidade[],
  chavePix: string
): string {
  const total = anuidadesEmAberto.reduce((acc, a) => acc + a.saldo, 0);
  const anos = anuidadesEmAberto
    .sort((a, b) => a.exercicio - b.exercicio)
    .map((a) => `${a.exercicio} (${formatBRL(a.saldo)}, venc. ${formatDateBR(a.dataVencimento)})`)
    .join('; ');
  return [
    `Olá, ${associado.nomeLiterario || associado.nomeCivil}!`,
    `Aqui é a Tesouraria da UBE-MS. Verificamos pendência de anuidade referente a: ${anos}.`,
    `Total em aberto: ${formatBRL(total)}.`,
    `Chave PIX da UBE-MS: ${chavePix}.`,
    `Caso deseje parcelar ou já tenha efetuado o pagamento, por favor responda com o comprovante. Muito obrigado!`,
  ].join('\n');
}

export interface LinhaDRERubrica {
  categoria: string;
  meses: number[]; // 12 posições (0 = Jan ... 11 = Dez) em centavos
  total: number;
}

export interface DemonstrativoMensal {
  exercicio: number;
  saldoInicialMes: number[];
  receitas: LinhaDRERubrica[];
  totalReceitasMes: number[];
  totalReceitasAno: number;
  despesas: LinhaDRERubrica[];
  totalDespesasMes: number[];
  totalDespesasAno: number;
  resultadoMes: number[];
  resultadoAno: number;
  saldoFinalMes: number[];
  aplicacoesMes: number[];
  contaCorrenteMes: number[];
  saldoBancoMes: number[];
  valorCaixaEspecieMes: number[];
  diferencaMes: number[];
}

/**
 * Calcula o Demonstrativo de Resultados Mensal (layout Prestação de Contas UBE-MS)
 * segregando opcionalmente por centro de custo. Transferências internas não contam como receita nem despesa.
 */
export function calcularDemonstrativoMensal(params: {
  exercicio: number;
  lancamentos: Lancamento[];
  planoContas: PlanoConta[];
  saldoInicialAnoCentavos: number;
  saldoInicialContaCorrenteCentavos: number;
  saldoInicialAplicacaoCentavos: number;
  saldoInicialEspecieCentavos: number;
  centroCustoFiltro?: string; // vazio = Institucional ou todos conforme escolha
}): DemonstrativoMensal {
  const {
    exercicio,
    lancamentos,
    planoContas,
    saldoInicialAnoCentavos,
    saldoInicialContaCorrenteCentavos,
    saldoInicialAplicacaoCentavos,
    saldoInicialEspecieCentavos,
    centroCustoFiltro,
  } = params;

  const filtrados = lancamentos.filter((l) => {
    const ano = Number(l.data.slice(0, 4));
    if (ano !== exercicio) return false;
    if (centroCustoFiltro && l.centroCusto !== centroCustoFiltro) return false;
    return true;
  });

  const receitasNomes = new Set(
    planoContas.filter((p) => p.grupo === 'Receita').map((p) => p.nome)
  );
  const despesasNomes = new Set(
    planoContas.filter((p) => p.grupo === 'Despesa').map((p) => p.nome)
  );

  // Garantir que categorias existentes nos lançamentos apareçam no demonstrativo
  for (const l of filtrados) {
    if (l.tipo === 'Entrada') receitasNomes.add(l.categoria);
    if (l.tipo === 'Saída') despesasNomes.add(l.categoria);
  }

  const receitasMap = new Map<string, number[]>();
  receitasNomes.forEach((n) => receitasMap.set(n, Array(12).fill(0)));

  const despesasMap = new Map<string, number[]>();
  despesasNomes.forEach((n) => despesasMap.set(n, Array(12).fill(0)));

  const deltaCC = Array(12).fill(0);
  const deltaAplic = Array(12).fill(0);
  const deltaEspecie = Array(12).fill(0);

  const aplicarNaConta = (conta: string, mesIdx: number, delta: number) => {
    const norm = conta.toLowerCase();
    if (norm.includes('aplica')) {
      deltaAplic[mesIdx] += delta;
    } else if (norm.includes('espécie') || norm.includes('especie') || norm.includes('caixa')) {
      deltaEspecie[mesIdx] += delta;
    } else {
      deltaCC[mesIdx] += delta;
    }
  };

  for (const l of filtrados) {
    const mes = Number(l.data.slice(5, 7)) - 1;
    if (mes < 0 || mes > 11) continue;

    if (l.tipo === 'Entrada') {
      const arr = receitasMap.get(l.categoria);
      if (arr) arr[mes] += l.valor;
      aplicarNaConta(l.conta, mes, l.valor);
    } else if (l.tipo === 'Saída') {
      const arr = despesasMap.get(l.categoria);
      if (arr) arr[mes] += l.valor;
      aplicarNaConta(l.conta, mes, -l.valor);
    } else if (l.tipo === 'Transferência') {
      aplicarNaConta(l.conta, mes, -l.valor);
      if (l.contaDestino) {
        aplicarNaConta(l.contaDestino, mes, l.valor);
      }
    }
  }

  const receitas: LinhaDRERubrica[] = Array.from(receitasMap.entries()).map(([categoria, meses]) => ({
    categoria,
    meses,
    total: meses.reduce((a, b) => a + b, 0),
  }));

  const despesas: LinhaDRERubrica[] = Array.from(despesasMap.entries()).map(([categoria, meses]) => ({
    categoria,
    meses,
    total: meses.reduce((a, b) => a + b, 0),
  }));

  const totalReceitasMes = Array(12).fill(0);
  const totalDespesasMes = Array(12).fill(0);
  for (let m = 0; m < 12; m++) {
    totalReceitasMes[m] = receitas.reduce((acc, r) => acc + r.meses[m], 0);
    totalDespesasMes[m] = despesas.reduce((acc, d) => acc + d.meses[m], 0);
  }

  const resultadoMes = totalReceitasMes.map((rec, m) => rec - totalDespesasMes[m]);
  const saldoInicialMes = Array(12).fill(0);
  const saldoFinalMes = Array(12).fill(0);
  const contaCorrenteMes = Array(12).fill(0);
  const aplicacoesMes = Array(12).fill(0);
  const saldoBancoMes = Array(12).fill(0);
  const valorCaixaEspecieMes = Array(12).fill(0);
  const diferencaMes = Array(12).fill(0);

  let saldoAtual = saldoInicialAnoCentavos;
  let ccAtual = saldoInicialContaCorrenteCentavos;
  let aplicAtual = saldoInicialAplicacaoCentavos;
  let especieAtual = saldoInicialEspecieCentavos;

  for (let m = 0; m < 12; m++) {
    saldoInicialMes[m] = saldoAtual;
    saldoAtual = saldoAtual + resultadoMes[m];
    saldoFinalMes[m] = saldoAtual;

    ccAtual += deltaCC[m];
    aplicAtual += deltaAplic[m];
    especieAtual += deltaEspecie[m];

    contaCorrenteMes[m] = ccAtual;
    aplicacoesMes[m] = aplicAtual;
    saldoBancoMes[m] = ccAtual + aplicAtual;
    valorCaixaEspecieMes[m] = especieAtual;
    diferencaMes[m] = saldoFinalMes[m] - (saldoBancoMes[m] + valorCaixaEspecieMes[m]);
  }

  return {
    exercicio,
    saldoInicialMes,
    receitas,
    totalReceitasMes,
    totalReceitasAno: totalReceitasMes.reduce((a, b) => a + b, 0),
    despesas,
    totalDespesasMes,
    totalDespesasAno: totalDespesasMes.reduce((a, b) => a + b, 0),
    resultadoMes,
    resultadoAno: resultadoMes.reduce((a, b) => a + b, 0),
    saldoFinalMes,
    aplicacoesMes,
    contaCorrenteMes,
    saldoBancoMes,
    valorCaixaEspecieMes,
    diferencaMes,
  };
}
