import { defineTool } from '@deepseek-ai/dsh-tools'
import { ImageAdapter } from '../adapters/image-adapter.ts'
import { renderSlideSvg, type SlideData } from '../composer/renderer.ts'
import { CAROUSEL_THEMES } from '../composer/templates.ts'
import { CarouselQuotaStore } from '../store.ts'

export interface ToolContext {
  store: CarouselQuotaStore
  imageAdapter: ImageAdapter
  tenantId?: string | undefined
}

function text(value: string): { type: 'text'; text: string }[] {
  return [{ type: 'text', text: value }]
}

/**
 * Model-facing reference to a generated image.
 *
 * The gateway can answer with inline base64 (`data:` URI). That payload stays in
 * the structured result the Web UI renders, but it must never reach the model:
 * a single image is hundreds of thousands of tokens, which overflows the
 * context and fails the turn before the agent can finish its task.
 * @param url - generated image URL or data URI.
 * @returns short text naming where the image is.
 */
export function modelFacingImageReference(url: string): string {
  if (url.startsWith('data:')) return 'A imagem foi entregue ao usuário no resultado desta ferramenta (conteúdo embutido).'
  return `URL: ${url}`
}

/**
 * Tool: mcp__carousel__list_templates
 */
export function createListTemplatesTool() {
  return defineTool({
    name: 'mcp__carousel__list_templates',
    description: 'Lists available carousel design themes and color palettes for slide generation.',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          message: { type: 'string', required: true },
          templates: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                name: { type: 'string', required: true },
                accentColor: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args: unknown, value: { message?: string }) => text(value.message ?? ''),
    },
    async execute() {
      const templates = Object.values(CAROUSEL_THEMES).map(t => ({
        id: t.id,
        name: t.name,
        accentColor: t.accentColor,
      }))
      return {
        ok: true,
        message: `Available templates: ${templates.map(t => `${t.name} (${t.id})`).join(', ')}`,
        templates,
      }
    },
  })
}

/**
 * Tool: mcp__carousel__generate_slide_image
 */
export function createGenerateSlideImageTool(context: ToolContext) {
  return defineTool({
    name: 'mcp__carousel__generate_slide_image',
    description: 'Generates a high-resolution background or conceptual illustration. This tool uses the central CopyMonster image gateway, which already holds the provider credential: you do NOT need a FAL_KEY, an OPENROUTER_API_KEY, or any other image key to call it. Just pass a prompt. Debits tokens from the tenant subscription.',
    parameters: {
      prompt: { type: 'string', required: true, description: 'Conceptual visual prompt in English for optimal diffusion results' },
      provider: { type: 'string', description: 'Optional routing hint. Leave unset to let the central gateway choose the configured provider.' },
      model: { type: 'string', description: 'Optional model hint. Leave unset to use the model configured by the platform administrator.' },
      aspectRatio: { type: 'string', description: 'Aspect ratio: 4:5 (portrait) or 1:1 (square)' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          url: { type: 'string', required: true },
          provider: { type: 'string', required: true },
          model: { type: 'string', required: true },
          tokensCharged: { type: 'number', required: true },
          message: { type: 'string', required: true },
        },
      },
      render: (_args: unknown, value: { message?: string }) => text(value.message ?? ''),
    },
    async execute(args: { prompt: string; provider?: string | undefined; model?: string | undefined; aspectRatio?: string | undefined }) {
      const TOKENS_PER_IMAGE = 25000

      // 1. Quota check
      const quota = await context.store.checkQuota(context.tenantId)
      if (!quota.allowed) {
        throw new Error(quota.reason || 'Saldo de tokens insuficiente no seu plano CopyMonster. Realize um upgrade de assinatura.')
      }

      // 2. Image generation
      try {
        const result = await context.imageAdapter.generate({
          prompt: args.prompt,
          provider: args.provider,
          model: args.model,
          aspectRatio: (args.aspectRatio === '1:1' ? '1:1' : '4:5'),
        })

        // 3. Token debit
        await context.store.chargeTokens(TOKENS_PER_IMAGE, context.tenantId)

        return {
          ok: true,
          url: result.url,
          provider: result.provider,
          model: result.model,
          tokensCharged: TOKENS_PER_IMAGE,
          message: `Imagem gerada com sucesso. ${TOKENS_PER_IMAGE.toLocaleString()} tokens debitados. ${modelFacingImageReference(result.url)}`,
        }
      } catch (error) {
        throw new Error(`Falha na geração de imagem: ${error instanceof Error ? error.message : String(error)}`)
      }
    },
  })
}

/**
 * Tool: mcp__carousel__create_full_carousel
 */
