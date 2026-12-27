import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  Bookmark as BookmarkIcon,
  FolderSync,
  LayoutGrid,
  List,
  LogOut,
  Menu,
  Moon,
  Pin,
  Plus,
  Search,
  Sun,
  Tag,
  X,
} from 'lucide-react';
import { BookmarkCard } from './components/BookmarkCard';
import { BookmarkModal } from './components/BookmarkModal';
import { ImportExportModal } from './components/ImportExportModal';
import { LoginView } from './components/LoginView';
import {
  createBookmark,
  deleteBookmark,
  fetchAppConfig,
  fetchBookmarks,
  updateBookmark,
} from './lib/api';
import {
  consumeRedirectResult,
  initFirebaseAuth,
  signInLocalDemo,
  signInWithGoogle,
  signOutAll,
  subscribeAuth,
} from './lib/auth';
import type {
  AppConfig,
  Bookmark,
  BookmarkInput,
  BookmarkStats,
  FilterStatus,
  SortBy,
  ThemeMode,
  UserProfile,
  ViewMode,
} from './types';

const EMPTY_STATS: BookmarkStats = {
  total: 0,
  active: 0,
  pinned: 0,
  archived: 0,
  tags: [],
};

function applyTheme(mode: ThemeMode) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
  document.documentElement.dataset.theme = resolved;
}

