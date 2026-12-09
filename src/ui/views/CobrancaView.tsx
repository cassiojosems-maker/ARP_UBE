import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  Mail,
  MessageSquare,
  RefreshCw,
  Save,
  Send,
  Settings,
  ShieldAlert,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useAppStore } from '../../data/store';
import { Anuidade, Associado, Cobranca, DestinatarioCobranca } from '../../domain/types';
import { formatBRL, formatDateBR, hojeISO } from '../../domain/formatters';
import { renderizarTemplateCobranca } from '../../domain/anuidadeRules';
import {
  AvisoOutroCanalItem,
  gerarFilaCobrancaAppsScript,
  ObservacaoCreditoCobranca,
  ResultadoImportacaoRetornoAppsScript,
} from '../../domain/cobrancaAppsScript';
import { obterSaldoCreditoPendente } from '../../domain/creditoRules';
import {
  converterTextoParaHtmlSimples,
  createEmailProvider,
  montarRodapeObrigatorioEmail,
} from '../../data/emailService';
import { criarConfigExercicioPadrao, TEMPLATE_COBRANCA_PADRAO } from '../../data/defaults';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface DevedorConsolidado {
  associado: Associado;
  anuidades: Anuidade[];
  saldoTotal: number;
  exercicios: number[];
  ultimaCobrancaDias: number | null;
  travadoRecente: boolean;
}

interface CobrancaViewProps {
  matriculaInicial?: string;
  onLimparMatriculaInicial?: () => void;
  onIrParaConfigEmail?: () => void;
}

