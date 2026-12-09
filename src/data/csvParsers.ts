import {
  Associado,
  CategoriaAssociado,
  DetalhamentoCaixaEspecie,
  DetalhamentoCaixaItem,
  Lancamento,
  LayoutExtratoSalvo,
  Parcela,
  RegraAnuidade,
  StatusAssociado,
  VinculoPendente,
} from '../domain/types';
import {
  normalizeName,
  parseDateToISO,
  parseValorBR,
  sanitizeId,
} from '../domain/formatters';

/**
 * Parser CSV compatível com RFC 4180:
 * - Remove UTF-8 BOM
 * - Suporta separador ';' ou ','
 * - Suporta campos entre aspas com quebras de linha internas (ex.: e-mails múltiplos)
 */
export function parseCSVMatrix(rawText: string, delimiterOverride?: ';' | ','): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const firstLines = text.split(/\r?\n/).slice(0, 5).join('\n');
  const delimiter: ';' | ',' =
    delimiterOverride ??
    ((firstLines.match(/;/g)?.length ?? 0) >= (firstLines.match(/,/g)?.length ?? 0) ? ';' : ',');

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell.trim());
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell.trim());
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows;
}

/**
 * Parser para associados_limpo.csv
 */
export function parseAssociadosLimpoCSV(csvText: string): Associado[] {
  const rows = parseCSVMatrix(csvText, ';');
  if (rows.length < 2) return [];

  const headerIdx = rows.findIndex(
    (r) => r.some((c) => normalizeName(c) === 'matricula') && r.some((c) => normalizeName(c).includes('nome'))
  );
  if (headerIdx < 0) return [];

  const headers = rows[headerIdx].map((h) => normalizeName(h));
  const idx = (name: string) => headers.findIndex((h) => h === name || h.includes(name));

  const cMatricula = idx('matricula');
  const cNomeCivil = idx('nome_civil') >= 0 ? idx('nome_civil') : idx('nome civil');
  const cNomeLit = idx('nome_literario') >= 0 ? idx('nome_literario') : idx('nome literario');
  const cAniv = idx('aniversario');
  const cDataFil = idx('data_filiacao') >= 0 ? idx('data_filiacao') : idx('data filiacao');
  const cAnoFil = idx('ano_filiacao') >= 0 ? idx('ano_filiacao') : idx('ano filiacao');
  const cRegra = idx('regra_anuidade') >= 0 ? idx('regra_anuidade') : idx('regra');
  const cEnd = idx('endereco');
  const cTel = idx('telefone');
  const cEmail = idx('email');
  const cStatus = idx('status');
  const cPend = idx('pendencias');
  const cObs = idx('observacoes');

  const now = new Date().toISOString();
  const associados: Associado[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const matricula = (r[cMatricula] || '').trim();
    const nomeCivil = (r[cNomeCivil] || '').trim();
    if (!matricula || !nomeCivil) continue;

    const nomeLiterario = (r[cNomeLit] || nomeCivil).trim();
    const dataFiliacao = parseDateToISO(r[cDataFil] || '');
    const anoRaw = (r[cAnoFil] || '').trim();
    const anoFiliacao = anoRaw && /^\d{4}$/.test(anoRaw)
      ? Number(anoRaw)
      : dataFiliacao
      ? Number(dataFiliacao.slice(0, 4))
      : null;

    const regraRaw = (r[cRegra] || '').trim().toUpperCase();
    const regraAnuidade: RegraAnuidade =
      regraRaw === 'NOVO_2024' || regraRaw === 'ANTERIOR_2024'
        ? (regraRaw as RegraAnuidade)
        : anoFiliacao
        ? anoFiliacao >= 2024
          ? 'NOVO_2024'
          : 'ANTERIOR_2024'
        : '';

    const statusRaw = (r[cStatus] || 'Ativo').trim();
    const validStatus: StatusAssociado[] = ['Ativo', 'Licenciado', 'Desligado', 'A confirmar'];
    const status: StatusAssociado = validStatus.includes(statusRaw as StatusAssociado)
      ? (statusRaw as StatusAssociado)
      : 'Ativo';

    // Se houver 2 e-mails separados por quebra de linha, mantém o primeiro válido como principal
    const emailRaw = (r[cEmail] || '').replace(/\r?\n/g, ' ').trim();
    const email = emailRaw.split(/\s+/).find((part) => part.includes('@')) || '';

    const categoria: CategoriaAssociado = 'Efetivo';

    associados.push({
      matricula,
      nomeCivil,
      nomeLiterario,
      aniversarioDDMM: (r[cAniv] || '').trim(),
      dataFiliacao,
      anoFiliacao,
      regraAnuidade,
      categoria,
      status,
      email,
      telefone: (r[cTel] || '').replace(/\D/g, ''),
      endereco: (r[cEnd] || '').trim(),
      aliases: [],
      pendenciasCadastro: (r[cPend] || '').trim(),
      observacoes: (r[cObs] || '').trim(),
      criadoEm: now,
      atualizadoEm: now,
    });
  }

  return associados;
}

export interface DeParaParseResult {
  aliasesExatos: Record<string, string>; // normalized nome_na_planilha -> matricula
  vinculosPendentes: VinculoPendente[];
}

/**
 * Parser para de_para_nomes_anuidades.csv
 * Tudo que NÃO for confianca === 'exato' e não estiver conferido vai para a fila de "Vínculos pendentes".
 */
