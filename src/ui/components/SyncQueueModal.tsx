import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useAppStore } from '../../data/store';
import { MAX_AUTO_TENTATIVAS, SyncQueueItem } from '../../data/syncQueue';
import { formatarDataHoraBR } from '../../domain/auditoriaExport';
import { hojeISO } from '../../domain/formatters';
import { ConfirmDialog } from './ConfirmDialog';

interface SyncQueueModalProps {
  open: boolean;
  onClose: () => void;
}

export const SyncQueueModal: React.FC<SyncQueueModalProps> = ({ open, onClose }) => {
  const {
    syncQueueItems,
    syncStatus,
    isAdmin,
    reenviarTodosSync,
    reenviarItemSync,
    descartarItemSync,
    exportarPendenciasSyncJSON,
  } = useAppStore();

  const [enviandoTodos, setEnviandoTodos] = useState(false);
  const [enviandoId, setEnviandoId] = useState<string | null>(null);
  const [descartarAlvo, setDescartarAlvo] = useState<SyncQueueItem | null>(null);

  if (!open) return null;

  const handleReenviarTodos = async () => {
    setEnviandoTodos(true);
    try {
      await reenviarTodosSync();
    } finally {
      setEnviandoTodos(false);
    }
  };

  const handleReenviarUm = async (id: string) => {
    setEnviandoId(id);
    try {
      await reenviarItemSync(id);
    } finally {
      setEnviandoId(null);
    }
  };

  const handleExportarJson = () => {
    const json = exportarPendenciasSyncJSON();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Pendencias_Sync_Firestore_${hojeISO()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-queue-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        {/* Cabeçalho */}
        <div className="bg-[#0F2744] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div>
            <h2 id="sync-queue-modal-title" className="text-base font-bold">
              Fila de Sincronização com a Nuvem (Firestore)
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Gravações, exclusões e auditoria ficam salvas localmente até o servidor confirmar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel de sincronização"
            className="text-slate-300 hover:text-white p-1 rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de resumo e ações */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs">
            {syncStatus.status === 'sincronizado' && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#047857]">
                <CheckCircle2 className="w-4 h-4" />
                Nenhuma pendência na fila
              </span>
            )}
            {syncStatus.pendentes > 0 && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#B45309]">
                <Clock className="w-4 h-4" />
                {syncStatus.pendentes} pendente(s) em retentativa automática
              </span>
            )}
            {syncStatus.comErro > 0 && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#B91C1C]">
                <AlertTriangle className="w-4 h-4" />
                {syncStatus.comErro} parado(s) com erro (aguardando ação manual)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncQueueItems.length === 0 || enviandoTodos}
              onClick={() => void handleReenviarTodos()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F2744] rounded-md hover:bg-[#193B63] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${enviandoTodos ? 'animate-spin' : ''}`} />
              Reenviar todos
            </button>
            <button
              type="button"
              onClick={handleExportarJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar pendências (JSON)
            </button>
          </div>
        </div>

        {/* Lista de itens */}
        <div className="p-5 overflow-y-auto flex-1">
          {syncQueueItems.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Todas as operações foram confirmadas pelo Cloud Firestore.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Coleção / Documento</th>
                    <th className="px-3 py-2.5">Operação</th>
                    <th className="px-3 py-2.5">Erro</th>
                    <th className="px-3 py-2.5 text-center">Tentativas</th>
                    <th className="px-3 py-2.5">Horário</th>
                    <th className="px-3 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {syncQueueItems.map((item) => (
                    <tr
                      key={item.id}
                      className={item.parado ? 'bg-red-50/50' : 'hover:bg-slate-50'}
                    >
                      <td className="px-3 py-2.5 font-mono-num">
                        <div className="font-semibold text-slate-900">{item.colecao}</div>
                        <div className="text-[11px] text-slate-600 break-all">{item.docId}</div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="font-medium text-slate-700">
                          {item.operacao === 'delete'
                            ? 'Exclusão'
                            : item.operacao === 'create_if_absent'
                            ? 'Criar se ausente'
                            : 'Gravação'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 max-w-xs">
                        <span
                          className={
                            item.parado ? 'text-[#B91C1C] font-medium' : 'text-slate-700'
                          }
                        >
                          {item.ultimoErro || 'Aguardando envio...'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono-num whitespace-nowrap">
                        <span
                          className={
                            item.parado ? 'font-bold text-[#B91C1C]' : 'text-slate-700'
                          }
                        >
                          {item.tentativas}/{MAX_AUTO_TENTATIVAS}
                        </span>
                        {item.parado && (
                          <div className="text-[10px] text-[#B91C1C] font-semibold">Parado</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono-num text-slate-600 whitespace-nowrap">
                        <div>{formatarDataHoraBR(item.criadoEm)}</div>
                        {item.ultimaTentativaEm && (
                          <div className="text-[10px] text-slate-400">
                            Últ.: {formatarDataHoraBR(item.ultimaTentativaEm)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={enviandoId === item.id || enviandoTodos}
                            onClick={() => void handleReenviarUm(item.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#0F2744] bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${enviandoId === item.id ? 'animate-spin' : ''}`}
                            />
                            Reenviar este
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setDescartarAlvo(item)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#B91C1C] bg-white border border-red-200 rounded hover:bg-red-50"
                            >
                              <Trash2 className="w-3 h-3" />
                              Descartar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {isAdmin && (
        <ConfirmDialog
          open={Boolean(descartarAlvo)}
          title="Descartar pendência de sincronização?"
          description={
            descartarAlvo
              ? `O item ${descartarAlvo.colecao}/${descartarAlvo.docId} será removido da fila sem ser gravado na nuvem. Esta ação ficará registrada na trilha de auditoria.`
              : ''
          }
          confirmLabel="Confirmar descarte"
          variant="danger"
          onCancel={() => setDescartarAlvo(null)}
          onConfirm={() => {
            if (descartarAlvo) {
              descartarItemSync(descartarAlvo.id);
              setDescartarAlvo(null);
            }
          }}
        />
      )}
    </div>
  );
};
