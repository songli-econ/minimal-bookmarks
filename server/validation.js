import dns from 'node:dns/promises';
import net from 'node:net';

export class ValidationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = statusCode;
  }
}

export function normalizeUrl(raw) {
  if (typeof raw !== 'string') {
    throw new ValidationError('请输入有效的网址');
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new ValidationError('网址长度需在 1 到 2048 个字符之间');
  }

  const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new ValidationError('网址格式不正确');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('仅支持 http 或 https 链接');
  }

  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    throw new ValidationError('请输入包含完整域名的网址');
  }

  return parsed.toString();
}

export function extractDomain(urlStr) {
  try {
    const parsed = new URL(urlStr);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

export function buildFaviconUrl(urlStr) {
  const domain = extractDomain(urlStr);
  if (!domain) return '';
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
}

export function sanitizeTags(rawTags) {
  if (rawTags == null) return [];
  let list = [];
  if (Array.isArray(rawTags)) {
    list = rawTags;
  } else if (typeof rawTags === 'string') {
    list = rawTags.split(/[,，\s]+/);
  } else {
    throw new ValidationError('标签格式不正确');
  }

  const seen = new Set();
  const clean = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const normalized = item.trim().replace(/^#+/, '').toLowerCase();
    if (!normalized) continue;
    const clipped = normalized.slice(0, 32);
    if (!seen.has(clipped)) {
      seen.add(clipped);
      clean.push(clipped);
      if (clean.length >= 10) break;
    }
  }
  return clean;
}

export function sanitizeBookmarkInput(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object') {
    throw new ValidationError('请求体不能为空');
  }

  const result = {};

  if (!partial || body.url !== undefined) {
    result.url = normalizeUrl(body.url);
    result.domain = extractDomain(result.url);
    result.favicon = buildFaviconUrl(result.url);
  }

  if (!partial || body.title !== undefined) {
    const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
    const fallbackTitle = result.domain || (result.url ? extractDomain(result.url) : '');
    const finalTitle = (rawTitle || fallbackTitle).slice(0, 300);
    if (!finalTitle) {
      throw new ValidationError('书签标题不能为空');
    }
    result.title = finalTitle;
  }

  if (!partial || body.note !== undefined) {
    if (body.note == null) {
      result.note = '';
    } else if (typeof body.note === 'string') {
      result.note = body.note.trim().slice(0, 1000);
    } else {
      throw new ValidationError('备注必须为文本');
    }
  }

  if (!partial || body.tags !== undefined) {
    result.tags = sanitizeTags(body.tags);
  }

  if (!partial || body.pinned !== undefined) {
    result.pinned = Boolean(body.pinned);
  }

  if (!partial || body.archived !== undefined) {
    result.archived = Boolean(body.archived);
  }

  return result;
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function isPrivateIp(ip) {
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    return isPrivateIpv4(ip);
  }
  if (ipVersion === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // link-local
    }
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateIpv4(mapped);
    }
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(urlStr) {
  const normalized = normalizeUrl(urlStr);
  const parsed = new URL(normalized);
  const hostname = parsed.hostname.toLowerCase();

  const blockedHosts = new Set([
    'localhost',
    'metadata.google.internal',
    'metadata',
    '169.254.169.254',
  ]);
  if (blockedHosts.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new ValidationError('不支持抓取内网或保留地址');
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new ValidationError('不支持抓取私网 IP 地址');
    }
    return normalized;
  }

  let records;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new ValidationError('无法解析目标域名');
  }

  if (!records || records.length === 0) {
    throw new ValidationError('目标域名无有效解析记录');
  }

  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new ValidationError('不支持抓取指向内网的域名');
    }
  }

  return normalized;
}
