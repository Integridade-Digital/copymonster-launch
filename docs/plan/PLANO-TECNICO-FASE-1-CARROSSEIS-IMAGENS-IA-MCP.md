# PLANO TÉCNICO: GERAÇÃO DE CARROSSEIS E IMAGENS PROFISSIONAIS COM IA (FASE 1)
## Arquitetura Multi-Tenant Isolada, Suporte a Fal.ai & OpenRouter, Roteamento Centralizado no Admin e Integração Social Agnóstica

> **Documento:** `docs/plan/PLANO-TECNICO-FASE-1-CARROSSEIS-IMAGENS-IA-MCP.md`  
> **Status:** Proposta Arquitetural Atualizada e Plano Passo a Passo (Aguardando Aprovação)  
> **Data:** Novembro de 2026 (Revisão 2)  
> **Ambiente:** SaaS Multi-Tenant CopyMonster (Fork DeepSeek Harness - DSH)  
> **Projetos Envolvidos:** `copymonster-launch` (Frontend/Host/MCP) e `copymonster-dsh-server-login` (Gateway/Orquestrador)  
> **Regra Estrita de Governança:** Nenhuma alteração em código de produção, pacotes protegidos (`packages/core/`, `packages/fs/tool-fs`), banco Supabase ou instâncias em execução deve ser aplicada sem a prévia autorização deste plano.

---

## 1. Sumário Executivo e Diagnóstico de Necessidades

O **CopyMonster** atua como uma plataforma de ponta para geração de conteúdo, copywriting de alta conversão e automação de marketing. Para transformar o CopyMonster em uma solução completa de criação visual automatizada, os usuários precisam criar **carrosséis visuais de alto padrão (estilo editorial / estúdio / Canva Pro)** diretamente pelo chat do agente, com:

1. **Geração e Composição Visual Profissional**: Slides atraentes com identidade visual consistente, tipografia nítida e fundos/elementos visuais conceituais de alta qualidade.
2. **Isolamento Estrito por Tenant**: Nenhum tenant pode acessar mídias, sessões, parâmetros ou histórico de geração de outro tenant.
3. **Monetização e Cobrança via Saldo de Tokens**: O custo de infraestrutura de geração de imagens deve ser deduzido diretamente da cota de tokens da assinatura do usuário (plano contratado ou trial).
4. **Arquitetura Social 100% Flexível e Agnóstica**: O motor de carrossel gera mídias e metadados padronizados. O agente aciona naturalmente qualquer conector social ativo no tenant (Zernio MCP, Buffer, Ayrshare, Zapier ou download direto), **sem nenhum acoplamento rígido**.
5. **Gerenciamento Centralizado no Admin ("Provider Routing")**: O Admin define a rota de geração de imagem (provedor, modelo, credencial) em uma nova seção de **"Provider routing"** em `Settings > Models`. Zero necessidade de alternar chaves manualmente ou mexer em perfis individuais de tenants.
6. **Preservação do Fork e Estabilidade do DSH**: Nenhuma ferramenta pode poluir os pacotes nativos do DSH (`packages/core/` ou `packages/fs/tool-fs`), evitando falhas de schema como a ocorrida anteriormente no incidente `unsupported JSON schema: schema.properties.data.items.required`.

---

## 2. Benchmark e Análise de APIs: Fal.ai vs. OpenRouter vs. Outros

O CopyMonster já utiliza o **OpenRouter** para roteamento de LLMs. A inclusão da geração de imagem traz duas rotas estratégicas principais:

### 2.1. Matriz Comparativa de Provedores e Modelos (Novembro 2026)

