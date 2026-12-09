import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Download, FileText, Printer, Scissors, X } from 'lucide-react';
import {
  DadosReciboUBE,
  formatarDataExtensoBR,
  montarTextoReciboUBE,
  UBE_LOGO_PATH,
  valorPorExtensoBRL,
} from '../../domain/reciboModel';
import {
  agoraFormatadoBR,
  formatBRL,
  formatDateBR,
  parseBRLToCentavos,
} from '../../domain/formatters';
import { FormaPagamento } from '../../domain/types';
import { useAppStore } from '../../data/store';
import { gerarReciboUBEPDF } from '../../data/pdfGenerators';

interface ReciboModalProps {
  open: boolean;
  dadosIniciais: DadosReciboUBE | null;
  permitirEdicao?: boolean;
  onClose: () => void;
}

const FolhaReciboUBE: React.FC<{
  dados: DadosReciboUBE;
  rotuloVia?: string;
  compacto?: boolean;
  emissaoLabel: string;
}> = ({ dados, rotuloVia, compacto = false, emissaoLabel }) => {
  const [logoErro, setLogoErro] = useState(false);
  const textoDeclaracao = useMemo(() => montarTextoReciboUBE(dados), [dados]);
  const valorExtenso = useMemo(
    () => valorPorExtensoBRL(dados.valorCentavos),
    [dados.valorCentavos]
  );

  return (
    <article
      className={`bg-white border border-slate-300 rounded-md overflow-hidden text-slate-800 ${
        compacto ? 'text-xs' : 'text-sm'
      }`}
    >
      {/* Filete institucional verde literário UBE-MS */}
      <div className="h-1.5 bg-[#2EAE65]" />

      <div className={compacto ? 'p-5 space-y-4' : 'p-7 space-y-6'}>
        {/* Cabeçalho: Logo UBE + Identificação Legal + Quadro do Recibo e Valor */}
        <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 pb-5 border-b-2 border-[#2EAE65]">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
            <div className="shrink-0 flex items-center justify-center bg-white">
              {!logoErro ? (
                <img
                  src={UBE_LOGO_PATH}
                  alt="Logo oficial da União Brasileira de Escritores de Mato Grosso do Sul (UBE-MS)"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoErro(true)}
                  className={`${compacto ? 'h-16' : 'h-20'} w-auto object-contain select-none`}
                />
              ) : (
                <div className="px-3 py-2 border border-[#2EAE65] rounded text-[#14532D] font-bold text-base">
                  {dados.entidade.sigla}
                </div>
              )}
            </div>

            <div className="min-w-0 space-y-0.5 border-t sm:border-t-0 sm:border-l border-slate-200 pt-3 sm:pt-0 sm:pl-4">
              <p className="font-bold text-[#0F2744] text-sm leading-snug">
                {dados.entidade.nome}
              </p>
              <p className="text-xs text-slate-600 font-mono-num">
                CNPJ: {dados.entidade.cnpj}
              </p>
              <p className="text-xs text-slate-600 leading-snug">
                {dados.entidade.endereco}
              </p>
              <p className="text-xs text-slate-500">
                {dados.entidade.emailTesouraria}
                {dados.entidade.telefoneTesouraria ? ` · ${dados.entidade.telefoneTesouraria}` : ''}
              </p>
            </div>
          </div>

          <div className="shrink-0 sm:min-w-[205px] border border-slate-200 rounded-md bg-slate-50 px-4 py-3 text-center">
            <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              Recibo de Pagamento
            </p>
            <p className="font-mono-num font-bold text-[#0F2744] text-sm mt-0.5">
              Nº {dados.reciboNumero}
            </p>
            <div className="my-2 border-t border-slate-200" />
            <p className="font-mono-num font-bold text-[#14532D] text-xl tracking-tight">
              {formatBRL(dados.valorCentavos)}
            </p>
            {rotuloVia && (
              <p className="text-[11px] font-semibold text-[#14532D] mt-1">
                {rotuloVia}
              </p>
            )}
          </div>
        </header>

        {/* Corpo formal declaratório */}
        <p className={`${compacto ? 'text-xs leading-relaxed' : 'text-[15px] leading-7'} text-slate-800`}>
          {textoDeclaracao}
        </p>

        {/* Quadro de detalhamento (sem cartões aninhados pesados, divisores finos) */}
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 bg-slate-50 border border-slate-200 rounded-md px-4 py-3.5 text-xs">
          <div>
            <dt className="text-[11px] font-semibold text-slate-500">Pagador / Associado</dt>
            <dd className="text-slate-900 font-medium mt-0.5">
              {dados.nomeCivil}
              {dados.matricula ? (
                <span className="font-mono-num text-slate-500 ml-1.5">({dados.matricula})</span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold text-slate-500">Valor por extenso</dt>
            <dd className="text-slate-900 font-medium mt-0.5 capitalize">{valorExtenso}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold text-slate-500">Data e forma de pagamento</dt>
            <dd className="text-slate-900 font-mono-num mt-0.5">
              {formatDateBR(dados.dataPagamentoISO)} · {dados.formaPagamento}
              {dados.contaDestino ? ` (${dados.contaDestino})` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold text-slate-500">Referência</dt>
            <dd className="text-slate-900 mt-0.5">{dados.referencia}</dd>
          </div>
          {!compacto && (
            <>
              <div>
                <dt className="text-[11px] font-semibold text-slate-500">Documento / Comprovante</dt>
                <dd className="text-slate-900 font-mono-num mt-0.5">
                  {dados.documentoComprovante || dados.reciboNumero}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold text-slate-500">Situação</dt>
                <dd className="text-[#14532D] font-semibold mt-0.5">
                  {dados.modoDemonstracao ? 'Modelo para visualização / emissão avulsa' : 'Quitado / Recebido'}
                </dd>
              </div>
            </>
          )}
        </dl>

        {/* Local, data por extenso e assinatura */}
        <div className={`${compacto ? 'pt-3 space-y-5' : 'pt-4 space-y-8'} text-center`}>
          <p className="text-xs sm:text-sm text-slate-700">
            {dados.cidadeUf || 'Campo Grande — MS'}, {formatarDataExtensoBR(dados.dataPagamentoISO)}.
          </p>

          <div className="max-w-sm mx-auto pt-2">
            <div className="border-t border-slate-400 pt-2">
              <p className="text-xs font-semibold text-[#0F2744]">
                Tesouraria — {dados.entidade.nome} ({dados.entidade.sigla})
              </p>
              <p className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                CNPJ {dados.entidade.cnpj}
              </p>
            </div>
          </div>
        </div>

        {/* Rodapé de autenticação */}
        <footer className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="font-mono-num">
            Autenticação interna: {dados.reciboNumero}
          </span>
          <span>
            Emitido em {emissaoLabel} por {dados.usuarioEmissor}
            {dados.modoDemonstracao ? ' · Modelo' : ''}
          </span>
        </footer>
      </div>
    </article>
  );
};

export const ReciboModal: React.FC<ReciboModalProps> = ({
  open,
  dadosIniciais,
  permitirEdicao = false,
  onClose,
}) => {
  const { state } = useAppStore();
  const [duasVias, setDuasVias] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  // Campos editáveis quando aberto em modo "Modelo / Emissão avulsa"
  const [matriculaSel, setMatriculaSel] = useState('');
  const [reciboNumero, setReciboNumero] = useState('');
  const [nomeCivil, setNomeCivil] = useState('');
  const [nomeLiterario, setNomeLiterario] = useState('');
  const [valorTexto, setValorTexto] = useState('300,00');
  const [dataPagamentoISO, setDataPagamentoISO] = useState('');
  const [formaPagamento, setFormaPagamento] = useState<FormaPagamento>('PIX');
  const [contaDestino, setContaDestino] = useState('Conta Corrente BB');
  const [documentoComprovante, setDocumentoComprovante] = useState('');
  const [referencia, setReferencia] = useState('');

  const emissaoLabel = useMemo(() => agoraFormatadoBR(), [open]);

  useEffect(() => {
    if (open && dadosIniciais) {
      setDuasVias(false);
      setCopiado(false);
      setMatriculaSel(dadosIniciais.matricula || '');
      setReciboNumero(dadosIniciais.reciboNumero);
      setNomeCivil(dadosIniciais.nomeCivil);
      setNomeLiterario(dadosIniciais.nomeLiterario || '');
      setValorTexto((dadosIniciais.valorCentavos / 100).toFixed(2).replace('.', ','));
      setDataPagamentoISO(dadosIniciais.dataPagamentoISO);
      setFormaPagamento((dadosIniciais.formaPagamento as FormaPagamento) || 'PIX');
      setContaDestino(
        dadosIniciais.contaDestino ||
          state.configEntidade.contasBancarias[0]?.nome ||
          'Conta Corrente BB'
      );
      setDocumentoComprovante(dadosIniciais.documentoComprovante || '');
      setReferencia(dadosIniciais.referencia);
    }
  }, [open, dadosIniciais, state.configEntidade.contasBancarias]);

  if (!open || !dadosIniciais) return null;

  const dadosAtivos: DadosReciboUBE = permitirEdicao
    ? {
        ...dadosIniciais,
        reciboNumero: reciboNumero.trim() || dadosIniciais.reciboNumero,
        nomeCivil: nomeCivil.trim() || dadosIniciais.nomeCivil,
        nomeLiterario: nomeLiterario.trim() || undefined,
        matricula: matriculaSel.trim() || undefined,
        valorCentavos: Math.max(0, parseBRLToCentavos(valorTexto)),
        dataPagamentoISO: dataPagamentoISO || dadosIniciais.dataPagamentoISO,
        formaPagamento,
        contaDestino: contaDestino.trim() || undefined,
        documentoComprovante: documentoComprovante.trim() || undefined,
        referencia: referencia.trim() || dadosIniciais.referencia,
      }
    : dadosIniciais;

  const handleSelecionarAssociado = (mat: string) => {
    setMatriculaSel(mat);
    const assoc = state.associados.find((a) => a.matricula === mat);
    if (assoc) {
      setNomeCivil(assoc.nomeCivil);
      setNomeLiterario(assoc.nomeLiterario);
    }
  };

  const handleBaixarPDF = async () => {
    setBaixando(true);
    try {
      await gerarReciboUBEPDF(dadosAtivos, { duasVias });
    } finally {
      setBaixando(false);
    }
  };

  const handleCopiarTexto = async () => {
    try {
      await navigator.clipboard.writeText(
        `RECIBO UBE-MS Nº ${dadosAtivos.reciboNumero}\n${montarTextoReciboUBE(dadosAtivos)}\n${dadosAtivos.cidadeUf || 'Campo Grande — MS'}, ${formatarDataExtensoBR(dadosAtivos.dataPagamentoISO)}.`
      );
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      // ignora em contextos sem permissão de clipboard
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-recibo-ube-titulo"
    >
      <div className="bg-slate-50 border border-slate-200 rounded-lg max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden">
        {/* Cabeçalho do modal */}
        <div className="bg-[#0F2744] text-white px-6 py-4 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-[#2EAE65] shrink-0" />
            <div className="min-w-0">
              <h2 id="modal-recibo-ube-titulo" className="text-base font-bold truncate">
                {permitirEdicao
                  ? 'Modelo Oficial de Recibo — UBE-MS'
                  : `Recibo Oficial UBE-MS · ${dadosAtivos.reciboNumero}`}
              </h2>
              <p className="text-xs text-slate-300 truncate">
                Com identidade visual da UBE-MS, valor por extenso e opção de 1 ou 2 vias em A4.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modelo de recibo"
            className="text-slate-300 hover:text-white p-1.5 rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de ações */}
        <div className="bg-white px-6 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setDuasVias(false)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                !duasVias
                  ? 'bg-white text-[#0F2744] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              1 via (A4 completo)
            </button>
            <button
              type="button"
              onClick={() => setDuasVias(true)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                duasVias
                  ? 'bg-white text-[#0F2744] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              2 vias (Associado + Tesouraria)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopiarTexto}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              {copiado ? 'Texto copiado!' : 'Copiar texto'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={handleBaixarPDF}
              disabled={baixando}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-[#0F2744] text-white rounded-md hover:bg-[#163357] disabled:opacity-60 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {baixando ? 'Gerando PDF...' : 'Baixar Recibo em PDF'}
            </button>
          </div>
        </div>

        {/* Conteúdo rolável */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Painel de preenchimento rápido quando aberto como Modelo / Recibo avulso */}
          {permitirEdicao && (
            <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3 no-print">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#0F2744]">
                  Personalizar dados do recibo (pré-visualização ao vivo)
                </p>
                <span className="text-[11px] text-slate-500">
                  Alterações aqui servem para emissão avulsa ou teste do modelo e não alteram o caixa.
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="rec-assoc" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Associado cadastrado
                  </label>
                  <select
                    id="rec-assoc"
                    value={matriculaSel}
                    onChange={(e) => handleSelecionarAssociado(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="">Outro pagador (digitar abaixo)</option>
                    {state.associados
                      .filter((a) => !a.anonimizado)
                      .sort((a, b) => a.nomeLiterario.localeCompare(b.nomeLiterario))
                      .map((a) => (
                        <option key={a.matricula} value={a.matricula}>
                          {a.nomeLiterario} ({a.matricula})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="rec-nome" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Nome completo do pagador
                  </label>
                  <input
                    id="rec-nome"
                    type="text"
                    value={nomeCivil}
                    onChange={(e) => setNomeCivil(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>

                <div>
                  <label htmlFor="rec-num" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Número do recibo
                  </label>
                  <input
                    id="rec-num"
                    type="text"
                    value={reciboNumero}
                    onChange={(e) => setReciboNumero(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-300 rounded"
                  />
                </div>

                <div>
                  <label htmlFor="rec-valor" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Valor (R$)
                  </label>
                  <input
                    id="rec-valor"
                    type="text"
                    value={valorTexto}
                    onChange={(e) => setValorTexto(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-300 rounded"
                  />
                </div>

                <div>
                  <label htmlFor="rec-data" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Data do pagamento
                  </label>
                  <input
                    id="rec-data"
                    type="date"
                    value={dataPagamentoISO}
                    onChange={(e) => setDataPagamentoISO(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-300 rounded"
                  />
                </div>

                <div>
                  <label htmlFor="rec-forma" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Forma de pagamento
                  </label>
                  <select
                    id="rec-forma"
                    value={formaPagamento}
                    onChange={(e) => setFormaPagamento(e.target.value as FormaPagamento)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="PIX">PIX</option>
                    <option value="Dinheiro">Dinheiro</option>
                    <option value="Transferência">Transferência</option>
                    <option value="Boleto">Boleto</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="rec-ref" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Referência / Descrição
                  </label>
                  <input
                    id="rec-ref"
                    type="text"
                    value={referencia}
                    onChange={(e) => setReferencia(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>

                <div>
                  <label htmlFor="rec-doc" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Comprovante (opcional)
                  </label>
                  <input
                    id="rec-doc"
                    type="text"
                    value={documentoComprovante}
                    onChange={(e) => setDocumentoComprovante(e.target.value)}
                    placeholder="Ex.: PIX-12345"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Prévia fiel do documento de recibo */}
          <div className="space-y-4">
            {duasVias ? (
              <>
                <FolhaReciboUBE
                  dados={dadosAtivos}
                  rotuloVia="1ª Via — Associado"
                  compacto
                  emissaoLabel={emissaoLabel}
                />
                <div className="flex items-center gap-3 text-slate-400 text-[11px]">
                  <div className="flex-1 border-t border-dashed border-slate-300" />
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <Scissors className="w-3.5 h-3.5" />
                    Recorte nesta linha
                  </span>
                  <div className="flex-1 border-t border-dashed border-slate-300" />
                </div>
                <FolhaReciboUBE
                  dados={dadosAtivos}
                  rotuloVia="2ª Via — Tesouraria"
                  compacto
                  emissaoLabel={emissaoLabel}
                />
              </>
            ) : (
              <FolhaReciboUBE dados={dadosAtivos} emissaoLabel={emissaoLabel} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
