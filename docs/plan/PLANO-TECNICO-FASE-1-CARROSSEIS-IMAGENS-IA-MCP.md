# PLANO TÉCNICO: GERAÇÃO DE CARROSSEIS E IMAGENS PROFISSIONAIS COM IA (FASE 1)
## Arquitetura Multi-Tenant Isolada, Seleção de Provedores de Baixo Custo, Consumo de Tokens e Integração com Zernio MCP

> **Documento:** `docs/plan/PLANO-TECNICO-FASE-1-CARROSSEIS-IMAGENS-IA-MCP.md`  
> **Status:** Proposta Arquitetural e Plano de Implementação Passo a Passo (Aguardando Aprovação)  
> **Data:** Novembro de 2026  
> **Ambiente:** SaaS Multi-Tenant CopyMonster (Fork DeepSeek Harness - DSH)  
> **Projetos Envolvidos:** `copymonster-launch` (Frontend/Host/MCP) e `copymonster-dsh-server-login` (Gateway/Orquestrador)  
> **Regra Estrita de Governança:** Nenhuma alteração em código de produção, pacotes protegidos (`packages/core/`, `packages/fs/tool-fs`), banco Supabase ou instâncias em execução deve ser aplicada sem a prévia autorização deste plano.

---

## 1. Sumário Executivo e Diagnóstico de Necessidades

O **CopyMonster** atua como uma plataforma de ponta para geração de conteúdo, copywriting de alta conversão e automação de marketing. Com a integração do **Zernio MCP**, os tenants já contam com a capacidade de publicar posts diretamente nas redes sociais (Instagram, LinkedIn, Facebook, etc.). No entanto, a publicação atual é restrita a conteúdo puramente textual ou imagens genéricas já existentes.

Para transformar o CopyMonster em uma solução completa de criação e publicação automatizada, os usuários precisam criar **carrosséis visuais de alto padrão (estilo editorial / estúdio / Canva Pro)** diretamente pelo chat do agente, com:
1. **Geração e Composição Visual Profissional**: Slides atraentes com identidade visual consistente, tipografia legível e fundos/elementos visuais conceituais de alta qualidade.
2. **Isolamento Estrito por Tenant**: Nenhum tenant pode acessar mídias, sessões, parâmetros ou histórico de geração de outro tenant.
3. **Monetização e Cobrança via Saldo de Tokens**: O custo de infraestrutura de geração de imagens deve ser deduzido diretamente da cota de tokens da assinatura do usuário (plano contratado ou trial).
4. **Publicação Contínua com Zernio MCP**: As mídias geradas devem ser entregues como URLs públicas seguras prontas para consumo imediato pelas ferramentas do Zernio MCP.
5. **Preservação do Fork e Estabilidade do DSH**: Nenhuma ferramenta pode poluir os pacotes nativos do DSH (`packages/core/` ou `packages/fs/tool-fs`), evitando falhas de schema como a ocorrida anteriormente no incidente `unsupported JSON schema: schema.properties.data.items.required`.

---

## 2. Benchmark e Análise de APIs e Modelos de Geração de Imagem

A escolha da API e do modelo de IA define a viabilidade econômica do SaaS. Uma escolha incorreta pode elevar o custo unitário por carrossel a valores proibitivos, destruindo a margem de lucro da assinatura.

### 2.1. Matriz Comparativa de Provedores e Modelos (Novembro 2026)

| Modelo | Provedor / Gateway | Custo por Imagem (1024x1024) | Custo Carrossel (7 slides) | Latência Média | Qualidade Fotográfica / Texturas | Tipografia Embutida | Veredito para o CopyMonster |
|---|---|---|---|---|---|---|---|
| **Flux.1 [schnell]** | **Fal.ai / Together AI** | **$0,0030 - $0,0035** | **~$0,021 (~R$ 0,12)** | **1,2s - 2,0s** | **Excelente (Estúdio/Editorial)** | Média | **Recomendado (Principal / Baixo Custo)** |
| **Flux.1 [dev]** | Fal.ai / Together AI | $0,0250 - $0,0300 | ~$0,175 (~R$ 1,00) | 4,5s - 7,0s | Excepcional (Ultra-realista) | Boa | **Recomendado (Modo Pro / Alta Fidelidade)** |
| **Recraft V3 (red_panda)** | Recraft API / Fal.ai | $0,0400 | ~$0,280 (~R$ 1,60) | 3,0s - 5,0s | Excepcional em Vetor/Design | **Excelente (Perfeita)** | Excelente para ícones e badges vetoriais |
| **Ideogram 2.0 Turbo** | Ideogram API | $0,0400 - $0,0500 | ~$0,315 (~R$ 1,80) | 3,5s - 6,0s | Alta (Estilo Cartaz/Pôster) | Excepcional | Excelente, mas custo 10x superior ao Schnell |
| **OpenAI DALL-E 3** | OpenAI API | $0,0400 (Std) - $0,0800 (HD)| ~$0,280 - $0,560 | 8,0s - 14,0s | Boa (Porém estilizada/plástica) | Fraca (Alucina em PT-BR) | **Inviável para escala (Lento e Caro)** |
| **SDXL Lightning** | Together AI / Fal.ai | $0,0015 - $0,0020 | ~$0,012 (~R$ 0,07) | 0,8s - 1,5s | Média/Boa | Nula | Bom para rascunhos, inferior ao Flux |
| **Midjourney (Unofficial)** | Proxies não oficiais | $0,0500 - $0,1000 | ~$0,500+ | 20s - 40s | Excepcional | Nula | Inviável (Sem API oficial comercial confiável) |

