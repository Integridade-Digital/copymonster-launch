/**
 * Unified Image Provider Adapter for Central Gateway, Fal.ai, OpenRouter, and registered providers.
 */

export interface GenerateImageOptions {
  prompt: string
  provider?: string
  model?: string
  aspectRatio?: "4:5" | "1:1" | "16:9"
}

export interface GeneratedImageResult {
  url: string
  provider: string
  model: string
}

export class ImageAdapter {
  private readonly falKey: string
  private readonly openRouterKey: string
  private readonly gatewayUrl: string
  private readonly sessionToken: string
  private readonly defaultProvider: string
  private readonly defaultModel: string

  constructor() {
    this.falKey = process.env.FAL_KEY || process.env.FAL_AI_API_KEY || ""
    this.openRouterKey = process.env.OPENROUTER_API_KEY || ""
    this.gatewayUrl = process.env.COPYMONSTER_LLM_GATEWAY_URL || ""
    this.sessionToken = process.env.COPYMONSTER_INTERNAL_SESSION_TOKEN || process.env.DSH_IMAGE_GEN_OPENAI_COMPAT_KEY || ""
    this.defaultProvider = process.env.COPYMONSTER_IMAGE_PROVIDER || ""
    this.defaultModel = process.env.COPYMONSTER_IMAGE_MODEL || ""
  }

  async generate(options: GenerateImageOptions): Promise<GeneratedImageResult> {
    const requestedProvider = options.provider || this.defaultProvider || ""

    // Gateway handles tenant isolation, metering and centralized credentials
    if (this.gatewayUrl) {
      try {
        return await this.generateGateway({
          ...options,
          provider: requestedProvider || undefined,
          model: options.model || this.defaultModel || undefined,
        })
      } catch (err) {
        // Fallback to direct providers if gateway fails and direct keys exist
        if (requestedProvider === "fal.ai" && this.falKey) {
          return this.generateFal(options)
        }
        if ((requestedProvider === "openrouter" || !requestedProvider) && this.openRouterKey) {
          return this.generateOpenRouter(options)
        }
        if (this.falKey) {
          return this.generateFal(options)
        }
        throw err
      }
    }

    if (requestedProvider === "fal.ai" || requestedProvider === "fal") {
      return this.generateFal(options)
    } else if (requestedProvider === "openrouter" || !requestedProvider) {
      if (this.openRouterKey) return this.generateOpenRouter(options)
      if (this.falKey) return this.generateFal(options)
    }

    throw new Error(`Unsupported or unconfigured image provider: ${requestedProvider || "default"}`)
  }

  private async generateGateway(options: GenerateImageOptions): Promise<GeneratedImageResult> {
    const rawBase = this.gatewayUrl || "http://127.0.0.1:4010"
    const base = rawBase.replace(/\/+$/, "")
    const endpoints = [
      `${base}/internal/v1/images/generations`,
      `${base}/images/generations`,
      `${base}/v1/images/generations`,
    ]

    let model = options.model
    if (!model || model === "flux-schnell") {
      if (options.provider === "openrouter") {
        model = "black-forest-labs/flux-1-schnell"
      } else if (options.provider === "fal.ai" || options.provider === "fal") {
        model = "fal-ai/flux/schnell"
      } else {
        model = "black-forest-labs/flux-1-schnell"
      }
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    }
    if (this.sessionToken) {
      headers["Authorization"] = `Bearer ${this.sessionToken}`
    }

    const payload = {
      prompt: options.prompt,
      model,
      provider: options.provider,
      size: options.aspectRatio === "4:5" ? "1024x1280" : "1024x1024",
      width: options.aspectRatio === "4:5" ? 1024 : 1024,
      height: options.aspectRatio === "4:5" ? 1280 : 1024,
      num_steps: 4,
    }

    let lastError: Error | undefined
    for (const endpoint of endpoints) {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        })

