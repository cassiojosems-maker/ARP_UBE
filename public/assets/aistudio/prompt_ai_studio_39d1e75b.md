Atue como Engenheiro de Software Full-Stack Sênior e Arquiteto de Sistemas Financeiros para organizações da sociedade civil. Crie uma aplicação web completa em React + TypeScript + Tailwind CSS + Lucide Icons + Recharts para **controle de anuidades e gestão financeira da UBE-MS (União Brasileira de Escritores de Mato Grosso do Sul)**, associação cultural sem fins lucrativos com cerca de 100 associados. Persistência em **Firebase (Authentication + Cloud Firestore)**: use a integração nativa do AI Studio ("Enable Firebase") com login Google.

Idioma da interface: português do Brasil. Moeda `R$ 1.234,56`. Datas `DD/MM/AAAA`. Fuso `America/Campo_Grande`.

---

## 0. Conceito central (não negociável)

- A cobrança é **ANUAL**. Não existe mensalidade nem competência mensal. A unidade de cobrança é o **exercício** (ano civil, ex.: 2026).
- Cada associado tem, por exercício, **uma anuidade**, que pode ser quitada em **uma ou várias parcelas**.
- Todo recebimento de parcela gera automaticamente um **lançamento de entrada no caixa geral**. O caixa geral também recebe as demais receitas e as despesas da entidade.
- Toda regra de valor (valor cheio, descontos, vencimento) é **configurável por exercício**, nunca fixa no código.

---

## 1. Dados de origem (arquivos anexados)

Formato comum aos arquivos `Demonstração UBE *.csv`: UTF-8 com BOM, separador `;`, decimal com vírgula (`5.759,83`), cabeçalho NÃO está na linha 1. Trate também o sufixo ` C`/` D` (crédito/débito) nos valores de extrato.

| Arquivo | Conteúdo | Observações de parsing |
|---|---|---|
| `associados_limpo.csv` (anexo, gerado a partir do cadastro) | Cadastro base. Colunas: `matricula; nome_civil; nome_literario; aniversario_ddmm; data_filiacao (AAAA-MM-DD ou vazio); ano_filiacao; regra_anuidade (NOVO_2024 / ANTERIOR_2024 / vazio); endereco; telefone (só dígitos); email; status_inicial; pendencias_cadastro; observacoes` | UTF-8 com BOM, `;`. **Chave primária: `matricula`** (UBE-0001…). Não há CPF no cadastro atual. |
| `de_para_nomes_anuidades.csv` (anexo) | Tabela de ligação entre o nome que aparece nas planilhas de anuidades e a matrícula. Colunas: `nome_na_planilha_anuidades; exercicios; matricula_sugerida; nome_civil_sugerido; confianca (exato/provavel/nao encontrado); conferido_por_cassio` | As planilhas antigas identificam o associado por **nome abreviado ou literário**, sem ID. Só 21 de 62 nomes batem exatamente. A importação histórica deve usar este de-para e mandar para uma fila de "Vínculos pendentes" tudo que não for `exato` ou não estiver conferido. |
| `Demonstração UBE 2024_Anuidades.csv`, `Demonstração UBE 2025_Anuidades  2025.csv`, `Demonstração UBE 2025_Anuidades  2026.csv` | Recebimentos de anuidade por associado e **mês de recebimento** (regime de caixa). Linha 3 = cabeçalho: `nº; nome; Janeiro … Dezembro; Total`. Última linha `TOTAL`. | Valor recebido em um mês NÃO indica a qual exercício se refere (ex.: R$ 600 em março = 2 anuidades). Importar como **pagamentos** e alocar aos exercícios em aberto pela regra FIFO (do mais antigo para o mais novo), com tela de revisão antes de gravar. Ignorar linhas sem nome e a linha `TOTAL`. |
| `Demonstração UBE 2024_Parcelamentos.csv` / `2025_Parcelamentos.csv` | Parcelamentos por associado: bloco com nome, linha `ano; N parcelas; valor total; nº; valor parcela`, depois linhas `nn/NN; data; valor pago; …; valor parcela`. | Usar como modelo da estrutura de parcelas e importar como acordos de parcelamento. |
| `Demonstração UBE 2024_Extratos.csv`, `Demonstração UBE 2025_Extratos 2025.csv`, `Demonstração UBE 2025_Extratos 2026.csv` | Extrato da conta corrente Banco do Brasil. Colunas base: `Dt. balancete; Dt. movimento; Ag. origem; Lote; Histórico; Documento; Valor R$; Saldo`. | Cada lançamento ocupa **duas linhas**: a segunda traz o complemento `DD/MM HH:MM CPF/CNPJ NOME DO PAGADOR`. Juntar as duas. A posição da coluna de classificação (Anuidade, Venda, Tarifa…) muda entre os anos: o importador precisa de mapeamento visual de colunas (DE → PARA) salvo por layout. Extrair CPF/CNPJ e nome do pagador do complemento para sugerir o associado. |
| `Demonstração UBE 2024_Prestação de contas 2024.csv`, `Demonstração UBE 2025_Prestação de contas 2025.csv`, `…2026.csv` | Demonstrativo de Resultados mensal: Saldo Inicial, Receitas por categoria, Despesas por categoria, Resultado, Saldo Final, Aplicações, Conta-Corrente, Saldo em banco, Valor em Caixa, Diferença. | Fonte do **plano de contas** (seção 3.E) e do layout do relatório mensal. Saldo inicial de 2026 = R$ 5.050,58 (usar como saldo de abertura sugerido, editável). |
| `CAIXA UBE - 2023_*.csv` (12 arquivos) | Livro caixa mensal 2023: `DATA; DESCRIÇÃO; FONTE; DÉBITO (R$); CRÉDITO (R$); SALDO (R$)`, cabeçalho na linha 9. | Importação opcional de histórico. |

