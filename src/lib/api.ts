import type { AppConfig, Bookmark, BookmarkInput, BookmarkStats, FilterStatus, SortBy } from '../types';
import { getAuthToken } from './auth';

async function apiFetch<T>(path: string, init: RequestInit = {}, authenticated = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (authenticated) {
    const token = await getAuthToken();
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...init, headers });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    if (contentType.includes('application/json')) {
      const body = await res.json().catch(() => null);
      if (body?.error) message = body.error;
    }
    throw new Error(message);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export function fetchAppConfig(): Promise<AppConfig> {
  return apiFetch<AppConfig>('/api/config', {}, false);
}

export function fetchBookmarks(params: {
  status: FilterStatus;
  tag: string;
  q: string;
  sort: SortBy;
}): Promise<{ bookmarks: Bookmark[]; stats: BookmarkStats }> {
  const sp = new URLSearchParams();
  sp.set('status', params.status);
  if (params.tag) sp.set('tag', params.tag);
  if (params.q.trim()) sp.set('q', params.q.trim());
  sp.set('sort', params.sort);
  return apiFetch<{ bookmarks: Bookmark[]; stats: BookmarkStats }>(`/api/bookmarks?${sp.toString()}`);
}

export async function createBookmark(input: BookmarkInput): Promise<Bookmark> {
  const data = await apiFetch<{ bookmark: Bookmark }>('/api/bookmarks', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return data.bookmark;
}

export async function updateBookmark(id: string, patch: Partial<BookmarkInput>): Promise<Bookmark> {
  const data = await apiFetch<{ bookmark: Bookmark }>(`/api/bookmarks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return data.bookmark;
}

export async function deleteBookmark(id: string): Promise<void> {
  await apiFetch(`/api/bookmarks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchUrlMetadata(url: string): Promise<{
  url: string;
  domain: string;
  title: string;
  note: string;
  favicon: string;
}> {
  return apiFetch(`/api/metadata?url=${encodeURIComponent(url)}`);
}

export function importBookmarks(
  payload: { html: string } | { bookmarks: unknown[] }
): Promise<{ imported: number; skipped: number }> {
  return apiFetch('/api/bookmarks/import', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function downloadExport(format: 'json' | 'html'): Promise<void> {
  const token = await getAuthToken();
  const res = await fetch(`/api/bookmarks/export?format=${format}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('导出失败，请重试');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `bookmarks-${dateTag}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