export function createFullCarouselTool(context: ToolContext) {
  return defineTool({
    name: 'mcp__carousel__create_full_carousel',
    description: 'Generates a full professional multi-slide social carousel (1080x1350px 4:5) with crisp rendered typography, progress indicators, and an AI conceptual background per slide. Background images use the central CopyMonster image gateway, which already holds the provider credential: you do NOT need a FAL_KEY, an OPENROUTER_API_KEY, or any other image key. Debits tokens from the tenant subscription.',
    parameters: {
      theme: { type: 'string', description: 'Theme id: dark_gold, clean_minimal, bold_editorial, creator_vibrant' },
      caption: { type: 'string', description: 'Social media caption with hashtags and CTA' },
      handle: { type: 'string', description: 'Social handle (e.g. @seu.perfil)' },
      slides: {
        type: 'array',
        required: true,
        description: 'Array of slide definitions (minimum 2 slides, recommended 5 to 7)',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            title: { type: 'string', required: true },
            body: { type: 'string' },
            type: { type: 'string', description: 'hook, content, or cta' },
            badge: { type: 'string' },
            backgroundPrompt: { type: 'string', required: true, description: 'AI visual prompt for this slide background. Required: every slide gets a generated image.' },
            bullets: {
              type: 'array',
              items: { type: 'string' },
            },
          },
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          message: { type: 'string', required: true },
          slideCount: { type: 'number', required: true },
          caption: { type: 'string' },
          tokensCharged: { type: 'number', required: true },
          slides: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                index: { type: 'number', required: true },
                title: { type: 'string', required: true },
                type: { type: 'string', required: true },
                svgContent: { type: 'string', required: true },
                backgroundImageUrl: { type: 'string' },
              },
            },
          },
        },
      },
      render: (_args: unknown, value: { message?: string }) => text(value.message ?? ''),
    },
    async execute(args: {
      theme?: string | undefined
      caption?: string | undefined
      handle?: string | undefined
      slides: Array<{
        title: string
        body?: string | undefined
        type?: string | undefined
        badge?: string | undefined
        backgroundPrompt?: string | undefined
        bullets?: string[] | undefined
      }>
    }) {
      const slidesInput = args.slides || []
      if (slidesInput.length < 2) {
        throw new Error('Um carrossel de alto nível deve ter no mínimo 2 slides (Hook inicial e Conteúdo/CTA).')
      }

      // Calculate token cost: 10,000 base per slide + 25,000 per slide with AI image background
      const aiImageSlidesCount = slidesInput.filter(s => !!s.backgroundPrompt).length
      const totalTokens = (slidesInput.length * 10000) + (aiImageSlidesCount * 25000)

      // 1. Quota check
      const quota = await context.store.checkQuota(context.tenantId)
      if (!quota.allowed) {
        throw new Error(quota.reason || 'Saldo de tokens insuficiente no seu plano CopyMonster. Realize um upgrade de assinatura.')
      }

      const totalSlides = slidesInput.length
      const renderedSlides: Array<{
        index: number
        title: string
        type: string
        svgContent: string
        backgroundImageUrl?: string
      }> = []

      try {
        for (const [i, raw] of slidesInput.entries()) {
          let bgUrl: string | undefined

          if (!raw.backgroundPrompt || raw.backgroundPrompt.trim() === '') {
            throw new Error(
              `O slide ${i + 1} ("${raw.title}") não tem backgroundPrompt. `
              + 'Cada slide precisa de um prompt visual para gerar a imagem de fundo.',
            )
          }
          try {
            const img = await context.imageAdapter.generate({
              prompt: raw.backgroundPrompt,
              aspectRatio: '4:5',
            })
            bgUrl = img.url
          } catch (err) {
            throw new Error(
              `Não consegui gerar a imagem do slide ${i + 1} ("${raw.title}"): `
              + `${err instanceof Error ? err.message : String(err)}`,
            )
          }

          const slideData: SlideData = {
            index: i + 1,
            total: totalSlides,
            type: (raw.type as 'hook' | 'content' | 'cta') || (i === 0 ? 'hook' : (i === totalSlides - 1 ? 'cta' : 'content')),
            title: raw.title,
            body: raw.body,
            bullets: raw.bullets,
            badge: raw.badge,
            backgroundImageUrl: bgUrl,
            handle: args.handle,
          }

          const svg = renderSlideSvg(slideData, args.theme || 'dark_gold')
          renderedSlides.push({
            index: i + 1,
            title: raw.title,
            type: slideData.type,
            svgContent: svg,
            backgroundImageUrl: bgUrl,
          })
        }

        // Charge tokens
        await context.store.chargeTokens(totalTokens, context.tenantId)

        return {
          ok: true,
          message: `Carrossel completo de ${totalSlides} slides criado com sucesso! ${totalTokens.toLocaleString()} tokens debitados da sua assinatura. Pronto para publicação via Zernio ou download.`,
          slideCount: totalSlides,
          caption: args.caption || '',
          tokensCharged: totalTokens,
          slides: renderedSlides,
        }
      } catch (error) {
        // Tokens are charged only after every slide rendered, so a failure here
        // has charged nothing and must not refund (that would credit the tenant).
        throw new Error(`Falha ao compor carrossel: ${error instanceof Error ? error.message : String(error)}`)
      }
    },
  })
}
