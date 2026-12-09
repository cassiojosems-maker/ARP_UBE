/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarCheck2,
  Check,
  Cloud,
  CloudUpload,
  Copy,
  Landmark,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Settings,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { AppStoreProvider, useAppStore } from './data/store';
import { Associado } from './domain/types';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import { FichaFinanceiraModal } from './ui/components/FichaFinanceiraModal';
import { RegistrarPagamentoModal } from './ui/components/RegistrarPagamentoModal';
import { SyncQueueModal } from './ui/components/SyncQueueModal';
import { PainelView } from './ui/views/PainelView';
import { AssociadosView } from './ui/views/AssociadosView';
import { AnuidadesView } from './ui/views/AnuidadesView';
import { CaixaView } from './ui/views/CaixaView';
import { CobrancaView } from './ui/views/CobrancaView';
import { ImportarExportarView } from './ui/views/ImportarExportarView';
import { ConfigAba, ConfiguracoesView } from './ui/views/ConfiguracoesView';

type Rota =
  | 'painel'
  | 'associados'
  | 'anuidades'
  | 'caixa'
  | 'cobranca'
  | 'importar'
  | 'configuracoes';

const AppShell: React.FC = () => {
  const {
    state,
    loading,
    authState,
    syncStatus,
    entrarComGoogle,
    sairDaConta,
    migrarParaNuvem,
  } = useAppStore();

  const [rota, setRota] = useState<Rota>('painel');
  const [syncModalAberto, setSyncModalAberto] = useState(false);
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);
  const [cobrancaMatriculaInicial, setCobrancaMatriculaInicial] = useState<string | undefined>(undefined);
  const [configAbaInicial, setConfigAbaInicial] = useState<ConfigAba | undefined>(undefined);
  const [associadosAbaInicial, setAssociadosAbaInicial] = useState<'lista' | 'pendencias' | undefined>(
    undefined
  );
  const [caixaAbaInicial, setCaixaAbaInicial] = useState<
    'livro' | 'dre' | 'extrato' | 'anuidades' | 'projetos' | undefined
  >(undefined);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [rota]);

  // Modais globais (Ficha Financeira e Registrar Pagamento)
  const [fichaMatricula, setFichaMatricula] = useState<string | null>(null);
  const [pagamentoModal, setPagamentoModal] = useState<{
    open: boolean;
    matricula?: string;
    parcelaId?: string;
    valorCentavos?: number;
  }>({ open: false });

  // Estado de migração para Firestore
  const [migrando, setMigrando] = useState(false);
  const [progressoMigracao, setProgressoMigracao] = useState({ pct: 0, label: '' });
  const [avisoSync, setAvisoSync] = useState('');
  const [uidCopiado, setUidCopiado] = useState(false);

  const fichaAssociado = useMemo(
    () => state.associados.find((a) => a.matricula === fichaMatricula) || null,
    [state.associados, fichaMatricula]
  );

  const pendenciasVinculoCount = useMemo(
    () => state.vinculosPendentes.filter((v) => !v.resolvido).length,
    [state.vinculosPendentes]
  );

  const handleAbrirFicha = (assoc: Associado) => {
    setFichaMatricula(assoc.matricula);
  };

  const handleAbrirPagamento = (
    matricula: string,
    parcelaId?: string,
    valorCentavos?: number
  ) => {
    setPagamentoModal({
      open: true,
      matricula,
      parcelaId,
      valorCentavos,
    });
  };

  const handleCobrarPorEmail = (matricula?: string) => {
    setFichaMatricula(null);
    setCobrancaMatriculaInicial(matricula);
    setRota('cobranca');
    setMenuMobileAberto(false);
  };

  const handleLoginGoogle = async () => {
    setAvisoSync('');
    try {
      await entrarComGoogle();
    } catch {
      setAvisoSync('Login com Google cancelado ou bloqueado pelo navegador.');
    }
  };

  const handleMigrarFirestore = async () => {
    setMigrando(true);
    setAvisoSync('');
    try {
      const total = await migrarParaNuvem((pct, label) => {
        setProgressoMigracao({ pct, label });
      });
      setAvisoSync(`Sincronização concluída: ${total} registros gravados no Cloud Firestore.`);
    } catch {
      setAvisoSync(
        'Não foi possível concluir a migração. Verifique se sua conta possui perfil admin/tesouraria autorizado.'
      );
    } finally {
      setMigrando(false);
    }
  };

  const navItems: {
    id: Rota;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    extra?: string;
  }[] = [
    { id: 'painel', label: 'Painel', icon: LayoutDashboard },
    { id: 'associados', label: 'Associados', icon: Users },
    { id: 'anuidades', label: 'Anuidades', icon: CalendarCheck2 },
    { id: 'caixa', label: 'Caixa Geral', icon: Landmark },
    { id: 'cobranca', label: 'Cobrança', icon: Mail },
    {
      id: 'importar',
      label: 'Importar / Exportar',
      icon: ArrowLeftRight,
      extra: pendenciasVinculoCount > 0 ? String(pendenciasVinculoCount) : undefined,
    },
    { id: 'configuracoes', label: 'Configurações', icon: Settings },
  ];

  const navegar = (dest: Rota) => {
    if (dest !== 'cobranca') setCobrancaMatriculaInicial(undefined);
    if (dest !== 'configuracoes') setConfigAbaInicial(undefined);
    if (dest !== 'associados') setAssociadosAbaInicial(undefined);
    if (dest !== 'caixa') setCaixaAbaInicial(undefined);
    setRota(dest);
    setMenuMobileAberto(false);
  };

  if (!authState.ready || loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg px-8 py-6 text-center max-w-sm w-full">
          <div className="text-base font-bold text-[#0F2744]">UBE-MS • Gestão Financeira</div>
          <p className="text-sm text-slate-600 mt-1">
            Verificando sessão e permissões...
          </p>
        </div>
      </div>
    );
  }

  // Sem login: a tela mostra só o botão "Entrar com Google" (ou erro se Firebase falhar)
  if (!authState.user) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center max-w-sm w-full space-y-4">
          {authState.erroAuth && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-[#B91C1C]">
              {authState.erroAuth}
            </div>
          )}
          {avisoSync && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
              {avisoSync}
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleLoginGoogle()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            Entrar com Google
          </button>
        </div>
      </div>
    );
  }

  // Se o Firebase falhar ao carregar após autenticar, mostra mensagem de erro, sem dados
  if (authState.erroAuth && (!authState.autorizadoNuvem || !authState.papel)) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white border border-red-200 rounded-lg p-8 max-w-md w-full space-y-4 text-center">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-md bg-red-50 text-[#B91C1C] mx-auto">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <h1 className="text-lg font-bold text-[#0F2744]">Erro de conexão com o Firebase</h1>
          <p className="text-sm text-[#B91C1C]">{authState.erroAuth}</p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => void sairDaConta()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Logado mas sem doc usuarios/{UID} ativo: tela "Conta não autorizada"
  if (!authState.autorizadoNuvem || !authState.papel) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg p-7 max-w-md w-full space-y-5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-md text-[#B45309]">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#0F2744]">Conta não autorizada</h1>
              <p className="text-xs text-slate-600">{authState.user.email}</p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-2">
            <div className="text-xs font-semibold text-slate-700">Seu código UID</div>
            <div className="flex items-center justify-between gap-2">
              <code className="text-xs font-mono-num text-slate-900 bg-white border border-slate-200 px-2.5 py-1.5 rounded select-all break-all flex-1">
                {authState.user.uid}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(authState.user?.uid || '');
                  setUidCopiado(true);
                  setTimeout(() => setUidCopiado(false), 2500);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2744] bg-white border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {uidCopiado ? <Check className="w-3.5 h-3.5 text-[#047857]" /> : <Copy className="w-3.5 h-3.5" />}
                {uidCopiado ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <p className="text-xs text-slate-600">
              envie este código ao Tesoureiro para liberar seu acesso
            </p>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void sairDaConta()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex">
      {/* Sidebar Desktop (Fixo Institutional Navy) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0F2744] text-slate-100 border-r border-[#0B1E36] no-print z-30">
        <div className="px-5 py-5 border-b border-white/10">
          <div className="text-lg font-bold tracking-tight text-white">UBE-MS</div>
          <div className="text-xs text-slate-300 mt-0.5">
            Gestão Financeira &amp; Anuidades
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Menu principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = rota === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navegar(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white/15 text-white'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.extra && (
                  <span className="text-xs font-mono-num text-amber-300 font-semibold shrink-0">
                    {item.extra}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-4 py-3.5 border-t border-white/10 text-xs text-slate-300 space-y-1">
          <div className="font-semibold text-white truncate">
            {authState.user.displayName || authState.user.email}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Perfil: {authState.papel.toUpperCase()}</span>
            <span>Cloud</span>
          </div>
        </div>
      </aside>

      {/* Drawer Mobile */}
      {menuMobileAberto && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMenuMobileAberto(false)}
          />
          <aside className="relative w-64 max-w-[82vw] bg-[#0F2744] text-slate-100 flex flex-col z-10">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <div className="text-base font-bold text-white">UBE-MS</div>
                <div className="text-[11px] text-slate-300">Gestão Financeira</div>
              </div>
              <button
                type="button"
                onClick={() => setMenuMobileAberto(false)}
                className="text-slate-300 hover:text-white p-1"
                aria-label="Fechar menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = rota === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navegar(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm font-medium ${
                      active
                        ? 'bg-white/15 text-white'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.extra && (
                      <span className="text-xs font-mono-num text-amber-300 font-semibold">
                        {item.extra}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Barra Superior Institucional & Modo Local / Firebase */}
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 no-print">
          <div className="px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMenuMobileAberto(true)}
                className="lg:hidden p-1.5 text-slate-700 hover:bg-slate-100 rounded-md"
                aria-label="Abrir menu"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2 text-xs text-[#047857] min-w-0">
                <Cloud className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  <strong>Firebase sincronizado</strong> ({authState.user.email} —{' '}
                  {authState.papel})
                </span>
                <button
                  type="button"
                  onClick={() => setSyncModalAberto(true)}
                  title="Abrir fila de sincronização com a nuvem"
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded border whitespace-nowrap shrink-0 transition-colors ${
                    syncStatus.status === 'erro'
                      ? 'bg-red-50 text-[#B91C1C] border-red-200 hover:bg-red-100'
                      : syncStatus.status === 'pendente'
                      ? 'bg-amber-50 text-[#B45309] border-amber-200 hover:bg-amber-100'
                      : 'bg-emerald-50 text-[#047857] border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      syncStatus.status === 'erro'
                        ? 'bg-[#B91C1C]'
                        : syncStatus.status === 'pendente'
                        ? 'bg-[#B45309]'
                        : 'bg-[#047857]'
                    }`}
                  />
                  {syncStatus.status === 'erro'
                    ? `${syncStatus.comErro} com erro`
                    : syncStatus.status === 'pendente'
                    ? `${syncStatus.pendentes} pendente${syncStatus.pendentes > 1 ? 's' : ''}`
                    : 'Sincronizado'}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={migrando}
                onClick={() => void handleMigrarFirestore()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F2744] bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                {migrando
                  ? `Migrando (${progressoMigracao.pct}%)`
                  : 'Migrar dados locais para Firestore'}
              </button>
              <button
                type="button"
                onClick={() => void sairDaConta()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair
              </button>
            </div>
          </div>

          {(authState.erroAuth || avisoSync) && (
            <div className="px-4 sm:px-6 py-2 bg-amber-50 border-t border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
              <span>{authState.erroAuth || avisoSync}</span>
              {avisoSync && (
                <button
                  type="button"
                  onClick={() => setAvisoSync('')}
                  className="text-amber-700 hover:text-amber-950"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </header>

        {/* Conteúdo da Rota */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {rota === 'painel' && (
            <PainelView
              onAbrirFicha={handleAbrirFicha}
              onAbrirPagamento={(mat) => handleAbrirPagamento(mat)}
              onCobrarPorEmail={handleCobrarPorEmail}
              onIrParaPendencias={() => {
                setAssociadosAbaInicial('pendencias');
                setRota('associados');
                setMenuMobileAberto(false);
              }}
            />
          )}
          {rota === 'associados' && (
            <AssociadosView
              abaInicial={associadosAbaInicial}
              onAbrirFicha={handleAbrirFicha}
              onIrParaVinculos={() => navegar('importar')}
            />
          )}
          {rota === 'anuidades' && (
            <AnuidadesView
              onAbrirFicha={handleAbrirFicha}
              onAbrirPagamento={handleAbrirPagamento}
            />
          )}
          {rota === 'caixa' && <CaixaView abaInicial={caixaAbaInicial} />}
          {rota === 'cobranca' && (
            <CobrancaView
              matriculaInicial={cobrancaMatriculaInicial}
              onLimparMatriculaInicial={() => setCobrancaMatriculaInicial(undefined)}
              onIrParaConfigEmail={() => {
                setConfigAbaInicial('email');
                setRota('configuracoes');
              }}
            />
          )}
          {rota === 'importar' && (
            <ImportarExportarView
              onAbrirConciliacaoD3={() => {
                setCaixaAbaInicial('anuidades');
                setRota('caixa');
                setMenuMobileAberto(false);
              }}
            />
          )}
          {rota === 'configuracoes' && <ConfiguracoesView abaInicial={configAbaInicial} />}
        </main>
      </div>

      {/* Modais Globais */}
      <FichaFinanceiraModal
        associado={fichaAssociado}
        onClose={() => setFichaMatricula(null)}
        onRegistrarPagamento={(mat) => {
          setFichaMatricula(null);
          handleAbrirPagamento(mat);
        }}
        onCobrarPorEmail={handleCobrarPorEmail}
      />

      <RegistrarPagamentoModal
        open={pagamentoModal.open}
        matriculaInicial={pagamentoModal.matricula}
        parcelaIdEspecifica={pagamentoModal.parcelaId}
        valorInicialCentavos={pagamentoModal.valorCentavos}
        onClose={() => setPagamentoModal({ open: false })}
      />

      <SyncQueueModal open={syncModalAberto} onClose={() => setSyncModalAberto(false)} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppStoreProvider>
        <AppShell />
      </AppStoreProvider>
    </ErrorBoundary>
  );
}
