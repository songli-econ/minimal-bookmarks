import { useRef, useState, type ChangeEvent } from 'react';
import { Download, FileCode2, FileJson, Upload, X } from 'lucide-react';
import { downloadExport, importBookmarks } from '../lib/api';

interface ImportExportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (summary: { imported: number; skipped: number }) => void;
}

export function ImportExportModal({ open, onClose, onImported }: ImportExportModalProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  async function handleExport(format: 'json' | 'html') {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await downloadExport(format);
      setMessage(`已开始下载 ${format.toUpperCase()} 备份文件`);
    } catch (err: unknown) {
      setError((err as Error)?.message || '导出失败');
    } finally {
      setBusy(false);
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const text = await file.text();
      let summary: { imported: number; skipped: number };

      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(text);
        const bookmarks = Array.isArray(parsed) ? parsed : parsed.bookmarks;
        if (!Array.isArray(bookmarks)) {
          throw new Error('JSON 文件缺少 bookmarks 数组');
        }
        summary = await importBookmarks({ bookmarks });
      } else {
        summary = await importBookmarks({ html: text });
      }

      setMessage(`成功导入 ${summary.imported} 条书签（跳过重复或无效 ${summary.skipped} 条）`);
      onImported(summary);
    } catch (err: unknown) {
      setError((err as Error)?.message || '导入失败，请确认文件为 JSON 或浏览器导出的 HTML');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-sheet modal-compact"
        role="dialog"
        aria-modal="true"
        aria-labelledby="io-modal-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <header className="modal-header">
          <h2 id="io-modal-title">导入与导出</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </header>

        <div className="io-body">
          {error && <div className="alert alert-error">{error}</div>}
          {message && <div className="alert alert-success">{message}</div>}

          <div className="io-section">
            <h3>导出书签</h3>
            <p>支持完整 JSON 备份或通用浏览器 HTML 格式（兼容 Chrome / Safari / Firefox）。</p>
            <div className="io-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void handleExport('json')}
              >
                <FileJson size={16} />
                <span>导出 JSON</span>
                <Download size={14} />
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void handleExport('html')}
              >
                <FileCode2 size={16} />
                <span>导出 HTML</span>
                <Download size={14} />
              </button>
            </div>
          </div>

          <div className="io-section">
            <h3>导入书签</h3>
            <p>自动去重已有网址。支持本应用导出的 `.json` 或浏览器导出的 `.html` 文件。</p>
            <input
              ref={fileRef}
              type="file"
              accept=".json,.html,.htm,application/json,text/html"
              hidden
              onChange={(e) => void handleFileChange(e)}
            />
            <button
              type="button"
              className="btn-primary full-width"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={16} />
              <span>{busy ? '正在处理...' : '选择 JSON / HTML 文件导入'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
