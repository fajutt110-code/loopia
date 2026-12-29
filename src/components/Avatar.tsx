import { useState } from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-20 h-20 text-2xl',
};

const BG_PALETTES = [
  'bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white',
  'bg-gradient-to-br from-[#1E293B] to-[#0B1220] text-white',
  'bg-gradient-to-br from-[#059669] to-[#047857] text-white',
  'bg-gradient-to-br from-[#D97706] to-[#B45309] text-white',
  'bg-gradient-to-br from-[#E11D48] to-[#BE123C] text-white',
  'bg-gradient-to-br from-[#4F46E5] to-[#3730A3] text-white',
];

function pickColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) % BG_PALETTES.length;
  }
  return BG_PALETTES[Math.abs(hash) % BG_PALETTES.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function Avatar({ src, name, size = 'md', className = '' }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const validSrc = src && src.trim().length > 0 && !failed ? src : '';

  if (validSrc) {
    return (
      <img
        src={validSrc}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${SIZE_CLASSES[size]} rounded-full object-cover shrink-0 bg-slate-200 ring-1 ring-inset ring-black/8 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${SIZE_CLASSES[size]} ${pickColor(name)} rounded-full flex items-center justify-center font-display font-semibold shrink-0 select-none ring-1 ring-inset ring-white/15 ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}
