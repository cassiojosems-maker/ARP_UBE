import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Anuidade,
  Associado,
  Auditoria,
  ConfigEntidade,
  DetalhamentoCaixaEspecie,
  Lancamento,
  Parcela,
} from '../domain/types';
import {
  agoraFormatadoBR,
  formatBRL,
  formatDateBR,
  hojeISO,
} from '../domain/formatters';
import { DemonstrativoMensal } from '../domain/anuidadeRules';
import { formatarDataHoraBR } from '../domain/auditoriaExport';
import { RelatorioExecucaoFomento } from '../domain/prestacaoContasMrosc';
import {
  DadosReciboUBE,
  formatarDataExtensoBR,
  montarTextoReciboUBE,
  UBE_LOGO_ASPECT_RATIO,
  UBE_LOGO_PATH,
  valorPorExtensoBRL,
} from '../domain/reciboModel';
import { obterHistoricoExibicaoParcela } from '../domain/parcelaHistorico';
import { LinhaPendenciaAssociado } from '../domain/pendenciasCadastro';
import { ResumoExecutivoInadimplencia } from '../domain/painelAnalytics';

const NAVY: [number, number, number] = [15, 39, 68];
const UBE_GREEN: [number, number, number] = [46, 174, 101];
const UBE_GREEN_DARK: [number, number, number] = [20, 83, 45];
const SLATE_TEXT: [number, number, number] = [51, 65, 85];
const MUTED: [number, number, number] = [100, 116, 139];

let cachedLogoDataUrl: string | null = null;

async function carregarLogoUbeDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  try {
    const resp = await fetch(UBE_LOGO_PATH);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    if (dataUrl) cachedLogoDataUrl = dataUrl;
    return dataUrl;
  } catch {
    return null;
  }
}

function addHeaderEntidade(doc: jsPDF, entidade: ConfigEntidade, titulo: string): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 26, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`${entidade.nome} (${entidade.sigla})`, 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`CNPJ: ${entidade.cnpj}  |  ${entidade.endereco}`, 14, 17);
  doc.text(`Tesouraria: ${entidade.emailTesouraria}  |  ${entidade.telefoneTesouraria}`, 14, 22);

  doc.setTextColor(...NAVY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(titulo, 14, 36);

  return 42;
}

/**
 * Ficha Financeira Individual (A4) — LGPD: telefone e endereço NÃO aparecem na ficha.
 * Nome do arquivo: Ficha_{matricula}_{AAAA-MM-DD}.pdf
 */