export function parseDeParaNomesCSV(csvText: string): DeParaParseResult {
  const rows = parseCSVMatrix(csvText, ';');
  const aliasesExatos: Record<string, string> = {};
  const vinculosPendentes: VinculoPendente[] = [];

  if (rows.length < 2) return { aliasesExatos, vinculosPendentes };

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const nomePlanilha = (r[0] || '').trim();
    if (!nomePlanilha) continue;

    const exercicios = (r[1] || '').trim();
    const matriculaSugerida = (r[2] || '').trim();
    const nomeSugerido = (r[3] || '').trim();
    const confiancaRaw = normalizeName(r[4] || '');
    const conferido = (r[5] || '').trim();

    const confianca: VinculoPendente['confianca'] =
      confiancaRaw === 'exato'
        ? 'exato'
        : confiancaRaw === 'provavel'
        ? 'provavel'
        : 'nao encontrado';

    if ((confianca === 'exato' || Boolean(conferido)) && matriculaSugerida) {
      aliasesExatos[normalizeName(nomePlanilha)] = matriculaSugerida;
    } else {
      vinculosPendentes.push({
        id: `vinc_${sanitizeId(nomePlanilha)}_${i}`,
        nomeOrigem: nomePlanilha,
        origem: 'de_para_nomes_anuidades.csv',
        exercicios,
        matriculaSugerida,
        nomeSugerido,
        confianca,
        resolvido: false,
      });
    }
  }

  return { aliasesExatos, vinculosPendentes };
}

export interface PagamentoAnuidadeImportado {
  nomePlanilha: string;
  matricula: string | null;
  mes: number; // 1..12
  anoRecebimento: number;
  dataEstimada: string; // YYYY-MM-DD
  valorCentavos: number;
  confianca: 'exato' | 'pendente';
}

/**
 * Parser para Demonstração UBE 2024_Anuidades.csv, 2025_Anuidades 2025.csv e 2025_Anuidades 2026.csv
 * Cabeçalho na linha 3: nº; nome; Janeiro ... Dezembro; Total
 */
export function parseAnuidadesMensaisCSV(
  csvText: string,
  anoRecebimento: number,
  associados: Associado[],
  aliasesExatos: Record<string, string>
): { pagamentos: PagamentoAnuidadeImportado[]; nomesNaoVinculados: string[] } {
  const rows = parseCSVMatrix(csvText, ';');
  const pagamentos: PagamentoAnuidadeImportado[] = [];
  const naoVinculadosSet = new Set<string>();

  const headerIdx = rows.findIndex((r) =>
    r.some((c) => normalizeName(c) === 'janeiro') && r.some((c) => normalizeName(c) === 'dezembro')
  );
  if (headerIdx < 0) return { pagamentos, nomesNaoVinculados: [] };

  const headerRow = rows[headerIdx];
  const colJan = headerRow.findIndex((c) => normalizeName(c) === 'janeiro');
  const colNome = Math.max(0, colJan - 1);

  // Mapa rápido por nome exato e aliases cadastrados nos associados
  const assocMap = new Map<string, string>();
  for (const a of associados) {
    assocMap.set(normalizeName(a.nomeCivil), a.matricula);
    assocMap.set(normalizeName(a.nomeLiterario), a.matricula);
    for (const al of a.aliases || []) {
      assocMap.set(normalizeName(al), a.matricula);
    }
  }
  for (const [norm, mat] of Object.entries(aliasesExatos)) {
    assocMap.set(norm, mat);
  }

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const nome = (r[colNome] || '').trim();
    if (!nome || normalizeName(nome) === 'total') continue;

    const norm = normalizeName(nome);
    const matricula = assocMap.get(norm) ?? null;

    let teveValor = false;
    for (let m = 0; m < 12; m++) {
      const rawVal = r[colJan + m] || '';
      const { centavos } = parseValorBR(rawVal);
      if (centavos > 0) {
        teveValor = true;
        const mesNum = m + 1;
        pagamentos.push({
          nomePlanilha: nome,
          matricula,
          mes: mesNum,
          anoRecebimento,
          dataEstimada: `${anoRecebimento}-${String(mesNum).padStart(2, '0')}-15`,
          valorCentavos: centavos,
          confianca: matricula ? 'exato' : 'pendente',
        });
      }
    }

    if (teveValor && !matricula) {
      naoVinculadosSet.add(nome);
    }
  }

  return { pagamentos, nomesNaoVinculados: Array.from(naoVinculadosSet) };
}

export interface AcordoParcelamentoImportado {
  nomePlanilha: string;
  matricula: string | null;
  exercicio: number;
  totalParcelas: number;
  parcelas: {
    numero: number;
    totalParcelas: number;
    dataPagamento: string;
    valorPagoCentavos: number;
    valorParcelaCentavos: number;
  }[];
}

/**
 * Parser para Demonstração UBE 2024_Parcelamentos.csv / 2025_Parcelamentos.csv
 */
export function parseParcelamentosCSV(
  csvText: string,
  associados: Associado[],
  aliasesExatos: Record<string, string>
): AcordoParcelamentoImportado[] {
  const rows = parseCSVMatrix(csvText, ';');
  const acordos: AcordoParcelamentoImportado[] = [];

  const assocMap = new Map<string, string>();
  for (const a of associados) {
    assocMap.set(normalizeName(a.nomeCivil), a.matricula);
    assocMap.set(normalizeName(a.nomeLiterario), a.matricula);
    for (const al of a.aliases || []) assocMap.set(normalizeName(al), a.matricula);
  }
  for (const [k, v] of Object.entries(aliasesExatos)) assocMap.set(k, v);

  let currentNome = '';
  let currentExercicio = 2024;
  let currentAcordo: AcordoParcelamentoImportado | null = null;

  for (const r of rows) {
    const col0 = (r[0] || '').trim();
    const col1 = (r[1] || '').trim();
    if (!col0) continue;

    // Linha de parcela nn/NN
    const parcelaMatch = col0.match(/^(\d{1,2})\/(\d{1,2})$/);
    if (parcelaMatch && currentAcordo) {
      const numero = Number(parcelaMatch[1]);
      const total = Number(parcelaMatch[2]);
      const dataPagamento = parseDateToISO(col1);
      const valorPagoCentavos = parseValorBR(r[2]).centavos;
      const valorParcelaCentavos = parseValorBR(r[5] || r[4] || r[2]).centavos || valorPagoCentavos;
      currentAcordo.parcelas.push({
        numero,
        totalParcelas: total,
        dataPagamento,
        valorPagoCentavos,
        valorParcelaCentavos,
      });
      continue;
    }

    // Linha de cabeçalho do ano: "2023;10 parcelas;..."
    if (/^\d{4}$/.test(col0) && col1.toLowerCase().includes('parcela')) {
      currentExercicio = Number(col0);
      const nMatch = col1.match(/(\d+)/);
      const totalParcelas = nMatch ? Number(nMatch[1]) : 10;
      const norm = normalizeName(currentNome);
      // Match exato ou por substring de primeiro+último nome
      let mat = assocMap.get(norm) ?? null;
      if (!mat && currentNome) {
        const found = associados.find((a) => {
          const nc = normalizeName(a.nomeCivil);
          const nl = normalizeName(a.nomeLiterario);
          return nc.includes(norm) || nl.includes(norm) || norm.includes(nl);
        });
        mat = found?.matricula ?? null;
      }

      currentAcordo = {
        nomePlanilha: currentNome,
        matricula: mat,
        exercicio: currentExercicio,
        totalParcelas,
        parcelas: [],
      };
      acordos.push(currentAcordo);
      continue;
    }

    // Caso contrário, é o nome de um novo associado
    if (!/^\d/.test(col0)) {
      currentNome = col0;
      currentAcordo = null;
    }
  }

  return acordos;
}