| Modelo | Provedor / Gateway | Custo por Imagem (1024x1024) | Custo Carrossel (7 slides) | Latência Média | Qualidade Fotográfica / Texturas | Vantagem Estratégica para o CopyMonster |
|---|---|---|---|---|---|---|
| **Flux.1 [schnell]** | **Fal.ai** | **$0,0030 - $0,0035** | **~$0,021 (~R$ 0,12)** | **1,2s - 2,0s** | **Excelente (Estúdio/Editorial)** | **Menor custo absoluto do mercado, inferência em 4 passos e altíssima margem.** |
| **Flux 3 Image Klein** | **OpenRouter** | **$0,0080** | **~$0,056 (~R$ 0,31)** | **2,0s - 3,5s** | **Muito Boa (BFL oficial)** | **Unificação total de faturas e saldo na conta OpenRouter já existente.** |
| **Flux 3 Image (Full)**| **OpenRouter** | $0,0410 | ~$0,287 (~R$ 1,60) | 5,0s - 8,0s | Excepcional (Frontier) | Alta fidelidade, porém 5x mais caro que o Klein. |
| **Flux.1 [dev]** | Fal.ai / Together | $0,0250 - $0,0300 | ~$0,175 (~R$ 1,00) | 4,5s - 7,0s | Excepcional (Ultra-detalhe) | Excelente para o "Modo Pro" / capas de alta densidade. |
| **Recraft V3 (red_panda)**| Recraft / Fal.ai | $0,0400 | ~$0,280 (~R$ 1,60) | 3,0s - 5,0s | Excepcional em Vetor | Perfeito para logotipos, ícones 3D e assets vetoriais. |
| **OpenAI DALL-E 3** | OpenAI API | $0,0400 - $0,0800 | ~$0,280 - $0,560 | 8,0s - 14,0s | Estilizada / Plástica | Inviável para escala (lento, caro e alucina texto em PT). |

### 2.2. A Rota OpenRouter para Imagens
O OpenRouter disponibiliza uma API unificada para geração de imagens (`https://openrouter.ai/api/v1/images/generations`).
- **Prós**: O Admin **não precisa cadastrar novo cartão ou gerenciar outra conta na Fal.ai** se desejar começar de imediato com a chave `OPENROUTER_API_KEY` que o CopyMonster já possui.
- **Contras**: Custo por imagem ligeiramente maior que o endpoint direto da Fal.ai ($0,0080 no OpenRouter vs $0,0035 na Fal.ai).
- **Decisão Recomendada**: Suportar **ambos** de forma modular através do Provider Routing do Admin! O Admin pode iniciar com OpenRouter usando a chave que já possui e, para maximizar margens em escala, conectar a Fal.ai com 1 clique no painel.

---

## 3. Gestão Centralizada de APIs em "Settings" > "Models" > "Provider Routing"

### 3.1. Como Evitar Qualquer Alternância Manual
O Admin **não deve e não precisará** alternar chaves manualmente para que os tenants gerem carrosséis.

A arquitetura do CopyMonster já possui a infraestrutura de **Provider Routing** centralizado (`Settings > Models > Provider routing`), controlado pelo componente `PlatformRoutingCard.tsx` e persistido via `model-mask` na tabela `platform_model_routing` do Supabase.

### 3.2. Expansão do "Provider Routing" com Novo Campo: "Image & Design Model Routing"
Adicionamos ao card de Provider Routing do Admin uma seção dedicada exclusivamente a modelos visuais:

```
+----------------------------------------------------------------------------------+
|                   SETTINGS > MODELS > PROVIDER ROUTING (ADMIN)                   |
+----------------------------------------------------------------------------------+
|                                                                                  |
| [X] Chat & Completion Routing (LLM)                                              |
|     Primary Provider: [ OpenRouter        v ]  Model: [ deepseek/deepseek-chat v ] |
|     Fallback Provider: [ DeepSeek Official v ]  Model: [ deepseek-chat          v ] |
|     Failover Policy:   [ Ativado          v ]                                    |
|                                                                                  |
| -------------------------------------------------------------------------------- |
|                                                                                  |
| [X] Image & Design Model Routing (NOVO CAMPO)                                    |
|     Image Provider:    [ Fal.ai (ou OpenRouter)  v ]                             |
|     Image Model:       [ fal-ai/flux/schnell    v ]  (ou flux-3-image-klein)    |
|     Credential Source: [ Use Platform Key (ou Herdar OpenRouter) v ]             |
|                                                                                  |
|     [ Salvar Roteamento da Plataforma ]                                          |
+----------------------------------------------------------------------------------+
```

### 3.3. Propagação Transparente para Todos os Tenants
1. **Configuração Única no Admin**: O Admin salva o provedor e modelo de imagem uma única vez no painel.
2. **Propagação Automática via Orquestrador**: O orquestrador (`copymonster-dsh-server-login`) consulta `/api/internal/platform-model-routing` (assinado via HMAC SHA-256) e injeta a política ativa no runtime.
3. **Consumo no Carousel MCP**: O MCP de carrossel consulta a rota da plataforma:
   - Se o Admin definiu `fal.ai`, utiliza o client da Fal.ai com a chave master.
   - Se definiu `openrouter`, utiliza a rota `/api/v1/images/generations` do OpenRouter com a chave master existente.
