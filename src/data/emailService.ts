import emailjs from '@emailjs/browser';
import { ConfigEntidade, ProvedorEmailTipo } from '../domain/types';
import { auth, salvarDocumentoFirestore } from './firebaseClient';

export interface EmailMessagePayload {
  to: string;
  toName: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
}

export interface EmailSendResult {
  success: boolean;
  provider: ProvedorEmailTipo;
  mode: 'sent' | 'queued_firestore' | 'manual_mailto';
  error?: string;
}

export interface EmailProvider {
  readonly tipo: ProvedorEmailTipo;
  send(payload: EmailMessagePayload): Promise<EmailSendResult>;
}

export function montarRodapeObrigatorioEmail(entidade: ConfigEntidade): string {
  return `\n\n---\n${entidade.nome} (${entidade.sigla}) — CNPJ ${entidade.cnpj}\nContato da Tesouraria: ${entidade.emailTesouraria} | ${entidade.telefoneTesouraria}\nCaso já tenha efetuado o pagamento, desconsidere esta mensagem e envie o comprovante para ${entidade.emailTesouraria}.`;
}

export function converterTextoParaHtmlSimples(texto: string): string {
  const escaped = texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6; max-width: 640px;">${escaped
    .split('\n')
    .map((line) => (line.trim() === '---' ? '<hr style="border:none;border-top:1px solid #cbd5e1;margin:16px 0;" />' : `<p style="margin:0 0 8px 0;">${line || '&nbsp;'}</p>`))
    .join('')}</div>`;
}

/**
 * Adaptador 1: EmailJS (executa no navegador, respeita limite mensal configurável padrão 200/mês)
 */
export class EmailJsProvider implements EmailProvider {
  readonly tipo: ProvedorEmailTipo = 'emailjs';
  constructor(private config: ConfigEntidade) {}

  async send(payload: EmailMessagePayload): Promise<EmailSendResult> {
    const cfg = this.config.emailJsConfig;
    if (!cfg.serviceId || !cfg.templateId || !cfg.publicKey) {
      return {
        success: false,
        provider: 'emailjs',
        mode: 'sent',
        error: 'Configure Service ID, Template ID e Public Key do EmailJS em Configurações.',
      };
    }
    if (cfg.enviosMesAtual >= cfg.limiteMensal) {
      return {
        success: false,
        provider: 'emailjs',
        mode: 'sent',
        error: `Limite mensal do EmailJS atingido (${cfg.enviosMesAtual}/${cfg.limiteMensal}).`,
      };
    }

    try {
      await emailjs.send(
        cfg.serviceId,
        cfg.templateId,
        {
          to_email: payload.to,
          to_name: payload.toName,
          subject: payload.subject,
          message: payload.bodyText,
          message_html: payload.bodyHtml,
          reply_to: this.config.emailTesouraria,
        },
        { publicKey: cfg.publicKey }
      );
      return { success: true, provider: 'emailjs', mode: 'sent' };
    } catch (err) {
      return {
        success: false,
        provider: 'emailjs',
        mode: 'sent',
        error: err instanceof Error ? err.message : 'Erro ao enviar via EmailJS.',
      };
    }
  }
}

/**
 * Adaptador 2: Firebase Extension "Trigger Email from Firestore"
 * Grava documento em mail/{id} com to e message.{subject, html, text}.
 */
export class FirebaseTriggerEmailProvider implements EmailProvider {
  readonly tipo: ProvedorEmailTipo = 'firebase_trigger';

  async send(payload: EmailMessagePayload): Promise<EmailSendResult> {
    if (!auth?.currentUser) {
      return {
        success: false,
        provider: 'firebase_trigger',
        mode: 'queued_firestore',
        error: 'É necessário estar autenticado no Firebase para enfileirar e-mails na coleção mail/.',
      };
    }

    const docId = `mail_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      await salvarDocumentoFirestore('mail', docId, {
        to: payload.to,
        message: {
          subject: payload.subject,
          text: payload.bodyText,
          html: payload.bodyHtml,
        },
        criadoPorUid: auth.currentUser.uid,
        criadoEm: new Date().toISOString(),
      });
      return { success: true, provider: 'firebase_trigger', mode: 'queued_firestore' };
    } catch (err) {
      return {
        success: false,
        provider: 'firebase_trigger',
        mode: 'queued_firestore',
        error: err instanceof Error ? err.message : 'Falha ao gravar em mail/ no Firestore.',
      };
    }
  }
}

/**
 * Adaptador 3: Manual (mailto: / cópia assistida)
 */
export class ManualMailtoProvider implements EmailProvider {
  readonly tipo: ProvedorEmailTipo = 'manual';

  async send(payload: EmailMessagePayload): Promise<EmailSendResult> {
    try {
      const mailtoUrl = `mailto:${encodeURIComponent(payload.to)}?subject=${encodeURIComponent(
        payload.subject
      )}&body=${encodeURIComponent(payload.bodyText)}`;
      const a = document.createElement('a');
      a.href = mailtoUrl;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return { success: true, provider: 'manual', mode: 'manual_mailto' };
    } catch {
      return { success: true, provider: 'manual', mode: 'manual_mailto' };
    }
  }
}

/**
 * Adaptador 4: Apps Script (Gmail UBE-MS) — modo assíncrono via exportação/importação de CSV.
 */
export class AppsScriptExportProvider implements EmailProvider {
  readonly tipo: ProvedorEmailTipo = 'apps_script';

  async send(): Promise<EmailSendResult> {
    return {
      success: false,
      provider: 'apps_script',
      mode: 'manual_mailto',
      error:
        'No modo Apps Script (Gmail UBE), o app não dispara e-mails diretamente: use "Exportar fila para Apps Script" e depois "Importar retorno do Apps Script".',
    };
  }
}

export function createEmailProvider(config: ConfigEntidade): EmailProvider {
  switch (config.provedorEmail) {
    case 'firebase_trigger':
      return new FirebaseTriggerEmailProvider();
    case 'manual':
      return new ManualMailtoProvider();
    case 'apps_script':
      return new AppsScriptExportProvider();
    case 'emailjs':
    default:
      return new EmailJsProvider(config);
  }
}