export interface ExtratoItemConciliacao {
  id: string;
  data: string; // YYYY-MM-DD
  historico: string;
  complemento: string;
  documento: string;
  valorCentavos: number;
  tipo: 'Entrada' | 'Saída' | 'Transferência';
  contaDestino?: string;
  categoriaSugerida: string;
  classificacaoOriginal?: string;
  revisaoObrigatoria?: boolean;
  motivoRevisao?: string;
  cpfCnpjExtraido?: string;
  nomePagadorExtraido?: string;
  matriculaSugerida?: string;
  nomeAssociadoSugerido?: string;
  duplicado: boolean;
  selecionado: boolean;
}

/**
 * Extrai CPF/CNPJ e nome do pagador da linha de complemento do extrato Banco do Brasil.
 * Ex.: "02/03 06:10 25715780144 ELIAS BORGES D" ou "10/01 09:08 19485790000170 VLB COMUNIC"
 */
export function extrairContraparteBB(complemento: string): {
  cpfCnpj?: string;
  nomePagador?: string;
} {
  const cleaned = complemento.trim();
  if (!cleaned) return {};

  // Padrão DD/MM HH:MM DIGITOS NOME
  const mFull = cleaned.match(/^\d{2}\/\d{2}\s+\d{2}:\d{2}\s+(\d{11,14})\s+(.+)$/);
  if (mFull) {
    return {
      cpfCnpj: mFull[1].replace(/^0+(?=\d{11}$)/, ''),
      nomePagador: mFull[2].trim(),
    };
  }
  // Padrão DD/MM HH:MM NOME (sem CPF)
  const mNoDoc = cleaned.match(/^\d{2}\/\d{2}\s+\d{2}:\d{2}\s+(.+)$/);
  if (mNoDoc) {
    return { nomePagador: mNoDoc[1].trim() };
  }
  // Padrão DD/MM NOME
  const mShort = cleaned.match(/^\d{2}\/\d{2}\s+(.+)$/);
  if (mShort) {
    return { nomePagador: mShort[1].trim() };
  }
  return { nomePagador: cleaned };
}

/**
 * Tenta sugerir um associado a partir do nome ou CPF extraído do extrato BB.
 */
export function sugerirAssociadoPorTexto(
  nomePagador: string | undefined,
  associados: Associado[]
): Associado | undefined {
  if (!nomePagador) return undefined;
  const norm = normalizeName(nomePagador);
  if (norm.length < 4) return undefined;

  // 1. Exact alias or name match
  for (const a of associados) {
    if (normalizeName(a.nomeCivil) === norm || normalizeName(a.nomeLiterario) === norm) {
      return a;
    }
    if ((a.aliases || []).some((al) => normalizeName(al) === norm)) {
      return a;
    }
  }

  // 2. Prefix match (BB truncates names to ~14-20 chars like "ELIAS BORGES D", "CASSIO JOSE")
  const tokens = norm.split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return undefined;

  for (const a of associados) {
    const nc = normalizeName(a.nomeCivil);
    const nl = normalizeName(a.nomeLiterario);
    if (nc.startsWith(norm) || nl.startsWith(norm)) return a;
    if (tokens.length >= 2 && tokens.every((tok) => nc.includes(tok) || nl.includes(tok))) {
      return a;
    }
  }

  return undefined;
}

export function extrairClassificacaoLinhaBB(
  r: string[],
  colClassificacao: number | undefined,
  colValor: number
): string {
  const isTextLabel = (val: string): boolean => {
    const trimmed = val.trim();
    if (!trimmed) return false;
    // Ignora valores numéricos/monetários como "30", "150,00 C", "6,50"
    if (/^-?[\d.,]+(\s*[CD])?$/i.test(trimmed)) return false;
    return /[a-zA-ZÀ-ÿ]/.test(trimmed);
  };

  if (colClassificacao !== undefined && isTextLabel(r[colClassificacao] || '')) {
    return (r[colClassificacao] || '').trim();
  }

  for (let c = colValor + 2; c < r.length; c++) {
    if (isTextLabel(r[c] || '')) {
      return (r[c] || '').trim();
    }
  }
  return '';
}

const CNPJ_UBE_DIGITS = '02955649000191';

/**
 * Classifica automaticamente um lançamento do extrato BB conforme regras da UBE-MS (Bloco D1).
 * - Preserva rótulo original no item/lançamento;
 * - Entrada sem rótulo -> "A classificar" (não cai em "Camisetas e Bags" nem vira "Anuidade" só pelo nome);
 * - "Pix Rejeitado" não é receita -> marcado para revisão;
 * - Entrada do próprio CNPJ da UBE (02.955.649/0001-91) -> "Transferência entre contas".
 */
