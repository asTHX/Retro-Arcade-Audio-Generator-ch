import React, { useRef, useState } from 'react';
import { KitConfig } from '../audioEngine';
import { KitLibrary, serializeLibraryBackup } from '../kitStorage';
import { exportLibraryJsonBackup } from '../exportAudio';
import { X, Star, Trash2, Pencil, Check, Play, Download, Upload } from 'lucide-react';

interface LibraryDrawerProps {
  open: boolean;
  onClose: () => void;
  library: KitLibrary;
  currentKitId?: string;
  formatKeyLabel: (rawKey: string) => string;
  formatVibeLabel: (rawVibe: string) => string;
  onLoadKit: (kit: KitConfig) => void;
  onToggleFavorite: (kit: KitConfig) => void;
  onRenameKit: (kitId: string, newTitle: string) => void;
  onDeleteKit: (kitId: string, listType: 'favorites' | 'history') => void;
  onImportBackup: (jsonText: string) => { addedFavorites: number; addedHistory: number };
}

function formatTimeLabel(timestamp?: number): string {
  if (!timestamp) return '';
  const d = new Date(timestamp);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${min}`;
}

export const LibraryDrawer: React.FC<LibraryDrawerProps> = ({
  open,
  onClose,
  library,
  currentKitId,
  formatKeyLabel,
  formatVibeLabel,
  onLoadKit,
  onToggleFavorite,
  onRenameKit,
  onDeleteKit,
  onImportBackup,
}) => {
  const [activeTab, setActiveTab] = useState<'favorites' | 'history'>('favorites');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const list = activeTab === 'favorites' ? library.favorites : library.history;
  const favoriteIds = new Set(library.favorites.map(k => k.id));
  const totalCount = library.favorites.length + library.history.length;

  const startRename = (kit: KitConfig) => {
    if (!kit.id) return;
    setEditingId(kit.id);
    setDraftTitle(kit.title || '复古芯片套件');
  };

  const commitRename = () => {
    if (editingId && draftTitle.trim()) {
      onRenameKit(editingId, draftTitle.trim());
    }
    setEditingId(null);
  };

  const handleExportBackup = async () => {
    if (totalCount === 0) {
      setBackupNotice('当前套件库为空，暂无可备份的内容。');
      return;
    }
    const json = serializeLibraryBackup(library);
    const res = await exportLibraryJsonBackup(json);
    setBackupNotice(res.message);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const { addedFavorites, addedHistory } = onImportBackup(text);
      setBackupNotice(`导入完成：新增 ${addedFavorites} 个收藏、${addedHistory} 条历史。`);
    } catch (err: any) {
      setBackupNotice(err?.message || '导入失败：请确认选择的是有效的 JSON 备份文件。');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="套件收藏与历史"
    >
      <div
        className="w-full md:w-[420px] max-h-[84dvh] md:max-h-full bg-white text-black rounded-t-3xl md:rounded-none md:border-l-2 border-black flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="md:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-black/20" />
        </div>

        {/* Drawer Header */}
        <div className="px-5 py-3.5 border-b border-black/10 flex items-center justify-between gap-3">
          <h2 className="font-rose text-2xl font-normal tracking-[0.08em] text-black">
            套件库
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭套件库"
            className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-[#eeeee7] transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Segmented Control */}
        <div className="px-5 pt-3 pb-2">
          <div className="grid grid-cols-2 p-1 bg-[#eeeee7] rounded-full">
            <button
              type="button"
              onClick={() => setActiveTab('favorites')}
              className={`h-10 rounded-full text-sm font-bold tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'favorites'
                  ? 'bg-black text-white'
                  : 'text-gray-600 hover:text-black'
              }`}
            >
              收藏夹（{library.favorites.length}）
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`h-10 rounded-full text-sm font-bold tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'history'
                  ? 'bg-black text-white'
                  : 'text-gray-600 hover:text-black'
              }`}
            >
              近期历史（{library.history.length}）
            </button>
          </div>
        </div>

        {/* Kit List */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2.5">
          {list.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="font-rose text-xl text-black/70 tracking-wider">
                {activeTab === 'favorites' ? '还没有收藏的音色套件' : '暂无历史生成记录'}
              </p>
              <p className="font-mono-ibm text-xs text-gray-500 tracking-wider">
                {activeTab === 'favorites'
                  ? '创作出喜欢的节拍后，点击顶部星标即可永久保存。'
                  : '每次生成的音色套件都会自动保存在这里，方便随时召回。'}
              </p>
            </div>
          ) : (
            list.map((item) => {
              const kitId = item.id || '';
              const isCurrent = Boolean(currentKitId && kitId === currentKitId);
              const isFav = favoriteIds.has(kitId);
              const isEditing = editingId === kitId;

              return (
                <div
                  key={`${activeTab}-${kitId}`}
                  className={`p-3.5 transition-colors border ${
                    isCurrent
                      ? 'bg-[#e5e5dd] border-black'
                      : 'bg-[#eeeee7] border-transparent hover:border-black/30'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5 sm:gap-2">
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={draftTitle}
                            onChange={(e) => setDraftTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename();
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            maxLength={24}
                            autoFocus
                            className="w-full px-2.5 py-1.5 text-base sm:text-sm bg-white border border-black outline-none"
                          />
                          <button
                            type="button"
                            onClick={commitRename}
                            aria-label="确认重命名"
                            className="w-9 h-9 sm:w-8 sm:h-8 shrink-0 flex items-center justify-center bg-black text-white cursor-pointer"
                          >
                            <Check size={15} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onLoadKit(item);
                            onClose();
                          }}
                          className="text-left w-full group cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-rose text-lg leading-tight text-black tracking-wide truncate group-hover:underline">
                              {item.title || '复古芯片套件'}
                            </span>
                            {isCurrent && (
                              <span className="text-[11px] font-bold text-black/60 shrink-0">
                                当前
                              </span>
                            )}
                          </div>
                        </button>
                      )}

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-600 font-mono-ibm tabular-nums">
                        <span>{formatKeyLabel(item.key)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.tempo} BPM</span>
                        {item.vibe && item.vibe !== 'Random' && item.vibe !== 'Vibe' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{formatVibeLabel(item.vibe)}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{item.source === 'local' ? '本地' : 'AI'}</span>
                        {item.createdAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{formatTimeLabel(item.createdAt)}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 sm:gap-1 shrink-0 pt-1 sm:pt-0 border-t border-black/10 sm:border-t-0">
                      <button
                        type="button"
                        onClick={() => {
                          onLoadKit(item);
                          onClose();
                        }}
                        title="加载套件"
                        aria-label="加载套件"
                        className="w-9 h-9 flex items-center justify-center rounded-full bg-black text-white hover:bg-gray-800 transition-colors cursor-pointer"
                      >
                        <Play size={14} fill="currentColor" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(item)}
                        title={isFav ? '取消收藏' : '收藏'}
                        aria-label={isFav ? '取消收藏' : '收藏'}
                        className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-black/10 transition-colors cursor-pointer"
                      >
                        <Star
                          size={16}
                          className={isFav ? 'text-black fill-black' : 'text-gray-500'}
                        />
                      </button>
                      {!isEditing && (
                        <button
                          type="button"
                          onClick={() => startRename(item)}
                          title="重命名"
                          aria-label="重命名"
                          className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-black/10 text-gray-600 transition-colors cursor-pointer"
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteKit(kitId, activeTab)}
                        title="删除"
                        aria-label="删除"
                        className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-red-100 text-gray-500 hover:text-red-600 transition-colors cursor-pointer"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Backup & Restore Footer (Protects local kits across APK reinstalls) */}
        <div className="px-5 py-3 border-t border-black/10 bg-[#f8f8f5] space-y-2">
          {backupNotice && (
            <p className="text-xs font-bold text-black/80 break-all">{backupNotice}</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleExportBackup}
              className="h-10 rounded-full border border-black bg-white hover:bg-[#eeeee7] text-xs font-bold tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download size={14} />
              <span>导出 JSON 备份</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-10 rounded-full bg-black text-white hover:bg-gray-800 text-xs font-bold tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload size={14} />
              <span>导入恢复备份</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