### 2.2. Por que o Flux.1 [schnell] via Fal.ai é o Campeão Econômico?
1. **Margem Bruta Elevada**: Ao custo de **$0,0035 por imagem**, um carrossel completo de 7 slides custa cerca de **$0,024 USD (apenas 13 centavos de real)** para o CopyMonster.
2. **Latência Ultrarrápida (Inferência em 4 passos)**: Retorno em menos de 2 segundos, essencial para uma experiência de chat interativa em que o usuário não quer esperar 1 minuto para ver o carrossel.
3. **Licença Apache 2.0**: Totalmente aberta para uso comercial no SaaS.
4. **Infraestrutura Serverless Fal.ai**:
   - Sem custo fixo de GPU ociosa.
   - Concorrência ilimitada automática (escala para centenas de tenants simultâneos sem gargalo).
   - SDK TypeScript oficial robusto com suporte a upload direto e CDN de entrega rápida.

---

## 3. A Grande Decisão Arquitetural: A Abordagem Híbrida de Carrosséis

### 3.1. A Falácia da "Geração de Carrossel Puramente por Imagem"
Muitos tentam fazer o modelo de difusão (DALL-E, Midjourney, Flux) renderizar o slide inteiro com texto embutido na imagem. **No ambiente profissional de marketing B2B/B2C, isso falha categoricamente por 4 motivos:**
1. **Alucinação Ortográfica em Português**: Modelos de difusão frequentemente erram acentos, pontuação e palavras compostas em português.
2. **Impossibilidade de Edição**: Se o usuário quiser trocar uma única palavra de um slide, precisaria regerar a imagem inteira do zero, alterando todo o fundo visual e consumindo créditos adicionais.
3. **Quebra de Identidade Visual**: Modelos de difusão não respeitam fontes corporativas específicas (ex.: Montserrat, Syne, Inter), cores em formato Hexadecimal exato (`#E5A93C`) ou grid de diagramação.
4. **Legibilidade e Contraste**: O texto gerado por difusão tende a perder nitidez em telas mobile (compressão do Instagram/LinkedIn).

### 3.2. A Solução Campeã: Arquitetura Híbrida (IA Generativa + Motor Headless de Diagramação)

O padrão de mercado utilizado por ferramentas líderes (Canva, Typefully, Taplio, Figma) é a **Composição Híbrida**:

