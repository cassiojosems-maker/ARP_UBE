import {
  ConfigEntidade,
  ConfigExercicio,
  PlanoConta,
  UsuarioSistema,
} from '../domain/types';

export const PLANO_CONTAS_INICIAL: PlanoConta[] = [
  // Receitas
  { id: 'rec_anuidade', nome: 'Anuidade', grupo: 'Receita', ativo: true },
  { id: 'rec_doacoes', nome: 'Contribuições e Doações', grupo: 'Receita', ativo: true },
  { id: 'rec_camisetas', nome: 'Camisetas e Bags', grupo: 'Receita', ativo: true },
  { id: 'rec_livros', nome: 'Venda de livros e Piúna', grupo: 'Receita', ativo: true },
  { id: 'rec_feiras', nome: 'Feiras e Festivais', grupo: 'Receita', ativo: true },
  { id: 'rec_reembolsos', nome: 'Reembolsos - Eventos e Projetos', grupo: 'Receita', ativo: true },
  { id: 'rec_aplicacoes', nome: 'Receitas Financ. - Aplicações', grupo: 'Receita', ativo: true },

  // Despesas
  { id: 'desp_editoracao', nome: 'Serviços de Editoração e Design', grupo: 'Despesa', ativo: true },
  { id: 'desp_confeccao', nome: 'Confecção - camisetas e bags', grupo: 'Despesa', ativo: true },
  { id: 'desp_lanches', nome: 'Lanches e Coffee Break', grupo: 'Despesa', ativo: true },
  { id: 'desp_tarifas', nome: 'Tarifas bancárias', grupo: 'Despesa', ativo: true },
  { id: 'desp_contador', nome: 'Contador', grupo: 'Despesa', ativo: true },
  { id: 'desp_dominio', nome: 'Domínio - Site - Provedores', grupo: 'Despesa', ativo: true },
  { id: 'desp_grafica', nome: 'Gráfica e Impressões Digitais', grupo: 'Despesa', ativo: true },
  { id: 'desp_certificado', nome: 'Certificado Digital', grupo: 'Despesa', ativo: true },
  { id: 'desp_ajuda_custo', nome: 'Ajuda de custo - eventos', grupo: 'Despesa', ativo: true },
  { id: 'desp_expediente', nome: 'Material de Expediente/Oficinas', grupo: 'Despesa', ativo: true },
  { id: 'desp_caches', nome: 'Cachês - eventos e palestras', grupo: 'Despesa', ativo: true },
  { id: 'desp_marketing', nome: 'Marketing', grupo: 'Despesa', ativo: true },
  { id: 'desp_tributos', nome: 'Tributos e taxas públicas', grupo: 'Despesa', ativo: true },
  { id: 'desp_homenagens', nome: 'Homenagens', grupo: 'Despesa', ativo: true },
  { id: 'desp_moveis', nome: 'Móveis e Equipamentos', grupo: 'Despesa', ativo: true },
  { id: 'desp_sonorizacao', nome: 'Sonorização de Eventos', grupo: 'Despesa', ativo: true },
  { id: 'desp_producao', nome: 'Produção de Eventos', grupo: 'Despesa', ativo: true },
  { id: 'desp_cartorio', nome: 'Cartório', grupo: 'Despesa', ativo: true },
  { id: 'desp_correios', nome: 'Correios', grupo: 'Despesa', ativo: true },
  { id: 'desp_passagens', nome: 'Passagens aéreas', grupo: 'Despesa', ativo: true },
  { id: 'desp_coroas', nome: 'Coroas de Flores', grupo: 'Despesa', ativo: true },
  { id: 'desp_transporte', nome: 'Transporte - Fretes', grupo: 'Despesa', ativo: true },
];

export const TEMPLATE_COBRANCA_PADRAO = `Prezado(a) {{nome_literario}},

Cumprimentando-o(a) cordialmente, a Tesouraria da União Brasileira de Escritores de Mato Grosso do Sul (UBE-MS) informa que constam em aberto as anuidades referentes ao(s) exercício(s): {{exercicios}}.

Detalhamento por exercício:
{{detalhe_por_exercicio}}

Valor total em aberto: {{valor_total}}
Prazo sugerido para regularização: {{prazo}}

Para efetuar o pagamento via PIX, utilize a chave abaixo:
Chave PIX: {{chave_pix}}

Caso prefira parcelar o saldo em aberto, basta responder a este e-mail para formalizarmos um acordo de parcelamento junto à Tesouraria.

Atenciosamente,
Tesouraria — UBE-MS`;

export function criarConfigExercicioPadrao(ano: number, chavePix = '02.955.649/0001-91 (CNPJ UBE-MS)'): ConfigExercicio {
  return {
    ano,
    valorIntegral: 30000, // R$ 300,00
    dataVencimento: `${ano}-03-31`,
    percentualDesconto2oAno: 50,
    exercicioInicialCobranca: 2024,
    permiteParcelamento: true,
    maxParcelas: 10,
    aplicarMultaJuros: false,
    chavePix,
    textoCobranca: TEMPLATE_COBRANCA_PADRAO,
    diasTravaCobranca: 15,
  };
}

export const CONFIG_EXERCICIOS_INICIAL: Record<number, ConfigExercicio> = {
  2024: criarConfigExercicioPadrao(2024),
  2025: criarConfigExercicioPadrao(2025),
  2026: criarConfigExercicioPadrao(2026),
};