4. **Isolamento Total**: O tenant nunca enxerga a chave de API real, não tem acesso a rotas de outros provedores e não precisa configurar nada para começar a gerar imagens.

---

## 4. Arquitetura Flexível e Agnóstica para Redes Sociais (Sem Acoplamento ao Zernio)

O usuário destacou com precisão cirúrgica: **o CopyMonster não pode ficar engessado ao Zernio MCP**.

### 4.1. Princípio da Separação de Responsabilidades (SRP)
- **O Carousel MCP** tem uma única missão: **Criar o conteúdo visual de excelência** (roteiro, geração de fundos por IA, diagramação headless dos slides em 1080x1350px, exportação PNG/WebP, upload para storage isolado e retorno dos links públicos).
- **O Publicador Social** é uma ferramenta externa e intercambiável, conectada pelo próprio usuário ou tenant conforme sua preferência.

### 4.2. Fluxo de Publicação Aberto e Natural
Quando o Carousel MCP conclui um carrossel, ele entrega um payload universal e padronizado:

```json
{
  "carousel_id": "car_982341",
  "slide_count": 7,
  "slides": [
    { "index": 1, "url": "https://storage.copymonster.co/.../slide_1.webp", "type": "cover" },
    { "index": 2, "url": "https://storage.copymonster.co/.../slide_2.webp", "type": "content" }
  ],
  "caption": "5 Erros fatais no tráfego pago que destroem o seu ROI... #marketing #trafego",
  "recommended_platforms": ["instagram", "linkedin", "facebook"]
}
```

A partir desse retorno padronizado, o Agente CopyMonster age com total liberdade no chat:
1. **Se o tenant tiver o Zernio MCP conectado**: O agente pergunta: *"Deseja que eu publique diretamente pelo Zernio no Instagram e LinkedIn?"* e aciona o Zernio.
2. **Se o tenant tiver outro conector (Ayrshare, Buffer, Zapier, Publer, etc.)**: O agente aciona a ferramenta desse conector correspondente.
3. **Se o tenant não tiver nenhum conector social**: O agente exibe o carrossel no chat com botões de download direto para que o usuário poste manualmente.

Dessa forma, a plataforma fica **100% modular e à prova de futuro**.

---

## 5. A Arquitetura Híbrida de Carrosséis (IA + Diagramação Headless)

Para garantir qualidade impecável sem erros ortográficos em português ou perda de identidade de marca:

1. **Roteiro Estratégico (LLM)**: O agente cria o conteúdo dos slides (Gancho, Problema, Solução, Passos, CTA).
2. **Geração de Assets Visuais (Flux Schnell / Fal.ai ou OpenRouter)**: A IA gera texturas conceituais, cenários e iluminação de estúdio (sem texto poluído na imagem).
3. **Diagramação Vetorial Headless (Satori / Resvg / Sharp)**:
   - Injeta a imagem de fundo com overlay de contraste controlado.
   - Renderiza tipografia nítida em alta definição (fontes Montserrat, Syne, Inter).
   - Aplica paleta da marca (Dark/Gold `#E5A93C`, Minimal, etc.).
   - Insere paginação ("01 / 07") e identificador do tenant (`@copymonster`).
4. **Armazenamento Seguro**: Salva em bucket Supabase isolado por tenant (`/tenants/<tenant_id>/carousels/...`).

---

## 6. Modelo de Tarifação e Consumo de Tokens da Assinatura

O consumo de imagem é convertido diretamente para a cota de **Tokens** da assinatura do usuário:

| Operação | Custo Real da API | Tokens Cobrados | Margem Bruta Estimada |
|---|---|---|---|
| **1 Imagem Individual (Flux)** | $0,0035 - $0,0080 | **2.500 tokens** | 75% - 85% |
| **Carrossel 5 slides** | $0,0175 - $0,0400 | **12.500 tokens** | 75% - 85% |
| **Carrossel 7 slides** | $0,0245 - $0,0560 | **17.500 tokens** | 75% - 85% |
| **Carrossel 10 slides** | $0,0350 - $0,0800 | **25.000 tokens** | 75% - 85% |

### Mecanismo Transacional Seguro
1. **Pre-check**: Invoca `check_tenant_quota(tenant_id)` antes da chamada de imagem.
2. **Débito Atômico**: Registra o débito via RPC `increment_my_tenant_token_usage(p_tokens)`.
3. **Auditoria**: Registra na tabela `tenant_carousel_jobs`.
4. **Reembolso Automático**: Em caso de timeout ou falha na API de imagem, invoca `refund_tenant_token_usage(p_tokens)` imediatamente.

