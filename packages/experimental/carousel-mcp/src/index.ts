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

export const CAROUSEL_MCP_GUIDANCE = `dsh-experimental-carousel-mcp is installed (CopyMonster Carousel & AI Image Engine):
Available tools under mcp__carousel__*:
1. mcp__carousel__create_full_carousel: Creates complete high-converting multi-slide carousels (1080x1350 4:5) with rendered typography, progress bars, and optional AI background illustrations. Charges tenant token quota automatically.
2. mcp__carousel__generate_slide_image: Generates high-resolution background/visual concepts via Fal.ai (Flux Schnell) or OpenRouter.
3. mcp__carousel__list_templates: Lists available carousel styles (dark_gold, clean_minimal, bold_editorial, creator_vibrant).

When the user requests carousels, slide presentations for Instagram/LinkedIn, or promotional image generation, use these tools to generate the design assets. After generating the slides, you can automatically send them to mcp__zernio__* (or another connected social network tool) to publish or schedule the post.`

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