export function sugerirClassificacaoExtrato(
  historico: string,
  complemento: string,
  classificacaoOriginal: string,
  tipoBase: 'Entrada' | 'Saída',
  _associadoMatch?: Associado
): {
  tipo: 'Entrada' | 'Saída' | 'Transferência';
  categoria: string;
  contaDestino?: string;
  revisaoObrigatoria?: boolean;
  motivoRevisao?: string;
} {
  const histNorm = normalizeName(historico + ' ' + complemento + ' ' + classificacaoOriginal);
  const classNorm = normalizeName(classificacaoOriginal);
  const textoDigitos = `${historico} ${complemento}`.replace(/\D/g, '');

  // Pix Rejeitado não é receita: marcar para revisão obrigatória
  if (histNorm.includes('pix rejeitado')) {
    return {
      tipo: tipoBase,
      categoria: 'A classificar',
      revisaoObrigatoria: true,
      motivoRevisao: 'Pix Rejeitado não é receita — revisar devolução/estorno antes de lançar.',
    };
  }

  // Aplicação / Resgate BB RF Simples Ágil -> Transferência entre contas (não é receita nem despesa)
  if (
    histNorm.includes('bb rf simples') ||
    histNorm.includes('resgate') ||
    classNorm === 'aplicacao'
  ) {
    return {
      tipo: 'Transferência',
      categoria: 'Transferência entre contas',
      contaDestino:
        tipoBase === 'Entrada' ? 'Conta Corrente BB' : 'Aplicação BB RF Simples Ágil',
    };
  }

  // Entrada originada do próprio CNPJ da UBE (02.955.649/0001-91) -> Transferência entre contas
  if (tipoBase === 'Entrada' && textoDigitos.includes(CNPJ_UBE_DIGITS)) {
    return {
      tipo: 'Transferência',
      categoria: 'Transferência entre contas',
      contaDestino: 'Conta Corrente BB',
    };
  }

  // Tarifas bancárias
  if (
    histNorm.includes('tarifa') ||
    histNorm.includes('tar mensal') ||
    classNorm.includes('tarifa') ||
    classNorm.includes('desp banc') ||
    classNorm.includes('taridda')
  ) {
    return { tipo: 'Saída', categoria: 'Tarifas bancárias' };
  }

  if (tipoBase === 'Entrada') {
    // Entrada sem rótulo explícito da planilha vira "A classificar"
    if (!classNorm) {
      return { tipo: 'Entrada', categoria: 'A classificar' };
    }
    if (classNorm.includes('anuidade')) {
      return { tipo: 'Entrada', categoria: 'Anuidade' };
    }
    if (
      classNorm.includes('camiseta') ||
      classNorm.includes('bag') ||
      classNorm.includes('ecobag') ||
      classNorm.includes('aquisic')
    ) {
      return { tipo: 'Entrada', categoria: 'Camisetas e Bags' };
    }
    if (classNorm.includes('feira') || classNorm.includes('festival')) {
      return { tipo: 'Entrada', categoria: 'Feiras e Festivais' };
    }
    if (classNorm.includes('venda') || classNorm.includes('piuna') || classNorm.includes('livro')) {
      return { tipo: 'Entrada', categoria: 'Venda de livros e Piúna' };
    }
    if (classNorm.includes('contrib') || classNorm.includes('doac')) {
      return { tipo: 'Entrada', categoria: 'Contribuições e Doações' };
    }
    return { tipo: 'Entrada', categoria: 'A classificar' };
  }

  // Saídas
  if (histNorm.includes('coroa') || histNorm.includes('eliene da silva rosa')) {
    return { tipo: 'Saída', categoria: 'Coroas de Flores' };
  }
  if (
    histNorm.includes('bruno soares') ||
    classNorm.includes('midia') ||
    classNorm.includes('redes sociais') ||
    histNorm.includes('facebook')
  ) {
    return { tipo: 'Saída', categoria: 'Marketing' };
  }
  if (histNorm.includes('nic br') || histNorm.includes('paghiper') || histNorm.includes('dominio')) {
    return { tipo: 'Saída', categoria: 'Domínio - Site - Provedores' };
  }
  if (histNorm.includes('vidya') || histNorm.includes('contabil')) {
    return { tipo: 'Saída', categoria: 'Contador' };
  }
  if (
    classNorm.includes('sacola') ||
    histNorm.includes('grafica') ||
    histNorm.includes('print') ||
    histNorm.includes('impress') ||
    histNorm.includes('almeida rodrigues')
  ) {
    return { tipo: 'Saída', categoria: 'Gráfica e Impressões Digitais' };
  }
  if (
    histNorm.includes('fidelize') ||
    histNorm.includes('brindes') ||
    histNorm.includes('camiseta') ||
    histNorm.includes('ecobag')
  ) {
    return { tipo: 'Saída', categoria: 'Confecção - camisetas e bags' };
  }
  if (histNorm.includes('receita federal') || histNorm.includes('imposto')) {
    return { tipo: 'Saída', categoria: 'Tributos e taxas públicas' };
  }
  if (histNorm.includes('sonoriz')) {
    return { tipo: 'Saída', categoria: 'Sonorização de Eventos' };
  }
  if (histNorm.includes('cartorio')) {
    return { tipo: 'Saída', categoria: 'Cartório' };
  }
  if (histNorm.includes('debora') || histNorm.includes('editor')) {
    return { tipo: 'Saída', categoria: 'Serviços de Editoração e Design' };
  }
  return { tipo: 'Saída', categoria: 'Produção de Eventos' };
}

/**
 * Parser do Extrato Banco do Brasil com junção automática de 2 linhas,
 * mapeamento visual configurável por layout, sugestão de associado e detecção de duplicidades.
 */