export const CONFIG_ENTIDADE_INICIAL: ConfigEntidade = {
  nome: 'União Brasileira de Escritores de Mato Grosso do Sul',
  sigla: 'UBE-MS',
  cnpj: '02.955.649/0001-91',
  endereco: 'Campo Grande — Mato Grosso do Sul',
  emailTesouraria: 'tesouraria@ubems.org.br',
  telefoneTesouraria: '(67) 99235-2174',
  chavePixPadrao: '02.955.649/0001-91 (CNPJ UBE-MS)',
  baseLegalLgpd:
    'Tratamento de nome civil, nome literário, contato (e-mail/telefone) e registros financeiros fundamentado no art. 7º, V da LGPD (Lei nº 13.709/2018), necessário à execução e gestão do vínculo associativo e cobrança de anuidades. Data de aniversário e endereço são tratados com base no legítimo interesse institucional para comunicação cultural (art. 7º, IX), assegurado o direito de oposição do titular. CPF é opcional, exibido mascarado para perfis não-administradores e omitido em relatórios de cobrança (art. 6º, III).',
  provedorEmail: 'emailjs',
  emailJsConfig: {
    serviceId: '',
    templateId: '',
    publicKey: '',
    limiteMensal: 200,
    enviosMesAtual: 0,
    mesReferencia: new Date().toISOString().slice(0, 7),
  },
  contasBancarias: [
    {
      id: 'cc_bb',
      nome: 'Conta Corrente BB',
      tipo: 'Conta Corrente',
      saldoAberturaPorAno: {
        '2022': 1109902,
        '2023': 73700,
        '2024': 0,
        '2025': 575983,
        '2026': 430996,
      },
    },
    {
      id: 'aplic_bb',
      nome: 'Aplicação BB RF Simples Ágil',
      tipo: 'Aplicação',
      saldoAberturaPorAno: {
        '2024': 211767,
        '2025': 23398,
        '2026': 25406,
      },
    },
    {
      id: 'caixa_especie',
      nome: 'Caixa em espécie',
      tipo: 'Espécie',
      saldoAberturaPorAno: {
        '2024': 0,
        '2025': 58656,
        '2026': 48656,
      },
    },
    {
      id: 'cc_fomento_38_noite',
      nome: 'Conta Específica — Termo de Fomento 38ª Noite da Poesia',
      tipo: 'Projeto Fomento',
      centroCustoVinculado: 'Termo de Fomento - 38ª Noite da Poesia',
      saldoAberturaPorAno: {
        '2024': 0,
        '2025': 0,
        '2026': 0,
      },
    },
  ],
  centrosCusto: [
    {
      id: 'cc_institucional',
      nome: 'Institucional',
      tipo: 'Institucional',
      ativo: true,
    },
    {
      id: 'cc_fomento_noite_poesia',
      nome: 'Termo de Fomento - 38ª Noite da Poesia',
      tipo: 'Termo de Fomento',
      contaSegregada: 'Conta Específica — Termo de Fomento 38ª Noite da Poesia',
      ativo: true,
    },
  ],
  saldosAbertura: {
    '2022': 1109902, // R$ 11.099,02 (JAN/2022 SALDO ANT.)
    '2023': 73700, // R$ 737,00 (JAN/2023 SALDO ANT.)
    '2024': 211767, // R$ 2.117,67
    '2025': 658037, // R$ 6.580,37 (CC 5.759,83 + Aplic. 233,98 + Espécie 586,56)
    '2026': 505058, // R$ 5.050,58
  },
  sequenciaRecibos: {
    '2022': 0,
    '2023': 0,
    '2024': 0,
    '2025': 0,
    '2026': 0,
  },
  layoutsExtrato: [
    {
      id: 'bb_2026',
      nome: 'Extrato BB 2026 (2 linhas)',
      linhaCabecalho: 2,
      colData: 1,
      colHistorico: 5,
      colDocumento: 6,
      colValor: 7,
      colClassificacao: 9,
    },
    {
      id: 'bb_2025',
      nome: 'Extrato BB 2025 (2 linhas)',
      linhaCabecalho: 1,
      colData: 1,
      colHistorico: 5,
      colDocumento: 6,
      colValor: 7,
      colClassificacao: 9,
    },
    {
      id: 'bb_2024',
      nome: 'Extrato BB 2024 (misto)',
      linhaCabecalho: 2,
      colData: 1,
      colHistorico: 5,
      colDocumento: 6,
      colValor: 9,
      colClassificacao: 7,
    },
  ],
  gerarAnuidadesAutomaticamente: true,
  rodapeLegalMroscPadrao:
    'Lei nº 13.019/2014, arts. 51 (conta específica), 53 (pagamentos por transferência eletrônica), 63 a 72 (prestação de contas); Decreto Municipal regulamentador aplicável.',
};

export const USUARIOS_INICIAIS: UsuarioSistema[] = [
  {
    uid: 'local_admin',
    email: 'cassiojosems@gmail.com',
    nome: 'Cássio José Rodrigues Pereira',
    papel: 'admin',
    ativo: true,
    criadoEm: '2026-01-01T00:00:00.000Z',
    atualizadoEm: '2026-01-01T00:00:00.000Z',
  },
];