Ignorar `*_Rascunho.csv` e `*_Planilha2.csv` (rascunhos).

O importador nunca grava direto: sempre mostra prévia, contagem de registros, duplicidades detectadas (mesma data + valor + documento) e pede confirmação.

---

## 2. Regras de negócio da anuidade

Coleção `config/exercicios/{ano}` com: `valorIntegral` (padrão 2026: **R$ 300,00**), `dataVencimento` (padrão 31/03 do exercício, editável), `percentualDesconto2oAno` (padrão 50%), `permiteParcelamento` (true), `maxParcelas` (padrão 10), `chavePix`, `textoCobranca`.

**Regra A: filiados a partir de 2024 (`regra_anuidade = NOVO_2024`)**
- Exercício da filiação: **isento** (valor devido R$ 0,00, status `Isento`).
- Exercício seguinte: **50% de desconto** sobre o valor integral daquele exercício.
- A partir do 3º exercício: valor integral.
- Exemplo: filiado em 2024 → 2024 isento, 2025 R$ 150,00, 2026 R$ 300,00. Filiado em 2026 → 2026 isento, 2027 50%, 2028 integral.

**Regra B: filiados antes de 2024 (`ANTERIOR_2024`) — PREMISSA A CONFIRMAR, deixar parametrizável**
- Valor integral em todos os exercícios a partir de **2024** (`exercicioInicialCobranca = 2024`, configurável).
- Exercícios anteriores a 2024 só entram se houver lançamento manual de débito.

**Sem data de filiação:** não gerar anuidade; listar em "Pendências de cadastro".

**Isenções e categorias:** campo `categoria` (Efetivo, Honorário/Benemérito, Isento por deliberação da diretoria). Isenção por deliberação exige registrar número/data da ata. Associado `Licenciado` ou `Desligado` não gera anuidade a partir da data do status; o débito anterior permanece.

**Geração em lote:** botão "Gerar anuidades do exercício {ano}" cria uma anuidade por associado ativo, aplicando a regra A ou B, sem duplicar (idempotente por `matricula + exercicio`). Mostrar prévia antes.

**Parcelamento:** na anuidade, botão "Parcelar" gera N parcelas (valor dividido, resíduo de centavos na última), vencimentos mensais a partir de uma data escolhida. Permitir parcelar **várias anuidades em atraso num único acordo** (campo `acordoId`). Pagamento sem parcelamento = parcela única.

**Status da anuidade (calculado):** `Isento`, `Quitada`, `Parcial`, `Em aberto` (antes do vencimento), `Vencida` (após o vencimento com saldo > 0). Status da parcela: `Paga`, `A vencer`, `Vencida`, `Cancelada`.