export function parseExtratoBBCSV(
  csvText: string,
  layout: LayoutExtratoSalvo,
  associados: Associado[],
  lancamentosExistentes: Lancamento[]
): ExtratoItemConciliacao[] {
  const rows = parseCSVMatrix(csvText, ';');
  const itens: ExtratoItemConciliacao[] = [];

  const normDoc = (d: string | undefined) => (d || '').replace(/[.\s]/g, '').trim();
  const dupKeys = new Set(
    lancamentosExistentes.map((l) => `${l.data}|${l.valor}|${normDoc(l.documento)}`)
  );

  for (let i = Math.max(0, layout.linhaCabecalho - 1); i < rows.length; i++) {
    const r = rows[i];
    const dataRaw = (r[layout.colData] || '').trim();
    const dataISO = parseDateToISO(dataRaw);
    if (!dataISO) continue;

    const historico = (r[layout.colHistorico] || '').trim();
    const histNorm = normalizeName(historico);
    // Ignorar linhas de saldo anterior e saldo final
    if (
      !historico ||
      histNorm.includes('saldo anterior') ||
      histNorm.includes('s a l d o') ||
      histNorm === 'saldo' ||
      histNorm.includes('dt balancete')
    ) {
      continue;
    }

    const documento = (r[layout.colDocumento] || '').trim();
    const valorRaw = r[layout.colValor] || '';
    const parsed = parseValorBR(valorRaw);
    if (parsed.centavos <= 0) continue;

    // Verificar linha seguinte para complemento (quando não possui data na colData)
    let complemento = '';
    if (layout.colComplemento !== undefined && r[layout.colComplemento]) {
      complemento = r[layout.colComplemento].trim();
    } else if (i + 1 < rows.length) {
      const nextRow = rows[i + 1];
      const nextData = parseDateToISO(nextRow[layout.colData] || '');
      const nextHist = (nextRow[layout.colHistorico] || '').trim();
      if (!nextData && nextHist && !normalizeName(nextHist).includes('dt balancete')) {
        complemento = nextHist;
        i++; // consome linha de complemento
      }
    }

    let tipoBase: 'Entrada' | 'Saída' = 'Entrada';
    if (parsed.sinal === 'D') {
      tipoBase = 'Saída';
    } else if (parsed.sinal === 'C') {
      tipoBase = 'Entrada';
    } else if (layout.colTipoDC !== undefined && (r[layout.colTipoDC] || '').toUpperCase() === 'D') {
      tipoBase = 'Saída';
    } else if (
      histNorm.includes('enviad') ||
      histNorm.includes('tarifa') ||
      histNorm.includes('tar mensal') ||
      histNorm.includes('pagamento de boleto')
    ) {
      tipoBase = 'Saída';
    }

    const classificacaoOriginal = extrairClassificacaoLinhaBB(
      r,
      layout.colClassificacao,
      layout.colValor
    );

    const { cpfCnpj, nomePagador } = extrairContraparteBB(complemento);
    const assocMatch =
      tipoBase === 'Entrada' ? sugerirAssociadoPorTexto(nomePagador, associados) : undefined;

    const classif = sugerirClassificacaoExtrato(
      historico,
      complemento,
      classificacaoOriginal,
      tipoBase,
      assocMatch
    );

    const key = `${dataISO}|${parsed.centavos}|${normDoc(documento)}`;
    const duplicado = dupKeys.has(key);

    const classifOriginalLimpa = classificacaoOriginal.trim().slice(0, 80) || undefined;

    itens.push({
      id: `ext_${dataISO.replace(/-/g, '')}_${i}_${sanitizeId(normDoc(documento) || String(parsed.centavos))}`,
      data: dataISO,
      historico: complemento ? `${historico} — ${complemento}` : historico,
      complemento,
      documento,
      valorCentavos: parsed.centavos,
      tipo: classif.tipo,
      contaDestino: classif.contaDestino,
      categoriaSugerida: classif.categoria,
      classificacaoOriginal: classifOriginalLimpa,
      revisaoObrigatoria: classif.revisaoObrigatoria,
      motivoRevisao: classif.motivoRevisao,
      cpfCnpjExtraido: cpfCnpj,
      nomePagadorExtraido: nomePagador,
      matriculaSugerida: assocMatch?.matricula,
      nomeAssociadoSugerido: assocMatch?.nomeLiterario,
      duplicado,
      selecionado: !duplicado && !classif.revisaoObrigatoria,
    });
  }

  return itens;
}

const MAPA_RUBRICA_DRE: Record<string, string> = {
  'anuidade': 'Anuidade',
  'contribuicoes e doacoes': 'Contribuições e Doações',
  'camisetas e bags': 'Camisetas e Bags',
  'venda de livros e piuna': 'Venda de livros e Piúna',
  'feiras e festivais': 'Feiras e Festivais',
  'reembolsos - eventos e projetos': 'Reembolsos - Eventos e Projetos',
  'reembolsos eventos e projetos': 'Reembolsos - Eventos e Projetos',
  'receitas financ. - aplicacoes': 'Receitas Financ. - Aplicações',
  'receitas financ - aplicacoes': 'Receitas Financ. - Aplicações',
  'receitas financ aplicacoes': 'Receitas Financ. - Aplicações',
  'servicos de editoracao e design': 'Serviços de Editoração e Design',
  'servicos de editoracao - piuna': 'Serviços de Editoração e Design',
  'servicos de editoracao piuna': 'Serviços de Editoração e Design',
  'confeccao - camisetas e bags': 'Confecção - camisetas e bags',
  'confeccao camisetas e bags': 'Confecção - camisetas e bags',
  'lanches e coffee break': 'Lanches e Coffee Break',
  'tarifas bancarias': 'Tarifas bancárias',
  'contador': 'Contador',
  'contabilidade': 'Contador',
  'dominio - site - provedores': 'Domínio - Site - Provedores',
  'dominio site provedores': 'Domínio - Site - Provedores',
  'dominio - site': 'Domínio - Site - Provedores',
  'dominio site': 'Domínio - Site - Provedores',
  'dominio - internet': 'Domínio - Site - Provedores',
  'dominio internet': 'Domínio - Site - Provedores',
  'grafica e impressoes digitais': 'Gráfica e Impressões Digitais',
  'impressos - banners': 'Gráfica e Impressões Digitais',
  'impressos banners': 'Gráfica e Impressões Digitais',
  'certificado digital': 'Certificado Digital',
  'ajuda de custo - eventos': 'Ajuda de custo - eventos',
  'ajuda de custo eventos': 'Ajuda de custo - eventos',
  'material de expediente/oficinas': 'Material de Expediente/Oficinas',
  'material de expediente oficinas': 'Material de Expediente/Oficinas',
  'caches - eventos e palestras': 'Cachês - eventos e palestras',
  'caches eventos e palestras': 'Cachês - eventos e palestras',
  'marketing digital': 'Marketing',
  'marketing': 'Marketing',
  'tributos e taxas publicas': 'Tributos e taxas públicas',
  'homenagens': 'Homenagens',
  'moveis e equipamentos': 'Móveis e Equipamentos',
  'sonorizacao de eventos - n da poesia': 'Sonorização de Eventos',
  'sonorizacao de eventos n da poesia': 'Sonorização de Eventos',
  'sonorizacao de eventos': 'Sonorização de Eventos',
  'producao de eventos - n da poesia': 'Produção de Eventos',
  'producao de eventos n da poesia': 'Produção de Eventos',
  'producao de eventos': 'Produção de Eventos',
  'livros vendidos - feiras': 'Produção de Eventos',
  'livros vendidos feiras': 'Produção de Eventos',
  'cartorio': 'Cartório',
  'correios': 'Correios',
  'passagens aereas - n da poesia': 'Passagens aéreas',
  'passagens aereas n da poesia': 'Passagens aéreas',
  'passagens aereas': 'Passagens aéreas',
  'ecobags/camisetas/imas': 'Confecção - camisetas e bags',
  'ecobags camisetas imas': 'Confecção - camisetas e bags',
  'transporte - fretes': 'Transporte - Fretes',
  'transporte fretes': 'Transporte - Fretes',
  'coroas de flores': 'Coroas de Flores',
};

