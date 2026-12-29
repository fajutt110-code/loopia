const ALLOWED_TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
]);

function isAllowedTikTokHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return ALLOWED_TIKTOK_HOSTS.has(host) || host.endsWith('.tiktok.com');
}

function extractTikTokInfo(rawUrl: string): {
  videoId: string;
  promoHandle: string;
  canonicalUrl: string;
} {
  const parsed = new URL(rawUrl);
  const path = parsed.pathname;

  const patterns = [
    /\/@([^/]+)\/(?:video|photo)\/(\d{6,25})/,
    /\/(?:video|photo|v)\/(\d{6,25})/,
    /\/embed\/(?:v2\/)?(\d{6,25})/,
    /\/player\/v1\/(\d{6,25})/,
  ];

  let videoId = '';
  let promoHandle = '';

  const withHandle = path.match(patterns[0]);
  if (withHandle) {
    promoHandle = `@${withHandle[1]}`;
    videoId = withHandle[2];
  } else {
    for (let i = 1; i < patterns.length; i += 1) {
      const m = path.match(patterns[i]);
      if (m) {
        videoId = m[1];
        break;
      }
    }
  }

  if (!videoId) {
    const itemId = parsed.searchParams.get('item_id') || '';
    if (/^\d{6,25}$/.test(itemId)) {
      videoId = itemId;
    }
  }

  if (!promoHandle) {
    const profileMatch = path.match(/^\/@([a-zA-Z0-9_.-]+)/);
    if (profileMatch) {
      promoHandle = `@${profileMatch[1]}`;
    }
  }

  const canonicalUrl =
    videoId && promoHandle
      ? `https://www.tiktok.com/${promoHandle}/video/${videoId}`
      : videoId
        ? `https://www.tiktok.com/video/${videoId}`
        : `${parsed.origin}${parsed.pathname}`.slice(0, 500);

  return { videoId, promoHandle, canonicalUrl };
}

interface ServerlessReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface ServerlessRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => { json: (body: unknown) => void };
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawParam = req.query?.url;
  const rawUrl = Array.isArray(rawParam) ? rawParam[0] : rawParam;
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 500) {
    res.status(400).json({ error: 'Missing or invalid url parameter' });
    return;
  }

  let currentUrl: URL;
  try {
    currentUrl = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
  } catch {
    res.status(400).json({ error: 'Malformed URL' });
    return;
  }

  if (currentUrl.protocol !== 'https:' && currentUrl.protocol !== 'http:') {
    res.status(400).json({ error: 'Unsupported protocol' });
    return;
  }
  currentUrl.protocol = 'https:';

  if (!isAllowedTikTokHost(currentUrl.hostname)) {
    res.status(400).json({ error: 'Only TikTok URLs are allowed' });
    return;
  }

  try {
    // Follow redirects manually and validate every hop stays on *.tiktok.com
    let finalUrl = currentUrl.toString();
    for (let hop = 0; hop < 5; hop += 1) {
      const quick = extractTikTokInfo(finalUrl);
      if (quick.videoId) {
        res.setHeader(
          'Cache-Control',
          'public, s-maxage=86400, stale-while-revalidate=604800'
        );
        res.status(200).json(quick);
        return;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      let response: Response;
      try {
        response = await fetch(finalUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36',
            Accept: 'text/html,application/xhtml+xml',
          },
        });
      } finally {
        clearTimeout(timeout);
      }

      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        const nextUrl = new URL(location, finalUrl);
        if (nextUrl.protocol !== 'https:' && nextUrl.protocol !== 'http:') {
          break;
        }
        nextUrl.protocol = 'https:';
        if (!isAllowedTikTokHost(nextUrl.hostname)) {
          break;
        }
        finalUrl = nextUrl.toString();
        continue;
      }

      // Check canonical HTML tag fallback if TikTok returned 200 without redirecting
      if (response.ok) {
        const text = await response.text();
        const canonicalMatch =
          text.match(/<link[^>]+rel=["']canonical["'][^>]+href=["'](https?:\/\/[^"']+)["']/i) ||
          text.match(/"canonical":"(https?:\\\/\\\/[^"]+)"/i);
        if (canonicalMatch) {
          const decoded = canonicalMatch[1].replace(/\\\//g, '/');
          const parsedCanonical = new URL(decoded);
          if (isAllowedTikTokHost(parsedCanonical.hostname)) {
            finalUrl = parsedCanonical.toString();
          }
        }
      }
      break;
    }

    const result = extractTikTokInfo(finalUrl);
    if (!result.videoId) {
      res.status(404).json({ error: 'Could not extract TikTok video ID' });
      return;
    }

    res.setHeader(
      'Cache-Control',
      'public, s-maxage=86400, stale-while-revalidate=604800'
    );
    res.status(200).json(result);
  } catch {
    res.status(502).json({ error: 'Failed to resolve TikTok link' });
  }
}
