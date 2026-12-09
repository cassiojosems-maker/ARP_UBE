import React, { useMemo, useState, useEffect } from 'react';
import { CheckCircle2, Download, FileText, X } from 'lucide-react';
import { FormaPagamento } from '../../domain/types';
import { alocarPagamentoFIFO } from '../../domain/anuidadeRules';
import { formatBRL, hojeISO, parseBRLToCentavos } from '../../domain/formatters';
import { PagamentoRegistradoInfo, useAppStore } from '../../data/store';
import { gerarReciboPagamentoPDF } from '../../data/pdfGenerators';
import { ReciboModal } from './ReciboModal';
import { PARCELA_HISTORICO_MAX_LEN } from '../../domain/parcelaHistorico';

interface RegistrarPagamentoModalProps {
  open: boolean;
  matriculaInicial?: string;
  parcelaIdEspecifica?: string;
  valorInicialCentavos?: number;
  onClose: () => void;
}

export const RegistrarPagamentoModal: React.FC<RegistrarPagamentoModalProps> = ({
  open,
  matriculaInicial = '',
  parcelaIdEspecifica,
  valorInicialCentavos,
  onClose,
}) => {
  const { state, registrarPagamento, usuarioAtualLabel } = useAppStore();

  const [matricula, setMatricula] = useState(matriculaInicial);
  const [valorTexto, setValorTexto] = useState('300,00');
  const [dataPagamento, setDataPagamento] = useState(hojeISO());
  const [formaPagamento, setFormaPagamento] = useState<FormaPagamento>('PIX');
  const [contaDestino, setContaDestino] = useState('Conta Corrente BB');
  const [documento, setDocumento] = useState('');
  const [historico, setHistorico] = useState('');
  const [alocacoesManuais, setAlocacoesManuais] = useState<Record<string, string>>({});
  const [erro, setErro] = useState('');
  const [reciboGerado, setReciboGerado] = useState<PagamentoRegistradoInfo | null>(null);
  const [verPreviaRecibo, setVerPreviaRecibo] = useState(false);

  useEffect(() => {
    if (open) {
      setMatricula(matriculaInicial || '');
      setValorTexto(
        valorInicialCentavos
          ? (valorInicialCentavos / 100).toFixed(2).replace('.', ',')
          : '300,00'
      );
      setDataPagamento(hojeISO());
      setFormaPagamento('PIX');
      setContaDestino('Conta Corrente BB');
      setDocumento('');
      setHistorico('');
      setAlocacoesManuais({});
      setErro('');
      setReciboGerado(null);
      setVerPreviaRecibo(false);
    }
  }, [open, matriculaInicial, valorInicialCentavos]);

  const anuidadesAbertas = useMemo(
    () =>
      state.anuidades
        .filter((a) => a.matricula === matricula && a.saldo > 0 && a.status !== 'Isento')
        .sort((a, b) => a.exercicio - b.exercicio),
    [state.anuidades, matricula]
  );

  const valorCentavos = parseBRLToCentavos(valorTexto);

  const sugestaoFIFO = useMemo(
    () => alocarPagamentoFIFO(valorCentavos, anuidadesAbertas),
    [valorCentavos, anuidadesAbertas]
  );

  if (!open) return null;

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    if (!matricula) {
      setErro('Selecione um associado.');
      return;
    }
    if (valorCentavos <= 0) {
      setErro('Informe um valor de pagamento maior que zero.');
      return;
    }
    if (!dataPagamento) {
      setErro('Informe a data do pagamento.');
      return;
    }

    const customList = Object.entries(alocacoesManuais)
      .map(([anuidadeId, txt]) => ({ anuidadeId, valorCentavos: parseBRLToCentavos(txt) }))
      .filter((x) => x.valorCentavos > 0);

    try {
      const info = registrarPagamento({
        matricula,
        valorCentavos,
        dataPagamento,
        formaPagamento,
        contaDestino,
        documento: documento.trim(),
        historico: historico.trim() || undefined,
        alocacaoCustom: customList.length > 0 ? customList : undefined,
        parcelaIdEspecifica,
      });
      setReciboGerado(info);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao registrar pagamento.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-pagamento-titulo"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 id="modal-pagamento-titulo" className="text-base font-semibold text-slate-900">
            {reciboGerado ? 'Pagamento Registrado com Sucesso' : 'Registrar Pagamento de Anuidade'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de pagamento"
            className="text-slate-400 hover:text-slate-700 p-1 rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {reciboGerado ? (
          <div className="p-6 space-y-5">
            <div className="flex items-start gap-3 p-4 bg-emerald-50 border border-emerald-200 rounded-md">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div className="text-sm text-emerald-950 space-y-1">
                <p className="font-semibold">
                  Baixa confirmada · Recibo {reciboGerado.reciboNumero}
                </p>
                <p>
                  {reciboGerado.associado.nomeLiterario} ({reciboGerado.associado.matricula}) —{' '}
                  <span className="font-mono-num font-semibold">
                    {formatBRL(reciboGerado.valorCentavos)}
                  </span>{' '}
                  via {reciboGerado.formaPagamento}.
                </p>
                <p className="text-xs text-emerald-800">
                  Lançamento de entrada gerado automaticamente no Caixa Geral (
                  {reciboGerado.lancamento.conta}).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setVerPreviaRecibo(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <FileText className="w-4 h-4 text-[#2EAE65]" />
                Visualizar Recibo (UBE)
              </button>
              <button
                type="button"
                onClick={() => {
                  void gerarReciboPagamentoPDF({
                    associado: reciboGerado.associado,
                    valorCentavos: reciboGerado.valorCentavos,
                    dataPagamentoISO: reciboGerado.dataPagamento,
                    formaPagamento: reciboGerado.formaPagamento,
                    referencia: reciboGerado.referencia,
                    reciboNumero: reciboGerado.reciboNumero,
                    entidade: state.configEntidade,
                    usuarioEmissor: usuarioAtualLabel,
                    lancamento: reciboGerado.lancamento,
                  });
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#0F2744] text-white rounded-md hover:bg-[#163357] transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                Baixar Recibo em PDF
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
              >
                Concluir
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleConfirm} className="p-6 space-y-4">
            {erro && (
              <div className="p-3 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md">
                {erro}
              </div>
            )}

            <div>
              <label htmlFor="pgto-assoc" className="block text-xs font-medium text-slate-700 mb-1">
                Associado
              </label>
              <select
                id="pgto-assoc"
                value={matricula}
                onChange={(e) => {
                  setMatricula(e.target.value);
                  setAlocacoesManuais({});
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
              >
                <option value="">Selecione o associado...</option>
                {state.associados
                  .filter((a) => !a.anonimizado)
                  .sort((a, b) => a.nomeLiterario.localeCompare(b.nomeLiterario))
                  .map((a) => (
                    <option key={a.matricula} value={a.matricula}>
                      {a.nomeLiterario} ({a.matricula}) — {a.nomeCivil}
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="pgto-valor" className="block text-xs font-medium text-slate-700 mb-1">
                  Valor recebido (R$)
                </label>
                <input
                  id="pgto-valor"
                  type="text"
                  value={valorTexto}
                  onChange={(e) => setValorTexto(e.target.value)}
                  placeholder="300,00"
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
                />
              </div>
              <div>
                <label htmlFor="pgto-data" className="block text-xs font-medium text-slate-700 mb-1">
                  Data do pagamento
                </label>
                <input
                  id="pgto-data"
                  type="date"
                  value={dataPagamento}
                  onChange={(e) => setDataPagamento(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="pgto-forma" className="block text-xs font-medium text-slate-700 mb-1">
                  Forma de pagamento
                </label>
                <select
                  id="pgto-forma"
                  value={formaPagamento}
                  onChange={(e) => setFormaPagamento(e.target.value as FormaPagamento)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
                >
                  <option value="PIX">PIX</option>
                  <option value="Dinheiro">Dinheiro</option>
                  <option value="Transferência">Transferência</option>
                  <option value="Boleto">Boleto</option>
                </select>
              </div>
              <div>
                <label htmlFor="pgto-conta" className="block text-xs font-medium text-slate-700 mb-1">
                  Conta de destino
                </label>
                <select
                  id="pgto-conta"
                  value={contaDestino}
                  onChange={(e) => setContaDestino(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
                >
                  {state.configEntidade.contasBancarias.map((c) => (
                    <option key={c.id} value={c.nome}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pgto-doc" className="block text-xs font-medium text-slate-700 mb-1">
                  Documento / Comprovante
                </label>
                <input
                  id="pgto-doc"
                  type="text"
                  value={documento}
                  onChange={(e) => setDocumento(e.target.value)}
                  placeholder="Opcional"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="pgto-historico" className="block text-xs font-medium text-slate-700 mb-1">
                Histórico / Origem da planilha (opcional)
              </label>
              <input
                id="pgto-historico"
                type="text"
                maxLength={PARCELA_HISTORICO_MAX_LEN}
                value={historico}
                onChange={(e) => setHistorico(e.target.value)}
                placeholder="Ex.: Planilha Anuidades 2025, aba Março, linha 14 — PIX Banco do Brasil"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
              />
            </div>

            {/* Alocação FIFO sugerida */}
            {matricula && (
              <div className="border border-slate-200 rounded-md p-4 bg-slate-50 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-800">
                    Alocação FIFO sugerida (do exercício mais antigo para o mais novo)
                  </p>
                  <span className="text-xs text-slate-500">
                    {anuidadesAbertas.length} exercício(s) em aberto
                  </span>
                </div>

                {anuidadesAbertas.length === 0 ? (
                  <p className="text-xs text-amber-700">
                    Este associado não possui anuidades com saldo em aberto.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {anuidadesAbertas.map((an) => {
                      const sugerido = sugestaoFIFO.alocacoes.find(
                        (x) => x.anuidadeId === an.id
                      );
                      const valorPadraoStr = sugerido
                        ? (sugerido.valorAlocado / 100).toFixed(2).replace('.', ',')
                        : '0,00';
                      return (
                        <div
                          key={an.id}
                          className="flex items-center justify-between gap-3 text-xs bg-white border border-slate-200 rounded px-3 py-2"
                        >
                          <div>
                            <span className="font-semibold text-slate-900 font-mono-num">
                              Exercício {an.exercicio}
                            </span>
                            <span className="text-slate-500 ml-2">
                              Saldo atual: {formatBRL(an.saldo)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <label htmlFor={`aloc-${an.id}`} className="text-slate-500">
                              Alocar R$:
                            </label>
                            <input
                              id={`aloc-${an.id}`}
                              type="text"
                              value={alocacoesManuais[an.id] ?? valorPadraoStr}
                              onChange={(e) =>
                                setAlocacoesManuais((prev) => ({
                                  ...prev,
                                  [an.id]: e.target.value,
                                }))
                              }
                              className="w-24 px-2 py-1 text-right font-mono-num border border-slate-300 rounded"
                            />
                          </div>
                        </div>
                      );
                    })}
                    {sugestaoFIFO.excedenteCentavos > 0 && (
                      <p className="text-xs text-amber-700">
                        Excedente não alocado: {formatBRL(sugestaoFIFO.excedenteCentavos)}.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-[#0F2744] text-white rounded-md hover:bg-[#163357] transition-colors whitespace-nowrap"
              >
                Confirmar baixa e emitir recibo
              </button>
            </div>
          </form>
        )}
      </div>

      {reciboGerado && (
        <ReciboModal
          open={verPreviaRecibo}
          dadosIniciais={{
            reciboNumero: reciboGerado.reciboNumero,
            nomeCivil: reciboGerado.associado.nomeCivil,
            nomeLiterario: reciboGerado.associado.nomeLiterario,
            matricula: reciboGerado.associado.matricula,
            valorCentavos: reciboGerado.valorCentavos,
            dataPagamentoISO: reciboGerado.dataPagamento,
            formaPagamento: reciboGerado.formaPagamento,
            contaDestino: reciboGerado.lancamento.conta,
            documentoComprovante:
              reciboGerado.lancamento.documento !== reciboGerado.reciboNumero
                ? reciboGerado.lancamento.documento
                : undefined,
            referencia: reciboGerado.referencia,
            entidade: state.configEntidade,
            usuarioEmissor: usuarioAtualLabel,
            cidadeUf: 'Campo Grande — MS',
          }}
          onClose={() => setVerPreviaRecibo(false)}
        />
      )}
    </div>
  );
};