const MESES_NOMES_PT = [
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
];

/**
 * Lê o CSV do Demonstrativo de Resultados (Prestação de Contas anual da UBE-MS) e gera:
 * 1) Rendimentos financeiros em Aplicação BB RF Simples Ágil (que não aparecem no extrato de conta corrente).
 * 2) Lançamentos resumidos para meses do exercício sem extrato de conta corrente disponível (ex.: Jan, Fev e Mai/2026),
 * garantindo que o DRE e o saldo final fechem com diferença R$ 0,00.
 */
export function parseDemonstrativoComplementosCSV(
  dreCsvText: string,
  ano: number,
  lancamentosExtratoAno: Lancamento[]
): Lancamento[] {
  const rows = parseCSVMatrix(dreCsvText, ';');
  const headerIdx = rows.findIndex(
    (r) => r.some((c) => normalizeName(c) === 'janeiro') && r.some((c) => normalizeName(c) === 'dezembro')
  );
  if (headerIdx < 0) return [];

  const colJan = rows[headerIdx].findIndex((c) => normalizeName(c) === 'janeiro');
  const colRubrica = Math.max(0, colJan - 1);

  // Meses que já possuem lançamentos de Conta Corrente BB importados do extrato
  const mesesComExtratoCC = new Set<number>();
  for (const l of lancamentosExtratoAno) {
    if (Number(l.data.slice(0, 4)) !== ano) continue;
    if (!l.conta.toLowerCase().includes('aplica')) {
      mesesComExtratoCC.add(Number(l.data.slice(5, 7)));
    }
  }

  let secao: 'receita' | 'despesa' | null = null;
  const complementos: Lancamento[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const rubricaRaw = (r[colRubrica] || '').trim();
    if (!rubricaRaw) continue;
    const rubNorm = normalizeName(rubricaRaw);

    if (rubNorm === 'receitas') {
      secao = 'receita';
      continue;
    }
    if (rubNorm === 'despesas') {
      secao = 'despesa';
      continue;
    }
    if (
      rubNorm.startsWith('total de ') ||
      rubNorm === 'resultado' ||
      rubNorm === 'saldo final' ||
      rubNorm === 'aplicacoes'
    ) {
      if (rubNorm === 'resultado' || rubNorm === 'saldo final') {
        secao = null;
      }
      continue;
    }
    if (!secao) continue;

    const categoria = MAPA_RUBRICA_DRE[rubNorm] || rubricaRaw;
    const isRendimentoAplicacao = rubNorm.includes('aplicac');

    for (let m = 0; m < 12; m++) {
      const mesNum = m + 1;
      const { centavos } = parseValorBR(r[colJan + m] || '');
      if (centavos <= 0) continue;

      if (!isRendimentoAplicacao && mesesComExtratoCC.has(mesNum)) {
        continue;
      }

      const mm = String(mesNum).padStart(2, '0');
      const dia = mesNum === 12 && ano === 2026 ? '09' : '28';
      const dataISO = `${ano}-${mm}-${dia}`;
      const conta = isRendimentoAplicacao ? 'Aplicação BB RF Simples Ágil' : 'Conta Corrente BB';
      const doc = `DRE-${ano}-${mm}-${sanitizeId(categoria).slice(0, 14)}`;

      complementos.push({
        id: `dre_${ano}_${mm}_${sanitizeId(categoria)}`,
        data: dataISO,
        tipo: secao === 'receita' ? 'Entrada' : 'Saída',
        conta,
        categoria,
        centroCusto: 'Institucional',
        historico: `Demonstrativo UBE-MS ${ano} (${MESES_NOMES_PT[m]}) — ${rubricaRaw}`,
        documento: doc,
        valor: centavos,
        conciliado: true,
        origem: 'Import extrato',
      });
    }
  }

  return complementos;
}

/**
 * Extrai o bloco inferior "Caixa" (detalhamento do saldo em espécie + custodiantes como Cássio e Dáfini)
 * presente nos arquivos oficiais de Prestação de Contas (2024, 2025 e 2026) da UBE-MS.
 */
