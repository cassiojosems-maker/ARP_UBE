# UBE-MS — Gestão Financeira e Controle de Anuidades

Aplicação web institucional da **União Brasileira de Escritores de Mato Grosso do Sul (UBE-MS)** para controle de anuidades (exercício civil), parcelamentos, livro caixa, conciliação de extratos do Banco do Brasil, Demonstrativo Mensal (DRE) e cobrança manual por e-mail/WhatsApp.

---

## 1. Modo Local e Habilitação do Firebase (Cloud Firestore)

A aplicação já abre pronta para uso em **Modo Local** (`localStorage`), carregada com os arquivos CSV reais da UBE-MS. Para sincronizar em nuvem com múltiplos membros da diretoria:

1. No projeto Firebase já provisionado (`firebase-applet-config.json`), confirme no Firebase Console que **Authentication → Sign-in method → Google** está ativo.
2. As regras de segurança (`firestore.rules`) já restringem o acesso aos usuários autenticados cadastrados na coleção `usuarios/{uid}` com papel `admin`, `tesouraria` ou `consulta` (conselho fiscal).
3. Para publicar atualizações nas regras de segurança:
   ```bash
   firebase deploy --only firestore:rules
   ```
4. **Primeiro acesso (Bootstrap do Administrador):** faça login clicando em **Entrar com Google** na barra superior com a conta administradora inicial (`cassiojosems@gmail.com`). Em seguida, clique em **Migrar dados locais para Firestore** para subir os dados locais em lote.
5. Para incluir outros membros da diretoria ou do conselho fiscal, acesse **Configurações → Usuários (RBAC)** e cadastre o e-mail e o UID de cada conta com o papel correspondente (`admin`, `tesouraria` ou `consulta`).

---

## 2. Configuração do Envio de Cobranças por E-mail

O sistema **nunca envia cobranças automaticamente** — todo disparo é manual e exige seleção, prévia e confirmação. Três provedores são suportados em **Configurações → E-mail & Provedores**:

1. **EmailJS (Padrão — gratuito até 200 e-mails/mês):**
   - Crie uma conta gratuita em `emailjs.com`, conecte o e-mail da tesouraria e crie um template usando as variáveis `{{to_email}}`, `{{to_name}}`, `{{subject}}` e `{{message}}`.
   - Copie **Service ID**, **Template ID** e **Public Key** em **Configurações → E-mail & Provedores**.
   - O aplicativo controla o contador mensal e bloqueia disparos ao atingir o limite de 200/mês.
2. **Firebase Trigger Email (`mail/`):**
   - Instale a extensão oficial `firestore-send-email` no Firebase Console (requer plano Blaze + credenciais SMTP da entidade via Brevo, SendGrid ou Gmail com senha de aplicativo).
3. **Manual (`mailto:`):**
   - Abre o cliente de e-mail instalado no computador com destinatário, assunto e corpo preenchidos.

---

## 3. Ordem Recomendada para Importação de Planilhas CSV

Para importar ou atualizar planilhas manualmente em **Importar / Exportar**:

1. **`associados_limpo.csv`** — Cadastro base de associados (chave primária: `matricula`).
2. **`de_para_nomes_anuidades.csv`** — Vínculos exatos gravados em `aliases` e pendências enviadas à aba **Vínculos Pendentes**.
3. **Anuidades 2024, 2025 e 2026** — Lançamento histórico de pagamentos com alocação automática pela regra **FIFO** (exercício mais antigo primeiro).
4. **Parcelamentos 2024 / 2025** — Acordos históricos de parcelamento.
5. **Extratos Banco do Brasil (2024, 2025, 2026)** — Em **Caixa Geral → Conciliar Extrato BB**, com junção automática de 2 linhas, detecção de duplicidades e classificação assistida.
6. **Opcional: Livro Caixa Histórico 2022 e 2023 (`CAIXA UBE - 2022_*.csv` e `CAIXA UBE - 2023_*.csv`)** — Em **Importar / Exportar → Livro Caixa Histórico (2022 e 2023)**, com upload múltiplo, descarte automático de arquivos de rascunho (`*_Rascunho.csv` e `*_Planilha2.csv`), mapeamento DE → PARA editável, conferência de saldos/encadeamento e revisão humana obrigatória de anomalias de data antes de gravar.

---

## 4. Desenvolvimento Local e Testes

```bash
npm install
npm run dev
npx tsx --test src/domain/anuidadeRules.test.ts src/domain/painelAnalytics.test.ts src/data/csvParsers.test.ts src/data/caixaHistoricoParser.test.ts
npm run build
```
