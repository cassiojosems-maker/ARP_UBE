import React from 'react';
import { StatusAnuidade, StatusAssociado, StatusParcela } from '../../domain/types';

/**
 * Indicador semântico limpo sem pílulas ou cápsulas (Zero-Pill Discipline).
 * Sempre combina cor semântica de alto contraste com rótulo textual explícito.
 */
export const StatusAnuidadeLabel: React.FC<{ status: StatusAnuidade }> = ({ status }) => {
  const styles: Record<StatusAnuidade, string> = {
    Quitada: 'text-emerald-700 font-semibold',
    Isento: 'text-slate-500 font-medium',
    Parcial: 'text-amber-700 font-semibold',
    'Em aberto': 'text-amber-700 font-medium',
    Vencida: 'text-red-700 font-semibold',
  };
  return <span className={`text-xs whitespace-nowrap ${styles[status]}`}>{status}</span>;
};

export const StatusParcelaLabel: React.FC<{ status: StatusParcela }> = ({ status }) => {
  const styles: Record<StatusParcela, string> = {
    Paga: 'text-emerald-700 font-semibold',
    'A vencer': 'text-amber-700 font-medium',
    Vencida: 'text-red-700 font-semibold',
    Cancelada: 'text-slate-400 line-through',
  };
  return <span className={`text-xs whitespace-nowrap ${styles[status]}`}>{status}</span>;
};

export const StatusAssociadoLabel: React.FC<{ status: StatusAssociado }> = ({ status }) => {
  const styles: Record<StatusAssociado, string> = {
    Ativo: 'text-emerald-700 font-medium',
    Licenciado: 'text-amber-700 font-medium',
    Desligado: 'text-slate-500 font-medium',
    'A confirmar': 'text-red-700 font-medium',
  };
  return <span className={`text-xs whitespace-nowrap ${styles[status]}`}>{status}</span>;
};