```
+-----------------------------------------------------------------------------------+
|                           FLUXO DE CRIAÇÃO DO CARROSSEL                           |
+-----------------------------------------------------------------------------------+
|                                                                                   |
|  1. AGENTE COPYMONSTER (LLM)                                                      |
|     - Roteiro estratégico (Gancho, Problema, Agitação, Solução, Passos, CTA)      |
|     - Escolha do template visual (Dark/Gold, Minimal, Editorial, Tech, etc.)      |
|     - Geração de prompts especializados para os fundos/elementos de cada slide    |
|                                                                                   |
|                                         |                                         |
|                                         v                                         |
|  2. GERADOR VISUAL IA (Flux.1 Schnell via Fal.ai)                                 |
|     - Gera texturas 3D conceituais, cenários abstratos, fotografias de estúdio    |
|       sem texto poluído, no formato exato 1080x1350 (proporção 4:5 Instagram).    |
|                                                                                   |
|                                         |                                         |
|                                         v                                         |
|  3. MOTOR DE COMPOSIÇÃO HEADLESS (Node.js Satori / SVG / Sharp / Resvg)           |
|     - Injeta a imagem de fundo com overlay de contraste controlado                |
|     - Renderiza tipografia vetorial nítida em alta definição                      |
|     - Aplica paleta de cores da marca do tenant                                   |
|     - Insere numeração de slides ("01 / 07", "02 / 07")                           |
|     - Insere foto de perfil/avatar e @ do tenant (@copymonster)                   |
|     - Exporta PNG/WebP cristalinos de 1080x1350px                                 |
|                                                                                   |
|                                         |                                         |
|                                         v                                         |
|  4. STORAGE SEGREDO MULTI-TENANT (Supabase Storage / R2)                          |
|     - Salva em: /tenants/<tenant_id>/carousels/<carousel_id>/slide_<n>.webp       |
|     - Gera URLs públicas/assinadas seguras                                        |
|                                                                                   |
|                                         |                                         |
|                                         v                                         |
|  5. ENTREGA AO CHAT E INTEGRAÇÃO ZERNIO MCP                                       |
|     - O agente apresenta o carrossel visual interativo no chat                    |
|     - Com a aprovação do usuário, invoca mcp__zernio__post_publish                |
|       com as URLs das imagens e a legenda gerada                                  |
+-----------------------------------------------------------------------------------+
```

---

## 4. Isolamento Multi-Tenant e Modelo de Segurança

Para garantir que o CopyMonster opere com padrão corporativo de segurança:

1. **Identidade Verificada via Contexto de Sessão**:
   - A ferramenta de geração **nunca** aceita `tenant_id` fornecido como parâmetro da LLM.
   - O `tenant_id` é injetado no ambiente de execução da sessão pelo orquestrador (`copymonster-dsh-server-login`) através das variáveis seguras de sessão (`DSH_TENANT_ID`, `DSH_USER_ID`).
2. **Chaves de API Centralizadas e Protegidas**:
   - A chave da Fal.ai (`FAL_KEY`) reside estritamente nas variáveis de ambiente do servidor/orquestrador.
   - Nenhuma chave de API ou credencial do provedor de imagem é enviada para o frontend ou exposta no prompt do modelo.
3. **Segregação de Armazenamento**:
   - As imagens ficam em bucket protegido do Supabase Storage com políticas de RLS atreladas a `auth.uid()` e `tenant_id`.
   - Um tenant jamais tem permissão de listar ou sobrescrever arquivos de outros tenants.

---

## 5. Modelo de Tarifação e Consumo de Tokens da Assinatura

O usuário deseja que a geração de imagens consuma do plano de tokens da sua própria assinatura. 

### 5.1. Regra de Conversão de Tokens
Como o plano do usuário é medido em **Tokens** (ex.: 1.000.000 de tokens no trial ou plano mensal), estabelecemos uma tabela de equivalência que cobre o custo da API com ampla margem de sustentabilidade:

| Operação | Custo Real da API (Fal.ai) | Tokens Cobrados da Assinatura | Margem Bruta Estimada |
|---|---|---|---|
| **1 Imagem Individual (Flux Schnell)** | $0,0035 (~R$ 0,02) | **2.500 tokens** | ~80% |
| **Carrossel Básico (5 slides)** | $0,0175 (~R$ 0,10) | **12.500 tokens** | ~80% |
| **Carrossel Completo (7 slides)** | $0,0245 (~R$ 0,14) | **17.500 tokens** | ~80% |
| **Carrossel Estendido (10 slides)** | $0,0350 (~R$ 0,20) | **25.000 tokens** | ~80% |

*Exemplo Prático:* Em um plano de 500.000 tokens/mês, o cliente pode gerar até 28 carrosséis completos de 7 slides (ou combinar geração de copy e carrosséis). Isso entrega um valor percebido gigantesco para o cliente final e mantém o custo real de infraestrutura abaixo de **R$ 3,90 por mês por usuário ativo**.

### 5.2. Mecanismo Transacional Seguro no Supabase (Sem Débito Fantasma)
Para evitar que o usuário seja cobrado se a API falhar:
1. **Pre-check**: Invoca `check_tenant_quota(tenant_id)` antes de chamar a Fal.ai. Se não houver saldo de tokens ou a assinatura estiver vencida, a operação é bloqueada de imediato com aviso amigável.
2. **Reserva / Débito Atômico**: Invoca a RPC segura `consume_tenant_image_tokens(p_tenant_id, p_tokens, p_job_id)`.
3. **Registro de Auditoria**: Grava um registro na nova tabela `public.tenant_carousel_jobs`.
4. **Reembolso Automático em Falhas**: Se a chamada à API externa sofrer timeout ou rejeição, o MCP dispara imediatamente `refund_tenant_token_usage(p_tenant_id, p_tokens, p_job_id)`, garantindo integridade e confiabilidade.

