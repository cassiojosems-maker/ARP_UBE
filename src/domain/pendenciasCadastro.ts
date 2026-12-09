import { obterSaldoCreditoPendente } from './creditoRules';
import { formatBRL } from './formatters';
import { Anuidade, Associado, CreditoAssociado } from './types';

export type GravidadePendencia = 'CRÍTICA' | 'ALTA' | 'MÉDIA' | 'BAIXA' | 'OK';

export type CampoFocoFicha =
  | 'nomeCivil'
  | 'dataFiliacao'
  | 'regraAnuidade'
  | 'email'
  | 'telefone'
  | 'endereco'
  | 'aniversarioDDMM'
  | 'status';

export interface AvaliacaoPendenciaAssociado {
  gravidade: GravidadePendencia;
  campos: string[];
  impactos: string[];
  campoPrioritario: CampoFocoFicha;
  creditoPendenteCentavos: number;
  origemFicha: 'pagamento' | 'cadastro';
  criadaPorPagamento: boolean;
}

export interface LinhaPendenciaAssociado {
  associado: Associado;
  avaliacao: AvaliacaoPendenciaAssociado;
}

const PESO_GRAVIDADE: Record<GravidadePendencia, number> = {
  'CRÍTICA': 4,
  'ALTA': 3,
  'MÉDIA': 2,
  'BAIXA': 1,
  'OK': 0,
};

function isNomeCivilProvisorio(assoc: Associado): boolean {
  const nome = (assoc.nomeCivil || '').trim();
  if (!nome || nome.length < 4) return true;
  if (/(?:\.{2,}|…)$/.test(nome)) return true;
  if (assoc.dadosIncompletos && nome.split(/\s+/).length < 2) return true;
  return false;
}

/**
 * Avalia pendências cadastrais de um associado segundo os critérios da UBE-MS.
 * - CRÍTICA: sem ano de filiação, sem regra de anuidade, filiacaoProvisoria ou nome civil provisório.
 * - ALTA: sem e-mail (fora da cobrança por e-mail).
 * - MÉDIA: sem telefone ou endereço.
 * - BAIXA: só ano de filiação (sem data completa), sem aniversário ou status "A confirmar".
 * - CPF NUNCA é pendência (opcional conforme LGPD art. 6º, III).
 */
export function avaliarPendencias(
  associado: Associado,
  anuidades: Anuidade[],
  creditos: CreditoAssociado[]
): AvaliacaoPendenciaAssociado {
  const creditoPendenteCentavos = obterSaldoCreditoPendente(associado.matricula, creditos);
  const criadaPorPagamento = Boolean(
    associado.dadosIncompletos ||
      associado.filiacaoProvisoria ||
      (associado.pendenciasCadastro || '').toLowerCase().includes('criada a partir de pagamento')
  );
  const origemFicha: 'pagamento' | 'cadastro' = criadaPorPagamento ? 'pagamento' : 'cadastro';

  if (associado.anonimizado) {
    return {
      gravidade: 'OK',
      campos: [],
      impactos: [],
      campoPrioritario: 'nomeCivil',
      creditoPendenteCentavos,
      origemFicha,
      criadaPorPagamento,
    };
  }

  const campos: string[] = [];
  const impactos: string[] = [];
  let gravidade: GravidadePendencia = 'OK';
  let campoPrioritario: CampoFocoFicha | null = null;

  const elevar = (g: GravidadePendencia, foco: CampoFocoFicha) => {
    if (PESO_GRAVIDADE[g] > PESO_GRAVIDADE[gravidade]) {
      gravidade = g;
    }
    if (!campoPrioritario) {
      campoPrioritario = foco;
    }
  };

  const anuidadesAssoc = anuidades.filter((a) => a.matricula === associado.matricula);

  // CRÍTICA: impede calcular o devido com segurança
  const semAnoFiliacao = associado.anoFiliacao === null || associado.anoFiliacao === undefined;
  const semRegraAnuidade = !associado.regraAnuidade;
  const filiacaoProvisoria =
    associado.filiacaoProvisoria === true && associado.dataFiliacaoConfirmada !== true;
  const nomeProvisorio = isNomeCivilProvisorio(associado);

  if (semAnoFiliacao) {
    campos.push('ano de filiação');
    elevar('CRÍTICA', 'dataFiliacao');
  }
  if (semRegraAnuidade) {
    campos.push('regra de anuidade');
    elevar('CRÍTICA', 'regraAnuidade');
  }
  if (filiacaoProvisoria) {
    campos.push('data de filiação provisória (não confirmada)');
    elevar('CRÍTICA', 'dataFiliacao');
  }
  if (nomeProvisorio) {
    campos.push('nome civil completo (provisório)');
    elevar('CRÍTICA', 'nomeCivil');
  }

  if (
    semAnoFiliacao ||
    semRegraAnuidade ||
    (anuidades.length > 0 && anuidadesAssoc.length === 0 && associado.status === 'Ativo')
  ) {
    impactos.push('sem anuidade gerada; pagamentos ficam como crédito');
  } else if (filiacaoProvisoria || nomeProvisorio) {
    impactos.push('dados provisórios impedem confirmar o valor devido');
  }

  // ALTA: sem e-mail válido (exceto Desligado)
  const emailTrim = (associado.email || '').trim();
  if (associado.status !== 'Desligado' && (!emailTrim || !emailTrim.includes('@'))) {
    campos.push('e-mail');
    elevar('ALTA', 'email');
    impactos.push('fora da cobrança por e-mail');
  }

  // MÉDIA: sem telefone ou endereço (exceto Desligado)
  if (associado.status !== 'Desligado') {
    if (!(associado.telefone || '').trim()) {
      campos.push('telefone');
      elevar('MÉDIA', 'telefone');
    }
    if (!(associado.endereco || '').trim()) {
      campos.push('endereço');
      elevar('MÉDIA', 'endereco');
    }
  }

  // BAIXA: só ano de filiação (sem data completa), sem aniversário, status "A confirmar"
  if (!semAnoFiliacao && !(associado.dataFiliacao || '').trim()) {
    campos.push('data completa de filiação');
    elevar('BAIXA', 'dataFiliacao');
  }
  if (associado.status !== 'Desligado' && !(associado.aniversarioDDMM || '').trim()) {
    campos.push('aniversário');
    elevar('BAIXA', 'aniversarioDDMM');
  }
  if (associado.status === 'A confirmar') {
    campos.push('status "A confirmar"');
    elevar('BAIXA', 'status');
  }

  if (creditoPendenteCentavos > 0) {
    impactos.push(
      `crédito pendente ${formatBRL(creditoPendenteCentavos).replace(/\u00a0/g, ' ')}`
    );
  }

  return {
    gravidade,
    campos,
    impactos,
    campoPrioritario: campoPrioritario || 'dataFiliacao',
    creditoPendenteCentavos,
    origemFicha,
    criadaPorPagamento,
  };
}

