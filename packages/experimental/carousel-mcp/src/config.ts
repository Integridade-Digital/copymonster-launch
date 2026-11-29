import { z } from 'zod'

export interface Config {
  enabled: boolean
  announceToAgent: boolean
  publicOrigin?: string
  tenant?: string
  defaultProvider?: string
  defaultModel?: string
}

export const Config = z.object({
  enabled: z.boolean().default(true),
  announceToAgent: z.boolean().default(true),
  publicOrigin: z.string().optional(),
  tenant: z.string().optional(),
  defaultProvider: z.string().default('fal.ai'),
  defaultModel: z.string().default('fal-ai/flux/schnell'),
})
