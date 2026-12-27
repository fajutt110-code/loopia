export const APP_IMAGES = {
  heroStudio: '/src/assets/images/hero_creator_studio_1798358539723.jpg',
  coverTech: '/src/assets/images/group_cover_tech_1798358540248.jpg',
  coverTravel: '/src/assets/images/group_cover_travel_1798358540913.jpg',
  coverMusic: '/src/assets/images/page_cover_music_1798358541508.jpg',
  posterLifestyle: '/src/assets/images/poster_creator_art_1798358542247.jpg',
} as const;

export const COVER_PRESETS = [
  { label: 'Creator Desk', url: APP_IMAGES.coverTech },
  { label: 'Northern Peaks', url: APP_IMAGES.coverTravel },
  { label: 'Music Studio', url: APP_IMAGES.coverMusic },
  { label: 'Editorial Studio', url: APP_IMAGES.heroStudio },
  { label: 'Minimalist Coffee', url: APP_IMAGES.posterLifestyle },
] as const;

export const POSTER_THEME_CLASSES: Record<
  string,
  { label: string; bg: string; text: string; sub: string; swatch: string }
> = {
  none: {
    label: 'Plain',
    bg: 'bg-white',
    text: 'text-[#111827]',
    sub: 'text-[#5B6472]',
    swatch: 'bg-slate-100 border border-slate-300',
  },
  cobalt: {
    label: 'Cobalt',
    bg: 'bg-gradient-to-br from-[#1E3A8A] via-[#2563EB] to-[#1D4ED8]',
    text: 'text-white',
    sub: 'text-blue-100',
    swatch: 'bg-[#2563EB]',
  },
  charcoal: {
    label: 'Obsidian',
    bg: 'bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#334155]',
    text: 'text-white',
    sub: 'text-slate-300',
    swatch: 'bg-[#1E293B]',
  },
  emerald: {
    label: 'Forest',
    bg: 'bg-gradient-to-br from-[#064E3B] via-[#047857] to-[#059669]',
    text: 'text-white',
    sub: 'text-emerald-100',
    swatch: 'bg-[#047857]',
  },
  amber: {
    label: 'Sunset',
    bg: 'bg-gradient-to-br from-[#9A3412] via-[#C2410C] to-[#D97706]',
    text: 'text-white',
    sub: 'text-amber-100',
    swatch: 'bg-[#C2410C]',
  },
  rose: {
    label: 'Crimson',
    bg: 'bg-gradient-to-br from-[#881337] via-[#BE123C] to-[#E11D48]',
    text: 'text-white',
    sub: 'text-rose-100',
    swatch: 'bg-[#BE123C]',
  },
  slate: {
    label: 'Stone',
    bg: 'bg-gradient-to-br from-[#E2E8F0] via-[#F1F5F9] to-[#FFFFFF] border border-[#CBD5E1]',
    text: 'text-[#0F172A]',
    sub: 'text-[#475569]',
    swatch: 'bg-[#CBD5E1]',
  },
};
