import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Link2, UserPlus, X } from 'lucide-react';
import { ResultadoCriarAssociadoPagamento, useAppStore } from '../../data/store';
import { CandidatoConciliacao, pontuarCandidatos } from '../../domain/conciliacaoAnuidades';
import { formatBRL, formatDateBR } from '../../domain/formatters';
import { gerarProximaMatricula } from '../../domain/importarBaixasSugeridas';

export interface PagamentoVinculadoNovaFicha {
  idPagamento?: string;
  lancamentoId?: string;
  data: string;
  valorCentavos: number;
  documento?: string;
  origem?: string;
  historico?: string;
}

export interface InicialFichaPorPagamento {
  nomeProvisorio?: string;
  aliasesIniciais?: string[];
  dataFiliacaoProvisoria?: string;
  possivelDuplicado?: string;
  hipotese?: string;
  pagamentos?: PagamentoVinculadoNovaFicha[];
}

interface CriarFichaPorPagamentoModalProps {
  open: boolean;
  onClose: () => void;
  inicial?: InicialFichaPorPagamento | null;
  onCreated?: (res: ResultadoCriarAssociadoPagamento) => void;
  onLinked?: (matricula: string) => void;
}

export const CriarFichaPorPagamentoModal: React.FC<CriarFichaPorPagamentoModalProps> = ({
  open,
  onClose,
  inicial,
  onCreated,
  onLinked,
}) => {
  const { state, vincularAliasAssociado, criarAssociadoPorPagamento } = useAppStore();

  const [matricula, setMatricula] = useState('');
  const [nomeCivil, setNomeCivil] = useState('');
  const [nomeLiterario, setNomeLiterario] = useState('');
  const [dataFiliacao, setDataFiliacao] = useState('');
  const [anoFiliacao, setAnoFiliacao] = useState<string>('');
  const [regraAnuidade, setRegraAnuidade] = useState<'NOVO_2024' | 'ANTERIOR_2024' | ''>('NOVO_2024');
  const [email, setEmail] = useState('');
  const [telefone, setTelefone] = useState('');
  const [endereco, setEndereco] = useState('');
  const [aniversarioDDMM, setAniversarioDDMM] = useState('');
  const [aliasesTexto, setAliasesTexto] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (!open) return;
    const prox = gerarProximaMatricula(state.associados);
    const nomeBase = (inicial?.nomeProvisorio || '').trim();
    const dataFilBase =
      inicial?.dataFiliacaoProvisoria ||
      inicial?.pagamentos?.[0]?.data ||
      '';
    const anoCalc = dataFilBase && /^\d{4}/.test(dataFilBase) ? Number(dataFilBase.slice(0, 4)) : null;

    const aliasesSet = new Set<string>();
    if (nomeBase) aliasesSet.add(nomeBase);
    for (const al of inicial?.aliasesIniciais || []) {
      const s = al.trim();
      if (s) aliasesSet.add(s);
    }

    setMatricula(prox);
    setNomeCivil(nomeBase);
    setNomeLiterario(nomeBase);
    setDataFiliacao(dataFilBase);
    setAnoFiliacao(anoCalc ? String(anoCalc) : '');
    setRegraAnuidade(anoCalc ? (anoCalc >= 2024 ? 'NOVO_2024' : 'ANTERIOR_2024') : '');
    setEmail('');
    setTelefone('');
    setEndereco('');
    setAniversarioDDMM('');
    setAliasesTexto(Array.from(aliasesSet).join(' | '));
    setObservacoes(inicial?.hipotese ? `Hipótese inicial: ${inicial.hipotese}` : '');
    setErro('');
  }, [open, inicial, state.associados]);

  const duplicadosCandidatos = useMemo(() => {
    if (!open) return [] as CandidatoConciliacao[];
    const map = new Map<string, CandidatoConciliacao>();

    const textosBusca = [
      nomeCivil,
      nomeLiterario,
      ...aliasesTexto.split(/[|;,]/).map((s) => s.trim()),
    ].filter((s) => s.length >= 3);

    for (const txt of textosBusca) {
      for (const c of pontuarCandidatos(txt, '', state.associados)) {
        if (c.score >= 0.5) {
          const prev = map.get(c.matricula);
          if (!prev || c.score > prev.score) map.set(c.matricula, c);
        }
      }
    }

    const refsMat = (inicial?.possivelDuplicado || '').match(/UBE-\d{4}/gi) || [];
    for (const m of refsMat) {
      const up = m.toUpperCase();
      if (!map.has(up)) {
        const assoc = state.associados.find((a) => a.matricula.toUpperCase() === up);
        if (assoc) {
          map.set(assoc.matricula, {
            matricula: assoc.matricula,
            nomeLiterario: assoc.nomeLiterario,
            nomeCivil: assoc.nomeCivil,
            score: 0.9,
            criterio: 'possível duplicidade indicada na planilha',
          });
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => b.score - a.score).slice(0, 5);
  }, [open, nomeCivil, nomeLiterario, aliasesTexto, inicial?.possivelDuplicado, state.associados]);

  const temPagamento150 = useMemo(
    () => (inicial?.pagamentos || []).some((p) => p.valorCentavos === 15000),
    [inicial?.pagamentos]
  );

  if (!open) return null;

  const aliasesLista = Array.from(
    new Set(
      aliasesTexto
        .split(/[|;,]/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).slice(0, 30);

  const handleVincularExistente = (mat: string) => {
    const aliasesParaVincular = aliasesLista.length > 0 ? aliasesLista : nomeCivil.trim() ? [nomeCivil.trim()] : [];
    if (aliasesParaVincular.length > 0) {
      vincularAliasAssociado(mat, aliasesParaVincular);
    }
    onLinked?.(mat);
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');

    if (!matricula.trim() || !nomeCivil.trim()) {
      setErro('Informe a matrícula e o nome civil do associado.');
      return;
    }

    const anoNum = anoFiliacao.trim() ? Number(anoFiliacao) : null;
    if (anoNum !== null && (Number.isNaN(anoNum) || anoNum < 1950 || anoNum > 2100)) {
      setErro('Ano de filiação inválido.');
      return;
    }

    try {
      const res = criarAssociadoPorPagamento({
        matricula: matricula.trim(),
        nomeCivil: nomeCivil.trim(),
        nomeLiterario: (nomeLiterario || nomeCivil).trim(),
        dataFiliacao: dataFiliacao.trim(),
        anoFiliacao: anoNum,
        regraAnuidade: regraAnuidade || null,
        email: email.trim(),
        telefone: telefone.trim(),
        endereco: endereco.trim(),
        aniversarioDDMM: aniversarioDDMM.trim(),
        aliases: aliasesLista,
        observacoes: observacoes.trim(),
        pagamentos: inicial?.pagamentos || [],
      });
      onCreated?.(res);
      onClose();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível criar a ficha.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-criar-ficha-pag-titulo"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 bg-[#0F2744] text-white flex items-center justify-between gap-4">
          <div>
            <h2 id="modal-criar-ficha-pag-titulo" className="text-base font-semibold flex items-center gap-2">
              <UserPlus className="w-4 h-4" />
              Criar ficha a partir do pagamento (1 a 1)
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Cria cadastro provisório (selos de dados incompletos e filiação provisória), gera anuidades elegíveis e aplica os pagamentos vinculados.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de criação de ficha"
            className="text-slate-300 hover:text-white p-1 rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {erro && (
            <div className="p-3 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-md">
              {erro}
            </div>
          )}

          {/* Alerta de duplicidade antes de criar */}
          {duplicadosCandidatos.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 space-y-2.5">
              <div className="flex items-start gap-2 text-xs text-amber-950">
                <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                <div>
                  <strong className="block">
                    Possível associado já cadastrado — verifique antes de criar nova matrícula:
                  </strong>
                  {inicial?.possivelDuplicado && (
                    <span className="text-amber-900 block mt-0.5">
                      Referência da planilha: {inicial.possivelDuplicado}
                    </span>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                {duplicadosCandidatos.map((cand) => (
                  <div
                    key={cand.matricula}
                    className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-200 rounded px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono-num font-bold text-[#0F2744]">
                        {cand.matricula}
                      </span>{' '}
                      <span className="font-semibold text-slate-900">
                        {cand.nomeLiterario}
                      </span>
                      {cand.nomeCivil !== cand.nomeLiterario && (
                        <span className="text-slate-500"> ({cand.nomeCivil})</span>
                      )}
                      <span className="text-slate-500 ml-2">
                        · {Math.round(cand.score * 100)}% ({cand.criterio})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleVincularExistente(cand.matricula)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#B45309] rounded hover:bg-amber-800 whitespace-nowrap shrink-0"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      Vincular a este associado
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {temPagamento150 && (
            <div className="bg-sky-50 border border-sky-200 rounded-md p-3 flex items-start gap-2 text-xs text-sky-950">
              <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
              <span>
                <strong>Dica de regra estatutária:</strong> pagamento de <strong>R$ 150,00</strong>{' '}
                pode indicar 2º ano de filiação (50% de desconto na regra ≥ 2024) — confirme o ano de
                filiação antes de salvar.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="cfp-matricula" className="block text-xs font-medium text-slate-700 mb-1">
                Próxima matrícula livre *
              </label>
              <input
                id="cfp-matricula"
                type="text"
                value={matricula}
                onChange={(e) => setMatricula(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="cfp-nome-civil" className="block text-xs font-medium text-slate-700 mb-1">
                Nome civil (provisório se parcial) *
              </label>
              <input
                id="cfp-nome-civil"
                type="text"
                value={nomeCivil}
                onChange={(e) => setNomeCivil(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cfp-nome-lit" className="block text-xs font-medium text-slate-700 mb-1">
                Nome literário
              </label>
              <input
                id="cfp-nome-lit"
                type="text"
                value={nomeLiterario}
                onChange={(e) => setNomeLiterario(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfp-aliases" className="block text-xs font-medium text-slate-700 mb-1">
                Aliases do extrato / planilhas (separados por | ou ,)
              </label>
              <input
                id="cfp-aliases"
                type="text"
                value={aliasesTexto}
                onChange={(e) => setAliasesTexto(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="cfp-datafil" className="block text-xs font-medium text-slate-700 mb-1">
                Data de filiação (provisória)
              </label>
              <input
                id="cfp-datafil"
                type="date"
                value={dataFiliacao}
                onChange={(e) => {
                  const val = e.target.value;
                  setDataFiliacao(val);
                  if (val && /^\d{4}/.test(val)) {
                    const ano = Number(val.slice(0, 4));
                    setAnoFiliacao(String(ano));
                    setRegraAnuidade(ano >= 2024 ? 'NOVO_2024' : 'ANTERIOR_2024');
                  }
                }}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfp-anofil" className="block text-xs font-medium text-slate-700 mb-1">
                Ano de filiação
              </label>
              <input
                id="cfp-anofil"
                type="number"
                min={1950}
                max={2100}
                value={anoFiliacao}
                onChange={(e) => {
                  const val = e.target.value;
                  setAnoFiliacao(val);
                  const ano = val ? Number(val) : null;
                  setRegraAnuidade(ano ? (ano >= 2024 ? 'NOVO_2024' : 'ANTERIOR_2024') : '');
                }}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfp-regra" className="block text-xs font-medium text-slate-700 mb-1">
                Regra de anuidade
              </label>
              <select
                id="cfp-regra"
                value={regraAnuidade}
                onChange={(e) =>
                  setRegraAnuidade(e.target.value as 'NOVO_2024' | 'ANTERIOR_2024' | '')
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="">Sem regra (pendente)</option>
                <option value="NOVO_2024">NOVO_2024 (1º isento, 2º 50%)</option>
                <option value="ANTERIOR_2024">ANTERIOR_2024 (Integral)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="cfp-email" className="block text-xs font-medium text-slate-700 mb-1">
                E-mail (opcional agora)
              </label>
              <input
                id="cfp-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfp-tel" className="block text-xs font-medium text-slate-700 mb-1">
                Telefone (opcional)
              </label>
              <input
                id="cfp-tel"
                type="text"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfp-aniv" className="block text-xs font-medium text-slate-700 mb-1">
                Aniversário DD/MM
              </label>
              <input
                id="cfp-aniv"
                type="text"
                placeholder="DD/MM"
                value={aniversarioDDMM}
                onChange={(e) => setAniversarioDDMM(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label htmlFor="cfp-obs" className="block text-xs font-medium text-slate-700 mb-1">
              Observações / Hipótese cadastral
            </label>
            <textarea
              id="cfp-obs"
              rows={2}
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          {(inicial?.pagamentos || []).length > 0 && (
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                Pagamentos que serão aplicados ao criar a ficha ({inicial!.pagamentos!.length})
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {inicial!.pagamentos!.map((pg, idx) => (
                  <div
                    key={`${pg.idPagamento || pg.lancamentoId || idx}`}
                    className="px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-mono-num font-medium text-slate-800">
                        {formatDateBR(pg.data) || pg.data}
                      </span>
                      {pg.origem && <span className="text-slate-500 ml-2">· {pg.origem}</span>}
                      {pg.documento && (
                        <span className="text-slate-500 ml-2 font-mono-num">
                          doc {pg.documento}
                        </span>
                      )}
                    </div>
                    <span className="font-mono-num font-bold text-[#047857]">
                      {formatBRL(pg.valorCentavos)}
                    </span>
                  </div>
                ))}
              </div>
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
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#047857] text-white rounded-md hover:bg-emerald-800 whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              Criar ficha provisória e aplicar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
