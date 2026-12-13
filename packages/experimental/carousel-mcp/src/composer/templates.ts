/**
 * Professional Carousel Design Templates & Themes.
 */

export interface CarouselTheme {
  id: string
  name: string
  bgPrimary: string
  bgCard: string
  accentColor: string
  textPrimary: string
  textSecondary: string
  fontFamily: string
}

/** The fallback theme used when a requested theme id is unknown. */
export const DEFAULT_CAROUSEL_THEME: CarouselTheme = {
  id: 'dark_gold',
  name: 'CopyMonster Dark Gold (High Conversion)',
  bgPrimary: '#0B0F19',
  bgCard: '#161E2E',
  accentColor: '#E5A93C',
  textPrimary: '#F9FAFB',
  textSecondary: '#9CA3AF',
  fontFamily: 'Inter, system-ui, sans-serif',
}

export const CAROUSEL_THEMES: Record<string, CarouselTheme> = {
  dark_gold: DEFAULT_CAROUSEL_THEME,
  clean_minimal: {
    id: 'clean_minimal',
    name: 'Clean Minimalist (Tech & B2B)',
    bgPrimary: '#FFFFFF',
    bgCard: '#F8FAFC',
    accentColor: '#2563EB',
    textPrimary: '#0F172A',
    textSecondary: '#64748B',
    fontFamily: 'Inter, system-ui, sans-serif',
  },
  bold_editorial: {
    id: 'bold_editorial',
    name: 'Bold Editorial (High Contrast)',
    bgPrimary: '#000000',
    bgCard: '#18181B',
    accentColor: '#EF4444',
    textPrimary: '#FFFFFF',
    textSecondary: '#A1A1AA',
    fontFamily: 'system-ui, sans-serif',
  },
  creator_vibrant: {
    id: 'creator_vibrant',
    name: 'Creator Vibrant (Personal Brand)',
    bgPrimary: '#0F172A',
    bgCard: '#1E293B',
    accentColor: '#8B5CF6',
    textPrimary: '#F8FAFC',
    textSecondary: '#94A3B8',
    fontFamily: 'Inter, system-ui, sans-serif',
  },
}