---

## 7. Pacote MCP Isolado e Registro Seguro no DSH

Para evitar qualquer instabilidade no DSH Core:
- Pacote criado em: `packages/experimental/carousel-mcp/` em `copymonster-launch`.
- Schemas estritamente validados contra a DSL Cordis.
- Registrado em `copymonster-dsh-server-login/src/fs/local-user-fs.ts` no array `MCP_BUNDLES`:

```typescript
const MCP_BUNDLES: readonly McpBundle[] = [
  { bundle: '@deepseek-ai/dsh-experimental-zernio-mcp', rowId: 'zernio-mcp' },
  { bundle: '@deepseek-ai/dsh-experimental-carousel-mcp', rowId: 'carousel-mcp' }, // <-- Isolado
  { bundle: '@deepseek-ai/dsh-experimental-sendpulse-mcp', rowId: 'sendpulse-mcp' },
  { bundle: '@deepseek-ai/dsh-experimental-leadlovers-mcp', rowId: 'leadlovers-mcp' },
  { bundle: '@deepseek-ai/dsh-experimental-kiwify-mcp', rowId: 'kiwify-mcp' },
]
```

---

## 8. Plano de Ação Passo a Passo para Implementação (Fase 1)

### Etapa 1: Governança no Supabase & Roteamento Centralizado
- **Ação 1.1**: Adicionar colunas `image_provider`, `image_model`, `image_credential_ref` à tabela `platform_model_routing` via migration.
- **Ação 1.2**: Criar tabela `tenant_carousel_jobs` e RPC de estorno `refund_tenant_token_usage`.
- **Ação 1.3**: Atualizar o endpoint `/api/internal/platform-model-routing` para expor a rota de imagem com assinatura HMAC.

### Etapa 2: UI no Painel Admin ("Settings > Models > Provider routing")
- **Ação 2.1**: Expandir `PlatformRoutingCard.tsx` com o bloco **"Image & Design Model Routing"** (seleção de Provedor: Fal.ai / OpenRouter; Modelo; Credencial).
- **Ação 2.2**: Adicionar chaves de tradução i18n em `en.ts` e `zh.ts`.

### Etapa 3: Motor de Composição Headless de Carrosséis
- **Ação 3.1**: Desenvolver módulo de diagramação baseado em `@resvg/resvg-js` e `satori` em `packages/experimental/carousel-mcp/src/composer/`.
- **Ação 3.2**: Criar catálogo de templates (Dark/Gold, Clean Minimal, Bold Editorial, Creator Focus).

### Etapa 4: Adaptador Unificado de Provedores de Imagem (Fal.ai + OpenRouter)
- **Ação 4.1**: Implementar `ImageProviderAdapter` suportando tanto a API da Fal.ai quanto a rota `/api/v1/images/generations` do OpenRouter.
- **Ação 4.2**: Testes unitários com mocks de resposta para garantir resiliência e retries.

### Etapa 5: Pacote MCP `@deepseek-ai/dsh-experimental-carousel-mcp`
- **Ação 5.1**: Implementar o servidor MCP com ferramentas `mcp__carousel__create_full_carousel`, `mcp__carousel__generate_slide_image` e `mcp__carousel__list_templates`.
- **Ação 5.2**: Testar schema compliance com a DSL do Cordis.
- **Ação 5.3**: Adicionar ao `MCP_BUNDLES` do orquestrador `copymonster-dsh-server-login`.

### Etapa 6: Validação Ponta a Ponta e Testes E2E
- **Ação 6.1**: Teste completo: Geração de carrossel de 7 slides via chat -> Débito de tokens no Supabase -> Envio padronizado para postagem social ou download.
- **Ação 6.2**: Teste de resiliência e estorno automático de tokens em falha forçada de API.
- **Ação 6.3**: Homologação com o usuário.

---

## 9. Conclusão e Próximos Passos

Com este plano revisado:
1. **Você tem total liberdade social**: O carrossel funciona com Zernio, Buffer ou qualquer outro conector futuro.
2. **Você pode usar OpenRouter ou Fal.ai**: Sem ficar preso a um único fornecedor, podendo começar com a chave OpenRouter que já possui.
3. **Você gerencia tudo no Admin**: Novo campo em "Provider routing" para definir a rota de imagem dos tenants uma única vez, sem qualquer troca manual.

**Aguardando sua aprovação para iniciar a Etapa 1.**