**Multa/juros:** não aplicar por padrão (configurável, desligado). Desconto pontual só com justificativa.

**Inadimplente** = associado ativo com saldo > 0 em qualquer anuidade vencida (exercício corrente ou anteriores).

---

## 3. Modelo de dados (Firestore)

- `associados/{matricula}`: nomeCivil, nomeLiterario, aniversarioDDMM, dataFiliacao, anoFiliacao, regraAnuidade, categoria, status (`Ativo`/`Licenciado`/`Desligado`/`A confirmar`), email, telefone, endereco, cpf (opcional, ver LGPD), aliases[] (nomes usados em planilhas e extratos), observacoes, criadoEm, atualizadoEm.
- `anuidades/{matricula}_{exercicio}`: matricula, nomeLiterario (desnormalizado), exercicio, valorIntegral, percentualDesconto, motivoDesconto (Isenção 1º ano / 50% 2º ano / Deliberação), valorDevido, valorPago, saldo, dataVencimento, status, acordoId.
- `parcelas/{id}`: anuidadeId, matricula, exercicio, numero, totalParcelas, vencimento, valor, valorPago, dataPagamento, formaPagamento (PIX, Dinheiro, Transferência, Boleto), status, lancamentoCaixaId.
- `lancamentos/{id}` (caixa geral): data, tipo (`Entrada`/`Saída`/`Transferência`), conta (`Conta Corrente BB`, `Aplicação BB RF Simples Ágil`, `Caixa em espécie`), categoria (plano de contas), centroCusto (`Institucional` ou o nome do projeto, ex. `Termo de Fomento - 38ª Noite da Poesia`), historico, documento, cpfCnpjContraparte, nomeContraparte, valor (sempre positivo), parcelaId (se for anuidade), comprovanteUrl, conciliado (bool), origem (`Manual`/`Import extrato`/`Baixa de parcela`).
- `planoContas/{id}`: nome, grupo (Receita/Despesa), ativo. Carga inicial:
  - **Receitas:** Anuidade; Contribuições e Doações; Camisetas e Bags; Venda de livros e Piúna; Feiras e Festivais; Reembolsos - Eventos e Projetos; Receitas Financ. - Aplicações.
  - **Despesas:** Serviços de Editoração e Design; Confecção - camisetas e bags; Lanches e Coffee Break; Tarifas bancárias; Contador; Domínio - Site - Provedores; Gráfica e Impressões Digitais; Certificado Digital; Ajuda de custo - eventos; Material de Expediente/Oficinas; Cachês - eventos e palestras; Marketing; Tributos e taxas públicas; Homenagens; Móveis e Equipamentos; Sonorização de Eventos; Produção de Eventos; Cartório; Correios; Passagens aéreas; Coroas de Flores; Transporte - Fretes.
- `cobrancas/{id}`: data, usuario, exercicios cobrados, lista de destinatários (matrícula, e-mail, valor), status por destinatário (enviado/falhou/sem e-mail), provedor usado.
- `auditoria/{id}`: quem, quando, ação, coleção, docId, antes/depois. Gravar em toda criação, edição, exclusão, importação, baixa e envio de e-mail.
- `usuarios/{uid}`: email, papel (`admin`, `tesouraria`, `consulta`).

Valores monetários em **centavos (inteiro)** no banco; formatar só na interface.

---

## 4. Módulos

### A. Painel (tela inicial), filtro por exercício
- Cards: Previsto no exercício; Recebido no exercício; Saldo a receber (exercício corrente); Dívida de exercícios anteriores; % de associados adimplentes; Isentos no exercício; Saldo atual de caixa (conta + aplicação + espécie).
- Gráficos: arrecadação de anuidades por exercício (previsto × recebido, 2024 em diante); receitas × despesas mês a mês do exercício; distribuição por status de anuidade.
- Lista "Maiores débitos": top 10 por saldo acumulado, com botões Registrar pagamento, Ver ficha, Copiar mensagem de WhatsApp.

### B. Associados
- Tabela com busca por nome civil, nome literário, matrícula ou e-mail; filtros por status, categoria, regra, situação (adimplente/inadimplente).
- Formulário de cadastro e edição. Ao salvar com data de filiação nova, recalcular anuidades futuras (nunca alterar anuidade já paga).
- Painel "Pendências de cadastro": sem e-mail, sem data de filiação, status a confirmar, vínculos de nome pendentes.

