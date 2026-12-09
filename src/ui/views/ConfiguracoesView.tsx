import React, { useEffect, useState } from 'react';
import {
  Building,
  CalendarCog,
  FileCheck2,
  Landmark,
  Mail,
  Plus,
  Save,
  Shield,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../../data/store';
import {
  ConfigEntidade,
  ConfigExercicio,
  PapelUsuario,
  PlanoConta,
  ProvedorEmailTipo,
} from '../../domain/types';
import { formatBRL, parseValorBR, sanitizeId } from '../../domain/formatters';
import { criarConfigExercicioPadrao } from '../../data/defaults';
import { FirestoreDebugConsole } from '../components/FirestoreDebugConsole';
import { AuditoriaPanel } from '../components/AuditoriaPanel';
import { ReciboModal } from '../components/ReciboModal';
import { criarReciboModelo, UBE_LOGO_PATH } from '../../domain/reciboModel';

export type ConfigAba =
  | 'entidade'
  | 'exercicios'
  | 'contas'
  | 'usuarios'
  | 'email'
  | 'auditoria'
  | 'depuracao';

interface ConfiguracoesViewProps {
  abaInicial?: ConfigAba;
}

export const ConfiguracoesView: React.FC<ConfiguracoesViewProps> = ({ abaInicial }) => {
  const {
    state,
    authState,
    podeEscrever,
    isAdmin,
    usuarioAtualLabel,
    salvarConfigEntidade,
    salvarConfigExercicio,
    salvarPlanoContas,
    salvarUsuarioSistema,
  } = useAppStore();

  const [aba, setAba] = useState<ConfigAba>(abaInicial || 'entidade');
  const [verModeloRecibo, setVerModeloRecibo] = useState(false);

  useEffect(() => {
    if (abaInicial) setAba(abaInicial);
  }, [abaInicial]);
  const [mensagem, setMensagem] = useState('');

  // Form Entidade
  const [entidadeForm, setEntidadeForm] = useState<ConfigEntidade>(state.configEntidade);

  useEffect(() => {
    setEntidadeForm(state.configEntidade);
  }, [state.configEntidade]);

  // Form Exercício
  const anosDisponiveis = Object.keys(state.configExercicios)
    .map(Number)
    .sort((a, b) => b - a);
  const [anoEdit, setAnoEdit] = useState<number>(anosDisponiveis[0] || 2026);
  const [novoAnoStr, setNovoAnoStr] = useState('2027');
  const [exForm, setExForm] = useState<ConfigExercicio>(
    state.configExercicios[anoEdit] || criarConfigExercicioPadrao(anoEdit)
  );
  const [valorIntegralStr, setValorIntegralStr] = useState(
    (exForm.valorIntegral / 100).toFixed(2).replace('.', ',')
  );

  // Novo item plano de contas
  const [novaRubricaNome, setNovaRubricaNome] = useState('');
  const [novaRubricaGrupo, setNovaRubricaGrupo] = useState<'Receita' | 'Despesa'>('Despesa');

  // Novo usuário RBAC
  const [novoUserEmail, setNovoUserEmail] = useState('');
  const [novoUserNome, setNovoUserNome] = useState('');
  const [novoUserUid, setNovoUserUid] = useState('');
  const [novoUserPapel, setNovoUserPapel] = useState<PapelUsuario>('tesouraria');

  const selecionarAnoEdit = (ano: number) => {
    setAnoEdit(ano);
    const cfg =
      state.configExercicios[ano] ||
      criarConfigExercicioPadrao(ano, state.configEntidade.chavePixPadrao);
    setExForm(cfg);
    setValorIntegralStr((cfg.valorIntegral / 100).toFixed(2).replace('.', ','));
  };

  const handleSalvarEntidade = (e: React.FormEvent) => {
    e.preventDefault();
    salvarConfigEntidade(entidadeForm);
    setMensagem('Dados institucionais e preferências salvos com sucesso.');
  };

  const handleSalvarExercicio = (e: React.FormEvent) => {
    e.preventDefault();
    const { centavos } = parseValorBR(valorIntegralStr);
    const updated: ConfigExercicio = { ...exForm, valorIntegral: centavos };
    setExForm(updated);
    salvarConfigExercicio(updated);
    setMensagem(`Regras do exercício ${updated.ano} salvas.`);
  };

  const handleCriarNovoExercicio = () => {
    const ano = Number(novoAnoStr);
    if (!ano || ano < 2020 || ano > 2099) return;
    const cfg = criarConfigExercicioPadrao(ano, state.configEntidade.chavePixPadrao);
    salvarConfigExercicio(cfg);
    selecionarAnoEdit(ano);
    setMensagem(`Exercício ${ano} criado com parâmetros padrão (R$ 300,00).`);
  };

  const handleAdicionarRubrica = (e: React.FormEvent) => {
    e.preventDefault();
    if (!novaRubricaNome.trim()) return;
    const nova: PlanoConta = {
      id: `${novaRubricaGrupo === 'Receita' ? 'rec' : 'desp'}_${sanitizeId(novaRubricaNome)}`,
      nome: novaRubricaNome.trim(),
      grupo: novaRubricaGrupo,
      ativo: true,
    };
    salvarPlanoContas([...state.planoContas, nova]);
    setNovaRubricaNome('');
    setMensagem(`Rubrica "${nova.nome}" adicionada ao plano de contas.`);
  };

  const handleToggleRubrica = (id: string) => {
    const next = state.planoContas.map((p) => (p.id === id ? { ...p, ativo: !p.ativo } : p));
    salvarPlanoContas(next);
  };

  const uidTrimmed = novoUserUid.trim();
  const isUidValido = /^[A-Za-z0-9]{20,128}$/.test(uidTrimmed);
  const podeSalvarUsuario =
    Boolean(novoUserNome.trim()) && Boolean(novoUserEmail.trim()) && isUidValido;

  const handleSalvarUsuario = (e: React.FormEvent) => {
    e.preventDefault();
    if (!podeSalvarUsuario) return;
    const now = new Date().toISOString();
    salvarUsuarioSistema({
      uid: uidTrimmed,
      email: novoUserEmail.trim().toLowerCase(),
      nome: novoUserNome.trim(),
      papel: novoUserPapel,
      ativo: true,
      criadoEm: now,
      atualizadoEm: now,
    });
    setNovoUserEmail('');
    setNovoUserNome('');
    setNovoUserUid('');
    setMensagem('Usuário salvo na matriz de permissões RBAC.');
  };

  const handleToggleAtivoUsuario = (u: (typeof state.usuarios)[number]) => {
    const currentUid = authState.user?.uid;
    const currentEmail = authState.user?.email?.toLowerCase();
    const isSelf =
      (Boolean(currentUid) && u.uid === currentUid) ||
      (Boolean(currentEmail) && u.email.toLowerCase() === currentEmail);
    if (isSelf && u.ativo) {
      return;
    }
    const now = new Date().toISOString();
    salvarUsuarioSistema({
      ...u,
      ativo: !u.ativo,
      atualizadoEm: now,
    });
    setMensagem(
      `Status de ${u.email} alterado para ${!u.ativo ? 'Ativo' : 'Inativo'}.`
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F2744] tracking-tight">Configurações</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Parâmetros institucionais da UBE-MS, regras anuais, plano de contas, provedor de e-mail, RBAC e trilha de auditoria.
        </p>
      </div>

      {mensagem && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900">
          <span>{mensagem}</span>
          <button type="button" onClick={() => setMensagem('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-abas */}
      <div className="border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
        {(
          [
            { id: 'entidade', label: 'Entidade & LGPD', icon: Building },
            { id: 'exercicios', label: 'Regras por Exercício', icon: CalendarCog },
            { id: 'contas', label: 'Plano de Contas & Saldos', icon: Landmark },
            { id: 'usuarios', label: 'Usuários (RBAC)', icon: Users },
            { id: 'email', label: 'E-mail & Provedores', icon: Mail },
            { id: 'auditoria', label: 'Auditoria', icon: FileCheck2 },
            { id: 'depuracao', label: 'Depuração Firestore', icon: Terminal },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAba(tab.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap shrink-0 ${
                aba === tab.id
                  ? 'border-[#0F2744] text-[#0F2744]'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ABA 1: ENTIDADE & LGPD */}
      {aba === 'entidade' && (
        <form
          onSubmit={handleSalvarEntidade}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 max-w-3xl"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Razão Social da Entidade
              </label>
              <input
                type="text"
                value={entidadeForm.nome}
                onChange={(e) => setEntidadeForm({ ...entidadeForm, nome: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sigla</label>
              <input
                type="text"
                value={entidadeForm.sigla}
                onChange={(e) => setEntidadeForm({ ...entidadeForm, sigla: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">CNPJ</label>
              <input
                type="text"
                value={entidadeForm.cnpj}
                onChange={(e) => setEntidadeForm({ ...entidadeForm, cnpj: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono-num"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Endereço Sede</label>
              <input
                type="text"
                value={entidadeForm.endereco}
                onChange={(e) => setEntidadeForm({ ...entidadeForm, endereco: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                E-mail da Tesouraria
              </label>
              <input
                type="email"
                value={entidadeForm.emailTesouraria}
                onChange={(e) =>
                  setEntidadeForm({ ...entidadeForm, emailTesouraria: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Telefone / WhatsApp da Tesouraria
              </label>
              <input
                type="text"
                value={entidadeForm.telefoneTesouraria}
                onChange={(e) =>
                  setEntidadeForm({ ...entidadeForm, telefoneTesouraria: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Chave PIX Padrão (exibida em cobranças e fichas)
              </label>
              <input
                type="text"
                value={entidadeForm.chavePixPadrao}
                onChange={(e) =>
                  setEntidadeForm({ ...entidadeForm, chavePixPadrao: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-4">
            <label className="flex items-start gap-2.5 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={entidadeForm.gerarAnuidadesAutomaticamente !== false}
                onChange={(e) =>
                  setEntidadeForm({
                    ...entidadeForm,
                    gerarAnuidadesAutomaticamente: e.target.checked,
                  })
                }
              />
              <span>
                <span className="font-semibold text-[#0F2744] block">
                  Gerar anuidades automaticamente
                </span>
                <span className="text-xs text-slate-600">
                  Cria automaticamente as anuidades que faltam até o ano corrente e não altera as
                  anuidades já existentes.
                </span>
              </span>
            </label>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F2744] uppercase">
              <Shield className="w-4 h-4" />
              Base Legal LGPD (Lei nº 13.709/2018)
            </div>
            <textarea
              rows={4}
              value={entidadeForm.baseLegalLgpd}
              onChange={(e) =>
                setEntidadeForm({ ...entidadeForm, baseLegalLgpd: e.target.value })
              }
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white leading-relaxed"
            />
          </div>

          {/* Identidade Visual & Modelo Oficial de Recibo */}
          <div className="bg-slate-50 border border-slate-200 rounded-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="bg-white border border-slate-200 rounded-md px-3 py-2 shrink-0">
                <img
                  src={UBE_LOGO_PATH}
                  alt="Logo oficial UBE-MS"
                  referrerPolicy="no-referrer"
                  className="h-12 w-auto object-contain"
                />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#0F2744]">
                  Identidade Visual e Modelo Oficial de Recibo (UBE-MS)
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  A logo oficial da UBE-MS é aplicada automaticamente nos recibos emitidos em PDF (1 ou 2 vias em A4).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setVerModeloRecibo(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-[#0F2744] rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <FileCheck2 className="w-4 h-4 text-[#2EAE65]" />
              Visualizar Modelo de Recibo
            </button>
          </div>

          {podeEscrever && (
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
              >
                <Save className="w-4 h-4" />
                Salvar Dados da Entidade
              </button>
            </div>
          )}
        </form>
      )}

      {/* ABA 2: REGRAS POR EXERCÍCIO */}
      {aba === 'exercicios' && (
        <div className="space-y-4 max-w-3xl">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <label className="text-sm font-medium text-slate-700">Configurar exercício:</label>
              <select
                value={anoEdit}
                onChange={(e) => selecionarAnoEdit(Number(e.target.value))}
                className="px-3 py-1.5 text-sm font-semibold border border-slate-300 rounded-md bg-white"
              >
                {anosDisponiveis.map((ano) => (
                  <option key={ano} value={ano}>
                    {ano}
                  </option>
                ))}
              </select>
            </div>
            {podeEscrever && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={novoAnoStr}
                  onChange={(e) => setNovoAnoStr(e.target.value)}
                  className="w-24 px-2.5 py-1.5 text-sm border border-slate-300 rounded-md font-mono-num"
                />
                <button
                  type="button"
                  onClick={handleCriarNovoExercicio}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar Ano
                </button>
              </div>
            )}
          </div>

          <form
            onSubmit={handleSalvarExercicio}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Valor Integral (R$)
                </label>
                <input
                  type="text"
                  value={valorIntegralStr}
                  onChange={(e) => setValorIntegralStr(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Data de Vencimento
                </label>
                <input
                  type="date"
                  value={exForm.dataVencimento}
                  onChange={(e) => setExForm({ ...exForm, dataVencimento: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Desconto 2º Ano Regra A (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={exForm.percentualDesconto2oAno}
                  onChange={(e) =>
                    setExForm({ ...exForm, percentualDesconto2oAno: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Exercício Inicial Regra B
                </label>
                <input
                  type="number"
                  value={exForm.exercicioInicialCobranca}
                  onChange={(e) =>
                    setExForm({ ...exForm, exercicioInicialCobranca: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Máximo de Parcelas
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={exForm.maxParcelas}
                  onChange={(e) => setExForm({ ...exForm, maxParcelas: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Trava anti-spam cobrança (dias)
                </label>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={exForm.diasTravaCobranca}
                  onChange={(e) =>
                    setExForm({ ...exForm, diasTravaCobranca: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono-num"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={exForm.permiteParcelamento}
                  onChange={(e) => setExForm({ ...exForm, permiteParcelamento: e.target.checked })}
                />
                Permitir parcelamento
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={exForm.aplicarMultaJuros}
                  onChange={(e) => setExForm({ ...exForm, aplicarMultaJuros: e.target.checked })}
                />
                Aplicar multa/juros (padrão UBE-MS: desligado)
              </label>
            </div>

            {podeEscrever && (
              <div className="flex justify-end pt-3 border-t border-slate-200">
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
                >
                  <Save className="w-4 h-4" />
                  Salvar Regras de {exForm.ano}
                </button>
              </div>
            )}
          </form>
        </div>
      )}

      {/* ABA 3: PLANO DE CONTAS & SALDOS DE ABERTURA */}
      {aba === 'contas' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-base font-bold text-[#0F2744]">
              Plano de Contas ({state.planoContas.length} rubricas)
            </h2>
            {podeEscrever && (
              <form onSubmit={handleAdicionarRubrica} className="flex gap-2">
                <select
                  value={novaRubricaGrupo}
                  onChange={(e) => setNovaRubricaGrupo(e.target.value as 'Receita' | 'Despesa')}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="Receita">Receita</option>
                  <option value="Despesa">Despesa</option>
                </select>
                <input
                  type="text"
                  placeholder="Nova rubrica..."
                  value={novaRubricaNome}
                  onChange={(e) => setNovaRubricaNome(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
                >
                  Adicionar
                </button>
              </form>
            )}

            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded">
              {state.planoContas.map((p) => (
                <div key={p.id} className="px-3 py-2 flex items-center justify-between text-xs">
                  <div>
                    <span
                      className={`font-semibold mr-2 ${
                        p.grupo === 'Receita' ? 'text-[#047857]' : 'text-[#B91C1C]'
                      }`}
                    >
                      [{p.grupo}]
                    </span>
                    <span className={p.ativo ? 'text-slate-800' : 'text-slate-400 line-through'}>
                      {p.nome}
                    </span>
                  </div>
                  {podeEscrever && (
                    <button
                      type="button"
                      onClick={() => handleToggleRubrica(p.id)}
                      className="text-[#0F2744] hover:underline"
                    >
                      {p.ativo ? 'Desativar' : 'Ativar'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-base font-bold text-[#0F2744]">
              Contas Bancárias &amp; Saldos de Abertura
            </h2>
            <div className="space-y-3">
              {state.configEntidade.contasBancarias.map((cb) => (
                <div key={cb.id} className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold text-sm text-slate-900">{cb.nome}</div>
                    <span className="text-xs text-slate-500">{cb.tipo}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-2 text-xs font-mono-num">
                    {['2024', '2025', '2026'].map((ano) => (
                      <div key={ano} className="bg-white border border-slate-200 rounded px-2 py-1">
                        <div className="text-[10px] text-slate-500">Abertura {ano}</div>
                        <div className="font-semibold text-slate-800">
                          {formatBRL(cb.saldoAberturaPorAno[ano] ?? 0)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
              <strong>Saldo total de abertura 2026 (Prestação de Contas UBE-MS):</strong>{' '}
              <span className="font-mono-num font-bold text-[#0F2744]">
                {formatBRL(state.configEntidade.saldosAbertura['2026'] ?? 505058)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ABA 4: USUÁRIOS (RBAC) */}
      {aba === 'usuarios' && (
        <div className="space-y-4 max-w-3xl">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-sm font-bold text-[#0F2744]">
              Usuários Autorizados (Perfis: admin, tesouraria, consulta)
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Nome</th>
                  <th className="px-4 py-2.5">E-mail Google</th>
                  <th className="px-4 py-2.5">UID</th>
                  <th className="px-4 py-2.5">Papel</th>
                  <th className="px-4 py-2.5">Status</th>
                  {isAdmin && <th className="px-4 py-2.5 text-right">Ação</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.usuarios.map((u) => {
                  const isSelf =
                    (Boolean(authState.user?.uid) && u.uid === authState.user?.uid) ||
                    (Boolean(authState.user?.email) &&
                      u.email.toLowerCase() === authState.user?.email?.toLowerCase());
                  return (
                    <tr key={u.uid}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{u.nome}</td>
                      <td className="px-4 py-2.5 text-slate-700">{u.email}</td>
                      <td className="px-4 py-2.5 font-mono-num text-xs text-slate-600">{u.uid}</td>
                      <td className="px-4 py-2.5 font-semibold uppercase text-xs text-[#0F2744]">
                        {u.papel}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {u.ativo ? (
                          <span className="text-[#047857] font-semibold">Ativo</span>
                        ) : (
                          <span className="text-slate-400">Inativo</span>
                        )}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={isSelf && u.ativo}
                            onClick={() => handleToggleAtivoUsuario(u)}
                            title={
                              isSelf && u.ativo
                                ? 'O administrador não pode desativar a própria conta'
                                : undefined
                            }
                            className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            {u.ativo ? 'Desativar' : 'Ativar'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {isAdmin && (
            <form
              onSubmit={handleSalvarUsuario}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
            >
              <h3 className="text-sm font-bold text-[#0F2744]">Adicionar / Atualizar Usuário</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Nome completo"
                  value={novoUserNome}
                  onChange={(e) => setNovoUserNome(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <input
                  type="email"
                  required
                  placeholder="E-mail da conta Google"
                  value={novoUserEmail}
                  onChange={(e) => setNovoUserEmail(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <div>
                  <input
                    type="text"
                    required
                    placeholder="UID do Firebase Auth (obrigatório: 20 a 128 caracteres [A-Za-z0-9])"
                    value={novoUserUid}
                    onChange={(e) => setNovoUserUid(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono-num"
                  />
                  {uidTrimmed.length > 0 && !isUidValido && (
                    <p className="text-[11px] text-[#B91C1C] mt-1">
                      Informe um UID válido (20 a 128 caracteres alfanuméricos [A-Za-z0-9]).
                    </p>
                  )}
                </div>
                <select
                  value={novoUserPapel}
                  onChange={(e) => setNovoUserPapel(e.target.value as PapelUsuario)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white self-start"
                >
                  <option value="admin">Admin (Diretoria — acesso total)</option>
                  <option value="tesouraria">Tesouraria (Operacional)</option>
                  <option value="consulta">Consulta (Conselho Fiscal — somente leitura)</option>
                </select>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!podeSalvarUsuario}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Salvar Usuário
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ABA 5: E-MAIL & PROVEDORES */}
      {aba === 'email' && (
        <form
          onSubmit={handleSalvarEntidade}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-5 max-w-3xl"
        >
          <div>
            <label className="block text-sm font-bold text-[#0F2744] mb-2">
              Provedor de Envio de Cobranças
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  {
                    id: 'apps_script',
                    title: 'Apps Script (Gmail UBE — contato.ube.ms@gmail.com)',
                    desc: 'Cota de conta gratuita: 100 destinatários/dia. O envio é feito pela planilha Cobrança UBE.',
                  },
                  {
                    id: 'emailjs',
                    title: 'EmailJS',
                    desc: 'Envia direto do navegador. Plano gratuito até 200 e-mails/mês.',
                  },
                  {
                    id: 'firebase_trigger',
                    title: 'Firebase Trigger Email',
                    desc: 'Grava na coleção mail/ (requer extensão + plano Blaze + SMTP).',
                  },
                  {
                    id: 'manual',
                    title: 'Manual (mailto:)',
                    desc: 'Abre o cliente de e-mail do computador com texto pré-preenchido.',
                  },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setEntidadeForm({ ...entidadeForm, provedorEmail: p.id as ProvedorEmailTipo })
                  }
                  className={`p-3 text-left rounded-lg border transition-colors ${
                    entidadeForm.provedorEmail === p.id
                      ? 'border-[#0F2744] bg-slate-50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-sm font-bold text-[#0F2744]">{p.title}</div>
                  <div className="text-xs text-slate-600 mt-1">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {entidadeForm.provedorEmail === 'apps_script' && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 space-y-1.5">
              <strong className="text-[#0F2744]">
                Fluxo de envio pelo Google Apps Script (contato.ube.ms@gmail.com):
              </strong>
              <p>
                Neste modo o AssoFinanças não dispara e-mails diretamente. Na tela{' '}
                <strong>Cobrança por E-mail</strong>, clique em{' '}
                <strong>"Exportar fila para Apps Script"</strong> para gerar o arquivo CSV, processe
                o envio na planilha <strong>Cobrança UBE</strong> (limite gratuito de 100
                destinatários/dia) e depois importe o arquivo{' '}
                <code>retorno_cobranca_*.csv</code> para alimentar o histórico e a trava de reenvio.
              </p>
            </div>
          )}

          {entidadeForm.provedorEmail === 'emailjs' && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-[#0F2744] uppercase">
                  Credenciais EmailJS
                </div>
                <span className="text-xs font-mono-num text-slate-600">
                  Uso mês atual: {entidadeForm.emailJsConfig.enviosMesAtual} /{' '}
                  {entidadeForm.emailJsConfig.limiteMensal}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Service ID</label>
                  <input
                    type="text"
                    value={entidadeForm.emailJsConfig.serviceId}
                    onChange={(e) =>
                      setEntidadeForm({
                        ...entidadeForm,
                        emailJsConfig: {
                          ...entidadeForm.emailJsConfig,
                          serviceId: e.target.value,
                        },
                      })
                    }
                    placeholder="service_xxxxxx"
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Template ID
                  </label>
                  <input
                    type="text"
                    value={entidadeForm.emailJsConfig.templateId}
                    onChange={(e) =>
                      setEntidadeForm({
                        ...entidadeForm,
                        emailJsConfig: {
                          ...entidadeForm.emailJsConfig,
                          templateId: e.target.value,
                        },
                      })
                    }
                    placeholder="template_xxxxxx"
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Public Key</label>
                  <input
                    type="text"
                    value={entidadeForm.emailJsConfig.publicKey}
                    onChange={(e) =>
                      setEntidadeForm({
                        ...entidadeForm,
                        emailJsConfig: {
                          ...entidadeForm.emailJsConfig,
                          publicKey: e.target.value,
                        },
                      })
                    }
                    placeholder="publicKey"
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {entidadeForm.provedorEmail === 'firebase_trigger' && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 space-y-1">
              <strong>Como ativar a extensão Trigger Email from Firestore:</strong>
              <p>
                No console do Firebase (plano Blaze), instale a extensão oficial{' '}
                <code>firestore-send-email</code> apontando para a coleção <code>mail</code> e
                configure a URI SMTP da entidade (Brevo, SendGrid ou Gmail com senha de aplicativo).
              </p>
            </div>
          )}

          {podeEscrever && (
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63]"
              >
                <Save className="w-4 h-4" />
                Salvar Configuração de E-mail
              </button>
            </div>
          )}
        </form>
      )}

      {/* ABA 6: AUDITORIA */}
      {aba === 'auditoria' && <AuditoriaPanel />}
      {/* ABA 7: DEPURAÇÃO FIRESTORE */}
      {aba === 'depuracao' && <FirestoreDebugConsole />}

      <ReciboModal
        open={verModeloRecibo}
        dadosIniciais={
          verModeloRecibo
            ? criarReciboModelo({
                entidade: entidadeForm,
                usuarioEmissor: usuarioAtualLabel,
                associadoExemplo: state.associados.find((a) => !a.anonimizado),
              })
            : null
        }
        permitirEdicao
        onClose={() => setVerModeloRecibo(false)}
      />
    </div>
  );
};
