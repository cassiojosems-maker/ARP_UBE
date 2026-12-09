export type PapelUsuario = 'admin' | 'tesouraria' | 'consulta';

export interface UsuarioSistema {
  uid: string;
  email: string;
  nome: string;
  papel: PapelUsuario;
  ativo: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export type RegraAnuidade = 'NOVO_2024' | 'ANTERIOR_2024' | '';
export type CategoriaAssociado = 'Efetivo' | 'Honorário/Benemérito' | 'Isento por deliberação';
export type StatusAssociado = 'Ativo' | 'Licenciado' | 'Desligado' | 'A confirmar';

export interface Associado {
  matricula: string;
  nomeCivil: string;
  nomeLiterario: string;
  aniversarioDDMM: string;
  dataFiliacao: string; // YYYY-MM-DD or ''
  anoFiliacao: number | null;
  regraAnuidade: RegraAnuidade;
  renunciaIsencao1oAno?: boolean;
  categoria: CategoriaAssociado;
  ataIsencao?: string;
  status: StatusAssociado;
  dataStatus?: string; // YYYY-MM-DD
  email: string;
  telefone: string;
  endereco: string;
  cpf?: string;
  aliases: string[];
  pendenciasCadastro?: string;
  dadosIncompletos?: boolean;
  filiacaoProvisoria?: boolean;
  dataFiliacaoConfirmada?: boolean;
  observacoes: string;
  oposicaoComunicacao?: boolean;
  anonimizado?: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export type StatusAnuidade = 'Isento' | 'Quitada' | 'Parcial' | 'Em aberto' | 'Vencida';

export interface Anuidade {
  id: string; // {matricula}_{exercicio}
  matricula: string;
  nomeLiterario: string;
  exercicio: number;
  valorIntegral: number; // centavos
  percentualDesconto: number; // 0..100
  motivoDesconto: string;
  valorDevido: number; // centavos
  valorPago: number; // centavos
  saldo: number; // centavos
  dataVencimento: string; // YYYY-MM-DD
  status: StatusAnuidade;
  acordoId?: string;
  motivoUltimoEstorno?: string;
}

export type FormaPagamento = 'PIX' | 'Dinheiro' | 'Transferência' | 'Boleto' | '';
export type StatusParcela = 'Paga' | 'A vencer' | 'Vencida' | 'Cancelada';

export interface Parcela {
  id: string;
  anuidadeId: string;
  acordoId?: string;
  matricula: string;
  exercicio: number;
  numero: number;
  totalParcelas: number;
  vencimento: string; // YYYY-MM-DD
  valor: number; // centavos
  valorPago: number; // centavos
  dataPagamento: string; // YYYY-MM-DD or ''
  formaPagamento: FormaPagamento;
  status: StatusParcela;
  lancamentoCaixaId?: string;
  reciboNumero?: string;
  historico?: string;
  motivoEstorno?: string;
}

export type TipoLancamento = 'Entrada' | 'Saída' | 'Transferência';
export type OrigemLancamento =
  | 'Manual'
  | 'Import extrato'
  | 'Import caixa histórico'
  | 'Baixa de parcela'
  | 'Estorno';

export interface Lancamento {
  id: string;
  data: string; // YYYY-MM-DD
  tipo: TipoLancamento;
  conta: string;
  contaDestino?: string;
  categoria: string;
  centroCusto: string;
  historico: string;
  documento: string;
  cpfCnpjContraparte?: string;
  nomeContraparte?: string;
  valor: number; // centavos (sempre positivo)
  parcelaId?: string;
  comprovanteUrl?: string;
  conciliado: boolean;
  origem: OrigemLancamento;
  estornoDeId?: string;
  classificacaoOriginal?: string;
  rubricaId?: string;
  numeroDocumentoFiscal?: string;
  fornecedorCnpjCpf?: string;
}

export type OrigemCreditoAssociado =
  | 'excedente_pagamento'
  | 'pagamento_1o_ano'
  | 'sem_anuidade_gerada';

export type StatusCreditoAssociado =
  | 'pendente'
  | 'aplicado'
  | 'reclassificado'
  | 'devolvido';

export interface CreditoAssociado {
  id: string; // cred_<lancamentoId ou idPagamento>
  matricula: string;
  data: string; // YYYY-MM-DD
  valor: number; // centavos (> 0)
  origem: OrigemCreditoAssociado;
  lancamentoId?: string;
  documento?: string;
  exercicioReferencia?: number;
  status: StatusCreditoAssociado;
  decisao?: string; // texto até 300
  anuidadeAplicadaId?: string;
  decididoPor?: string;
  decididoEm?: string;
  criadoEm: string;
}

export interface PlanoConta {
  id: string;
  nome: string;
  grupo: 'Receita' | 'Despesa';
  ativo: boolean;
}

export interface ConfigExercicio {
  ano: number;
  valorIntegral: number; // centavos (30000 = R$ 300,00)
  dataVencimento: string; // YYYY-MM-DD (ex: 2026-03-31)
  percentualDesconto2oAno: number; // 50
  exercicioInicialCobranca: number; // 2024
  permiteParcelamento: boolean;
  maxParcelas: number; // 10
  aplicarMultaJuros: boolean;
  chavePix: string;
  textoCobranca: string;
  diasTravaCobranca: number; // 15
}

export type ProvedorEmailTipo = 'emailjs' | 'firebase_trigger' | 'manual' | 'apps_script';

export interface EmailJsConfig {
  serviceId: string;
  templateId: string;
  publicKey: string;
  limiteMensal: number;
  enviosMesAtual: number;
  mesReferencia: string; // YYYY-MM
}

export interface ContaBancariaConfig {
  id: string;
  nome: string;
  tipo: 'Conta Corrente' | 'Aplicação' | 'Espécie' | 'Projeto Fomento';
  centroCustoVinculado?: string;
  saldoAberturaPorAno: Record<string, number>; // centavos
}

export interface MetaFomento {
  id: string;
  descricao: string;
  indicador: string;
  previsto: string;
  realizado?: string;
  justificativa?: string;
}

export interface RubricaFomento {
  id: string;
  nome: string;
  valorPrevisto: number; // centavos
}

export interface ParcelaRepasseFomento {
  numero: number;
  valor: number; // centavos
  dataPrevista: string; // YYYY-MM-DD
}

export interface CentroCustoConfig {
  id: string;
  nome: string;
  tipo: 'Institucional' | 'Termo de Fomento';
  contaSegregada?: string;
  ativo: boolean;
  numeroTermo?: string;
  orgaoConcedente?: string;
  objeto?: string;
  vigenciaInicio?: string; // YYYY-MM-DD
  vigenciaFim?: string; // YYYY-MM-DD
  valorTotal?: number; // centavos
  contrapartida?: number; // centavos
  metas?: MetaFomento[];
  rubricas?: RubricaFomento[];
  parcelasRepasse?: ParcelaRepasseFomento[];
  rodapeLegalMrosc?: string;
}

export interface LayoutExtratoSalvo {
  id: string;
  nome: string;
  linhaCabecalho: number;
  colData: number;
  colHistorico: number;
  colDocumento: number;
  colValor: number;
  colTipoDC?: number;
  colClassificacao?: number;
  colComplemento?: number;
}

export interface DetalhamentoCaixaItem {
  descricao: string;
  valorCentavos: number;
}

export interface DetalhamentoCaixaEspecie {
  itens: DetalhamentoCaixaItem[];
  totalCentavos: number;
  custodiantes: DetalhamentoCaixaItem[];
}

export interface ConfigEntidade {
  nome: string;
  sigla: string;
  cnpj: string;
  endereco: string;
  emailTesouraria: string;
  telefoneTesouraria: string;
  chavePixPadrao: string;
  baseLegalLgpd: string;
  provedorEmail: ProvedorEmailTipo;
  emailJsConfig: EmailJsConfig;
  contasBancarias: ContaBancariaConfig[];
  centrosCusto: CentroCustoConfig[];
  saldosAbertura: Record<string, number>; // ano -> saldo total abertura em centavos
  sequenciaRecibos: Record<string, number>; // ano -> último número de recibo
  layoutsExtrato: LayoutExtratoSalvo[];
  detalhamentoCaixaPorAno?: Record<string, DetalhamentoCaixaEspecie>;
  gerarAnuidadesAutomaticamente?: boolean;
  rodapeLegalMroscPadrao?: string;
}

export interface DestinatarioCobranca {
  matricula: string;
  nomeLiterario: string;
  email: string;
  valorTotal: number; // centavos
  exercicios: number[];
  status: 'enviado' | 'falhou' | 'sem_email' | 'enviado_manual';
  erro?: string;
}

export interface Cobranca {
  id: string;
  data: string; // ISO
  usuario: string;
  exerciciosCobrados: number[];
  destinatarios: DestinatarioCobranca[];
  provedorUsado: ProvedorEmailTipo;
  chavesImportadas?: string[];
}

export interface VinculoPendente {
  id: string;
  nomeOrigem: string;
  origem: string;
  exercicios: string;
  matriculaSugerida: string;
  nomeSugerido: string;
  confianca: 'exato' | 'provavel' | 'nao encontrado';
  resolvido: boolean;
  matriculaVinculada?: string;
}

export interface Auditoria {
  id: string;
  quem: string;
  uid: string;
  quando: string; // ISO
  acao: string;
  colecao: string;
  docId: string;
  resumo?: string;
  refs?: string;
  antes?: string;
  depois?: string;
}

export interface AppDataState {
  associados: Associado[];
  anuidades: Anuidade[];
  parcelas: Parcela[];
  creditos: CreditoAssociado[];
  lancamentos: Lancamento[];
  planoContas: PlanoConta[];
  configExercicios: Record<number, ConfigExercicio>;
  configEntidade: ConfigEntidade;
  cobrancas: Cobranca[];
  vinculosPendentes: VinculoPendente[];
  auditoria: Auditoria[];
  usuarios: UsuarioSistema[];
}