---

## 6. Arquitetura do Pacote no Ecossistema DSH

Para evitar os erros ocorridos na tentativa anterior (onde `generate-image` foi injetado de forma invasiva no `tool-fs` com schema inválido), a implementação da Fase 1 adota o **Padrão de Pacote MCP Isolado**:

### 6.1. Novo Pacote: `@deepseek-ai/dsh-experimental-carousel-mcp`
- Localização: `packages/experimental/carousel-mcp` em `copymonster-launch`.
- Estrutura idêntica à do já homologado `zernio-mcp`.
- Ferramentas expostas via MCP:
  1. `mcp__carousel__generate_slide_image`: Gera uma imagem/fundo temático via Fal.ai com o formato selecionado (1080x1350 ou 1080x1080).
  2. `mcp__carousel__compose_slide`: Compõe título, subtítulo, texto, avatar, handle do usuário e overlay sobre o fundo gerado.
  3. `mcp__carousel__create_full_carousel`: Executa o fluxo completo (planejamento -> geração dos fundos -> diagramação dos slides -> empacotamento das URLs).
  4. `mcp__carousel__list_templates`: Lista templates prontos (Dark/Gold, Minimalista Clean, Editorial Bold, Startup Tech, etc.).

### 6.2. Provisionamento Automático no Orquestrador
No arquivo `copymonster-dsh-server-login/src/fs/local-user-fs.ts`, o pacote é registrado na constante `MCP_BUNDLES`:

```typescript
const MCP_BUNDLES: readonly McpBundle[] = [
  { bundle: '@deepseek-ai/dsh-experimental-zernio-mcp', rowId: 'zernio-mcp' },
  { bundle: '@deepseek-ai/dsh-experimental-carousel-mcp', rowId: 'carousel-mcp' }, // <-- Novo bundle isolado
  { bundle: '@deepseek-ai/dsh-experimental-sendpulse-mcp', rowId: 'sendpulse-mcp' },
  { bundle: '@deepseek-ai/dsh-experimental-leadlovers-mcp', rowId: 'leadlovers-mcp' },
  { bundle: '@deepseek-ai/dsh-experimental-kiwify-mcp', rowId: 'kiwify-mcp' },
]
```
Desta forma, todo novo tenant (e tenants existentes no restart) recebem a ferramenta automaticamente, sem intervenção manual.

---

## 7. Integração Ponta a Ponta com Zernio MCP

Quando o usuário solicitar no chat:
> *"Crie um carrossel sobre '5 Erros Fatais no Tráfego Pago' e publique no meu Instagram pelo Zernio"*

O agente seguirá a seguinte esteira:
1. **Passo 1 (Copywriting)**: Elabora os textos dos 7 slides utilizando o tom de voz do tenant.
2. **Passo 2 (Verificação de Cotas)**: O MCP valida que o tenant possui tokens disponíveis.
3. **Passo 3 (Geração e Composição)**: Invoca `mcp__carousel__create_full_carousel`, gerando os 7 slides PNG em 1080x1350px.
4. **Passo 4 (Exibição no Chat)**: Apresenta a prévia dos slides no chat para conferência do usuário.
5. **Passo 5 (Publicação Automática)**: Com a aprovação, o agente aciona a ferramenta do Zernio MCP (`mcp__zernio__post_publish`), enviando a lista de URLs públicas das imagens geradas e a legenda com hashtags.

---

## 8. Plano de Ação Passo a Passo para Implementação (Fase 1)

A execução deste plano será dividida em 6 etapas rigorosas e sequenciais:

### Etapa 1: Infraestrutura de Banco e Governança de Tokens (Supabase)
- **Ação 1.1**: Criar migration `063_tenant_carousel_jobs_and_token_billing.sql`.
- **Ação 1.2**: Tabela `tenant_carousel_jobs` para histórico, auditoria, status e métricas de consumo.
- **Ação 1.3**: RPCs `consume_tenant_image_tokens` e `refund_tenant_token_usage` (`SECURITY DEFINER`, search_path restrito, acessível apenas por `service_role` ou chamadas autenticadas do tenant).
- **Ação 1.4**: Testar idempotência e cobertura de testes das RPCs.

