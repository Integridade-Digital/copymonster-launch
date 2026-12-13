import { CAROUSEL_THEMES, DEFAULT_CAROUSEL_THEME, type CarouselTheme } from './templates.ts'

export interface SlideData {
  index: number
  total: number
  type: 'hook' | 'content' | 'cta'
  title: string
  body?: string | undefined
  bullets?: string[] | undefined
  badge?: string | undefined
  backgroundImageUrl?: string | undefined
  handle?: string | undefined
}

/**
 * Escapes special XML characters for safe SVG text embedding.
 */
function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * Wraps text into lines for SVG rendering.
 */
function wrapText(text: string, maxCharsPerLine = 32): string[] {
  const words = text.split(' ')
  const lines: string[] = []
  let currentLine = ''

  for (const word of words) {
    if ((currentLine + ' ' + word).trim().length <= maxCharsPerLine) {
      currentLine = (currentLine + ' ' + word).trim()
    } else {
      if (currentLine) lines.push(currentLine)
      currentLine = word
    }
  }
  if (currentLine) lines.push(currentLine)
  return lines
}

/**
 * Renders a crisp 1080x1350px (4:5) slide SVG with professional styling.
 */
export function renderSlideSvg(slide: SlideData, themeId = 'dark_gold'): string {
  const theme: CarouselTheme = CAROUSEL_THEMES[themeId] ?? DEFAULT_CAROUSEL_THEME
  const width = 1080
  const height = 1350

  const pageNumber = `${String(slide.index).padStart(2, '0')}/${String(slide.total).padStart(2, '0')}`
  const progressWidth = Math.round((slide.index / slide.total) * (width - 160))

  const titleLines = wrapText(slide.title, slide.type === 'hook' ? 22 : 28)
  const bodyLines = slide.body ? wrapText(slide.body, 36) : []

  // Background image element if provided
  const bgImageElement = slide.backgroundImageUrl
    ? `<image href="${escapeXml(slide.backgroundImageUrl)}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" opacity="0.32" />`
    : ''

  // Progress Bar
  const progressBar = `
    <rect x="80" y="80" width="${width - 160}" height="6" rx="3" fill="${theme.bgCard}" />
    <rect x="80" y="80" width="${progressWidth}" height="6" rx="3" fill="${theme.accentColor}" />
  `

  // Badge / Header
  const badgeText = slide.badge || (slide.type === 'hook' ? 'COPYMONSTER STRATEGY' : 'CARROSSEL PRÁTICO')
  const headerSection = `
    <text x="80" y="140" fill="${theme.accentColor}" font-size="24" font-weight="700" letter-spacing="2" font-family="${theme.fontFamily}">${escapeXml(badgeText)}</text>
    <text x="${width - 80}" y="140" fill="${theme.textSecondary}" font-size="24" font-weight="600" text-anchor="end" font-family="${theme.fontFamily}">${pageNumber}</text>
  `

  // Title elements
  const titleYStart = slide.type === 'hook' ? 420 : 280
  const titleFontSize = slide.type === 'hook' ? 64 : 48
  const titleLineHeight = slide.type === 'hook' ? 82 : 64
  const titleElements = titleLines
    .map((line, i) => `<text x="80" y="${titleYStart + (i * titleLineHeight)}" fill="${theme.textPrimary}" font-size="${titleFontSize}" font-weight="800" font-family="${theme.fontFamily}">${escapeXml(line)}</text>`)
    .join('\n')

  // Body / Content elements
  const bodyYStart = titleYStart + (titleLines.length * titleLineHeight) + 40
  const bodyElements = bodyLines
    .map((line, i) => `<text x="80" y="${bodyYStart + (i * 44)}" fill="${theme.textSecondary}" font-size="32" font-weight="400" font-family="${theme.fontFamily}">${escapeXml(line)}</text>`)
    .join('\n')

  // Bullets (if provided)
  const bulletsElements = (slide.bullets || [])
    .map((bullet, i) => {
      const y = bodyYStart + 20 + (i * 80)
      return `
        <circle cx="95" cy="${y - 10}" r="8" fill="${theme.accentColor}" />
        <text x="125" y="${y}" fill="${theme.textPrimary}" font-size="32" font-weight="500" font-family="${theme.fontFamily}">${escapeXml(bullet)}</text>
      `
    })
    .join('\n')

  // Footer / Author Handle
  const handle = slide.handle || '@copymonster.co'
  const footerSection = `
    <line x1="80" y1="${height - 120}" x2="${width - 80}" y2="${height - 120}" stroke="${theme.bgCard}" stroke-width="2" />
    <text x="80" y="${height - 70}" fill="${theme.textSecondary}" font-size="26" font-weight="500" font-family="${theme.fontFamily}">${escapeXml(handle)}</text>
    <text x="${width - 80}" y="${height - 70}" fill="${theme.accentColor}" font-size="26" font-weight="700" text-anchor="end" font-family="${theme.fontFamily}">DESLIZE ➔</text>
  `

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${theme.bgPrimary}" />
      <stop offset="100%" stop-color="${theme.bgCard}" />
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bgGrad)" />
  ${bgImageElement}
  ${progressBar}
  ${headerSection}
  ${titleElements}
  ${bodyElements}
  ${bulletsElements}
  ${footerSection}
</svg>`
}