/**
 * Lista todos os associados com alguma pendência (gravidade !== 'OK'), ordenados por gravidade,
 * depois maior crédito pendente, depois matrícula.
 */
export function listarPendenciasCadastro(
  associados: Associado[],
  anuidades: Anuidade[],
  creditos: CreditoAssociado[]
): LinhaPendenciaAssociado[] {
  const lista: LinhaPendenciaAssociado[] = [];
  for (const assoc of associados) {
    const avaliacao = avaliarPendencias(assoc, anuidades, creditos);
    if (avaliacao.gravidade !== 'OK') {
      lista.push({ associado: assoc, avaliacao });
    }
  }

  lista.sort((a, b) => {
    const diffGrav =
      PESO_GRAVIDADE[b.avaliacao.gravidade] - PESO_GRAVIDADE[a.avaliacao.gravidade];
    if (diffGrav !== 0) return diffGrav;
    if (b.avaliacao.creditoPendenteCentavos !== a.avaliacao.creditoPendenteCentavos) {
      return b.avaliacao.creditoPendenteCentavos - a.avaliacao.creditoPendenteCentavos;
    }
    return a.associado.matricula.localeCompare(b.associado.matricula, 'pt-BR');
  });

  return lista;
}

function escapeCSV(val: string | number | undefined | null): string {
  const s = String(val ?? '');
  if (s.includes(';') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const COLUNAS_PENDENCIAS_CADASTRO_CSV = [
  'matricula',
  'nome_civil',
  'nome_literario',
  'origem_ficha',
  'gravidade',
  'qtd_pendencias',
  'campos_faltantes',
  'impacto',
  'credito_pendente',
  'observacao_cadastro',
] as const;

/**
 * Gera CSV pendencias_cadastro_AAAAMMDD.csv (BOM UTF-8, separador ';'), ordenado por gravidade.
 */
export function gerarPendenciasCadastroCSV(
  associados: Associado[],
  anuidades: Anuidade[],
  creditos: CreditoAssociado[]
): string {
  const linhas = listarPendenciasCadastro(associados, anuidades, creditos);
  const rows: string[] = [
    COLUNAS_PENDENCIAS_CADASTRO_CSV.join(';'),
    ...linhas.map(({ associado, avaliacao }) =>
      [
        associado.matricula,
        associado.nomeCivil,
        associado.nomeLiterario,
        avaliacao.origemFicha === 'pagamento' ? 'ficha criada a partir de pagamento' : 'cadastro',
        avaliacao.gravidade,
        avaliacao.campos.length,
        avaliacao.campos.join('; '),
        avaliacao.impactos.join('; '),
        avaliacao.creditoPendenteCentavos > 0
          ? formatBRL(avaliacao.creditoPendenteCentavos).replace(/\u00a0/g, ' ')
          : '',
        associado.pendenciasCadastro || '',
      ]
        .map(escapeCSV)
        .join(';')
    ),
  ];
  return `\uFEFF${rows.join('\r\n')}`;
}