export const CobrancaView: React.FC<CobrancaViewProps> = ({
  matriculaInicial,
  onLimparMatriculaInicial,
  onIrParaConfigEmail,
}) => {
  const {
    state,
    exercicioAtivo,
    podeEscrever,
    usuarioAtualLabel,
    registrarCobranca,
    registrarExportacaoFilaAppsScript,
    importarRetornoCobrancaAppsScript,
    salvarAssociado,
    salvarConfigEntidade,
  } = useAppStore();

  const hoje = hojeISO();
  const [passo, setPasso] = useState<1 | 2 | 3 | 4>(matriculaInicial ? 2 : 1);
  const [exercicioRef, setExercicioRef] = useState<number>(exercicioAtivo);
  const [incluirAnteriores, setIncluirAnteriores] = useState<boolean>(true);
  const [permitirRecobrancaTravados, setPermitirRecobrancaTravados] = useState<boolean>(
    Boolean(matriculaInicial)
  );
  const [filtroIndividualMat, setFiltroIndividualMat] = useState<string>(matriculaInicial || '');

  const cfgExercicio =
    state.configExercicios[exercicioRef] ||
    criarConfigExercicioPadrao(exercicioRef, state.configEntidade.chavePixPadrao);

  const [assunto, setAssunto] = useState(
    `Anuidade ${state.configEntidade.sigla} — Regularização de pendência`
  );
  const [templateTexto, setTemplateTexto] = useState(
    cfgExercicio.textoCobranca || TEMPLATE_COBRANCA_PADRAO
  );
  const [prazoTexto, setPrazoTexto] = useState(formatDateBR(cfgExercicio.dataVencimento));

  // Seleção manual de destinatários (desmarcados explicitamente)
  const [desmarcados, setDesmarcados] = useState<Set<string>>(new Set());
  const [previewMatricula, setPreviewMatricula] = useState<string>(matriculaInicial || '');

  // Cadastro rápido de e-mail para associados sem e-mail
  const [emailsEdicao, setEmailsEdicao] = useState<Record<string, string>>({});
  const [avisoInline, setAvisoInline] = useState('');

  // Passo 3: Teste
  const [emailTeste, setEmailTeste] = useState(state.configEntidade.emailTesouraria);
  const [enviandoTeste, setEnviandoTeste] = useState(false);
  const [statusTeste, setStatusTeste] = useState<{ ok: boolean; msg: string } | null>(null);

  // Passo 4: Disparo
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [enviandoLote, setEnviandoLote] = useState(false);
  const [progresso, setProgresso] = useState({ atual: 0, total: 0 });
  const [resultadosEnvio, setResultadosEnvio] = useState<DestinatarioCobranca[]>([]);

  // Apps Script (Gmail UBE) — Exportação de fila e importação de retorno
  const inputRetornoRef = useRef<HTMLInputElement | null>(null);
  const [outroCanalAviso, setOutroCanalAviso] = useState<AvisoOutroCanalItem[]>([]);
  const [obsCreditoExport, setObsCreditoExport] = useState<ObservacaoCreditoCobranca[]>([]);
  const [resumoImportRetorno, setResumoImportRetorno] =
    useState<ResultadoImportacaoRetornoAppsScript | null>(null);
  const [copiadoMat, setCopiadoMat] = useState<string | null>(null);

  useEffect(() => {
    if (matriculaInicial) {
      setFiltroIndividualMat(matriculaInicial);
      setPreviewMatricula(matriculaInicial);
      setIncluirAnteriores(true);
      setPermitirRecobrancaTravados(true);
      setPasso(2);
    }
  }, [matriculaInicial]);

  const exerciciosDisponiveis = useMemo(() => {
    const anos = new Set<number>([2024, 2025, 2026]);
    state.anuidades.forEach((a) => anos.add(a.exercicio));
    return Array.from(anos).sort((a, b) => b - a);
  }, [state.anuidades]);

  const ultimaCobrancaPorMatricula = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of state.cobrancas) {
      for (const d of c.destinatarios) {
        if (d.status === 'enviado' || d.status === 'enviado_manual') {
          const prev = map.get(d.matricula);
          if (!prev || c.data > prev) {
            map.set(d.matricula, c.data);
          }
        }
      }
    }
    return map;
  }, [state.cobrancas]);

  // Consolidação de devedores (somente Ativos com saldo > 0 no escopo)
  const { comEmail, semEmail } = useMemo(() => {
    const hojeMs = new Date(`${hoje}T12:00:00`).getTime();
    const diasTrava = cfgExercicio.diasTravaCobranca ?? 15;
    const listCom: DevedorConsolidado[] = [];
    const listSem: DevedorConsolidado[] = [];

    for (const assoc of state.associados) {
      if (assoc.status !== 'Ativo') continue;
      const anuidadesDevidas = state.anuidades
        .filter((a) => {
          if (a.matricula !== assoc.matricula) return false;
          if (a.saldo <= 0 || a.status === 'Isento') return false;
          if (incluirAnteriores) return a.exercicio <= exercicioRef;
          return a.exercicio === exercicioRef;
        })
        .sort((a, b) => a.exercicio - b.exercicio);

      if (anuidadesDevidas.length === 0) continue;

      const ultimaData = ultimaCobrancaPorMatricula.get(assoc.matricula);
      let diasDesde: number | null = null;
      if (ultimaData) {
        const diffMs = hojeMs - new Date(ultimaData).getTime();
        diasDesde = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
      }

      const item: DevedorConsolidado = {
        associado: assoc,
        anuidades: anuidadesDevidas,
        saldoTotal: anuidadesDevidas.reduce((acc, a) => acc + a.saldo, 0),
        exercicios: anuidadesDevidas.map((a) => a.exercicio),
        ultimaCobrancaDias: diasDesde,
        travadoRecente: diasDesde !== null && diasDesde < diasTrava,
      };

      if (!assoc.anonimizado && assoc.email && assoc.email.includes('@')) {
        listCom.push(item);
      } else {
        listSem.push(item);
      }
    }

    listCom.sort((a, b) => b.saldoTotal - a.saldoTotal);
    listSem.sort((a, b) => b.saldoTotal - a.saldoTotal);
    return { comEmail: listCom, semEmail: listSem };
  }, [
    state.associados,
    state.anuidades,
    exercicioRef,
    incluirAnteriores,
    ultimaCobrancaPorMatricula,
    cfgExercicio.diasTravaCobranca,
    hoje,
  ]);

  const selecionadosEnvio = useMemo(() => {
    if (filtroIndividualMat) {
      return comEmail.filter((item) => item.associado.matricula === filtroIndividualMat);
    }
    return comEmail.filter((item) => {
      if (desmarcados.has(item.associado.matricula)) return false;
      if (item.travadoRecente && !permitirRecobrancaTravados) return false;
      return true;
    });
  }, [comEmail, desmarcados, permitirRecobrancaTravados, filtroIndividualMat]);

  const montarCorpoEmail = (item: DevedorConsolidado) => {
    const detalhe = item.anuidades
      .map(
        (a) =>
          `• Exercício ${a.exercicio}: devido ${formatBRL(a.valorDevido)}, pago ${formatBRL(
            a.valorPago
          )}, saldo ${formatBRL(a.saldo)} (vencimento ${formatDateBR(a.dataVencimento)})`
      )
      .join('\n');

    const base = renderizarTemplateCobranca(templateTexto, {
      nome_literario: item.associado.nomeLiterario || item.associado.nomeCivil,
      exercicios: item.exercicios.join(', '),
      valor_total: formatBRL(item.saldoTotal),
      detalhe_por_exercicio: detalhe,
      chave_pix: cfgExercicio.chavePix || state.configEntidade.chavePixPadrao,
      prazo: prazoTexto,
    });

    return base + montarRodapeObrigatorioEmail(state.configEntidade);
  };

  const previewItem =
    selecionadosEnvio.find((x) => x.associado.matricula === previewMatricula) ||
    selecionadosEnvio[0] ||
    comEmail[0];

  const mesAtual = hoje.slice(0, 7);
  const emailJsCfg = state.configEntidade.emailJsConfig;
  const enviosMesEmailJs =
    emailJsCfg.mesReferencia === mesAtual ? emailJsCfg.enviosMesAtual : 0;
  const emailJsSemCredenciais =
    state.configEntidade.provedorEmail === 'emailjs' &&
    (!emailJsCfg.serviceId || !emailJsCfg.templateId || !emailJsCfg.publicKey);
  const emailJsBloqueado =
    state.configEntidade.provedorEmail === 'emailjs' &&
    enviosMesEmailJs + selecionadosEnvio.length > emailJsCfg.limiteMensal;

  const handleUsarClienteEmailManual = () => {
    salvarConfigEntidade({ ...state.configEntidade, provedorEmail: 'manual' });
    setAvisoInline(
      'Provedor alterado para E-mail Manual (mailto:). Você já pode disparar cobranças diretamente pelo seu aplicativo de e-mail.'
    );
    setTimeout(() => setAvisoInline(''), 5000);
  };

  const handleExportarFilaAppsScript = () => {
    const res = gerarFilaCobrancaAppsScript({
      associados: state.associados,
      anuidades: state.anuidades,
      cobrancas: state.cobrancas,
      creditos: state.creditos || [],
      exercicioRef,
      incluirAnteriores,
      diasTravaCobranca: cfgExercicio.diasTravaCobranca ?? 15,
      permitirRecobrancaTravados,
      chavePix: cfgExercicio.chavePix || state.configEntidade.chavePixPadrao,
      hojeISO: hoje,
      desmarcados,
      filtroIndividualMat: filtroIndividualMat || undefined,
    });

    setOutroCanalAviso(res.contatarOutroCanal);
    setObsCreditoExport(res.observacoesCreditoTesouraria);

    // Download CSV com BOM UTF-8
    const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.nomeArquivo;
    a.click();
    URL.revokeObjectURL(url);

    // Audita EXPORTAR_FILA_COBRANCA (sem criar registro em cobrancas)
    registrarExportacaoFilaAppsScript({
      quantidade: res.linhas.length,
      totalCentavos: res.totalCentavos,
      exercicios: res.exerciciosUnicos,
      nomeArquivo: res.nomeArquivo,
      anuidadesRecalculadas: res.anuidadesRecalculadas,
    });

    setAvisoInline(
      `Fila exportada (${res.nomeArquivo}): ${res.linhas.length} associado(s), total ${formatBRL(
        res.totalCentavos
      )}. Saldos e status foram recalculados antes da exportação.`
    );
  };

  const handleImportarRetornoAppsScript = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const res = importarRetornoCobrancaAppsScript(text);
      setResumoImportRetorno(res);
      setAvisoInline(
        `Retorno importado (${file.name}): ${res.totalEnviados} enviado(s), ${res.totalFalhas} falha(s), ${res.jaImportadas} linha(s) já importada(s) antes.`
      );
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleCopiarMensagemOutroCanal = async (item: AvisoOutroCanalItem) => {
    const texto = montarCorpoEmail({
      associado: item.associado,
      anuidades: item.anuidades,
      saldoTotal: item.saldoTotal,
      exercicios: item.exercicios,
      ultimaCobrancaDias: null,
      travadoRecente: false,
    });
    try {
      await navigator.clipboard.writeText(texto);
      setCopiadoMat(item.associado.matricula);
      setTimeout(() => setCopiadoMat(null), 3000);
    } catch {
      setAvisoInline('Não foi possível copiar automaticamente; selecione a mensagem na aba Prévia.');
    }
  };

  const handleSalvarEmailRapido = (assoc: Associado) => {
    const novoEmail = (emailsEdicao[assoc.matricula] || '').trim().toLowerCase();
    if (!novoEmail || !novoEmail.includes('@')) {
      setAvisoInline('Informe um endereço de e-mail válido.');
      return;
    }
    salvarAssociado({ ...assoc, email: novoEmail }, false);
    setEmailsEdicao((prev) => {
      const next = { ...prev };
      delete next[assoc.matricula];
      return next;
    });
    setAvisoInline(
      `E-mail de ${assoc.nomeLiterario} salvo (${novoEmail}) e incluído automaticamente na lista de cobrança por e-mail.`
    );
    setTimeout(() => setAvisoInline(''), 5000);
  };

  const handleEnviarTeste = async () => {
    if (!emailTeste || !emailTeste.includes('@')) {
      setStatusTeste({ ok: false, msg: 'Informe um e-mail válido para receber o teste.' });
      return;
    }
    setEnviandoTeste(true);
    setStatusTeste(null);
    const provider = createEmailProvider(state.configEntidade);
    const amostra = previewItem;
    const texto = amostra
      ? montarCorpoEmail(amostra)
      : renderizarTemplateCobranca(templateTexto, {
          nome_literario: 'Associado(a) Exemplo',
          exercicios: String(exercicioRef),
          valor_total: 'R$ 300,00',
          detalhe_por_exercicio: `• Exercício ${exercicioRef}: saldo R$ 300,00`,
          chave_pix: state.configEntidade.chavePixPadrao,
          prazo: prazoTexto,
        }) + montarRodapeObrigatorioEmail(state.configEntidade);

    const res = await provider.send({
      to: emailTeste,
      toName: 'Tesouraria (Teste)',
      subject: `[TESTE] ${assunto}`,
      bodyText: texto,
      bodyHtml: converterTextoParaHtmlSimples(texto),
    });

    setEnviandoTeste(false);
    if (res.success) {
      setStatusTeste({
        ok: true,
        msg:
          res.mode === 'manual_mailto'
            ? 'Cliente de e-mail local aberto com a mensagem de teste.'
            : res.mode === 'queued_firestore'
            ? 'E-mail de teste gravado na coleção mail/ do Firestore para disparo pela extensão Trigger Email.'
            : `E-mail de teste enviado com sucesso para ${emailTeste} via EmailJS.`,
      });
    } else {
      setStatusTeste({ ok: false, msg: res.error || 'Falha ao enviar e-mail de teste.' });
    }
  };

  const executarDisparoLote = async (alvos: DevedorConsolidado[]) => {
    setConfirmOpen(false);
    setEnviandoLote(true);
    setProgresso({ atual: 0, total: alvos.length });
    const provider = createEmailProvider(state.configEntidade);
    const resultados: DestinatarioCobranca[] = [];
    let emailJsEnviados = 0;

    for (let i = 0; i < alvos.length; i++) {
      const item = alvos[i];
      const bodyText = montarCorpoEmail(item);
      const res = await provider.send({
        to: item.associado.email,
        toName: item.associado.nomeLiterario || item.associado.nomeCivil,
        subject: assunto,
        bodyText,
        bodyHtml: converterTextoParaHtmlSimples(bodyText),
      });

      if (res.success && provider.tipo === 'emailjs') emailJsEnviados++;

      resultados.push({
        matricula: item.associado.matricula,
        nomeLiterario: item.associado.nomeLiterario || item.associado.nomeCivil,
        email: item.associado.email,
        valorTotal: item.saldoTotal,
        exercicios: item.exercicios,
        status: res.success
          ? res.mode === 'manual_mailto'
            ? 'enviado_manual'
            : 'enviado'
          : 'falhou',
        erro: res.error,
      });

      setProgresso({ atual: i + 1, total: alvos.length });
      setResultadosEnvio([...resultados]);

      if (i < alvos.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }

    const exerciciosUnicos = Array.from(
      new Set(alvos.flatMap((a) => a.exercicios))
    ).sort((a, b) => a - b);

    const registro: Cobranca = {
      id: `cob_${Date.now()}`,
      data: new Date().toISOString(),
      usuario: usuarioAtualLabel,
      exerciciosCobrados: exerciciosUnicos,
      destinatarios: resultados,
      provedorUsado: state.configEntidade.provedorEmail,
    };

    registrarCobranca(registro, emailJsEnviados);
    setEnviandoLote(false);
  };

  const falhadosAtuais = resultadosEnvio.filter((r) => r.status === 'falhou');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2744] tracking-tight">
            Cobrança por E-mail
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Disparo oficial de cobrança exclusivamente por e-mail sob seu comando manual, com prévia individual, teste e registro em auditoria.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded-md px-3 py-2">
            Provedor:{' '}
            <strong className="text-[#0F2744]">
              {state.configEntidade.provedorEmail === 'apps_script'
                ? 'Apps Script (Gmail UBE — 100/dia)'
                : state.configEntidade.provedorEmail === 'emailjs'
                ? `EmailJS (${enviosMesEmailJs}/${emailJsCfg.limiteMensal}/mês)`
                : state.configEntidade.provedorEmail === 'firebase_trigger'
                ? 'Firebase Trigger Email (mail/)'
                : 'Cliente de E-mail (mailto:)'}
            </strong>
          </div>
          {onIrParaConfigEmail && (
            <button
              type="button"
              onClick={onIrParaConfigEmail}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
              Configurar
            </button>
          )}
        </div>
      </div>

      {/* Painel Integração Google Apps Script (Gmail UBE — contato.ube.ms@gmail.com) */}
      <div
        className={`rounded-lg border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
          state.configEntidade.provedorEmail === 'apps_script'
            ? 'bg-[#0F2744]/5 border-[#0F2744]/30'
            : 'bg-white border-slate-200'
        }`}
      >
        <div className="space-y-0.5">
          <div className="text-sm font-bold text-[#0F2744] flex items-center gap-2">
            <Mail className="w-4 h-4" />
            Integração Google Apps Script (Gmail UBE — contato.ube.ms@gmail.com)
          </div>
          <p className="text-xs text-slate-600">
            Exporte a fila selecionada em CSV (sem CPF/endereço/telefone, LGPD) para disparo pela
            planilha <strong>Cobrança UBE</strong> (100 destinatários/dia) e importe depois o{' '}
            <code>retorno_cobranca_*.csv</code> para atualizar histórico e trava de reenvio.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportarFilaAppsScript}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar fila para Apps Script
          </button>
          {podeEscrever && (
            <>
              <input
                ref={inputRetornoRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleImportarRetornoAppsScript}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => inputRetornoRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F2744] bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Importar retorno do Apps Script
              </button>
            </>
          )}
        </div>
      </div>

      {/* Resumo da importação do retorno do Apps Script */}
      {resumoImportRetorno && (
        <div className="bg-white border border-slate-300 rounded-lg p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0F2744]">
                Resumo da Importação do Retorno (Apps Script)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                <strong className="text-[#047857]">
                  {resumoImportRetorno.totalEnviados} enviado(s)
                </strong>
                {' • '}
                <strong
                  className={
                    resumoImportRetorno.totalFalhas > 0 ? 'text-[#B91C1C]' : 'text-slate-700'
                  }
                >
                  {resumoImportRetorno.totalFalhas} falha(s)
                </strong>
                {' • '}
                <strong className="text-slate-700">
                  {resumoImportRetorno.jaImportadas} linha(s) já importada(s) antes
                </strong>
                {resumoImportRetorno.ignoradosTeste > 0 && (
                  <> • {resumoImportRetorno.ignoradosTeste} linha(s) de teste ignorada(s)</>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setResumoImportRetorno(null)}
              className="text-slate-400 hover:text-slate-700"
              aria-label="Fechar resumo de importação"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {resumoImportRetorno.falhasDetalhe.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-md p-3 space-y-1.5">
              <div className="text-xs font-bold text-[#B91C1C]">
                Detalhes das falhas ({resumoImportRetorno.falhasDetalhe.length}):
              </div>
              <ul className="space-y-1 text-xs text-red-900">
                {resumoImportRetorno.falhasDetalhe.map((f, idx) => (
                  <li key={`${f.matricula}_${idx}`}>
                    <strong className="font-mono-num">{f.matricula}</strong> ({f.email}) —{' '}
                    {f.detalhe}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Aviso "Contatar por outro canal" após exportação da fila */}
      {outroCanalAviso.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-amber-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
              <MessageSquare className="w-4 h-4 text-[#B45309] shrink-0" />
              Contatar por outro canal ({outroCanalAviso.length}) — WhatsApp / telefone
            </div>
            <button
              type="button"
              onClick={() => setOutroCanalAviso([])}
              className="text-amber-700 hover:text-amber-950"
              aria-label="Fechar aviso outro canal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="px-4 py-2 text-xs text-amber-900 bg-amber-100/50 border-b border-amber-200">
            Associados anonimizados e sem e-mail foram excluídos do CSV. Associados com oposição a
            comunicação estão marcados com <code>oposicao_comunicacao=true</code>. Utilize a
            mensagem padrão abaixo para contato por WhatsApp quando aplicável.
          </div>
          <div className="divide-y divide-amber-200/70 max-h-60 overflow-y-auto bg-white">
            {outroCanalAviso.map((item) => (
              <div
                key={`${item.associado.matricula}_${item.motivo}`}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">
                    {item.associado.nomeLiterario || item.associado.nomeCivil}
                  </span>{' '}
                  <span className="font-mono-num text-slate-500">
                    ({item.associado.matricula})
                  </span>{' '}
                  •{' '}
                  <span className="font-semibold text-[#B45309]">
                    {item.motivo === 'sem_email'
                      ? 'Sem e-mail cadastrado'
                      : item.motivo === 'anonimizado'
                      ? 'Cadastro anonimizado (LGPD)'
                      : 'Oposição à comunicação por e-mail'}
                  </span>{' '}
                  • Exercícios: {item.exercicios.join(', ')} •{' '}
                  <strong className="font-mono-num text-[#B91C1C]">
                    {formatBRL(item.saldoTotal)}
                  </strong>
                </div>
                {item.motivo !== 'anonimizado' && (
                  <button
                    type="button"
                    onClick={() => void handleCopiarMensagemOutroCanal(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F2744] bg-slate-100 hover:bg-slate-200 rounded"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiadoMat === item.associado.matricula
                      ? 'Mensagem copiada!'
                      : 'Copiar mensagem (WhatsApp)'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Aviso de créditos pendentes para a tesouraria (Apps Script / Cobrança) */}
      {obsCreditoExport.length > 0 && (
        <div className="bg-sky-50 border border-sky-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-[#0F2744]">
              Aviso à tesouraria: {obsCreditoExport.length} associado(s) na fila possuem crédito
              pendente
            </div>
            <button
              type="button"
              onClick={() => setObsCreditoExport([])}
              className="text-sky-700 hover:text-sky-950"
              aria-label="Fechar aviso de créditos"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-slate-700">
            O crédito pendente NÃO entra na cobrança e NÃO abate o saldo devido automaticamente.
            Revise na Ficha Financeira antes de disparar o e-mail, se aplicável.
          </p>
          <ul className="text-xs text-slate-800 space-y-1">
            {obsCreditoExport.map((obs) => (
              <li key={obs.matricula}>
                <span className="font-mono-num text-slate-500">{obs.matricula}</span> ·{' '}
                <strong>{obs.nomeLiterario}</strong> — Crédito pendente:{' '}
                <strong className="font-mono-num text-[#0F2744]">
                  {formatBRL(obs.creditoPendenteCentavos)}
                </strong>{' '}
                (saldo devido na fila: {formatBRL(obs.saldoDevidoCentavos)})
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Alerta útil quando EmailJS ainda não tem credenciais preenchidas */}
      {emailJsSemCredenciais && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
            <div>
              <strong>Provedor EmailJS ainda sem chaves configuradas:</strong> informe o Service ID,
              Template ID e Public Key para envio automático em lote, ou ative o envio imediato pelo
              seu cliente de e-mail (Gmail/Outlook).
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onIrParaConfigEmail && (
              <button
                type="button"
                onClick={onIrParaConfigEmail}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] whitespace-nowrap"
              >
                Configurar EmailJS
              </button>
            )}
            {podeEscrever && (
              <button
                type="button"
                onClick={handleUsarClienteEmailManual}
                className="px-3 py-1.5 text-xs font-semibold text-[#0F2744] bg-white border border-amber-300 rounded-md hover:bg-amber-100 whitespace-nowrap"
              >
                Usar meu e-mail (mailto:)
              </button>
            )}
          </div>
        </div>
      )}

      {/* Banner de cobrança individual quando aberto a partir do Painel ou Ficha */}
      {filtroIndividualMat && (
        <div className="bg-slate-100 border border-slate-300 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2 text-[#0F2744]">
            <UserCheck className="w-4 h-4 shrink-0" />
            <span>
              <strong>Cobrança individual por e-mail:</strong>{' '}
              {selecionadosEnvio[0]
                ? `${selecionadosEnvio[0].associado.nomeLiterario} (${selecionadosEnvio[0].associado.email}) — ${formatBRL(
                    selecionadosEnvio[0].saldoTotal
                  )}`
                : `Matrícula ${filtroIndividualMat} (sem saldo em aberto ou sem e-mail cadastrado)`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setFiltroIndividualMat('');
              setPasso(1);
              onLimparMatriculaInicial?.();
            }}
            className="text-xs font-semibold text-[#0F2744] hover:underline whitespace-nowrap"
          >
            Trocar para seleção em lote
          </button>
        </div>
      )}

      {avisoInline && (
        <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-md text-sm text-emerald-900">
          {avisoInline}
        </div>
      )}

      {/* Indicador de passos */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {(
          [
            { n: 1, title: '1. Selecionar Devedores' },
            { n: 2, title: '2. Editar & Pré-visualizar' },
            { n: 3, title: '3. Enviar Teste' },
            { n: 4, title: '4. Confirmar & Disparar' },
          ] as const
        ).map((s) => (
          <button
            key={s.n}
            type="button"
            onClick={() => setPasso(s.n)}
            className={`px-4 py-3 rounded-lg border text-left transition-colors ${
              passo === s.n
                ? 'bg-[#0F2744] text-white border-[#0F2744]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div className="text-xs font-semibold">{s.title}</div>
          </button>
        ))}
      </div>

      {/* PASSO 1: SELECIONAR */}
      {passo === 1 && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <label className="text-sm font-medium text-slate-700">Exercício de referência:</label>
              <select
                value={exercicioRef}
                onChange={(e) => setExercicioRef(Number(e.target.value))}
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white font-semibold"
              >
                {exerciciosDisponiveis.map((ano) => (
                  <option key={ano} value={ano}>
                    {ano}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={incluirAnteriores}
                onChange={(e) => setIncluirAnteriores(e.target.checked)}
              />
              Incluir exercícios anteriores em aberto (2024–{exercicioRef})
            </label>

            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={permitirRecobrancaTravados}
                onChange={(e) => setPermitirRecobrancaTravados(e.target.checked)}
              />
              Ignorar trava de {cfgExercicio.diasTravaCobranca} dias
            </label>
          </div>

          {/* Lista principal com e-mail */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[#0F2744]">
                Associados com e-mail e pendência ({comEmail.length}) —{' '}
                <span className="text-[#047857]">{selecionadosEnvio.length} selecionado(s)</span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setFiltroIndividualMat('');
                    setDesmarcados(new Set());
                  }}
                  className="text-[#0F2744] font-medium hover:underline"
                >
                  Marcar todos
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFiltroIndividualMat('');
                    setDesmarcados(new Set(comEmail.map((x) => x.associado.matricula)));
                  }}
                  className="text-slate-600 font-medium hover:underline"
                >
                  Desmarcar todos
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[380px]">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600 sticky top-0">
                  <tr>
                    <th className="px-4 py-2.5 w-10">Env.</th>
                    <th className="px-4 py-2.5">Associado</th>
                    <th className="px-4 py-2.5">E-mail</th>
                    <th className="px-4 py-2.5">Exercícios</th>
                    <th className="px-4 py-2.5">Último Envio</th>
                    <th className="px-4 py-2.5 text-right">Saldo Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comEmail.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Nenhum associado ativo com e-mail possui saldo em aberto neste escopo.
                      </td>
                    </tr>
                  ) : (
                    comEmail.map((item) => {
                      const bloqueado = item.travadoRecente && !permitirRecobrancaTravados;
                      const marcado = filtroIndividualMat
                        ? item.associado.matricula === filtroIndividualMat
                        : !bloqueado && !desmarcados.has(item.associado.matricula);
                      return (
                        <tr
                          key={item.associado.matricula}
                          className={bloqueado ? 'bg-amber-50/40 text-slate-500' : 'hover:bg-slate-50'}
                        >
                          <td className="px-4 py-2.5">
                            <input
                              type="checkbox"
                              disabled={bloqueado}
                              checked={marcado}
                              onChange={(e) => {
                                if (filtroIndividualMat) setFiltroIndividualMat('');
                                const next = new Set(desmarcados);
                                if (e.target.checked) next.delete(item.associado.matricula);
                                else next.add(item.associado.matricula);
                                setDesmarcados(next);
                              }}
                            />
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-900">
                              {item.associado.nomeLiterario}
                            </div>
                            <div className="text-xs text-slate-500 font-mono-num">
                              {item.associado.matricula}
                              {obterSaldoCreditoPendente(
                                item.associado.matricula,
                                state.creditos || []
                              ) > 0 && (
                                <span className="ml-2 text-[#0F2744] font-semibold">
                                  · Crédito pendente:{' '}
                                  {formatBRL(
                                    obterSaldoCreditoPendente(
                                      item.associado.matricula,
                                      state.creditos || []
                                    )
                                  )}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 text-xs">{item.associado.email}</td>
                          <td className="px-4 py-2.5 font-mono-num text-xs">
                            {item.exercicios.join(', ')}
                          </td>
                          <td className="px-4 py-2.5 text-xs">
                            {item.ultimaCobrancaDias !== null ? (
                              <span
                                className={
                                  item.travadoRecente
                                    ? 'text-[#B45309] font-semibold'
                                    : 'text-slate-600'
                                }
                              >
                                Há {item.ultimaCobrancaDias} dia(s)
                                {item.travadoRecente ? ' (travado)' : ''}
                              </span>
                            ) : (
                              <span className="text-slate-400">Nunca cobrado</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-[#B91C1C]">
                            {formatBRL(item.saldoTotal)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Lista separada: SEM E-MAIL com cadastro rápido inline para inclusão no envio por e-mail */}
          {semEmail.length > 0 && (
            <div className="bg-white border border-amber-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-sm font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                Associados com pendência SEM e-mail cadastrado ({semEmail.length}) — cadastre o e-mail para incluir na cobrança
              </div>
              <div className="divide-y divide-slate-100 max-h-[260px] overflow-y-auto">
                {semEmail.map((item) => (
                  <div
                    key={item.associado.matricula}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      <span className="font-medium text-slate-900">
                        {item.associado.nomeLiterario}
                      </span>{' '}
                      <span className="text-xs text-slate-500 font-mono-num">
                        ({item.associado.matricula}) • Exercícios: {item.exercicios.join(', ')} •{' '}
                        <strong className="text-[#B91C1C]">{formatBRL(item.saldoTotal)}</strong>
                      </span>
                    </div>
                    {podeEscrever && (
                      <div className="flex items-center gap-2">
                        <input
                          type="email"
                          value={emailsEdicao[item.associado.matricula] || ''}
                          onChange={(e) =>
                            setEmailsEdicao((prev) => ({
                              ...prev,
                              [item.associado.matricula]: e.target.value,
                            }))
                          }
                          placeholder="email@exemplo.com"
                          className="px-2.5 py-1 text-xs border border-slate-300 rounded w-52"
                        />
                        <button
                          type="button"
                          onClick={() => handleSalvarEmailRapido(item.associado)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#0F2744] rounded hover:bg-[#193B63] whitespace-nowrap shrink-0"
                        >
                          <Save className="w-3.5 h-3.5" />
                          Salvar e-mail
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={selecionadosEnvio.length === 0}
              onClick={() => setPasso(2)}
              className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] disabled:opacity-50"
            >
              Continuar para Prévia ({selecionadosEnvio.length} destinatário(s)) →
            </button>
          </div>
        </div>
      )}

      {/* PASSO 2: PRÉVIA & TEMPLATE */}
      {passo === 2 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-base font-bold text-[#0F2744]">Modelo da Mensagem de E-mail</h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Assunto do e-mail</label>
              <input
                type="text"
                value={assunto}
                onChange={(e) => setAssunto(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Prazo sugerido ({'{{prazo}}'})
              </label>
              <input
                type="text"
                value={prazoTexto}
                onChange={(e) => setPrazoTexto(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Corpo do texto (variáveis: {'{{nome_literario}}'}, {'{{exercicios}}'}, {'{{valor_total}}'}, {'{{detalhe_por_exercicio}}'}, {'{{chave_pix}}'}, {'{{prazo}}'})
              </label>
              <textarea
                rows={12}
                value={templateTexto}
                onChange={(e) => setTemplateTexto(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md leading-relaxed"
              />
            </div>
            <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded p-3">
              <strong>Rodapé institucional obrigatório (anexado automaticamente):</strong>
              <div className="mt-1 whitespace-pre-line">
                {montarRodapeObrigatorioEmail(state.configEntidade).trim()}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#0F2744] flex items-center gap-2">
                  <Eye className="w-4 h-4" />
                  Pré-visualização por Associado
                </h2>
                <select
                  value={previewItem?.associado.matricula || ''}
                  onChange={(e) => setPreviewMatricula(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white max-w-[230px]"
                >
                  {selecionadosEnvio.map((x) => (
                    <option key={x.associado.matricula} value={x.associado.matricula}>
                      {x.associado.nomeLiterario} ({formatBRL(x.saldoTotal)})
                    </option>
                  ))}
                </select>
              </div>

              {previewItem ? (
                <div className="border border-slate-200 rounded-md bg-slate-50 p-4 space-y-2 text-xs">
                  <div>
                    <span className="text-slate-500">Para:</span>{' '}
                    <strong>
                      {previewItem.associado.nomeLiterario} &lt;{previewItem.associado.email}&gt;
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Assunto:</span> <strong>{assunto}</strong>
                  </div>
                  <hr className="border-slate-200" />
                  <pre className="whitespace-pre-wrap font-sans text-slate-800 leading-relaxed text-xs">
                    {montarCorpoEmail(previewItem)}
                  </pre>
                </div>
              ) : (
                <div className="text-sm text-slate-500 py-8 text-center">
                  Nenhum destinatário com e-mail selecionado.
                </div>
              )}
            </div>

            <div className="flex justify-between pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setPasso(1)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                ← Voltar
              </button>
              <button
                type="button"
                disabled={selecionadosEnvio.length === 0}
                onClick={() => setPasso(3)}
                className="px-5 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] disabled:opacity-50"
              >
                Avançar para Teste →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PASSO 3: ENVIAR TESTE */}
      {passo === 3 && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-2xl space-y-4">
          <h2 className="text-base font-bold text-[#0F2744] flex items-center gap-2">
            <Mail className="w-4 h-4" />
            Passo 3 — Enviar E-mail de Teste para a Tesouraria
          </h2>
          <p className="text-sm text-slate-600">
            Envie uma cópia de teste para o seu próprio e-mail antes do disparo em lote para conferir formatação, chave PIX e assinatura.
          </p>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              value={emailTeste}
              onChange={(e) => setEmailTeste(e.target.value)}
              placeholder="seuemail@ubems.org.br"
              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <button
              type="button"
              disabled={enviandoTeste}
              onClick={() => void handleEnviarTeste()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              {enviandoTeste ? 'Enviando...' : 'Enviar teste para mim'}
            </button>
          </div>

          {statusTeste && (
            <div
              className={`p-3 rounded-md text-sm border ${
                statusTeste.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {statusTeste.msg}
            </div>
          )}

          <div className="flex justify-between pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setPasso(2)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              ← Voltar
            </button>
            <button
              type="button"
              onClick={() => setPasso(4)}
              className="px-5 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
            >
              Ir para Confirmação Final →
            </button>
          </div>
        </div>
      )}

      {/* PASSO 4: CONFIRMAR E DISPARAR */}
      {passo === 4 && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0F2744]">
              Passo 4 — Confirmação e Disparo por E-mail (1 e-mail/segundo)
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <div className="text-xs text-slate-500">Destinatários selecionados</div>
                <div className="text-xl font-bold text-[#0F2744] font-mono-num">
                  {selecionadosEnvio.length}
                </div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <div className="text-xs text-slate-500">Valor total cobrado</div>
                <div className="text-xl font-bold text-[#B91C1C] font-mono-num">
                  {formatBRL(selecionadosEnvio.reduce((acc, x) => acc + x.saldoTotal, 0))}
                </div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <div className="text-xs text-slate-500">Tempo estimado (1/seg)</div>
                <div className="text-xl font-bold text-slate-800 font-mono-num">
                  ~{selecionadosEnvio.length}s
                </div>
              </div>
            </div>

            {emailJsBloqueado && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-900">
                <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-[#B91C1C]" />
                <div>
                  <strong>Limite mensal do EmailJS bloqueado:</strong> já foram enviados{' '}
                  {enviosMesEmailJs} de {emailJsCfg.limiteMensal} e-mails neste mês. Reduza a seleção
                  ou altere o provedor em Configurações.
                </div>
              </div>
            )}

            {enviandoLote && (
              <div className="space-y-2">
                <div className="flex justify-between text-xs font-medium text-slate-700">
                  <span>Enviando cobranças por e-mail...</span>
                  <span className="font-mono-num">
                    {progresso.atual} / {progresso.total}
                  </span>
                </div>
                <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0F2744] transition-all"
                    style={{
                      width: `${progresso.total ? (progresso.atual / progresso.total) * 100 : 0}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              <button
                type="button"
                disabled={enviandoLote}
                onClick={() => setPasso(3)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                ← Voltar
              </button>

              {podeEscrever &&
                (state.configEntidade.provedorEmail === 'apps_script' ? (
                  <button
                    type="button"
                    onClick={handleExportarFilaAppsScript}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] whitespace-nowrap shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    Exportar fila para Apps Script ({selecionadosEnvio.length})
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={
                      enviandoLote || selecionadosEnvio.length === 0 || emailJsBloqueado
                    }
                    onClick={() => setConfirmOpen(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#047857] rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    Enviar {selecionadosEnvio.length} e-mail(s) agora
                  </button>
                ))}
            </div>
          </div>

          {resultadosEnvio.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="text-sm font-semibold text-[#0F2744]">
                  Relatório do Disparo ({resultadosEnvio.filter((r) => r.status !== 'falhou').length}{' '}
                  enviado(s), {falhadosAtuais.length} falha(s))
                </div>
                {falhadosAtuais.length > 0 && !enviandoLote && (
                  <button
                    type="button"
                    onClick={() => {
                      const mats = new Set(falhadosAtuais.map((f) => f.matricula));
                      const retentar = comEmail.filter((c) => mats.has(c.associado.matricula));
                      void executarDisparoLote(retentar);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#B45309] rounded hover:bg-amber-800"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Reenviar falhas ({falhadosAtuais.length})
                  </button>
                )}
              </div>
              <div className="divide-y divide-slate-100 max-h-[260px] overflow-y-auto">
                {resultadosEnvio.map((r) => (
                  <div key={r.matricula} className="px-4 py-2 text-xs flex items-center justify-between gap-2">
                    <div>
                      <strong>{r.nomeLiterario}</strong> ({r.email})
                    </div>
                    <div
                      className={
                        r.status === 'falhou' ? 'text-[#B91C1C] font-semibold' : 'text-[#047857] font-semibold'
                      }
                    >
                      {r.status === 'falhou' ? `Falhou: ${r.erro || 'Erro'}` : 'Enviado'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Histórico de Lotes de Cobrança */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
          <Clock className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-bold text-[#0F2744]">Histórico de Cobranças por E-mail</h3>
        </div>
        {state.cobrancas.length === 0 ? (
          <div className="px-4 py-6 text-sm text-slate-500 text-center">
            Nenhum lote de cobrança por e-mail foi disparado ainda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-2.5">Data / Hora</th>
                  <th className="px-4 py-2.5">Operador</th>
                  <th className="px-4 py-2.5">Provedor</th>
                  <th className="px-4 py-2.5">Exercícios</th>
                  <th className="px-4 py-2.5 text-right">Enviados / Falhas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.cobrancas.map((c) => {
                  const ok = c.destinatarios.filter((d) => d.status !== 'falhou').length;
                  const fail = c.destinatarios.filter((d) => d.status === 'falhou').length;
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-mono-num">
                        {new Date(c.data).toLocaleString('pt-BR')}
                      </td>
                      <td className="px-4 py-2.5">{c.usuario}</td>
                      <td className="px-4 py-2.5 uppercase">{c.provedorUsado}</td>
                      <td className="px-4 py-2.5 font-mono-num">{c.exerciciosCobrados.join(', ')}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num">
                        <span className="text-[#047857] font-semibold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {ok}
                        </span>
                        {fail > 0 && (
                          <span className="text-[#B91C1C] font-semibold ml-2">{fail} falha(s)</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={`Enviar ${selecionadosEnvio.length} e-mail(s) de cobrança?`}
        message={`O sistema enviará as cobranças por e-mail sequencialmente (1 por segundo) usando o provedor "${state.configEntidade.provedorEmail}" e gravará cada destinatário na trilha de auditoria e trava de ${cfgExercicio.diasTravaCobranca} dias.`}
        confirmLabel={`Confirmar e enviar (${selecionadosEnvio.length})`}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void executarDisparoLote(selecionadosEnvio)}
      />
    </div>
  );
};
