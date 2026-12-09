/**
 * Formatação monetária (BRL), datas (America/Campo_Grande), LGPD e normalização.
 */

export const TIMEZONE_UBE = 'America/Campo_Grande';

export function formatBRL(centavos: number): string {
  const safe = Number.isFinite(centavos) ? centavos : 0;
  const reais = safe / 100;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(reais);
}

export function formatDecimalBR(centavos: number): string {
  const safe = Number.isFinite(centavos) ? centavos : 0;
  return (safe / 100).toFixed(2).replace('.', ',');
}

export interface ParsedValorBR {
  centavos: number;
  sinal?: 'C' | 'D';
}

/**
 * Converte strings numéricas brasileiras como "5.759,83", "5.759,83 C", "6,50 D", "-13,00" em centavos (inteiro).
 */
export function parseValorBR(raw: string | number | null | undefined): ParsedValorBR {
  if (typeof raw === 'number') {
    return { centavos: Math.round(raw * 100) };
  }
  if (!raw) return { centavos: 0 };
  let cleaned = String(raw).trim();
  if (!cleaned) return { centavos: 0 };

  let sinal: 'C' | 'D' | undefined;
  const upper = cleaned.toUpperCase();
  if (/\s+C$/.test(upper) || /\dC$/.test(upper)) {
    sinal = 'C';
    cleaned = cleaned.replace(/\s*[cC]$/, '').trim();
  } else if (/\s+D$/.test(upper) || /\dD$/.test(upper)) {
    sinal = 'D';
    cleaned = cleaned.replace(/\s*[dD]$/, '').trim();
  }

  cleaned = cleaned.replace(/R\$/gi, '').replace(/\s+/g, '');
  const isNegative = cleaned.startsWith('-');
  cleaned = cleaned.replace(/^-/, '');

  // Se tiver vírgula, ponto é separador de milhar e vírgula é decimal
  if (cleaned.includes(',')) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    // Ex.: 1.200 (sem decimais, ponto de milhar)
    cleaned = cleaned.replace(/\./g, '');
  }

  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed)) return { centavos: 0, sinal };
  const centavos = Math.round(parsed * 100) * (isNegative ? -1 : 1);
  return { centavos, sinal };
}

export function parseBRLToCentavos(raw: string | number): number {
  return parseValorBR(raw).centavos;
}

/**
 * Retorna a data atual em YYYY-MM-DD no fuso America/Campo_Grande.
 */
export function hojeISO(referenceDate: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE_UBE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(referenceDate);
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return referenceDate.toISOString().slice(0, 10);
  }
}

export function agoraFormatadoBR(referenceDate: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: TIMEZONE_UBE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(referenceDate);
  } catch {
    return referenceDate.toLocaleString('pt-BR');
  }
}

/**
 * Converte YYYY-MM-DD -> DD/MM/AAAA
 */
export function formatDateBR(iso: string | undefined | null): string {
  if (!iso) return '—';
  const trimmed = iso.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return trimmed;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Converte DD/MM/AAAA ou DD/MM/AA ou YYYY-MM-DD para YYYY-MM-DD.
 */
export function parseDateToISO(raw: string | undefined | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  // Corrige digitação comum em planilhas como 29/06.23 ou 01/1123
  const normalized = trimmed.replace(/\./g, '/');
  const dmy4 = normalized.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy4) {
    const d = dmy4[1].padStart(2, '0');
    const m = dmy4[2].padStart(2, '0');
    return `${dmy4[3]}-${m}-${d}`;
  }
  const dmy2 = normalized.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if (dmy2) {
    const d = dmy2[1].padStart(2, '0');
    const m = dmy2[2].padStart(2, '0');
    const yearNum = Number(dmy2[3]);
    const fullYear = yearNum >= 50 ? 1900 + yearNum : 2000 + yearNum;
    return `${fullYear}-${m}-${d}`;
  }
  return '';
}

/**
 * Mascara CPF para não-administradores conforme LGPD (art. 6º, III): ***.456.789-**
 */
export function maskCPF(cpf: string | undefined | null, isAdmin: boolean): string {
  if (!cpf) return '—';
  const digits = cpf.replace(/\D/g, '');
  if (digits.length !== 11) return isAdmin ? cpf : '***.***.***-**';
  if (isAdmin) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
  }
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatPhoneBR(phone: string | undefined): string {
  if (!phone) return '—';
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return phone;
}

export function extractPrimaryWhatsAppDigits(phone: string | undefined): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  // Alguns cadastros possuem 2 telefones concatenados; extrai os últimos 11 dígitos ou primeiros 11 válidos
  if (digits.length >= 11) {
    // Se começar com 679 ou 119 ou 519 etc.
    const mobileMatch = digits.match(/(\d{2}9\d{8})/);
    if (mobileMatch) return `55${mobileMatch[1]}`;
    return `55${digits.slice(-11)}`;
  }
  if (digits.length === 10) return `55${digits}`;
  if (digits.length === 9 && digits.startsWith('9')) return `5567${digits}`;
  return digits ? `55${digits}` : '';
}

export function addMonthsISO(isoDate: string, monthsToAdd: number): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);

  const targetMonthIndex = month + monthsToAdd;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  const safeDay = Math.min(day, lastDayOfTargetMonth);

  return `${targetYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function sanitizeId(raw: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80);
  return cleaned || `id_${Date.now()}`;
}
