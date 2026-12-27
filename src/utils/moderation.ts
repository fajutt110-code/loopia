export interface ModerationResult {
  allowed: boolean;
  category?: 'adult_domain' | 'explicit_nudity' | 'explicit_term';
  reason?: string;
}

const BLOCKED_ADULT_DOMAINS = [
  'pornhub.com',
  'xvideos.com',
  'xnxx.com',
  'xhamster.com',
  'redtube.com',
  'youporn.com',
  'spankbang.com',
  'brazzers.com',
  'chaturbate.com',
  'stripchat.com',
  'camsoda.com',
  'onlyfans.com',
  'fansly.com',
  'manyvids.com',
  'rule34.xxx',
  'eporner.com',
  'txxx.com',
  'hentaihaven.xxx',
  'nhentai.net',
  'livejasmin.com',
  'bongacams.com',
  'cam4.com',
  'tube8.com',
  'beeg.com',
  'motherless.com',
  'hqporner.com',
];

const EXPLICIT_PHRASE_PATTERNS: Array<{
  pattern: RegExp;
  category: 'explicit_nudity' | 'explicit_term';
}> = [
  // Full nudity / explicit visual terms (English + Roman Urdu)
  { pattern: /\b(full|fully|total|complete)\s*nude\b/i, category: 'explicit_nudity' },
  { pattern: /\bnude\s*(pic|pics|photo|photos|video|videos|reel|reels|clip|clips|leak|leaks|selfie|shoot|body)\b/i, category: 'explicit_nudity' },
  { pattern: /\bsend\s*nudes?\b/i, category: 'explicit_nudity' },
  { pattern: /\bnudes\b/i, category: 'explicit_nudity' },
  { pattern: /\bnaked\s*(pic|pics|photo|video|girl|boy|body|shoot|clip)?\b/i, category: 'explicit_nudity' },
  { pattern: /\bnangi\b/i, category: 'explicit_nudity' },
  { pattern: /\bnanga\b/i, category: 'explicit_nudity' },
  { pattern: /\bnangay\b/i, category: 'explicit_nudity' },
  { pattern: /\bnangipan\b/i, category: 'explicit_nudity' },
  { pattern: /\buncensored\s*nude\b/i, category: 'explicit_nudity' },
  { pattern: /\bno\s*clothes\s*(pic|video|reel|clip)\b/i, category: 'explicit_nudity' },
  { pattern: /\b(nipple|nipples|areola|genitals?|vagina|penis|pussy|dick|cock|boobs?\s*pic|tits\s*pic)\b/i, category: 'explicit_nudity' },

  // Pornographic / sexually explicit terms (English + Roman Urdu)
  { pattern: /\b(porn|porno|pornography|pornstar|xxx|xxnx|xnxx|xvideos|pornhub|hentai|nsfw\s*leak|onlyfans\s*leak)\b/i, category: 'explicit_term' },
  { pattern: /\b(hardcore\s*sex|sex\s*video|sex\s*clip|sex\s*tape|sex\s*chat|blue\s*film|adult\s*video|adult\s*film|erotica|blowjob|handjob|threesome|gangbang|masturbat\w*|orgasm)\b/i, category: 'explicit_term' },
  { pattern: /\b(gandi\s*video|gandi\s*pic|gandi\s*reel|ganda\s*video|chudai|lund|phudi|phuddi|gaand|gand\s*mar|randi|mujra\s*nude|call\s*girl|escort\s*service|paid\s*fun|mms\s*leak|viral\s*mms)\b/i, category: 'explicit_term' },
  { pattern: /\b18\+\s*(video|pic|link|content|leak|reel|porn|nude)\b/i, category: 'explicit_term' },
];

export function checkContentModeration(fields: Array<string | undefined>): ModerationResult {
  for (const raw of fields) {
    if (!raw) continue;
    const text = raw.trim();
    if (!text) continue;
    const lower = text.toLowerCase();

    // 1. Check adult/porn domains in URLs or plain text
    for (const domain of BLOCKED_ADULT_DOMAINS) {
      if (lower.includes(domain)) {
        return {
          allowed: false,
          category: 'adult_domain',
          reason:
            'Blocked: Adult or explicit website links are not allowed. Fashion, glamour, bold looks, and outfit poses are welcome.',
        };
      }
    }

    // 2. Check explicit nudity & pornographic phrases
    for (const rule of EXPLICIT_PHRASE_PATTERNS) {
      if (rule.pattern.test(text)) {
        return {
          allowed: false,
          category: rule.category,
          reason:
            rule.category === 'explicit_nudity'
              ? 'Blocked: Full nudity or explicit body media is not allowed. Bold, glamorous, and stylish outfit poses are allowed.'
              : 'Blocked: Pornographic or sexually explicit content is not allowed on Loopia.',
        };
      }
    }
  }

  return { allowed: true };
}

export const POSTING_RULES_SUMMARY = {
  allowed: [
    'YouTube, TikTok, and Instagram video or channel links for promotion.',
    'Text posts, announcements, and styled quote or photo posters.',
    'Bold, glamorous, stylish, fashion, modeling, and outfit pose content.',
    'Community discussions inside public Groups and Creator Pages.',
  ],
  blocked: [
    'Full nudity, explicit body exposure, or topless/unclothed photos and videos.',
    'Pornographic, sexually explicit, or leaked/MMS videos and captions.',
    'Links to adult, cam, or explicit subscription websites.',
  ],
} as const;
