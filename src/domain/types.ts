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

export type ProvedorEmailTipo = 'emailjs' | 'firebase_trigger' | 'manual';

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

export interface CentroCustoConfig {
  id: string;
  nome: string;
  tipo: 'Institucional' | 'Termo de Fomento';
  contaSegregada?: string;
  ativo: boolean;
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
  antes?: string;
  depois?: string;
}

export interface AppDataState {
  associados: Associado[];
  anuidades: Anuidade[];
  parcelas: Parcela[];
  lancamentos: Lancamento[];
  planoContas: PlanoConta[];
  configExercicios: Record<number, ConfigExercicio>;
  configEntidade: ConfigEntidade;
  cobrancas: Cobranca[];
  vinculosPendentes: VinculoPendente[];
  auditoria: Auditoria[];
  usuarios: UsuarioSistema[];
}
