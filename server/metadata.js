import { assertSafePublicUrl, buildFaviconUrl, extractDomain } from './validation.js';

const MAX_BYTES = 160 * 1024;
const TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 3;

function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaContent(html, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, 'i'),
  ];
  for (const regex of patterns) {
    const match = html.match(regex);
    if (match?.[1]) {
      return decodeHtmlEntities(match[1]);
    }
  }
  return '';
}

function extractTitle(html) {
  const ogTitle = extractMetaContent(html, 'og:title');
  if (ogTitle) return ogTitle.slice(0, 300);

  const twitterTitle = extractMetaContent(html, 'twitter:title');
  if (twitterTitle) return twitterTitle.slice(0, 300);

  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (match?.[1]) {
    return decodeHtmlEntities(match[1]).slice(0, 300);
  }
  return '';
}

function extractDescription(html) {
  const desc =
    extractMetaContent(html, 'og:description') ||
    extractMetaContent(html, 'description') ||
    extractMetaContent(html, 'twitter:description');
  return desc.slice(0, 280);
}

async function readTextLimited(response, maxBytes) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      chunks.push(value);
      if (total >= maxBytes) {
        await reader.cancel();
        break;
      }
    }
  } catch {
    // Ignore stream abort errors once we have partial HTML
  }

  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return merged.toString('utf8');
}

export async function fetchUrlMetadata(rawUrl) {
  let currentUrl = await assertSafePublicUrl(rawUrl);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'MinimalBookmarksBot/1.0 (+https://cloud.run)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === MAX_REDIRECTS) break;
        const resolved = new URL(location, currentUrl).toString();
        currentUrl = await assertSafePublicUrl(resolved);
        continue;
      }

      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !contentType.toLowerCase().includes('text/html')) {
        break;
      }

      const html = await readTextLimited(response, MAX_BYTES);
      const domain = extractDomain(currentUrl);
      const title = extractTitle(html) || domain;
      const note = extractDescription(html);

      return {
        url: currentUrl,
        domain,
        title,
        note,
        favicon: buildFaviconUrl(currentUrl),
      };
    }
  } catch {
    // Fall back gracefully when target blocks bots or times out
  } finally {
    clearTimeout(timer);
  }

  const domain = extractDomain(currentUrl);
  return {
    url: currentUrl,
    domain,
    title: domain,
    note: '',
    favicon: buildFaviconUrl(currentUrl),
  };
}