### C. Ficha financeira individual (exportável em PDF)
- Cabeçalho: dados da UBE-MS (nome, CNPJ, endereço, editáveis em Configurações) e do associado (matrícula, nome civil, nome literário, data de filiação, regra, status). Exibir **só os dados necessários**; telefone e endereço não aparecem na ficha.
- Tabela por exercício: valor integral, desconto e motivo, valor devido, valor pago, saldo, status.
- Detalhe de parcelas e pagamentos (data, forma, valor, documento).
- Rodapé: total em aberto, chave PIX, data/hora de emissão, usuário emissor.
- Botões: Exportar PDF (jsPDF + jspdf-autotable, A4, nome do arquivo `Ficha_{matricula}_{AAAA-MM-DD}.pdf`), Imprimir, Gerar declaração de quitação (só se saldo = 0).

### D. Anuidades e baixa de pagamentos
- Visão por exercício: todos os associados com valor devido, pago, saldo e status; filtros.
- "Gerar anuidades do exercício" (seção 2).
- "Registrar pagamento": escolher associado, valor, data, forma, conta de destino; o sistema sugere alocação FIFO nas parcelas/anuidades abertas e permite ajustar antes de confirmar. Gera o lançamento de caixa e o **recibo em PDF** numerado sequencialmente por exercício.
- "Parcelar" e "Acordo de parcelamento" (seção 2).
- Estorno de pagamento com motivo, sem apagar o registro (gera lançamento inverso).

### E. Caixa geral (entradas e saídas)
- Livro caixa com filtros por período, conta, categoria, centro de custo; inclusão manual de entradas e saídas com anexo de comprovante (opcional).
- **Importar extrato BB** (seção 1): após importar, tela de conciliação que sugere: créditos com complemento que bate com associado → "Anuidade" vinculada à matrícula; tarifas → "Tarifas bancárias"; aplicação/resgate → transferência entre contas (não é receita nem despesa).
- **Demonstrativo de Resultados mensal** no mesmo layout das abas "Prestação de contas": Saldo inicial, Receitas por categoria, Total de receitas, Despesas por categoria, Total de despesas, Resultado, Saldo final, Saldo em banco (conta + aplicação), Valor em caixa, **Diferença** (deve ser zero; destacar em vermelho se não for). Colunas Jan–Dez + Total. Exportar CSV (`;`, decimal vírgula, UTF-8 com BOM) e PDF.
- **Recursos de projetos com termo de fomento ficam segregados** por centro de custo e conta própria, sem misturar com o caixa institucional (Lei 13.019/2014, art. 51: recursos movimentados em conta bancária específica). Relatório por centro de custo.

### F. Cobrança por e-mail (só sob comando do usuário)
- Nunca enviar automaticamente, nunca agendar.
- Fluxo em 4 passos:
  1. **Selecionar:** exercício de referência (padrão: corrente) e opção "incluir exercícios anteriores" (padrão: sim). O sistema lista inadimplentes com saldo por exercício. Associados sem e-mail vão para lista separada com botão de WhatsApp.
  2. **Prévia:** template editável com variáveis `{{nome_literario}}`, `{{exercicios}}`, `{{valor_total}}`, `{{detalhe_por_exercicio}}`, `{{chave_pix}}`, `{{prazo}}`. Mostrar o e-mail renderizado de cada destinatário; permitir desmarcar pessoas.
  3. **Teste:** botão "Enviar teste para mim".
  4. **Confirmar:** modal "Enviar N e-mails?" com contagem; envio sequencial com **1 envio por segundo**, barra de progresso, registro em `cobrancas` e na auditoria; falhas ficam para reenvio.
- Trava: impedir nova cobrança ao mesmo associado em menos de 15 dias (configurável), com aviso.
- **Camada de envio com interface `EmailProvider`** e três adaptadores selecionáveis em Configurações:
  1. **EmailJS** (padrão): roda no navegador, chaves em Configurações. Exibir o contador de envios do mês e bloquear ao atingir o limite configurado (padrão 200/mês, limite do plano gratuito).
  2. **Firebase Extension "Trigger Email from Firestore"**: o app só grava documentos em `mail/{id}` (`to`, `message.subject`, `message.html`); a extensão envia via SMTP. Documentar que isso exige plano Blaze e um SMTP (ex.: Brevo, SendGrid ou Gmail com senha de app).
  3. **mailto/cópia manual**: abre o cliente de e-mail com destinatário, assunto e corpo preenchidos, um por vez, e marca como "enviado manualmente".