        if (!response.ok) {
          if (response.status === 404) continue
          const err = await response.text()
          throw new Error(`Gateway image generation failed (${response.status}): ${err}`)
        }

        const data = await response.json() as {
          data?: Array<{ url?: string; b64_json?: string; mime_type?: string }>
          images?: Array<{ url: string }>
        }

        const firstItem = data.data?.[0]
        let url = firstItem?.url
        if (!url && firstItem?.b64_json) {
          const mime = firstItem.mime_type || "image/png"
          url = `data:${mime};base64,${firstItem.b64_json}`
        }
        if (!url && data.images?.[0]?.url) {
          url = data.images[0].url
        }

        if (!url) {
          throw new Error("Gateway returned response without image URL or base64 payload")
        }

        return { url, provider: options.provider || "gateway", model: model || "default" }
      } catch (err: unknown) {
        lastError = err instanceof Error ? err : new Error(String(err))
      }
    }

    throw lastError || new Error("Failed to connect to image gateway")
  }

  private async generateFal(options: GenerateImageOptions): Promise<GeneratedImageResult> {
    if (!this.falKey) {
      throw new Error("Fal.ai API key is missing. Set FAL_KEY in the environment or Admin Settings.")
    }

    const model = options.model || "fal-ai/flux/schnell"
    const endpoint = `https://fal.run/${model}`

    const imageSize = options.aspectRatio === "4:5" ? "portrait_4_3" : "square_hd"
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": `Key ${this.falKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt: options.prompt,
        image_size: imageSize,
        num_inference_steps: 4,
        num_images: 1,
        enable_safety_checker: true,
      }),
    })

    if (!response.ok) {
      const err = await response.text()
      throw new Error(`Fal.ai generation failed (${response.status}): ${err}`)
    }

    const data = await response.json() as { images?: Array<{ url: string }> }
    const url = data.images?.[0]?.url
    if (!url) {
      throw new Error("Fal.ai returned no image URL in payload")
    }

    return { url, provider: "fal.ai", model }
  }

  private async generateOpenRouter(options: GenerateImageOptions): Promise<GeneratedImageResult> {
    if (!this.openRouterKey) {
      throw new Error("OpenRouter API key is missing. Set OPENROUTER_API_KEY in the environment or Admin Settings.")
    }

    const model = options.model || "black-forest-labs/flux-1-schnell"
    const endpoints = [
      "https://openrouter.ai/api/v1/images",
      "https://openrouter.ai/api/v1/images/generations",
    ]

    let lastError: Error | undefined
    for (const ep of endpoints) {
      try {
        const response = await fetch(ep, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${this.openRouterKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://copymonster.co",
            "X-Title": "CopyMonster Carousel Engine",
          },
          body: JSON.stringify({
            model,
            prompt: options.prompt,
            response_format: "url",
            aspect_ratio: options.aspectRatio === "4:5" ? "4:5" : "1:1",
            size: options.aspectRatio === "4:5" ? "1024x1280" : "1024x1024",
          }),
        })

        if (!response.ok) {
          if (response.status === 404) continue
          const err = await response.text()
          throw new Error(`OpenRouter image generation failed (${response.status}): ${err}`)
        }

        const data = await response.json() as {
          data?: Array<{ url?: string; b64_json?: string }>
          images?: Array<{ url: string }>
        }

        let url = data.data?.[0]?.url
        if (!url && data.data?.[0]?.b64_json) {
          url = `data:image/png;base64,${data.data[0].b64_json}`
        }
        if (!url && data.images?.[0]?.url) {
          url = data.images[0].url
        }

        if (!url) {
          throw new Error("OpenRouter returned no image URL or base64 payload")
        }

        return { url, provider: "openrouter", model }
      } catch (err: unknown) {
        lastError = err instanceof Error ? err : new Error(String(err))
      }
    }

    throw lastError || new Error("Failed to connect to OpenRouter image API")
  }
}