export function gerarFichaFinanceiraPDF(
  associado: Associado,
  anuidades: Anuidade[],
  parcelas: Parcela[],
  entidade: ConfigEntidade,
  usuarioEmissor: string
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = addHeaderEntidade(doc, entidade, 'Ficha Financeira Individual');

  // Dados mínimos necessários do associado (sem telefone e sem endereço)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_TEXT);

  const infoLinhas = [
    `Matrícula: ${associado.matricula}    |    Situação Cadastral: ${associado.status}    |    Categoria: ${associado.categoria}`,
    `Nome Civil: ${associado.nomeCivil}`,
    `Nome Literário: ${associado.nomeLiterario}`,
    `Filiação: ${
      associado.dataFiliacao
        ? formatDateBR(associado.dataFiliacao)
        : associado.anoFiliacao
        ? String(associado.anoFiliacao)
        : 'Não informada'
    }    |    Regra de Anuidade: ${
      associado.regraAnuidade === 'NOVO_2024'
        ? 'Filiado a partir de 2024 (1º ano isento, 2º ano 50%)'
        : associado.regraAnuidade === 'ANTERIOR_2024'
        ? 'Filiado anterior a 2024 (Integral)'
        : 'Pendente de classificação'
    }`,
  ];

  for (const line of infoLinhas) {
    doc.text(line, 14, y);
    y += 5.5;
  }

  y += 3;
  const anuidadesOrd = [...anuidades].sort((a, b) => a.exercicio - b.exercicio);

  autoTable(doc, {
    startY: y,
    head: [
      ['Exercício', 'Valor Integral', 'Desconto / Motivo', 'Valor Devido', 'Valor Pago', 'Saldo', 'Status'],
    ],
    body:
      anuidadesOrd.length > 0
        ? anuidadesOrd.map((a) => [
            String(a.exercicio),
            formatBRL(a.valorIntegral),
            a.percentualDesconto > 0
              ? `${a.percentualDesconto}% (${a.motivoDesconto || 'Desconto'})`
              : a.motivoDesconto || '—',
            formatBRL(a.valorDevido),
            formatBRL(a.valorPago),
            formatBRL(a.saldo),
            a.status,
          ])
        : [['—', '—', 'Nenhuma anuidade registrada', '—', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: SLATE_TEXT },
    columnStyles: {
      1: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const afterAnuidadesY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 30;

  // Detalhe de parcelas e pagamentos
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...NAVY);
  doc.text('Detalhamento de Parcelas e Pagamentos', 14, afterAnuidadesY + 10);

  const parcelasOrd = [...parcelas].sort((a, b) =>
    a.exercicio !== b.exercicio ? a.exercicio - b.exercicio : a.numero - b.numero
  );

  autoTable(doc, {
    startY: afterAnuidadesY + 14,
    head: [['Exercício', 'Parc.', 'Pagto', 'Forma', 'Valor', 'Status / Recibo', 'Histórico / Origem']],
    body:
      parcelasOrd.length > 0
        ? parcelasOrd.map((p) => [
            String(p.exercicio),
            `${p.numero}/${p.totalParcelas}`,
            p.dataPagamento ? formatDateBR(p.dataPagamento) : formatDateBR(p.vencimento),
            p.formaPagamento || '—',
            formatBRL(p.valorPago > 0 ? p.valorPago : p.valor),
            p.reciboNumero ? `${p.reciboNumero} (${p.status})` : p.status,
            obterHistoricoExibicaoParcela(p) || '—',
          ])
        : [['—', '—', '—', '—', '—', 'Sem movimentação de parcelas registrada', '—']],
    theme: 'striped',
    headStyles: { fillColor: [51, 65, 85], textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5, textColor: SLATE_TEXT },
    columnStyles: {
      4: { halign: 'right' },
      6: { cellWidth: 56 },
    },
  });

  const finalY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
    afterAnuidadesY + 40;

  const totalEmAberto = anuidadesOrd.reduce((acc, a) => acc + a.saldo, 0);

  // Rodapé institucional
  const boxY = Math.min(finalY + 10, 258);
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.rect(14, boxY, 182, 24, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...(totalEmAberto > 0 ? ([185, 28, 28] as [number, number, number]) : ([4, 120, 87] as [number, number, number])));
  doc.text(`Total em aberto: ${formatBRL(totalEmAberto)}`, 18, boxY + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_TEXT);
  doc.text(`Chave PIX para regularização: ${entidade.chavePixPadrao}`, 18, boxY + 13);
  doc.setTextColor(...MUTED);
  doc.text(`Emitido em ${agoraFormatadoBR()} por ${usuarioEmissor}`, 18, boxY + 19);

  doc.save(`Ficha_${associado.matricula}_${hojeISO()}.pdf`);
}

/**
 * Declaração de Quitação (somente se saldo em aberto === 0).
 */
export function gerarDeclaracaoQuitacaoPDF(
  associado: Associado,
  anuidades: Anuidade[],
  entidade: ConfigEntidade,
  usuarioEmissor: string
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = addHeaderEntidade(doc, entidade, 'Declaração de Quitação de Anuidades');

  const anosQuitados = anuidades
    .filter((a) => a.status === 'Quitada' || a.status === 'Isento')
    .map((a) => a.exercicio)
    .sort((a, b) => a - b);

  const texto = `A ${entidade.nome} (${entidade.sigla}), inscrita no CNPJ sob o nº ${entidade.cnpj}, declara para os devidos fins que o(a) associado(a) ${associado.nomeCivil} (nome literário: ${associado.nomeLiterario}), matrícula ${associado.matricula}, encontra-se plenamente quite com suas obrigações estatutárias de anuidade até a presente data${
    anosQuitados.length > 0 ? `, abrangendo o(s) exercício(s) de ${anosQuitados.join(', ')}` : ''
  }, não constando débitos em aberto junto à Tesouraria.`;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(...SLATE_TEXT);
  const split = doc.splitTextToSize(texto, 178);
  doc.text(split, 16, y + 6);

  y += split.length * 6.5 + 24;
  doc.text(`Campo Grande — MS, ${formatDateBR(hojeISO())}.`, 16, y);

  y += 28;
  doc.setDrawColor(100, 116, 139);
  doc.line(55, y, 155, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Tesouraria — ' + entidade.sigla, 105, y + 6, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text(`Emitido eletronicamente por ${usuarioEmissor} em ${agoraFormatadoBR()}`, 105, y + 12, {
    align: 'center',
  });

  doc.save(`Declaracao_Quitacao_${associado.matricula}_${hojeISO()}.pdf`);
}

function desenharViaReciboUBE(
  doc: jsPDF,
  dados: DadosReciboUBE,
  logoDataUrl: string | null,
  startY: number,
  compacto: boolean,
  rotuloVia?: string
): void {
  const marginX = 14;
  const width = 182;
  const alturaBox = compacto ? 128 : 162;

  // Moldura externa institucional limpa
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, startY, width, alturaBox, 2, 2, 'FD');

  // Faixa superior verde literário UBE-MS (linha fina)
  doc.setFillColor(...UBE_GREEN);
  doc.rect(marginX, startY, width, 2.2, 'F');

  const padX = marginX + 6;
  const topY = startY + (compacto ? 6 : 8);

  // Logo UBE-MS à esquerda mantendo proporção exata (1536x943)
  const logoW = compacto ? 34 : 42;
  const logoH = logoW / UBE_LOGO_ASPECT_RATIO;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', padX, topY, logoW, logoH);
    } catch {
      // fallback tipográfico discreto se addImage falhar
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(...UBE_GREEN_DARK);
      doc.text(dados.entidade.sigla, padX, topY + 10);
    }
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...UBE_GREEN_DARK);
    doc.text(dados.entidade.sigla, padX, topY + 10);
  }

  // Dados institucionais ao lado da logo
  const infoX = padX + logoW + 5;
  const infoMaxW = compacto ? 76 : 68;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compacto ? 8.5 : 9.5);
  doc.setTextColor(...NAVY);
  const nomeLines = doc.splitTextToSize(dados.entidade.nome, infoMaxW);
  doc.text(nomeLines, infoX, topY + 4);

  const afterNomeY = topY + 4 + nomeLines.length * (compacto ? 3.8 : 4.3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(compacto ? 7.2 : 7.8);
  doc.setTextColor(...SLATE_TEXT);
  doc.text(`CNPJ: ${dados.entidade.cnpj}`, infoX, afterNomeY);
  const endLines = doc.splitTextToSize(dados.entidade.endereco, infoMaxW);
  doc.text(endLines, infoX, afterNomeY + (compacto ? 3.5 : 4));
  const contatoY = afterNomeY + (compacto ? 3.5 : 4) + endLines.length * (compacto ? 3.3 : 3.7);
  doc.setTextColor(...MUTED);
  doc.text(`${dados.entidade.emailTesouraria}`, infoX, contatoY);
  if (dados.entidade.telefoneTesouraria) {
    doc.text(`${dados.entidade.telefoneTesouraria}`, infoX, contatoY + (compacto ? 3.3 : 3.7));
  }

  // Bloco à direita: RECIBO + Número + Valor em destaque
  const boxW = 54;
  const boxX = marginX + width - 6 - boxW;
  const boxH = compacto ? 24 : 28;
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.setLineWidth(0.3);
  doc.roundedRect(boxX, topY, boxW, boxH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compacto ? 7.2 : 7.8);
  doc.setTextColor(...MUTED);
  doc.text('RECIBO DE PAGAMENTO', boxX + boxW / 2, topY + (compacto ? 4.8 : 5.5), { align: 'center' });

  doc.setFont('courier', 'bold');
  doc.setFontSize(compacto ? 9 : 9.8);
  doc.setTextColor(...NAVY);
  doc.text(`Nº ${dados.reciboNumero}`, boxX + boxW / 2, topY + (compacto ? 10.5 : 12), {
    align: 'center',
  });

  // Hairline separadora dentro do bloco
  doc.setDrawColor(226, 232, 240);
  doc.line(boxX + 4, topY + (compacto ? 13 : 15), boxX + boxW - 4, topY + (compacto ? 13 : 15));

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compacto ? 11.5 : 13);
  doc.setTextColor(...UBE_GREEN_DARK);
  const valorStr = formatBRL(dados.valorCentavos).replace(/\u00a0/g, ' ');
  doc.text(valorStr, boxX + boxW / 2, topY + (compacto ? 20.5 : 23.5), { align: 'center' });

  // Rótulo da via (quando 2 vias)
  if (rotuloVia) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...UBE_GREEN_DARK);
    doc.text(rotuloVia.toUpperCase(), boxX + boxW, topY + boxH + 4, { align: 'right' });
  }

  // Divisor verde institucional sob o cabeçalho
  const divY = topY + Math.max(logoH, boxH) + (compacto ? 5.5 : 8);
  doc.setDrawColor(...UBE_GREEN);
  doc.setLineWidth(0.6);
  doc.line(padX, divY, marginX + width - 6, divY);

  // Texto formal declaratório com valor por extenso
  const corpoY = divY + (compacto ? 6 : 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(compacto ? 8.8 : 10);
  doc.setTextColor(...SLATE_TEXT);
  const textoDecl = montarTextoReciboUBE(dados);
  const textoLinhas = doc.splitTextToSize(textoDecl, width - 12);
  doc.text(textoLinhas, padX, corpoY, { lineHeightFactor: compacto ? 1.35 : 1.48 });

  const afterCorpoY = corpoY + textoLinhas.length * (compacto ? 4.3 : 5.4) + (compacto ? 3 : 5);

  // Quadro resumo estruturado (2 colunas, hairline)
  const gridY = afterCorpoY;
  const gridH = compacto ? 23 : 29;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.setLineWidth(0.25);
  doc.roundedRect(padX, gridY, width - 12, gridH, 1.2, 1.2, 'FD');

  const col1X = padX + 3.5;
  const col2X = padX + (width - 12) / 2 + 2;
  const rowStep = compacto ? 7.2 : 9;

  const drawMeta = (label: string, value: string, x: number, yPos: number, maxW: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compacto ? 6.8 : 7.3);
    doc.setTextColor(...MUTED);
    doc.text(label, x, yPos);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(compacto ? 8 : 8.8);
    doc.setTextColor(...NAVY);
    const clipped = doc.splitTextToSize(value || '—', maxW)[0] || '—';
    doc.text(clipped, x, yPos + (compacto ? 3.4 : 3.9));
  };

  const halfW = (width - 12) / 2 - 6;
  drawMeta(
    'PAGADOR / ASSOCIADO',
    `${dados.nomeCivil}${dados.matricula ? ` (${dados.matricula})` : ''}`,
    col1X,
    gridY + (compacto ? 4.2 : 5),
    halfW
  );
  drawMeta(
    'VALOR POR EXTENSO',
    valorPorExtensoBRL(dados.valorCentavos),
    col2X,
    gridY + (compacto ? 4.2 : 5),
    halfW
  );
  drawMeta(
    'DATA & FORMA DE PAGAMENTO',
    `${formatDateBR(dados.dataPagamentoISO)} · ${dados.formaPagamento}${dados.contaDestino ? ` (${dados.contaDestino})` : ''}`,
    col1X,
    gridY + (compacto ? 4.2 : 5) + rowStep,
    halfW
  );
  drawMeta(
    'REFERÊNCIA',
    dados.referencia,
    col2X,
    gridY + (compacto ? 4.2 : 5) + rowStep,
    halfW
  );
  if (!compacto) {
    drawMeta(
      'COMPROVANTE / DOCUMENTO',
      dados.documentoComprovante || dados.reciboNumero,
      col1X,
      gridY + 5 + rowStep * 2,
      halfW
    );
    drawMeta(
      'SITUAÇÃO',
      dados.modoDemonstracao ? 'MODELO PARA DEMONSTRAÇÃO' : 'QUITADO / RECEBIDO',
      col2X,
      gridY + 5 + rowStep * 2,
      halfW
    );
  }

  // Local, data por extenso e linha de assinatura
  const cidadeDataY = startY + alturaBox - (compacto ? 27 : 34);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(compacto ? 8.3 : 9.3);
  doc.setTextColor(...SLATE_TEXT);
  doc.text(
    `${dados.cidadeUf || 'Campo Grande — MS'}, ${formatarDataExtensoBR(dados.dataPagamentoISO)}.`,
    marginX + width / 2,
    cidadeDataY,
    { align: 'center' }
  );

  const assLineY = startY + alturaBox - (compacto ? 14.5 : 18.5);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.line(marginX + 46, assLineY, marginX + width - 46, assLineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compacto ? 7.8 : 8.5);
  doc.setTextColor(...NAVY);
  doc.text(`Tesouraria — ${dados.entidade.nome} (${dados.entidade.sigla})`, marginX + width / 2, assLineY + 4, {
    align: 'center',
  });

  // Rodapé de autenticação interna
  const footY = startY + alturaBox - 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(compacto ? 6.8 : 7.4);
  doc.setTextColor(...MUTED);
  const demoTag = dados.modoDemonstracao ? ' · [MODELO]' : '';
  doc.text(
    `Autenticação: ${dados.reciboNumero} · CNPJ ${dados.entidade.cnpj} · Emitido em ${agoraFormatadoBR()} por ${dados.usuarioEmissor}${demoTag}`,
    marginX + width / 2,
    footY,
    { align: 'center' }
  );
}