### Etapa 2: Motor de Composição Visual Headless
- **Ação 2.1**: Desenvolver módulo de diagramação baseado em `@resvg/resvg-js` e `satori` ou `sharp` em `packages/experimental/carousel-mcp/src/composer/`.
- **Ação 2.2**: Criar catálogo inicial com 4 templates de alta conversão:
  - `dark-gold` (Padrão de prestígio do CopyMonster: fundo escuro, detalhes em ouro `#E5A93C`, tipografia marcante).
  - `clean-minimal` (Fundo claro, tipografia preta sólida, estética moderna).
  - `bold-editorial` (Tipografia display imponente para ganchos virais).
  - `creator-focus` (Foco em autoridade com destaque para foto/avatar e bio do criador).
- **Ação 2.3**: Testes unitários de renderização de imagem para garantir fidelidade em 1080x1350px.

### Etapa 3: Cliente do Provedor de Imagem (Fal.ai / Flux.1 Schnell)
- **Ação 3.1**: Implementar wrapper leve do SDK da Fal.ai em `packages/experimental/carousel-mcp/src/provider/fal.ts`.
- **Ação 3.2**: Configurar fallbacks e tratamento de erros de rede/timeout com retries exponenciais curtos.
- **Ação 3.3**: Sanitização de prompts para garantir conformidade e qualidade estética elevada.

### Etapa 4: Construção do Pacote MCP Isolado
- **Ação 4.1**: Criar a estrutura completa do plugin Cordis em `packages/experimental/carousel-mcp/`.
- **Ação 4.2**: Definir schemas estritamente compatíveis com a DSL do Cordis (evitando recursão `items.required`).
- **Ação 4.3**: Configurar build e empacotamento com `tsdown`.
- **Ação 4.4**: Escrever testes automatizados em Vitest cobrindo registro de ferramentas, chamada e retorno estruturado.

### Etapa 5: Provisionamento no Orquestrador (`copymonster-dsh-server-login`)
- **Ação 5.1**: Adicionar `@deepseek-ai/dsh-experimental-carousel-mcp` ao array `MCP_BUNDLES` em `src/fs/local-user-fs.ts`.
- **Ação 5.2**: Injetar variável segura `FAL_KEY` no ambiente do orquestrador via segredos do sistema.
- **Ação 5.3**: Garantir montagem automática no perfil de novos tenants e backfill nos tenants existentes.

### Etapa 6: Validação Integrada e Homologação E2E
- **Ação 6.1**: Teste isolado em tenant de teste:
  1. Criação de carrossel de 5 slides pelo chat.
  2. Verificação de débito correto de tokens no Supabase (`current_period_tokens_used`).
  3. Verificação da geração dos arquivos no Storage.
  4. Disparo de publicação para Zernio MCP com as mídias geradas.
- **Ação 6.2**: Teste de resiliência: simulação de falha na API externa para verificar estorno imediato dos tokens debitados.
- **Ação 6.3**: Relatório final de homologação para liberação em produção.

---

## 9. Riscos Mapeados e Medidas Preventivas

| Risco | Impacto | Mitigação Arquitetural |
|---|---|---|
| **Quebra de inicialização do DSH** | Crítico | Não tocar em `packages/core/` nem `packages/fs/tool-fs`. Usar exclusivamente pacote experimental isolado (`packages/experimental/carousel-mcp`). |
| **Incompatibilidade de JSON Schema no Cordis** | Alto | Validar os schemas das ferramentas MCP contra a DSL Cordis com testes unitários antes de qualquer deploy. |
| **Consumo descontrolado de custos de API** | Alto | Pre-check obrigatório de saldo de tokens antes da chamada à API externa. Limite máximo de slides por carrossel (teto de 10 slides). |
| **Falha de rede ou timeout na geração de imagem** | Médio | Sistema de reembolso automático de tokens via RPC `refund_tenant_token_usage`. |
| **Vazamento de imagens entre tenants** | Crítico | Isolamento estrito por pastas no Storage (`/tenants/<tenant_id>/...`) com RLS habilitado. |

---

## 10. Conclusão e Próximos Passos

Este plano estabelece as fundações técnicas para transformar o CopyMonster em uma potência de marketing visual automatizado. O custo operacional estimado de **~R$ 0,14 por carrossel** garante margens saudáveis de mais de 80% sobre os tokens debitados dos usuários, enquanto a arquitetura híbrida assegura carrosséis impecáveis, sem erros de português e prontos para publicação via Zernio MCP.

**Aguardando a sua análise e aprovação formal para dar início à Etapa 1.**
