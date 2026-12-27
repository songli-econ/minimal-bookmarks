import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Loader2, Pin, Sparkles, X } from 'lucide-react';
import { fetchUrlMetadata } from '../lib/api';
import type { Bookmark, BookmarkInput, TagCount } from '../types';

interface BookmarkModalProps {
  open: boolean;
  editing: Bookmark | null;
  existingTags: TagCount[];
  onClose: () => void;
  onSubmit: (input: BookmarkInput) => Promise<void>;
}

export function BookmarkModal({
  open,
  editing,
  existingTags,
  onClose,
  onSubmit,
}: BookmarkModalProps) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [pinned, setPinned] = useState(false);
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const urlInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setTagDraft('');
    if (editing) {
      setUrl(editing.url);
      setTitle(editing.title);
      setNote(editing.note);
      setTags(editing.tags);
      setPinned(editing.pinned);
    } else {
      setUrl('');
      setTitle('');
      setNote('');
      setTags([]);
      setPinned(false);
    }
    const t = setTimeout(() => urlInputRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [open, editing]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function addTagFromDraft(raw: string) {
    const pieces = raw
      .split(/[,，\s]+/)
      .map((s) => s.trim().replace(/^#+/, '').toLowerCase().slice(0, 32))
      .filter(Boolean);
    if (pieces.length === 0) return;
    setTags((prev) => {
      const next = [...prev];
      for (const p of pieces) {
        if (!next.includes(p) && next.length < 10) {
          next.push(p);
        }
      }
      return next;
    });
    setTagDraft('');
  }

  function handleTagKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
      e.preventDefault();
      addTagFromDraft(tagDraft);
    } else if (e.key === 'Backspace' && !tagDraft && tags.length > 0) {
      setTags((prev) => prev.slice(0, -1));
    }
  }

  function toggleSuggestedTag(name: string) {
    setTags((prev) =>
      prev.includes(name) ? prev.filter((t) => t !== name) : prev.length < 10 ? [...prev, name] : prev
    );
  }

  async function handleFetchMetadata(targetUrl?: string) {
    const candidate = (targetUrl ?? url).trim();
    if (!candidate) return;
    setError('');
    setFetchingMeta(true);
    try {
      const meta = await fetchUrlMetadata(candidate);
      setUrl(meta.url);
      if (!title.trim() || !editing) {
        setTitle((prev) => (prev.trim() ? prev : meta.title));
      }
      if (!note.trim() && meta.note) {
        setNote(meta.note);
      }
    } catch (err: unknown) {
      setError((err as Error)?.message || '未能自动解析页面标题，可手动填写');
    } finally {
      setFetchingMeta(false);
    }
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    const finalTags = [...tags];
    if (tagDraft.trim()) {
      for (const p of tagDraft.split(/[,，\s]+/)) {
        const clean = p.trim().replace(/^#+/, '').toLowerCase().slice(0, 32);
        if (clean && !finalTags.includes(clean) && finalTags.length < 10) {
          finalTags.push(clean);
        }
      }
    }

    setSubmitting(true);
    try {
      await onSubmit({
        url: url.trim(),
        title: title.trim(),
        note: note.trim(),
        tags: finalTags,
        pinned,
      });
      onClose();
    } catch (err: unknown) {
      setError((err as Error)?.message || '保存失败，请检查输入');
    } finally {
      setSubmitting(false);
    }
  }

  const suggestedTags = existingTags.slice(0, 8);

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bm-modal-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <header className="modal-header">
          <h2 id="bm-modal-title">{editing ? '编辑书签' : '添加书签'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </header>

        <form className="modal-form" onSubmit={handleFormSubmit}>
          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}

          <div className="field">
            <label htmlFor="bm-url">网址 URL</label>
            <div className="url-input-row">
              <input
                ref={urlInputRef}
                id="bm-url"
                type="text"
                inputMode="url"
                placeholder="https://example.com"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onBlur={() => {
                  if (!editing && url.trim() && !title.trim()) {
                    void handleFetchMetadata(url);
                  }
                }}
                required
              />
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => void handleFetchMetadata()}
                disabled={fetchingMeta || !url.trim()}
                title="自动读取网页标题和简介"
              >
                {fetchingMeta ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                <span>识别</span>
              </button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="bm-title">标题</label>
            <input
              id="bm-title"
              type="text"
              placeholder="留空则默认使用域名"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={300}
            />
          </div>

          <div className="field">
            <label htmlFor="bm-note">简短备注（可选）</label>
            <textarea
              id="bm-note"
              rows={2}
              placeholder="记录为什么收藏这个链接..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
            />
          </div>

          <div className="field">
            <label htmlFor="bm-tags">标签（按回车或逗号添加）</label>
            <div className="tag-editor">
              {tags.map((t) => (
                <span key={t} className="tag-chip">
                  #{t}
                  <button
                    type="button"
                    aria-label={`移除标签 ${t}`}
                    onClick={() => setTags((prev) => prev.filter((item) => item !== t))}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
              <input
                id="bm-tags"
                type="text"
                placeholder={tags.length === 0 ? '例如：工具, 阅读, 设计' : '添加更多...'}
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={handleTagKeyDown}
                onBlur={() => addTagFromDraft(tagDraft)}
              />
            </div>

            {suggestedTags.length > 0 && (
              <div className="suggested-tags">
                {suggestedTags.map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    className={`tag-pill ${tags.includes(t.name) ? 'active' : ''}`}
                    onClick={() => toggleSuggestedTag(t.name)}
                  >
                    #{t.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
            />
            <Pin size={14} />
            <span>置顶到列表顶部</span>
          </label>

          <footer className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn-primary" disabled={submitting || !url.trim()}>
              {submitting ? '正在保存...' : editing ? '保存修改' : '保存书签'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
