export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

export interface AppConfig {
  firebaseConfig: FirebaseWebConfig | null;
  authConfigured: boolean;
  localDevMode: boolean;
  storeType: 'firestore' | 'local';
}

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  picture: string;
  isLocalDemo?: boolean;
}

export interface Bookmark {
  id: string;
  url: string;
  title: string;
  note: string;
  tags: string[];
  domain: string;
  favicon: string;
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TagCount {
  name: string;
  count: number;
}

export interface BookmarkStats {
  total: number;
  active: number;
  pinned: number;
  archived: number;
  tags: TagCount[];
}

export interface BookmarkInput {
  url: string;
  title: string;
  note: string;
  tags: string[];
  pinned: boolean;
  archived?: boolean;
}

export type FilterStatus = 'active' | 'pinned' | 'archived';
export type SortBy = 'newest' | 'updated' | 'domain' | 'title';
export type ViewMode = 'list' | 'grid';
export type ThemeMode = 'system' | 'light' | 'dark';