export function parseDetalhamentoCaixaDRE(dreCsvText: string): DetalhamentoCaixaEspecie | undefined {
  if (!dreCsvText) return undefined;
  const rows = parseCSVMatrix(dreCsvText, ';');
  const idxCaixa = rows.findIndex((r) =>
    r.some((c) => normalizeName(c) === 'caixa')
  );
  if (idxCaixa < 0) return undefined;

  const colLabel = rows[idxCaixa].findIndex((c) => normalizeName(c) === 'caixa');
  const colVal = colLabel + 1;

  const itens: DetalhamentoCaixaItem[] = [];
  const custodiantes: DetalhamentoCaixaItem[] = [];
  let totalCentavos = 0;
  let aposTotal = false;

  for (let i = idxCaixa + 1; i < rows.length; i++) {
    const r = rows[i];
    const desc = (r[colLabel] || '').trim();
    const valRaw = (r[colVal] || '').trim();
    if (!desc && !valRaw) continue;
    const { centavos } = parseValorBR(valRaw);
    if (normalizeName(desc) === 'total') {
      totalCentavos = centavos;
      aposTotal = true;
      continue;
    }
    if (!desc) continue;
    if (!aposTotal) {
      itens.push({ descricao: desc, valorCentavos: centavos });
    } else {
      custodiantes.push({ descricao: desc, valorCentavos: centavos });
    }
  }

  if (itens.length === 0 && custodiantes.length === 0) return undefined;
  if (totalCentavos === 0 && itens.length > 0) {
    totalCentavos = itens.reduce((acc, it) => acc + it.valorCentavos, 0);
  }
  return { itens, totalCentavos, custodiantes };
}

/**
 * Converte um arquivo oficial de Prestação de Contas (DRE mensal Jan–Dez) da UBE-MS
 * em lançamentos mensais conciliados + transferências internas entre Conta Corrente,
 * Aplicação e Caixa em espécie, garantindo fechamento exato (Diferença = R$ 0,00) em todos os 12 meses.
 */
export function parseDemonstrativoOficialCSV(
  dreCsvText: string,
  ano: number,
  saldosAbertura: { cc: number; aplicacao: number; especie: number }
): {
  lancamentos: Lancamento[];
  detalhamentoCaixa?: DetalhamentoCaixaEspecie;
} {
  const detalhamentoCaixa = parseDetalhamentoCaixaDRE(dreCsvText);
  const rows = parseCSVMatrix(dreCsvText, ';');
  const headerIdx = rows.findIndex(
    (r) =>
      r.some((c) => normalizeName(c) === 'janeiro') &&
      r.some((c) => normalizeName(c) === 'dezembro')
  );
  if (headerIdx < 0) return { lancamentos: [], detalhamentoCaixa };

  const colJan = rows[headerIdx].findIndex((c) => normalizeName(c) === 'janeiro');
  const colRubrica = Math.max(0, colJan - 1);

  let secao: 'receita' | 'despesa' | null = null;
  const lancamentos: Lancamento[] = [];

  const targetAplic: (number | null)[] = Array(12).fill(null);
  const targetCC: (number | null)[] = Array(12).fill(null);
  const targetCaixa: (number | null)[] = Array(12).fill(null);

  const deltaCCMes = Array(12).fill(0);
  const deltaAplicMes = Array(12).fill(0);
  const deltaCaixaMes = Array(12).fill(0);

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const rubricaRaw = (r[colRubrica] || '').trim();
    if (!rubricaRaw) continue;
    const rubNorm = normalizeName(rubricaRaw);

    if (rubNorm === 'receitas') {
      secao = 'receita';
      continue;
    }
    if (rubNorm === 'despesas') {
      secao = 'despesa';
      continue;
    }
    if (rubNorm === 'aplicacoes') {
      secao = null;
      for (let m = 0; m < 12; m++) {
        const cell = (r[colJan + m] || '').trim();
        if (cell !== '') targetAplic[m] = parseValorBR(cell).centavos;
      }
      continue;
    }
    if (rubNorm === 'conta corrente' || rubNorm === 'conta- corrente') {
      secao = null;
      for (let m = 0; m < 12; m++) {
        const cell = (r[colJan + m] || '').trim();
        if (cell !== '') targetCC[m] = parseValorBR(cell).centavos;
      }
      continue;
    }
    if (rubNorm === 'valor em caixa') {
      secao = null;
      for (let m = 0; m < 12; m++) {
        const cell = (r[colJan + m] || '').trim();
        if (cell !== '') targetCaixa[m] = parseValorBR(cell).centavos;
      }
      continue;
    }
    if (
      rubNorm.startsWith('total de ') ||
      rubNorm === 'resultado' ||
      rubNorm === 'saldo final' ||
      rubNorm === 'saldo em banco' ||
      rubNorm === 'diferenca' ||
      rubNorm === 'caixa'
    ) {
      if (rubNorm === 'resultado' || rubNorm === 'saldo final' || rubNorm === 'caixa') {
        secao = null;
      }
      continue;
    }
    if (!secao) continue;

    const categoria = MAPA_RUBRICA_DRE[rubNorm] || rubricaRaw;
    const isRendimentoAplicacao = secao === 'receita' && rubNorm.includes('aplicac');

    for (let m = 0; m < 12; m++) {
      const { centavos } = parseValorBR(r[colJan + m] || '');
      if (centavos === 0) continue;

      const mesNum = m + 1;
      const mm = String(mesNum).padStart(2, '0');
      const dataISO = `${ano}-${mm}-28`;
      const conta = isRendimentoAplicacao ? 'Aplicação BB RF Simples Ágil' : 'Conta Corrente BB';
      const tipo = secao === 'receita' ? 'Entrada' : 'Saída';

      if (isRendimentoAplicacao) {
        deltaAplicMes[m] += tipo === 'Entrada' ? centavos : -centavos;
      } else {
        deltaCCMes[m] += tipo === 'Entrada' ? centavos : -centavos;
      }

      lancamentos.push({
        id: `dre_${ano}_${mm}_${sanitizeId(categoria)}_${secao === 'receita' ? 'r' : 'd'}`,
        data: dataISO,
        tipo,
        conta,
        categoria,
        centroCusto: 'Institucional',
        historico:
          centavos < 0
            ? `Estorno / Reembolso DRE ${ano} (${MESES_NOMES_PT[m]}) — ${rubricaRaw}`
            : `Prestação de Contas ${ano} (${MESES_NOMES_PT[m]}) — ${rubricaRaw}`,
        documento: `DRE-${ano}-${mm}-${sanitizeId(categoria).slice(0, 12)}`,
        valor: centavos,
        conciliado: true,
        origem: centavos < 0 ? 'Estorno' : 'Import extrato',
      });
    }
  }

  // Reconcilia os saldos mensais entre Conta Corrente, Aplicação e Caixa em espécie
  // usando transferências internas (não afetam Receitas nem Despesas).
  let aplicAtual = saldosAbertura.aplicacao;
  let caixaAtual = saldosAbertura.especie;

  for (let m = 0; m < 12; m++) {
    const mm = String(m + 1).padStart(2, '0');
    const dataISO = `${ano}-${mm}-28`;

    const aplicAntesTransf = aplicAtual + deltaAplicMes[m];
    const targetA = targetAplic[m];
    if (targetA !== null && targetA !== aplicAntesTransf) {
      const diffA = targetA - aplicAntesTransf;
      if (diffA > 0) {
        lancamentos.push({
          id: `dre_${ano}_${mm}_transf_cc_aplic`,
          data: dataISO,
          tipo: 'Transferência',
          conta: 'Conta Corrente BB',
          contaDestino: 'Aplicação BB RF Simples Ágil',
          categoria: 'Transferência entre contas',
          centroCusto: 'Institucional',
          historico: `Aplicação BB RF Simples Ágil — Fechamento ${MESES_NOMES_PT[m]}/${ano}`,
          documento: `DRE-${ano}-${mm}-APLIC`,
          valor: diffA,
          conciliado: true,
          origem: 'Import extrato',
        });
      } else {
        lancamentos.push({
          id: `dre_${ano}_${mm}_transf_aplic_cc`,
          data: dataISO,
          tipo: 'Transferência',
          conta: 'Aplicação BB RF Simples Ágil',
          contaDestino: 'Conta Corrente BB',
          categoria: 'Transferência entre contas',
          centroCusto: 'Institucional',
          historico: `Resgate BB RF Simples Ágil — Fechamento ${MESES_NOMES_PT[m]}/${ano}`,
          documento: `DRE-${ano}-${mm}-RESG`,
          valor: Math.abs(diffA),
          conciliado: true,
          origem: 'Import extrato',
        });
      }
      aplicAtual = targetA;
    } else {
      aplicAtual = aplicAntesTransf;
    }

    const caixaAntesTransf = caixaAtual + deltaCaixaMes[m];
    const targetK = targetCaixa[m];
    if (targetK !== null && targetK !== caixaAntesTransf) {
      const diffK = targetK - caixaAntesTransf;
      if (diffK > 0) {
        lancamentos.push({
          id: `dre_${ano}_${mm}_transf_cc_caixa`,
          data: dataISO,
          tipo: 'Transferência',
          conta: 'Conta Corrente BB',
          contaDestino: 'Caixa em espécie',
          categoria: 'Transferência entre contas',
          centroCusto: 'Institucional',
          historico: `Movimentação em espécie (Caixa físico) — Fechamento ${MESES_NOMES_PT[m]}/${ano}`,
          documento: `DRE-${ano}-${mm}-CAIXA`,
          valor: diffK,
          conciliado: true,
          origem: 'Import extrato',
        });
      } else {
        lancamentos.push({
          id: `dre_${ano}_${mm}_transf_caixa_cc`,
          data: dataISO,
          tipo: 'Transferência',
          conta: 'Caixa em espécie',
          contaDestino: 'Conta Corrente BB',
          categoria: 'Transferência entre contas',
          centroCusto: 'Institucional',
          historico: `Utilização de Caixa em espécie — Fechamento ${MESES_NOMES_PT[m]}/${ano}`,
          documento: `DRE-${ano}-${mm}-CAIXA`,
          valor: Math.abs(diffK),
          conciliado: true,
          origem: 'Import extrato',
        });
      }
      caixaAtual = targetK;
    } else {
      caixaAtual = caixaAntesTransf;
    }
  }

  return { lancamentos, detalhamentoCaixa };
}

