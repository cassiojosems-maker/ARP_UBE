import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Anuidade,
  Associado,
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

const NAVY: [number, number, number] = [15, 39, 68];
const SLATE_TEXT: [number, number, number] = [51, 65, 85];
const MUTED: [number, number, number] = [100, 116, 139];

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
    head: [['Exercício', 'Parcela', 'Vencimento', 'Data Pagto', 'Forma', 'Valor', 'Recibo / Status']],
    body:
      parcelasOrd.length > 0
        ? parcelasOrd.map((p) => [
            String(p.exercicio),
            `${p.numero}/${p.totalParcelas}`,
            formatDateBR(p.vencimento),
            p.dataPagamento ? formatDateBR(p.dataPagamento) : '—',
            p.formaPagamento || '—',
            formatBRL(p.valorPago > 0 ? p.valorPago : p.valor),
            p.reciboNumero ? `${p.reciboNumero} (${p.status})` : p.status,
          ])
        : [['—', '—', '—', 'Sem movimentação de parcelas registrada', '—', '—', '—']],
    theme: 'striped',
    headStyles: { fillColor: [51, 65, 85], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: SLATE_TEXT },
    columnStyles: { 5: { halign: 'right' } },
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

/**
 * Recibo simples numerado sequencialmente por exercício.
 */
export function gerarReciboPagamentoPDF(params: {
  associado: Associado;
  valorCentavos: number;
  dataPagamentoISO: string;
  formaPagamento: string;
  referencia: string;
  reciboNumero: string;
  entidade: ConfigEntidade;
  usuarioEmissor: string;
  lancamento?: Lancamento;
}): void {
  const {
    associado,
    valorCentavos,
    dataPagamentoISO,
    formaPagamento,
    referencia,
    reciboNumero,
    entidade,
    usuarioEmissor,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const y = addHeaderEntidade(doc, entidade, `Recibo de Pagamento nº ${reciboNumero}`);

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.rect(14, y, 182, 74, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(4, 120, 87);
  doc.text(`Valor recebido: ${formatBRL(valorCentavos)}`, 20, y + 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(...SLATE_TEXT);
  const corpo = `Recebemos de ${associado.nomeCivil} (Nome literário: ${associado.nomeLiterario} — Matrícula: ${associado.matricula}) a importância de ${formatBRL(valorCentavos)}, em ${formatDateBR(dataPagamentoISO)}, por meio de ${formaPagamento}, referente a: ${referencia}.`;
  const lines = doc.splitTextToSize(corpo, 170);
  doc.text(lines, 20, y + 24);

  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  doc.text(`Emitido em ${agoraFormatadoBR()} por ${usuarioEmissor}`, 20, y + 60);
  doc.text(`Autenticação interna: ${reciboNumero} | ${entidade.sigla} — CNPJ ${entidade.cnpj}`, 20, y + 66);

  doc.save(`Recibo_${reciboNumero.replace(/[^a-zA-Z0-9_-]/g, '_')}_${associado.matricula}.pdf`);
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
