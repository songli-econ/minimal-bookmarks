import { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Check,
  Copy,
  ExternalLink,
  Pencil,
  Pin,
  Trash2,
} from 'lucide-react';
import type { Bookmark, ViewMode } from '../types';

interface BookmarkCardProps {
  bookmark: Bookmark;
  viewMode: ViewMode;
  activeTag: string;
  onSelectTag: (tag: string) => void;
  onEdit: (bookmark: Bookmark) => void;
  onTogglePin: (bookmark: Bookmark) => void;
  onToggleArchive: (bookmark: Bookmark) => void;
  onDelete: (bookmark: Bookmark) => void;
  onCopy: (url: string) => void;
}

function formatRelativeDate(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
}

export function BookmarkCard({
  bookmark,
  viewMode,
  activeTag,
  onSelectTag,
  onEdit,
  onTogglePin,
  onToggleArchive,
  onDelete,
  onCopy,
}: BookmarkCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const initial = (bookmark.domain || bookmark.title || '?').charAt(0).toUpperCase();

  function handleCopy() {
    onCopy(bookmark.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <article
      className={`bm-card ${viewMode === 'grid' ? 'bm-card-grid' : 'bm-card-list'} ${
        bookmark.pinned ? 'is-pinned' : ''
      }`}
    >
      <div className="bm-main">
        <div className="bm-favicon" aria-hidden="true">
          {!imgFailed && bookmark.favicon ? (
            <img
              src={bookmark.favicon}
              alt=""
              width={20}
              height={20}
              loading="lazy"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <span>{initial}</span>
          )}
        </div>

        <div className="bm-content">
          <div className="bm-title-row">
            <a
              href={bookmark.url}
              target="_blank"
              rel="noopener noreferrer"
              className="bm-title"
              title={bookmark.title}
            >
              {bookmark.title}
              <ExternalLink size={13} className="bm-ext-icon" aria-hidden="true" />
            </a>
            {bookmark.pinned && (
              <span className="pin-badge" title="已置顶">
                <Pin size={11} />
              </span>
            )}
          </div>

          <div className="bm-meta">
            <span className="bm-domain">{bookmark.domain}</span>
            <span className="bm-dot" aria-hidden="true">
              ·
            </span>
            <time dateTime={bookmark.createdAt}>{formatRelativeDate(bookmark.createdAt)}</time>
          </div>

          {bookmark.note && <p className="bm-note">{bookmark.note}</p>}

          {bookmark.tags.length > 0 && (
            <div className="bm-tags">
              {bookmark.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`tag-pill ${activeTag === tag ? 'active' : ''}`}
                  onClick={() => onSelectTag(activeTag === tag ? '' : tag)}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="bm-actions">
        <button
          type="button"
          className={`icon-btn ${bookmark.pinned ? 'active' : ''}`}
          onClick={() => onTogglePin(bookmark)}
          title={bookmark.pinned ? '取消置顶' : '置顶'}
          aria-label={bookmark.pinned ? '取消置顶' : '置顶'}
        >
          <Pin size={15} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={handleCopy}
          title="复制链接"
          aria-label="复制链接"
        >
          {copied ? <Check size={15} className="text-success" /> : <Copy size={15} />}
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={() => onEdit(bookmark)}
          title="编辑"
          aria-label="编辑书签"
        >
          <Pencil size={15} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={() => onToggleArchive(bookmark)}
          title={bookmark.archived ? '移出归档' : '归档'}
          aria-label={bookmark.archived ? '移出归档' : '归档'}
        >
          {bookmark.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
        </button>

        {confirmDelete ? (
          <button
            type="button"
            className="btn-danger-chip"
            onClick={() => onDelete(bookmark)}
            onBlur={() => setConfirmDelete(false)}
            autoFocus
          >
            确认删除
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn danger"
            onClick={() => setConfirmDelete(true)}
            title="删除"
            aria-label="删除书签"
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
    </article>
  );
}