/**
 * Parser opcional para os 12 arquivos CAIXA UBE - 2023_*.csv (cabeçalho na linha 9)
 */
export function parseCaixa2023CSV(csvText: string): Lancamento[] {
  const rows = parseCSVMatrix(csvText, ';');
  const headerIdx = rows.findIndex(
    (r) => normalizeName(r[0] || '') === 'data' && normalizeName(r[1] || '').includes('descri')
  );
  if (headerIdx < 0) return [];

  const out: Lancamento[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const dataISO = parseDateToISO(r[0] || '');
    const desc = (r[1] || '').trim();
    if (!dataISO || !desc || normalizeName(desc).includes('saldo')) continue;

    const fonte = (r[2] || '').trim();
    const debito = parseValorBR(r[3]).centavos;
    const credito = parseValorBR(r[4]).centavos;

    if (debito <= 0 && credito <= 0) continue;

    const tipo =
      normalizeName(fonte).includes('resgate') || normalizeName(fonte).includes('investim')
        ? 'Transferência'
        : credito > 0
        ? 'Entrada'
        : 'Saída';
    const valor = credito > 0 ? credito : debito;

    out.push({
      id: `cx2023_${dataISO.replace(/-/g, '')}_${i}`,
      data: dataISO,
      tipo,
      conta: 'Conta Corrente BB',
      contaDestino: tipo === 'Transferência' ? 'Aplicação BB RF Simples Ágil' : undefined,
      categoria:
        normalizeName(fonte).includes('anuidade')
          ? 'Anuidade'
          : normalizeName(fonte).includes('tarifa')
          ? 'Tarifas bancárias'
          : fonte || (tipo === 'Entrada' ? 'Contribuições e Doações' : 'Produção de Eventos'),
      centroCusto: 'Institucional',
      historico: desc,
      documento: '',
      valor,
      conciliado: true,
      origem: 'Import extrato',
    });
  }
  return out;
}

/**
 * Gera e faz download de CSV no padrão brasileiro (UTF-8 com BOM, separador ';', decimal vírgula).
 */
export function downloadCSVBR(headers: string[], rows: (string | number)[][], filename: string): void {
  const escapeCell = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(';') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((r) => r.map(escapeCell).join(';')),
  ];
  const content = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
