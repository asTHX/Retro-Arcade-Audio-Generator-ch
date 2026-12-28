import { KitConfig } from './audioEngine';

const STORAGE_KEY = 'byte_beats_library_v1';
const MAX_FAVORITES = 50;
const MAX_HISTORY = 20;

export interface KitLibrary {
  favorites: KitConfig[];
  history: KitConfig[];
}

const EMPTY_LIBRARY: KitLibrary = {
  favorites: [],
  history: [],
};

function ensureKitMetadata(kit: KitConfig): KitConfig {
  return {
    ...kit,
    id: kit.id || `kit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: kit.title || '复古芯片套件',
    createdAt: kit.createdAt || Date.now(),
    pads: kit.pads.map(p => ({
      ...p,
      volume: typeof p.volume === 'number' ? p.volume : 0.85,
    })),
  };
}

export function loadLibrary(): KitLibrary {
  if (typeof window === 'undefined') return EMPTY_LIBRARY;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_LIBRARY;
    const parsed = JSON.parse(raw) as Partial<KitLibrary>;
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.map(ensureKitMetadata) : [],
      history: Array.isArray(parsed.history) ? parsed.history.map(ensureKitMetadata) : [],
    };
  } catch {
    return EMPTY_LIBRARY;
  }
}

function saveLibrary(library: KitLibrary): KitLibrary {
  if (typeof window === 'undefined') return library;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
  } catch {
    // Handle storage quota by trimming history first
    try {
      const trimmed: KitLibrary = {
        favorites: library.favorites.slice(0, MAX_FAVORITES),
        history: library.history.slice(0, 8),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      return trimmed;
    } catch {
      // Ignore if storage is disabled
    }
  }
  return library;
}

export function addKitToHistory(library: KitLibrary, rawKit: KitConfig): KitLibrary {
  const kit = ensureKitMetadata(rawKit);
  const filtered = library.history.filter(item => item.id !== kit.id);
  const next: KitLibrary = {
    ...library,
    history: [kit, ...filtered].slice(0, MAX_HISTORY),
  };
  return saveLibrary(next);
}

export function toggleFavoriteKit(library: KitLibrary, rawKit: KitConfig): KitLibrary {
  const kit = ensureKitMetadata(rawKit);
  const exists = library.favorites.some(item => item.id === kit.id);
  const nextFavorites = exists
    ? library.favorites.filter(item => item.id !== kit.id)
    : [kit, ...library.favorites].slice(0, MAX_FAVORITES);

  return saveLibrary({
    ...library,
    favorites: nextFavorites,
  });
}

export function syncUpdatedKit(library: KitLibrary, rawKit: KitConfig): KitLibrary {
  const kit = ensureKitMetadata(rawKit);
  const updateList = (list: KitConfig[]) =>
    list.map(item => (item.id === kit.id ? kit : item));

  const next: KitLibrary = {
    favorites: updateList(library.favorites),
    history: updateList(library.history),
  };
  return saveLibrary(next);
}

export function renameStoredKit(library: KitLibrary, kitId: string, newTitle: string): KitLibrary {
  const trimmed = newTitle.trim();
  if (!trimmed) return library;
  const renameIn = (list: KitConfig[]) =>
    list.map(item => (item.id === kitId ? { ...item, title: trimmed } : item));

  return saveLibrary({
    favorites: renameIn(library.favorites),
    history: renameIn(library.history),
  });
}

export function removeStoredKit(
  library: KitLibrary,
  kitId: string,
  listType: 'favorites' | 'history'
): KitLibrary {
  const next: KitLibrary = {
    ...library,
    [listType]: library[listType].filter(item => item.id !== kitId),
  };
  return saveLibrary(next);
}

function isValidStoredKit(candidate: unknown): candidate is KitConfig {
  if (!candidate || typeof candidate !== 'object') return false;
  const k = candidate as any;
  if (typeof k.key !== 'string' || typeof k.tempo !== 'number') return false;
  if (!Array.isArray(k.pads) || k.pads.length === 0 || k.pads.length > 8) return false;
  return k.pads.every(
    (p: any) =>
      p &&
      typeof p === 'object' &&
      typeof p.name === 'string' &&
      typeof p.type === 'string' &&
      Array.isArray(p.sequence)
  );
}

export function serializeLibraryBackup(library: KitLibrary): string {
  return JSON.stringify(
    {
      app: 'byte-beats',
      version: 1,
      exportedAt: new Date().toISOString(),
      favorites: library.favorites,
      history: library.history,
    },
    null,
    2
  );
}

export function importLibraryBackup(
  current: KitLibrary,
  rawJson: string
): { library: KitLibrary; addedFavorites: number; addedHistory: number } {
  const parsed = JSON.parse(rawJson);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('备份文件格式无效');
  }

  const incomingFavs = Array.isArray(parsed.favorites)
    ? parsed.favorites.filter(isValidStoredKit).map(ensureKitMetadata)
    : [];
  const incomingHist = Array.isArray(parsed.history)
    ? parsed.history.filter(isValidStoredKit).map(ensureKitMetadata)
    : [];

  if (incomingFavs.length === 0 && incomingHist.length === 0) {
    throw new Error('备份文件中未找到有效的音色套件');
  }

  const existingFavIds = new Set(current.favorites.map(k => k.id));
  const newFavs = incomingFavs.filter(k => !existingFavIds.has(k.id));

  const existingHistIds = new Set(current.history.map(k => k.id));
  const newHist = incomingHist.filter(k => !existingHistIds.has(k.id));

  const merged: KitLibrary = {
    favorites: [...newFavs, ...current.favorites].slice(0, MAX_FAVORITES),
    history: [...newHist, ...current.history].slice(0, MAX_HISTORY),
  };

  return {
    library: saveLibrary(merged),
    addedFavorites: newFavs.length,
    addedHistory: newHist.length,
  };
}
