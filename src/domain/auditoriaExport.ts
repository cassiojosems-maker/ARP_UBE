import { Auditoria } from './types';
import { normalizeName, TIMEZONE_UBE } from './formatters';

export interface FiltrosAuditoria {
  dataInicio?: string; // YYYY-MM-DD
  dataFim?: string; // YYYY-MM-DD
  acao?: string;
  usuario?: string;
  termo?: string; // busca em docId, resumo, refs
}

/**
 * Formata timestamp ISO em dd/mm/aaaa hh:mm no fuso da UBE-MS (America/Campo_Grande).
 */
export function formatarDataHoraBR(iso: string | undefined | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  try {
    const parts = new Intl.DateTimeFormat('pt-BR', {
      timeZone: TIMEZONE_UBE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(dt);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
    return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
  } catch {
    const d = String(dt.getDate()).padStart(2, '0');
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const y = dt.getFullYear();
    const h = String(dt.getHours()).padStart(2, '0');
    const min = String(dt.getMinutes()).padStart(2, '0');
    return `${d}/${m}/${y} ${h}:${min}`;
  }
}

/**
 * Converte data YYYY-MM-DD em data local comparável (YYYY-MM-DD) de um timestamp ISO no fuso America/Campo_Grande.
 */
export function extrairDataISOLocal(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE_UBE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return iso.slice(0, 10);
  }
}

/**
 * Filtra eventos de auditoria por período, ação, usuário e matrícula/documento.
 */
export function filtrarAuditoria(eventos: Auditoria[], filtros: FiltrosAuditoria): Auditoria[] {
  const acaoNorm = (filtros.acao || '').trim().toUpperCase();
  const userNorm = normalizeName(filtros.usuario || '');
  const termoNorm = normalizeName(filtros.termo || '');
  const termoRaw = (filtros.termo || '').trim().toLowerCase();

  return eventos.filter((ev) => {
    const dataLocal = extrairDataISOLocal(ev.quando);
    if (filtros.dataInicio && dataLocal < filtros.dataInicio) return false;
    if (filtros.dataFim && dataLocal > filtros.dataFim) return false;

    if (acaoNorm && acaoNorm !== 'TODAS') {
      if (acaoNorm === 'ESTORNO') {
        if (!ev.acao.toUpperCase().includes('ESTORNO')) return false;
      } else if (ev.acao.toUpperCase() !== acaoNorm) {
        return false;
      }
    }

    if (userNorm) {
      const quemNorm = normalizeName(`${ev.quem || ''} ${ev.uid || ''}`);
      if (!quemNorm.includes(userNorm)) return false;
    }

    if (termoRaw) {
      const alvoRaw = `${ev.docId || ''} ${ev.refs || ''} ${ev.resumo || ''} ${ev.colecao || ''}`.toLowerCase();
      const alvoNorm = normalizeName(alvoRaw);
      if (!alvoRaw.includes(termoRaw) && !alvoNorm.includes(termoNorm)) return false;
    }

    return true;
  });
}

/**
 * Filtra eventos de auditoria pertencentes a uma matrícula específica (busca em docId, refs e resumo).
 */
export function extrairEventosAssociado(eventos: Auditoria[], matricula: string): Auditoria[] {
  const mat = matricula.trim();
  if (!mat) return [];
  const escaped = mat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^a-zA-Z0-9])${escaped}([^a-zA-Z0-9]|$)`, 'i');

  return eventos
    .filter((ev) => {
      const hay = `${ev.docId || ''} ${ev.refs || ''} ${ev.resumo || ''}`;
      return re.test(hay);
    })
    .sort((a, b) => b.quando.localeCompare(a.quando));
}

function escapeCSVCell(val: string | undefined | null): string {
  const s = String(val ?? '');
  if (s.includes(';') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Gera string CSV da auditoria no padrão brasileiro:
 * BOM UTF-8, separador ';', datas dd/mm/aaaa hh:mm.
 */
export function gerarAuditoriaCSV(eventos: Auditoria[]): string {
  const headers = ['Data/Hora', 'Usuário', 'Ação', 'Coleção', 'Documento', 'Referências', 'Resumo'];
  const linhas = [
    headers.map(escapeCSVCell).join(';'),
    ...eventos.map((ev) =>
      [
        formatarDataHoraBR(ev.quando),
        ev.quem || '',
        ev.acao || '',
        ev.colecao || '',
        ev.docId || '',
        ev.refs || '',
        ev.resumo || '',
      ]
        .map(escapeCSVCell)
        .join(';')
    ),
  ];
  return `\uFEFF${linhas.join('\r\n')}`;
}

export function montarRefsAuditoria(parts: {
  matricula?: string;
  anuidadeIds?: string[];
  parcelaIds?: string[];
  lancamentoId?: string;
  creditoId?: string;
  creditoIds?: string[];
  estornoDeId?: string;
}): string {
  const tokens: string[] = [];
  if (parts.matricula) tokens.push(`mat:${parts.matricula}`);
  if (parts.anuidadeIds && parts.anuidadeIds.length > 0) {
    tokens.push(`an:${Array.from(new Set(parts.anuidadeIds)).join(',')}`);
  }
  if (parts.parcelaIds && parts.parcelaIds.length > 0) {
    tokens.push(`parc:${Array.from(new Set(parts.parcelaIds)).join(',')}`);
  }
  if (parts.lancamentoId) tokens.push(`lanc:${parts.lancamentoId}`);
  const creds = [
    ...(parts.creditoId ? [parts.creditoId] : []),
    ...(parts.creditoIds || []),
  ];
  if (creds.length > 0) {
    tokens.push(`cred:${Array.from(new Set(creds)).join(',')}`);
  }
  if (parts.estornoDeId) tokens.push(`orig:${parts.estornoDeId}`);
  return tokens.join(' | ').slice(0, 500);
}