- Rodapé obrigatório do e-mail: identificação da UBE-MS, contato da tesouraria e frase "Caso já tenha efetuado o pagamento, desconsidere esta mensagem e envie o comprovante para…".

### G. Importar / Exportar
- Importadores da seção 1 com mapeamento DE → PARA, prévia, detecção de duplicidade e relatório do que foi importado.
- Fila "Vínculos pendentes": nome da planilha/extrato → selecionar associado; ao confirmar, gravar em `aliases` para os próximos imports.
- Exportar: associados (CSV), anuidades por exercício (CSV), livro caixa (CSV), demonstrativo mensal (CSV/PDF), relação de inadimplentes (CSV/PDF).
- Backup completo em JSON (somente `admin`).

### H. Configurações
- Dados da entidade, parâmetros por exercício (seção 2), plano de contas, contas bancárias e saldos de abertura, centros de custo, usuários e papéis, provedor de e-mail, templates.

---

## 5. Segurança e LGPD (Lei 13.709/2018)

- **Base legal** registrada em Configurações e exibida na política interna: tratamento de nome, contato e dados financeiros para a gestão do vínculo associativo e cobrança da anuidade (art. 7º, V, procedimentos relacionados a contrato/vínculo do qual o titular é parte); aniversário e endereço para comunicação institucional (art. 7º, IX, legítimo interesse, com opção de oposição).
- **Minimização (art. 6º, III):** CPF é opcional; se preenchido, exibir mascarado (`***.456.789-**`) para quem não for `admin`. Não exportar CPF, telefone ou endereço em relatórios de cobrança.
- **Controle de acesso (art. 46):** login Google; acesso só para e-mails cadastrados em `usuarios` com papel. `consulta` só lê; `tesouraria` lê e escreve; `admin` gerencia usuários, configurações e backup.
- **firestore.rules:** negar tudo por padrão; permitir leitura/escrita apenas a `request.auth.uid` presente em `usuarios` com o papel adequado; `auditoria` somente criação (sem update/delete); validar tipos e campos obrigatórios.
- **Registro das operações (art. 37):** coleção `auditoria`.
- **Direitos do titular (art. 18):** botão "Exportar dados do associado" (JSON/PDF) e "Anonimizar" para desligados, preservando os registros financeiros (o financeiro precisa ser mantido para prestação de contas).
- Nenhum dado pessoal em `console.log`, em URL ou em ferramentas de analytics.

---

## 6. Modo local

Enquanto o Firebase não estiver habilitado, o app funciona com `localStorage` e os CSVs importados, com faixa discreta no topo: "Modo local: os dados ficam só neste navegador. Habilite o Firebase para salvar na nuvem." Botão para migrar os dados locais para o Firestore quando ele estiver ativo.

---

## 7. Interface

- Visual institucional: azul-marinho como cor principal, verde-esmeralda para valores pagos, âmbar para "Em aberto", vermelho suave para "Vencida".
- Menu lateral fixo: Painel · Associados · Anuidades · Caixa · Cobrança · Importar/Exportar · Configurações.
- Tabelas com ordenação, paginação e exportação; layout responsivo (uso no celular na reunião da diretoria).
- Toda ação destrutiva (excluir, estornar, enviar e-mails, importar) pede confirmação.

---

## 8. Qualidade

- Código modular: `domain/` (regras de anuidade, cálculo de status, alocação FIFO, formatação de moeda) separado de `ui/` e `data/`.
- Testes unitários (Vitest) das regras: isenção 1º ano, 50% 2º ano, integral 3º ano, regra B, parcelamento com resíduo de centavos, alocação FIFO, status vencido.
- README curto: como habilitar o Firebase, publicar as `firestore.rules`, cadastrar o primeiro `admin`, configurar o EmailJS, importar os CSVs na ordem (1. associados, 2. de-para, 3. anuidades, 4. parcelamentos, 5. extratos).
