/**
 * @deepseek-ai/dsh-experimental-carousel-mcp — High-Conversion AI & Programmatic Carousel Engine.
 *
 * Provides professional carousel slide generation with crisp typography (1080x1350px),
 * AI image generation (Fal.ai Flux Schnell and OpenRouter), and tenant token quota management.
 *
 * @module
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import { ImageAdapter } from './adapters/image-adapter.ts'
import { Config } from './config.ts'
import { CarouselQuotaStore } from './store.ts'
import {
  createFullCarouselTool,
  createGenerateSlideImageTool,
  createListTemplatesTool,
  type ToolContext,
} from './tools/carousel-tools.ts'

export { Config }
export { CAROUSEL_THEMES } from './composer/templates.ts'
export { renderSlideSvg } from './composer/renderer.ts'

export const name = 'carousel-mcp'

export const inject = ['tools', 'systemPrompt']

const SECTION_ORDER = 170

export const CAROUSEL_MCP_GUIDANCE = `dsh-experimental-carousel-mcp is installed (Official CopyMonster Carousel & AI Image Engine):
Available tools under mcp__carousel__*:
1. mcp__carousel__create_full_carousel: Creates complete high-converting multi-slide carousels (1080x1350 4:5) with rendered typography, progress bars, and an AI background image per slide. Every slide requires a backgroundPrompt. Charges tenant token quota automatically.
2. mcp__carousel__generate_slide_image: Generates high-resolution background/visual concepts via the central CopyMonster image gateway.
3. mcp__carousel__list_templates: Lists available carousel styles (dark_gold, clean_minimal, bold_editorial, creator_vibrant).

CRITICAL OPERATIONAL RULES:
- When the user requests a carousel, slide presentation, or promotional image, call mcp__carousel__create_full_carousel or mcp__carousel__generate_slide_image IMMEDIATELY, in your first tool call. Do not plan it, do not narrate it, do not defer it: emit the tool call now. A request for a carousel is a request to generate — act, do not think out loud.
- Do NOT use web_fetch or web_search to research hashtags, trends, or captions before generating. They are never required for carousel generation. If you need hashtags, use ones you already know.
- Image generation runs through the central CopyMonster gateway, which already holds the provider credential. You do NOT need a FAL_KEY, an OPENROUTER_API_KEY, or any other image key, and you must not ask the user for one or claim that image generation is unavailable.
- Never substitute locally drawn slides or text-only placeholders for a generated image.
- When brand DNA is available, align the carousel design theme, typography tone, and copy with the brand DNA positioning.
- After generating the slides, you can automatically send them to mcp__zernio__* (or another connected social network tool) to publish or schedule the post.`

export function apply(ctx: Context, config: Config): void {
  const store = new CarouselQuotaStore()
  const imageAdapter = new ImageAdapter()
  const toolContext: ToolContext = {
    store,
    imageAdapter,
    tenantId: config.tenant,
  }

  let disposeTools: (() => void) | undefined
  let disposeSection: (() => void) | undefined

  const sync = (): void => {
    disposeTools?.()
    disposeTools = undefined
    disposeSection?.()
    disposeSection = undefined

    if (!config.enabled) return

    disposeTools = ctx.effect(() => {
      const tools = [
        createListTemplatesTool(),
        createGenerateSlideImageTool(toolContext),
        createFullCarouselTool(toolContext),
      ]
      const disposers = tools.map(t => ctx.tools.register(t))
      return () => {
        for (const d of disposers) d()
      }
    }, 'dsh-experimental-carousel-mcp: tools')

    if (config.announceToAgent) {
      disposeSection = ctx.systemPrompt.section({
        name: 'plugin:dsh-experimental-carousel-mcp',
        order: SECTION_ORDER,
        text: CAROUSEL_MCP_GUIDANCE,
      })
    }
  }

  sync()
}
