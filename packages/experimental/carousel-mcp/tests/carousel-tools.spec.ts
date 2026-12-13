import { describe, expect, it } from 'vitest'
import { modelFacingImageReference } from '../src/tools/carousel-tools.ts'

describe('carousel model-facing image reference', () => {
  it('never forwards an inline base64 image to the model', () => {
    const dataUri = `data:image/jpeg;base64,${'A'.repeat(500_000)}`
    const reference = modelFacingImageReference(dataUri)
    expect(reference).not.toContain('base64')
    expect(reference.length).toBeLessThan(200)
  })

  it('keeps a public image URL', () => {
    expect(modelFacingImageReference('https://cdn.example.com/a.jpg')).toBe('URL: https://cdn.example.com/a.jpg')
  })
})