export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [bootError, setBootError] = useState('');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [stats, setStats] = useState<BookmarkStats>(EMPTY_STATS);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState('');

  const [status, setStatus] = useState<FilterStatus>('active');
  const [activeTag, setActiveTag] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem('marklet-view');
    return saved === 'grid' ? 'grid' : 'list';
  });
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('marklet-theme');
    return saved === 'dark' || saved === 'light' ? saved : 'system';
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Bookmark | null>(null);
  const [ioModalOpen, setIoModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState('');

  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2400);
  }, []);

  // Theme sync
  useEffect(() => {
    applyTheme(theme);
    localStorage.setItem('marklet-theme', theme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => {
      if (theme === 'system') applyTheme('system');
    };
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('marklet-view', viewMode);
  }, [viewMode]);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchQuery), 180);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Boot: load runtime config & subscribe Firebase Auth
  useEffect(() => {
    let unsub = () => {};
    let cancelled = false;

    async function boot() {
      try {
        const cfg = await fetchAppConfig();
        if (cancelled) return;
        setConfig(cfg);

        if (cfg.firebaseConfig) {
          initFirebaseAuth(cfg.firebaseConfig);
          await consumeRedirectResult();
        }
        if (cancelled) return;

        unsub = subscribeAuth((u) => {
          setUser(u);
          setAuthReady(true);
        }, cfg.localDevMode);
      } catch (err: unknown) {
        if (!cancelled) {
          setBootError((err as Error)?.message || '无法连接到后端服务');
        }
      }
    }

    void boot();
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  const loadBookmarks = useCallback(async () => {
    if (!user) return;
    setLoadingList(true);
    setListError('');
    try {
      const data = await fetchBookmarks({
        status,
        tag: activeTag,
        q: debouncedQuery,
        sort: sortBy,
      });
      setBookmarks(data.bookmarks);
      setStats(data.stats);
    } catch (err: unknown) {
      setListError((err as Error)?.message || '加载书签失败');
    } finally {
      setLoadingList(false);
    }
  }, [user, status, activeTag, debouncedQuery, sortBy]);

  useEffect(() => {
    void loadBookmarks();
  }, [loadBookmarks]);

  // Global keyboard shortcuts (desktop)
  useEffect(() => {
    if (!user) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setEditing(null);
        setModalOpen(true);
        return;
      }

      if (inInput) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key.toLowerCase() === 'n' && !modalOpen && !ioModalOpen) {
        e.preventDefault();
        setEditing(null);
        setModalOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, modalOpen, ioModalOpen]);

  async function handleSaveBookmark(input: BookmarkInput) {
    if (editing) {
      await updateBookmark(editing.id, input);
      showToast('已更新书签');
    } else {
      await createBookmark(input);
      showToast('已收藏书签');
    }
    await loadBookmarks();
  }

  async function handleTogglePin(bm: Bookmark) {
    try {
      await updateBookmark(bm.id, { pinned: !bm.pinned });
      showToast(bm.pinned ? '已取消置顶' : '已置顶');
      await loadBookmarks();
    } catch (err: unknown) {
      showToast((err as Error)?.message || '操作失败');
    }
  }

  async function handleToggleArchive(bm: Bookmark) {
    try {
      await updateBookmark(bm.id, { archived: !bm.archived });
      showToast(bm.archived ? '已恢复到全部书签' : '已移入归档');
      await loadBookmarks();
    } catch (err: unknown) {
      showToast((err as Error)?.message || '操作失败');
    }
  }

  async function handleDelete(bm: Bookmark) {
    try {
      await deleteBookmark(bm.id);
      showToast('已删除书签');
      await loadBookmarks();
    } catch (err: unknown) {
      showToast((err as Error)?.message || '删除失败');
    }
  }

  function handleCopyUrl(url: string) {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url);
    }
    showToast('已复制链接');
  }

  function cycleTheme() {
    const isDark = document.documentElement.dataset.theme === 'dark';
    setTheme(isDark ? 'light' : 'dark');
  }

  async function handleSignOut() {
    await signOutAll();
    setUser(null);
    setBookmarks([]);
    setStats(EMPTY_STATS);
    setMobileMenuOpen(false);
    showToast('已退出登录');
  }

  if (bootError) {
    return (
      <main className="login-shell">
        <div className="login-card">
          <h1>连接失败</h1>
          <p className="login-subtitle">{bootError}</p>
          <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
            重试
          </button>
        </div>
      </main>
    );
  }

  if (!config || !authReady) {
    return (
      <main className="loading-shell">
        <div className="spinner" aria-label="加载中" />
      </main>
    );
  }

  if (!user) {
    return (
      <LoginView
        config={config}
        onGoogleLogin={signInWithGoogle}
        onLocalDemoLogin={() => setUser(signInLocalDemo())}
      />
    );
  }

  const isDarkNow =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const sidebarContent = (
    <div className="sidebar-inner">
      <nav className="nav-section" aria-label="书签视图">
        <button
          type="button"
          className={`nav-item ${status === 'active' && !activeTag ? 'active' : ''}`}
          onClick={() => {
            setStatus('active');
            setActiveTag('');
            setMobileMenuOpen(false);
          }}
        >
          <BookmarkIcon size={16} />
          <span>全部书签</span>
          <span className="nav-count">{stats.active}</span>
        </button>

        <button
          type="button"
          className={`nav-item ${status === 'pinned' ? 'active' : ''}`}
          onClick={() => {
            setStatus('pinned');
            setActiveTag('');
            setMobileMenuOpen(false);
          }}
        >
          <Pin size={16} />
          <span>置顶收藏</span>
          <span className="nav-count">{stats.pinned}</span>
        </button>

        <button
          type="button"
          className={`nav-item ${status === 'archived' ? 'active' : ''}`}
          onClick={() => {
            setStatus('archived');
            setActiveTag('');
            setMobileMenuOpen(false);
          }}
        >
          <Archive size={16} />
          <span>归档</span>
          <span className="nav-count">{stats.archived}</span>
        </button>
      </nav>

      <div className="sidebar-divider" />

      <section className="nav-section tags-section" aria-label="标签筛选">
        <div className="section-label">
          <Tag size={13} />
          <span>标签</span>
        </div>
        {stats.tags.length === 0 ? (
          <p className="sidebar-empty">添加书签时可附上标签</p>
        ) : (
          <div className="sidebar-tag-list">
            {stats.tags.map((t) => (
              <button
                key={t.name}
                type="button"
                className={`nav-item ${activeTag === t.name ? 'active' : ''}`}
                onClick={() => {
                  setStatus('active');
                  setActiveTag(activeTag === t.name ? '' : t.name);
                  setMobileMenuOpen(false);
                }}
              >
                <span className="tag-hash">#</span>
                <span className="truncate">{t.name}</span>
                <span className="nav-count">{t.count}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="sidebar-footer">
        <button
          type="button"
          className="nav-item"
          onClick={() => {
            setIoModalOpen(true);
            setMobileMenuOpen(false);
          }}
        >
          <FolderSync size={16} />
          <span>导入 / 导出</span>
        </button>

        <div className="account-card">
          {user.picture ? (
            <img src={user.picture} alt="" className="avatar" referrerPolicy="no-referrer" />
          ) : (
            <div className="avatar avatar-fallback">{user.name.charAt(0).toUpperCase()}</div>
          )}
          <div className="account-info">
            <div className="account-name truncate">{user.name}</div>
            <div className="account-email truncate">
              {user.isLocalDemo ? '本地预览存储' : user.email}
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void handleSignOut()}
            title="退出登录"
            aria-label="退出登录"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="icon-btn mobile-only"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="打开菜单"
          >
            <Menu size={20} />
          </button>
          <button
            type="button"
            className="brand-inline"
            onClick={() => {
              setStatus('active');
              setActiveTag('');
              setSearchQuery('');
            }}
          >
            <span className="brand-dot" aria-hidden="true" />
            <span className="brand-name">简签</span>
          </button>
        </div>

        <div className="search-wrap">
          <Search size={16} className="search-icon" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            className="search-input"
            placeholder="搜索标题、域名、标签或备注..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="搜索书签"
          />
          {searchQuery ? (
            <button
              type="button"
              className="search-clear"
              onClick={() => setSearchQuery('')}
              aria-label="清除搜索"
            >
              <X size={14} />
            </button>
          ) : (
            <kbd className="kbd-hint desktop-only">/</kbd>
          )}
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className="icon-btn"
            onClick={cycleTheme}
            title={isDarkNow ? '切换到浅色模式' : '切换到深色模式'}
            aria-label="切换明暗主题"
          >
            {isDarkNow ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <button
            type="button"
            className="btn-primary desktop-only"
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
          >
            <Plus size={16} />
            <span>添加书签</span>
          </button>
        </div>
      </header>

      <div className="app-body">
        <aside className="sidebar desktop-only">{sidebarContent}</aside>

        {mobileMenuOpen && (
          <div className="drawer-backdrop mobile-only" onMouseDown={() => setMobileMenuOpen(false)}>
            <aside className="mobile-drawer" onMouseDown={(e) => e.stopPropagation()}>
              <div className="drawer-header">
                <span className="brand-name">简签</span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="关闭菜单"
                >
                  <X size={18} />
                </button>
              </div>
              {sidebarContent}
            </aside>
          </div>
        )}

        <main className="content-area">
          {/* Mobile quick filter strip */}
          <div className="mobile-strip mobile-only">
            <button
              type="button"
              className={`strip-pill ${status === 'active' && !activeTag ? 'active' : ''}`}
              onClick={() => {
                setStatus('active');
                setActiveTag('');
              }}
            >
              全部 {stats.active}
            </button>
            <button
              type="button"
              className={`strip-pill ${status === 'pinned' ? 'active' : ''}`}
              onClick={() => {
                setStatus('pinned');
                setActiveTag('');
              }}
            >
              置顶 {stats.pinned}
            </button>
            <button
              type="button"
              className={`strip-pill ${status === 'archived' ? 'active' : ''}`}
              onClick={() => {
                setStatus('archived');
                setActiveTag('');
              }}
            >
              归档 {stats.archived}
            </button>
            {stats.tags.slice(0, 10).map((t) => (
              <button
                key={t.name}
                type="button"
                className={`strip-pill ${activeTag === t.name ? 'active' : ''}`}
                onClick={() => {
                  setStatus('active');
                  setActiveTag(activeTag === t.name ? '' : t.name);
                }}
              >
                #{t.name}
              </button>
            ))}
          </div>

          <div className="toolbar">
            <div className="toolbar-title">
              <h2>
                {activeTag
                  ? `#${activeTag}`
                  : status === 'pinned'
                    ? '置顶收藏'
                    : status === 'archived'
                      ? '归档书签'
                      : '全部书签'}
              </h2>
              <span className="toolbar-count">{bookmarks.length}</span>
              {activeTag && (
                <button
                  type="button"
                  className="clear-filter-btn"
                  onClick={() => setActiveTag('')}
                >
                  清除筛选
                </button>
              )}
            </div>

            <div className="toolbar-controls">
              <label className="sort-select" aria-label="排序方式">
                <ArrowUpDown size={14} aria-hidden="true" />
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)}>
                  <option value="newest">最新收藏</option>
                  <option value="updated">最近更新</option>
                  <option value="domain">按域名</option>
                  <option value="title">按标题</option>
                </select>
              </label>

              <div className="segmented desktop-only" role="group" aria-label="视图切换">
                <button
                  type="button"
                  className={viewMode === 'list' ? 'active' : ''}
                  onClick={() => setViewMode('list')}
                  aria-label="列表视图"
                >
                  <List size={15} />
                </button>
                <button
                  type="button"
                  className={viewMode === 'grid' ? 'active' : ''}
                  onClick={() => setViewMode('grid')}
                  aria-label="网格视图"
                >
                  <LayoutGrid size={15} />
                </button>
              </div>
            </div>
          </div>

          {listError && <div className="alert alert-error">{listError}</div>}

          {loadingList && bookmarks.length === 0 ? (
            <div className="skeleton-list" aria-label="正在加载书签">
              <div className="skeleton-card" />
              <div className="skeleton-card" />
              <div className="skeleton-card" />
            </div>
          ) : bookmarks.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon" aria-hidden="true">
                <BookmarkIcon size={28} />
              </div>
              <h3>
                {debouncedQuery || activeTag
                  ? '没有找到匹配的书签'
                  : status === 'archived'
                    ? '归档箱是空的'
                    : status === 'pinned'
                      ? '还没有置顶书签'
                      : '开始收藏你的第一个链接'}
              </h3>
              <p>
                {debouncedQuery || activeTag
                  ? '试试换个关键词，或者清空当前标签筛选。'
                  : '粘贴网址后会自动抓取标题与图标，随时在电脑和手机间同步。'}
              </p>
              {!debouncedQuery && !activeTag && status === 'active' && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    setEditing(null);
                    setModalOpen(true);
                  }}
                >
                  <Plus size={16} />
                  <span>添加第一个书签</span>
                </button>
              )}
            </div>
          ) : (
            <div className={viewMode === 'grid' ? 'bm-grid' : 'bm-list'}>
              {bookmarks.map((bm) => (
                <BookmarkCard
                  key={bm.id}
                  bookmark={bm}
                  viewMode={viewMode}
                  activeTag={activeTag}
                  onSelectTag={(tag) => {
                    setStatus('active');
                    setActiveTag(tag);
                  }}
                  onEdit={(item) => {
                    setEditing(item);
                    setModalOpen(true);
                  }}
                  onTogglePin={(item) => void handleTogglePin(item)}
                  onToggleArchive={(item) => void handleToggleArchive(item)}
                  onDelete={(item) => void handleDelete(item)}
                  onCopy={handleCopyUrl}
                />
              ))}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Floating Action Button */}
      <button
        type="button"
        className="fab mobile-only"
        onClick={() => {
          setEditing(null);
          setModalOpen(true);
        }}
        aria-label="添加书签"
      >
        <Plus size={22} />
      </button>

      <BookmarkModal
        open={modalOpen}
        editing={editing}
        existingTags={stats.tags}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onSubmit={handleSaveBookmark}
      />

      <ImportExportModal
        open={ioModalOpen}
        onClose={() => setIoModalOpen(false)}
        onImported={(summary) => {
          showToast(`已导入 ${summary.imported} 条书签`);
          void loadBookmarks();
        }}
      />

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