/**
 * Recibo oficial UBE-MS com logo institucional, valor por extenso e opção de 1 ou 2 vias por folha A4.
 */
export async function gerarReciboUBEPDF(
  dados: DadosReciboUBE,
  opcoes?: { duasVias?: boolean }
): Promise<void> {
  const logoDataUrl = await carregarLogoUbeDataUrl();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const duasVias = Boolean(opcoes?.duasVias);

  if (duasVias) {
    desenharViaReciboUBE(doc, dados, logoDataUrl, 12, true, '1ª Via — Associado');

    // Linha de recorte pontilhada no meio da folha A4 (148.5mm)
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    const dashStep = 3;
    for (let x = 14; x < 196; x += dashStep * 2) {
      doc.line(x, 148.5, Math.min(x + dashStep, 196), 148.5);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.setFillColor(255, 255, 255);
    doc.rect(86, 145.5, 38, 6, 'F');
    doc.text('Recorte nesta linha', 105, 149.4, { align: 'center' });

    desenharViaReciboUBE(doc, dados, logoDataUrl, 156, true, '2ª Via — Tesouraria');
  } else {
    desenharViaReciboUBE(doc, dados, logoDataUrl, 16, false);
  }

  const slugNum = dados.reciboNumero.replace(/[^a-zA-Z0-9_-]/g, '_');
  const slugMat = (dados.matricula || 'UBE').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Recibo_UBE_${slugNum}_${slugMat}.pdf`);
}

/**
 * Recibo simples numerado sequencialmente por exercício (compatível com chamadas existentes).
 */
export async function gerarReciboPagamentoPDF(params: {
  associado: Associado;
  valorCentavos: number;
  dataPagamentoISO: string;
  formaPagamento: string;
  referencia: string;
  reciboNumero: string;
  entidade: ConfigEntidade;
  usuarioEmissor: string;
  lancamento?: Lancamento;
  duasVias?: boolean;
}): Promise<void> {
  await gerarReciboUBEPDF(
    {
      reciboNumero: params.reciboNumero,
      nomeCivil: params.associado.nomeCivil,
      nomeLiterario: params.associado.nomeLiterario,
      matricula: params.associado.matricula,
      valorCentavos: params.valorCentavos,
      dataPagamentoISO: params.dataPagamentoISO,
      formaPagamento: params.formaPagamento,
      contaDestino: params.lancamento?.conta,
      documentoComprovante:
        params.lancamento?.documento && params.lancamento.documento !== params.reciboNumero
          ? params.lancamento.documento
          : undefined,
      referencia: params.referencia,
      entidade: params.entidade,
      usuarioEmissor: params.usuarioEmissor,
      cidadeUf: 'Campo Grande — MS',
    },
    { duasVias: params.duasVias }
  );
}

/**
 * Demonstrativo de Resultados Mensal (Paisagem A4, Jan-Dez + Total).
 */
export function gerarDemonstrativoMensalPDF(
  dre: DemonstrativoMensal,
  entidade: ConfigEntidade,
  centroCustoLabel: string,
  detalhamentoCaixa?: DetalhamentoCaixaEspecie
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const y = addHeaderEntidade(
    doc,
    entidade,
    `Demonstrativo de Resultados — Exercício ${dre.exercicio} (${centroCustoLabel})`
  );

  const mesesHead = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const fmt = (v: number) => (v === 0 ? '—' : (v / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }));
  const conciliado = dre.diferencaMes.every((v) => v === 0);

  const body: (string | { content: string; styles?: Record<string, unknown> })[][] = [];
  body.push([
    { content: 'Saldo Inicial', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
    ...dre.saldoInicialMes.map((v) => ({ content: fmt(v), styles: { halign: 'right', fillColor: [241, 245, 249] } })),
    { content: fmt(dre.saldoInicialMes[0]), styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } },
  ]);

  body.push([{ content: 'RECEITAS', styles: { fontStyle: 'bold', textColor: [4, 120, 87] } }, ...Array(13).fill('')]);
  for (const r of dre.receitas.filter((x) => x.meses.some((m) => m !== 0))) {
    body.push([r.categoria, ...r.meses.map(fmt), fmt(r.total)]);
  }
  body.push([
    { content: 'Total de Receitas', styles: { fontStyle: 'bold', fillColor: [236, 253, 245] } },
    ...dre.totalReceitasMes.map((v) => ({ content: fmt(v), styles: { halign: 'right', fontStyle: 'bold', fillColor: [236, 253, 245] } })),
    { content: fmt(dre.totalReceitasAno), styles: { halign: 'right', fontStyle: 'bold', fillColor: [236, 253, 245] } },
  ]);

  body.push([{ content: 'DESPESAS', styles: { fontStyle: 'bold', textColor: [185, 28, 28] } }, ...Array(13).fill('')]);
  for (const d of dre.despesas.filter((x) => x.meses.some((m) => m !== 0))) {
    body.push([d.categoria, ...d.meses.map(fmt), fmt(d.total)]);
  }
  body.push([
    { content: 'Total de Despesas', styles: { fontStyle: 'bold', fillColor: [254, 242, 242] } },
    ...dre.totalDespesasMes.map((v) => ({ content: fmt(v), styles: { halign: 'right', fontStyle: 'bold', fillColor: [254, 242, 242] } })),
    { content: fmt(dre.totalDespesasAno), styles: { halign: 'right', fontStyle: 'bold', fillColor: [254, 242, 242] } },
  ]);

  body.push([
    { content: 'Resultado Mensal', styles: { fontStyle: 'bold' } },
    ...dre.resultadoMes.map((v) => ({ content: fmt(v), styles: { halign: 'right', fontStyle: 'bold' } })),
    { content: fmt(dre.resultadoAno), styles: { halign: 'right', fontStyle: 'bold' } },
  ]);
  body.push([
    { content: 'Saldo Final', styles: { fontStyle: 'bold', fillColor: [226, 232, 240] } },
    ...dre.saldoFinalMes.map((v) => ({ content: fmt(v), styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } })),
    { content: fmt(dre.saldoFinalMes[11]), styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
  ]);
  body.push(['Aplicações', ...dre.aplicacoesMes.map(fmt), fmt(dre.aplicacoesMes[11])]);
  body.push(['Conta-Corrente', ...dre.contaCorrenteMes.map(fmt), fmt(dre.contaCorrenteMes[11])]);
  body.push(['Saldo em Banco', ...dre.saldoBancoMes.map(fmt), fmt(dre.saldoBancoMes[11])]);
  body.push(['Valor em Caixa (Espécie)', ...dre.valorCaixaEspecieMes.map(fmt), fmt(dre.valorCaixaEspecieMes[11])]);
  body.push([
    { content: 'Diferença (Validação)', styles: { fontStyle: 'bold' } },
    ...dre.diferencaMes.map((v) => ({
      content: fmt(v),
      styles: { halign: 'right', fontStyle: 'bold', textColor: v !== 0 ? [185, 28, 28] : [4, 120, 87] },
    })),
    {
      content: conciliado ? 'Conciliado' : fmt(dre.diferencaMes[11]),
      styles: {
        halign: 'right',
        fontStyle: 'bold',
        textColor: conciliado ? [4, 120, 87] : [185, 28, 28],
      },
    },
  ]);

  autoTable(doc, {
    startY: y,
    head: [['Rubrica', ...mesesHead, 'Total']],
    body,
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 7 },
    bodyStyles: { fontSize: 6.5, textColor: SLATE_TEXT, cellPadding: 1.3 },
    columnStyles: {
      0: { cellWidth: 46 },
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right' },
      10: { halign: 'right' },
      11: { halign: 'right' },
      12: { halign: 'right' },
      13: { halign: 'right', fontStyle: 'bold' },
    },
  });

  if (detalhamentoCaixa && detalhamentoCaixa.custodiantes.length > 0) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 185;
    const resumoCustodia = detalhamentoCaixa.custodiantes
      .map((c) => `${c.descricao}: ${formatBRL(c.valorCentavos)}`)
      .join('  |  ');
    doc.setFontSize(8);
    doc.setTextColor(...NAVY);
    doc.text(
      `Caixa em Espécie (Total ${formatBRL(detalhamentoCaixa.totalCentavos)}) — ${resumoCustodia}`,
      14,
      Math.min(200, finalY + 6)
    );
  }

  doc.save(`Demonstrativo_UBE_MS_${dre.exercicio}_${hojeISO()}.pdf`);
}

/**
 * Relação de Inadimplentes (LGPD: não inclui CPF, telefone nem endereço).
 */
export function gerarRelacaoInadimplentesPDF(
  linhas: {
    matricula: string;
    nomeLiterario: string;
    exercicios: string;
    saldoTotal: number;
  }[],
  exercicioRef: number,
  entidade: ConfigEntidade
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const y = addHeaderEntidade(
    doc,
    entidade,
    `Relação de Associados com Pendências (Referência ${exercicioRef})`
  );

  const totalGeral = linhas.reduce((acc, l) => acc + l.saldoTotal, 0);

  autoTable(doc, {
    startY: y,
    head: [['Matrícula', 'Nome Literário', 'Exercícios em Aberto', 'Saldo Devedor']],
    body: linhas.map((l) => [l.matricula, l.nomeLiterario, l.exercicios, formatBRL(l.saldoTotal)]),
    foot: [['', `Total (${linhas.length} associados)`, '', formatBRL(totalGeral)]],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 9 },
    footStyles: { fillColor: [241, 245, 249], textColor: NAVY, fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 8.5, textColor: SLATE_TEXT },
    columnStyles: { 3: { halign: 'right', fontStyle: 'bold' } },
  });

  doc.save(`Inadimplentes_UBE_MS_${exercicioRef}_${hojeISO()}.pdf`);
}

/**
 * Relatório de Trilha de Auditoria (A4 Paisagem, jspdf-autotable).
 */
export function gerarAuditoriaPDF(params: {
  eventos: Auditoria[];
  entidade: ConfigEntidade;
  periodoLabel: string;
  usuarioEmissor: string;
}): void {
  const { eventos, entidade, periodoLabel, usuarioEmissor } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const y = addHeaderEntidade(doc, entidade, 'Relatório da Trilha de Auditoria (LGPD art. 37)');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_TEXT);
  doc.text(
    `Período: ${periodoLabel}   |   Total de eventos: ${eventos.length}   |   Emitido em: ${agoraFormatadoBR()}   |   Emissor: ${usuarioEmissor}`,
    14,
    y
  );

  autoTable(doc, {
    startY: y + 5,
    head: [['Data / Hora', 'Usuário', 'Ação', 'Coleção / Doc', 'Referências', 'Resumo']],
    body:
      eventos.length > 0
        ? eventos.map((ev) => [
            formatarDataHoraBR(ev.quando),
            ev.quem || '—',
            ev.acao || '—',
            `${ev.colecao}/${ev.docId}`,
            ev.refs || '—',
            ev.resumo || '—',
          ])
        : [['—', '—', '—', '—', '—', 'Nenhum evento encontrado para o período filtrado']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7, textColor: SLATE_TEXT, cellPadding: 1.8 },
    columnStyles: {
      0: { cellWidth: 28 },
      1: { cellWidth: 40 },
      2: { cellWidth: 38, fontStyle: 'bold' },
      3: { cellWidth: 42 },
      4: { cellWidth: 48 },
      5: { cellWidth: 'auto' },
    },
  });

  doc.save(`Auditoria_${entidade.sigla}_${hojeISO()}.pdf`);
}

/**
 * Relatório de Execução Financeira MROSC — Termo de Fomento (Lei 13.019/2014).
 */
export function gerarRelatorioExecucaoFomentoPDF(
  rel: RelatorioExecucaoFomento,
  entidade: ConfigEntidade,
  usuarioEmissor: string
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = addHeaderEntidade(
    doc,
    entidade,
    'Prestação de Contas — Relatório de Execução Financeira (MROSC)'
  );

  const getLastY = (fallback: number) =>
    (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? fallback;

  // Dados do Termo
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_TEXT);
  const periodoTxt =
    rel.periodo.inicio || rel.periodo.fim
      ? `${rel.periodo.inicio ? formatDateBR(rel.periodo.inicio) : 'Início'} a ${
          rel.periodo.fim ? formatDateBR(rel.periodo.fim) : 'Atual'
        }`
      : 'Todo o exercício';

  const infoTermo = [
    `Projeto / Centro: ${rel.centro.nome}`,
    `Termo nº: ${rel.centro.numeroTermo || 'Não informado'}   |   Órgão Concedente: ${
      rel.centro.orgaoConcedente || 'Não informado'
    }`,
    `Objeto: ${rel.centro.objeto || 'Não informado'}`,
    `Vigência: ${formatDateBR(rel.centro.vigenciaInicio)} a ${formatDateBR(
      rel.centro.vigenciaFim
    )}   |   Período do relatório: ${periodoTxt}`,
    `Conta Específica: ${rel.conciliacaoConta.contaEspecifica}`,
  ];
  for (const linha of infoTermo) {
    const wrapped = doc.splitTextToSize(linha, 182);
    doc.text(wrapped, 14, y);
    y += wrapped.length * 4.5 + 0.5;
  }

  // a) Resumo financeiro
  y += 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text('1. Resumo Financeiro', 14, y);

  autoTable(doc, {
    startY: y + 2,
    head: [['Indicador', 'Valor (R$)']],
    body: [
      ['Recursos previstos (Termo)', formatBRL(rel.resumo.valorPrevistoTotal)],
      ['Contrapartida prevista', formatBRL(rel.resumo.contrapartidaPrevista)],
      ['Repasses recebidos', formatBRL(rel.resumo.repassesRecebidos)],
      ['Rendimentos de aplicação financeira', formatBRL(rel.resumo.rendimentosAplicacao)],
      ['Total de entradas', formatBRL(rel.resumo.totalEntradas)],
      ['Despesas pagas', formatBRL(rel.resumo.despesasPagas)],
      ['Saldo atual', formatBRL(rel.resumo.saldoAtual)],
      ['Saldo a devolver ao fim da vigência', formatBRL(rel.resumo.saldoADevolver)],
    ],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: SLATE_TEXT },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold', cellWidth: 42 } },
  });

  // b) Execução por rubrica
  y = getLastY(y + 45) + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text('2. Execução por Rubrica do Plano de Trabalho', 14, y);

  const rubricaRows = rel.execucaoRubricas.map((r) => [
    r.nome,
    formatBRL(r.previsto),
    formatBRL(r.executado),
    formatBRL(r.saldo),
    `${r.percentualExecutado.toFixed(1).replace('.', ',')}%`,
    r.estourada ? 'ACIMA DE 100% (requer aditivo)' : 'Regular',
  ]);
  if (rel.resumo.despesasSemRubrica > 0) {
    rubricaRows.push([
      'Despesas sem rubrica vinculada',
      '—',
      formatBRL(rel.resumo.despesasSemRubrica),
      formatBRL(-rel.resumo.despesasSemRubrica),
      '—',
      'Pendente',
    ]);
  }

  autoTable(doc, {
    startY: y + 2,
    head: [['Rubrica', 'Previsto', 'Executado', 'Saldo', '% Exec.', 'Situação']],
    body:
      rubricaRows.length > 0
        ? rubricaRows
        : [['Nenhuma rubrica cadastrada no Plano de Trabalho', '—', '—', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5, textColor: SLATE_TEXT },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
    didParseCell: (hookData) => {
      if (
        hookData.section === 'body' &&
        Array.isArray(hookData.row.raw) &&
        String(hookData.row.raw[5] ?? '').includes('ACIMA DE 100%')
      ) {
        hookData.cell.styles.textColor = [185, 28, 28];
        hookData.cell.styles.fontStyle = 'bold';
      }
    },
  });

  // c) Relação de pagamentos
  y = getLastY(y + 30) + 7;
  if (y > 245) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text('3. Relação de Pagamentos', 14, y);

  autoTable(doc, {
    startY: y + 2,
    head: [['Data', 'Favorecido', 'CPF/CNPJ', 'Doc. Fiscal', 'Rubrica', 'Histórico', 'Valor']],
    body:
      rel.relacaoPagamentos.length > 0
        ? rel.relacaoPagamentos.map((p) => [
            formatDateBR(p.data),
            p.favorecido,
            p.cpfCnpj,
            p.documentoFiscal,
            p.rubricaNome,
            p.historico,
            formatBRL(p.valor),
          ])
        : [['—', 'Nenhum pagamento registrado no período', '—', '—', '—', '—', '—']],
    theme: 'striped',
    headStyles: { fillColor: [51, 65, 85], textColor: 255, fontSize: 7 },
    bodyStyles: { fontSize: 7, textColor: SLATE_TEXT },
    columnStyles: { 6: { halign: 'right', fontStyle: 'bold' } },
  });

  // d) Conciliação da conta específica
  y = getLastY(y + 30) + 7;
  if (y > 235) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text('4. Conciliação da Conta Específica', 14, y);

  autoTable(doc, {
    startY: y + 2,
    head: [['Item de Conciliação', 'Valor (R$)']],
    body: [
      ['Saldo inicial da conta', formatBRL(rel.conciliacaoConta.saldoInicial)],
      ['(+) Entradas na conta específica', formatBRL(rel.conciliacaoConta.entradas)],
      ['(-) Saídas da conta específica', formatBRL(rel.conciliacaoConta.saidas)],
      ['(=) Saldo final calculado', formatBRL(rel.conciliacaoConta.saldoFinalCalculado)],
      [
        'Saldo informado do extrato bancário',
        rel.conciliacaoConta.saldoExtratoInformado !== null
          ? formatBRL(rel.conciliacaoConta.saldoExtratoInformado)
          : 'Não informado',
      ],
      [
        'Diferença (Calculado − Extrato)',
        rel.conciliacaoConta.diferenca !== null
          ? formatBRL(rel.conciliacaoConta.diferenca)
          : '—',
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: SLATE_TEXT },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold', cellWidth: 42 } },
  });

  // e) Execução do Objeto (Metas)
  if (rel.execucaoObjeto.length > 0) {
    y = getLastY(y + 35) + 7;
    if (y > 240) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...NAVY);
    doc.text('5. Execução do Objeto (Metas)', 14, y);

    autoTable(doc, {
      startY: y + 2,
      head: [['Meta / Descrição', 'Indicador', 'Previsto', 'Realizado', 'Justificativa']],
      body: rel.execucaoObjeto.map((m) => [
        m.descricao,
        m.indicador,
        m.previsto,
        m.realizado || '—',
        m.justificativa || '—',
      ]),
      theme: 'grid',
      headStyles: { fillColor: NAVY, textColor: 255, fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5, textColor: SLATE_TEXT },
    });
  }

  // f) Alertas automáticos (se houver)
  if (rel.alertas.length > 0) {
    y = getLastY(y + 30) + 7;
    if (y > 240) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(185, 28, 28);
    doc.text(`6. Alertas de Conferência (${rel.alertas.length})`, 14, y);

    autoTable(doc, {
      startY: y + 2,
      head: [['Tipo', 'Severidade', 'Detalhe']],
      body: rel.alertas.map((a) => [a.tipo, a.severidade.toUpperCase(), a.mensagem]),
      theme: 'grid',
      headStyles: { fillColor: [185, 28, 28], textColor: 255, fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5, textColor: SLATE_TEXT },
    });
  }

  // Assinaturas + Rodapé legal configurável
  y = getLastY(y + 25) + 18;
  if (y > 250) {
    doc.addPage();
    y = 32;
  }

  doc.setDrawColor(100, 116, 139);
  doc.line(20, y, 92, y);
  doc.line(118, y, 190, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...NAVY);
  doc.text('Presidente', 56, y + 5, { align: 'center' });
  doc.text('Tesoureiro(a)', 154, y + 5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(`${entidade.sigla} — CNPJ ${entidade.cnpj}`, 56, y + 9.5, { align: 'center' });
  doc.text(`${entidade.sigla} — CNPJ ${entidade.cnpj}`, 154, y + 9.5, { align: 'center' });

  const rodapeY = y + 18;
  const rodapeLines = doc.splitTextToSize(`Fundamentação legal: ${rel.rodapeLegal}`, 182);
  doc.text(rodapeLines, 14, rodapeY);
  doc.text(
    `Emitido em ${agoraFormatadoBR()} por ${usuarioEmissor}`,
    14,
    rodapeY + rodapeLines.length * 4 + 2
  );

  const safeNome = rel.centro.nome.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  doc.save(`Prestacao_MROSC_${safeNome}_${hojeISO()}.pdf`);
}

/**
 * Relatório de Pendências de Cadastro para reunião de diretoria (Bloco F).
 * LGPD: exibe apenas matrícula, nome literário, gravidade, campos faltantes, impacto e crédito pendente —
 * NUNCA inclui valores de e-mail, telefone, endereço ou CPF.
 */
export function gerarPendenciasCadastroPDF(
  linhas: LinhaPendenciaAssociado[],
  entidade: ConfigEntidade,
  usuarioEmissor: string
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const y = addHeaderEntidade(
    doc,
    entidade,
    'Pendências de Cadastro — Relatório para Diretoria (Sem Dados de Contato)'
  );

  const criticas = linhas.filter((l) => l.avaliacao.gravidade === 'CRÍTICA').length;
  const altas = linhas.filter((l) => l.avaliacao.gravidade === 'ALTA').length;
  const medias = linhas.filter((l) => l.avaliacao.gravidade === 'MÉDIA').length;
  const baixas = linhas.filter((l) => l.avaliacao.gravidade === 'BAIXA').length;
  const porPagamento = linhas.filter((l) => l.avaliacao.criadaPorPagamento).length;
  const totalCred = linhas.reduce((acc, l) => acc + l.avaliacao.creditoPendenteCentavos, 0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_TEXT);
  doc.text(
    `Total com pendências: ${linhas.length} | Críticas: ${criticas} | Altas: ${altas} | Médias: ${medias} | Baixas: ${baixas} | Criadas de pagamento: ${porPagamento} | Créditos pendentes: ${formatBRL(totalCred)}`,
    14,
    y
  );

  autoTable(doc, {
    startY: y + 4,
    head: [
      [
        'Matrícula',
        'Associado (Nome Literário)',
        'Gravidade',
        'Origem',
        'Campos faltantes',
        'Impacto operacional',
        'Crédito pendente',
      ],
    ],
    body: linhas.map(({ associado, avaliacao }) => [
      associado.matricula,
      associado.nomeLiterario || associado.nomeCivil,
      avaliacao.gravidade,
      avaliacao.criadaPorPagamento ? 'De pagamento' : 'Cadastro',
      avaliacao.campos.join(', ') || '—',
      avaliacao.impactos.join('; ') || '—',
      avaliacao.creditoPendenteCentavos > 0 ? formatBRL(avaliacao.creditoPendenteCentavos) : '—',
    ]),
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7.2, textColor: SLATE_TEXT },
    columnStyles: {
      0: { cellWidth: 22, fontStyle: 'bold' },
      1: { cellWidth: 44 },
      2: { cellWidth: 20, fontStyle: 'bold' },
      3: { cellWidth: 24 },
      4: { cellWidth: 62 },
      5: { cellWidth: 68 },
      6: { cellWidth: 26, halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const val = String(data.cell.raw || '');
        if (val === 'CRÍTICA') data.cell.styles.textColor = [185, 28, 28];
        else if (val === 'ALTA') data.cell.styles.textColor = [180, 83, 9];
        else if (val === 'MÉDIA') data.cell.styles.textColor = [29, 78, 216];
      }
    },
  });

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(
      `LGPD (art. 6º, III): relatório gerencial sem e-mail, telefone, endereço ou CPF · Emitido em ${agoraFormatadoBR()} por ${usuarioEmissor}`,
      14,
      202
    );
    doc.text(`Página ${p} de ${pageCount}`, 283, 202, { align: 'right' });
  }

  doc.save(`Pendencias_Cadastro_Diretoria_${hojeISO()}.pdf`);
}

/**
 * Resumo Executivo da Inadimplência (A4 Retrato) para Painel / Diretoria.
 * LGPD: exibe apenas matrícula, nome literário, exercícios vencidos, saldo e indicador booleano de e-mail —
 * NUNCA inclui valores de CPF, telefone, endereço ou e-mail pessoal, nem abate créditos pendentes.
 */
export function gerarResumoExecutivoInadimplenciaPDF(
  resumo: ResumoExecutivoInadimplencia,
  entidade: ConfigEntidade,
  usuarioEmissor: string
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = addHeaderEntidade(
    doc,
    entidade,
    `Resumo Executivo da Inadimplência — Referência ${resumo.exercicioReferencia}`
  );

  const getLastY = (fallback: number) =>
    (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? fallback;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_TEXT);
  doc.text(
    `Data-base: ${formatDateBR(resumo.dataEmissaoISO)}   |   Base ativa: ${resumo.ativosTotal} associados   |   Inadimplentes: ${resumo.inadimplentesTotal} (${resumo.taxaInadimplenciaPct}%)`,
    14,
    y
  );

  // 1. Indicadores Consolidados
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text('1. Indicadores Consolidados', 14, y);

  autoTable(doc, {
    startY: y + 2,
    margin: { bottom: 18 },
    head: [['Indicador', 'Posição / Valor']],
    body: [
      ['Associados ativos na base', String(resumo.ativosTotal)],
      ['Associados ativos em dia', `${resumo.emDiaTotal} (${resumo.taxaAdimplenciaPct}%)`],
      ['Associados ativos inadimplentes', `${resumo.inadimplentesTotal} (${resumo.taxaInadimplenciaPct}%)`],
      [`Previsto no exercício (${resumo.exercicioReferencia})`, formatBRL(resumo.previstoExercicioCentavos)],
      [`Recebido no exercício (${resumo.exercicioReferencia})`, formatBRL(resumo.recebidoExercicioCentavos)],
      [`Saldo a receber no exercício (${resumo.exercicioReferencia})`, formatBRL(resumo.saldoAbertoExercicioCentavos)],
      ['Saldo em aberto de exercícios anteriores', formatBRL(resumo.dividaExerciciosAnterioresCentavos)],
      ['Total vencido em aberto', formatBRL(resumo.saldoVencidoTotalCentavos)],
      ['Total geral em aberto (vencido + a vencer)', formatBRL(resumo.saldoAbertoTotalCentavos)],
      [
        'Créditos pendentes de revisão (informativo — não abatido)',
        formatBRL(resumo.creditosPendentesCentavos),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: SLATE_TEXT, cellPadding: 1.6 },
    columnStyles: {
      1: { halign: 'right', fontStyle: 'bold', cellWidth: 48 },
    },
  });

  // 2. Quadro por Exercício
  y = getLastY(y + 48) + 7;
  if (y > 240) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text('2. Quadro por Exercício', 14, y);

  autoTable(doc, {
    startY: y + 2,
    margin: { bottom: 18 },
    head: [['Exercício', 'Geradas', 'Isentos', 'Quitadas', 'Vencidas', 'Previsto', 'Recebido', 'Saldo Aberto', '% Receb.']],
    body:
      resumo.porExercicio.length > 0
        ? resumo.porExercicio.map((ex) => [
            String(ex.exercicio),
            String(ex.anuidadesCount),
            String(ex.isentosCount),
            String(ex.quitadasCount),
            String(ex.inadimplentesCount),
            formatBRL(ex.previstoCentavos),
            formatBRL(ex.recebidoCentavos),
            formatBRL(ex.saldoAbertoCentavos),
            `${ex.taxaRecebimentoPct}%`,
          ])
        : [['—', '0', '0', '0', '0', 'R$ 0,00', 'R$ 0,00', 'R$ 0,00', '—']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 7.3 },
    bodyStyles: { fontSize: 7.3, textColor: SLATE_TEXT, cellPadding: 1.5 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 16 },
      1: { halign: 'right', cellWidth: 14 },
      2: { halign: 'right', cellWidth: 14 },
      3: { halign: 'right', cellWidth: 15 },
      4: { halign: 'right', cellWidth: 15 },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
      8: { halign: 'right', cellWidth: 15 },
    },
  });

  // 3. Recorrência / Aging da Inadimplência
  y = getLastY(y + 30) + 7;
  if (y > 240) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text('3. Recorrência da Inadimplência (Associados Ativos)', 14, y);

  const totalAtivosLista = resumo.inadimplentesLista.length;
  autoTable(doc, {
    startY: y + 2,
    margin: { bottom: 18 },
    head: [['Faixa de Recorrência', 'Associados', '% dos Inadimplentes', 'Saldo Vencido']],
    body: resumo.faixasAging.map((f) => {
      const pct =
        totalAtivosLista > 0 ? Math.round((f.associadosCount / totalAtivosLista) * 100) : 0;
      return [
        f.label,
        String(f.associadosCount),
        `${pct}%`,
        formatBRL(f.saldoTotalCentavos),
      ];
    }),
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: SLATE_TEXT, cellPadding: 1.6 },
    columnStyles: {
      1: { halign: 'right', cellWidth: 26 },
      2: { halign: 'right', cellWidth: 34 },
      3: { halign: 'right', fontStyle: 'bold', cellWidth: 38 },
    },
  });

  // 4. Relação Consolidada de Associados Inadimplentes
  y = getLastY(y + 28) + 7;
  if (y > 238) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text('4. Relação Consolidada de Associados Ativos Inadimplentes', 14, y);

  const totalSaldoAtivos = resumo.inadimplentesLista.reduce(
    (acc, item) => acc + item.saldoTotalCentavos,
    0
  );

  autoTable(doc, {
    startY: y + 2,
    margin: { bottom: 18 },
    head: [['Matrícula', 'Nome Literário', 'Exercícios Vencidos', 'E-mail Cadastrado', 'Saldo Vencido']],
    body:
      resumo.inadimplentesLista.length > 0
        ? resumo.inadimplentesLista.map((item) => [
            item.matricula,
            item.nomeLiterario,
            item.exercicios.join(', '),
            item.possuiEmail ? 'Sim' : 'Não',
            formatBRL(item.saldoTotalCentavos),
          ])
        : [['—', 'Nenhum associado ativo inadimplente na data-base', '—', '—', 'R$ 0,00']],
    foot: [
      [
        '',
        `Total (${resumo.inadimplentesLista.length} associados ativos)`,
        '',
        '',
        formatBRL(totalSaldoAtivos),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 7.8 },
    footStyles: { fillColor: [241, 245, 249], textColor: NAVY, fontStyle: 'bold', fontSize: 8 },
    bodyStyles: { fontSize: 7.6, textColor: SLATE_TEXT, cellPadding: 1.5 },
    columnStyles: {
      0: { cellWidth: 22, fontStyle: 'bold' },
      2: { cellWidth: 36 },
      3: { cellWidth: 26, halign: 'center' },
      4: { cellWidth: 32, halign: 'right', fontStyle: 'bold' },
    },
  });

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...MUTED);
    doc.text(
      `LGPD (art. 6º, III): relatório executivo sem CPF, telefone, endereço ou e-mail pessoal · Emitido em ${agoraFormatadoBR()} por ${usuarioEmissor}`,
      14,
      289
    );
    doc.text(`Página ${p} de ${pageCount}`, 196, 289, { align: 'right' });
  }

  doc.save(`Resumo_Executivo_Inadimplencia_${resumo.exercicioReferencia}_${hojeISO()}.pdf`);
}


