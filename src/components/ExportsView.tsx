import { useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Film,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Search,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { ExportedClipRecord } from '../types/clipper';
import { getAiAspectRatioSpec } from '../utils/aiPipeline';
import { downloadAllProjectsZip, downloadProjectZip } from '../utils/zipExporter';

interface ExportsViewProps {
  records: ExportedClipRecord[];
  onBackToStudio: () => void;
  onRemoveRecord: (id: string) => void;
  onRemoveProject: (projectId: string) => void;
  onClearAll: () => void;
  onSendToAutoPost?: (selectedRecords: ExportedClipRecord[]) => void;
}

interface ProjectFolderGroup {
  projectId: string;
  projectName: string;
  items: ExportedClipRecord[];
  totalSizeBytes: number;
  latestAt: number;
}

export function ExportsView({
  records,
  onBackToStudio,
  onRemoveRecord,
  onRemoveProject,
  onClearAll,
  onSendToAutoPost,
}: ExportsViewProps) {
  const { t, bcp47 } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [zipBusyKey, setZipBusyKey] = useState<string | null>(null);
  const [zipProgressPct, setZipProgressPct] = useState(0);
  const [zipStatusText, setZipStatusText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  const selectedRecords = useMemo(
    () => records.filter((r) => selectedIds[r.id]),
    [records, selectedIds]
  );

  const toggleSelectRecord = (id: string) => {
    setSelectedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleSelectFolder = (items: ExportedClipRecord[]) => {
    const allSelected = items.length > 0 && items.every((it) => selectedIds[it.id]);
    setSelectedIds((prev) => {
      const next = { ...prev };
      for (const it of items) {
        next[it.id] = !allSelected;
      }
      return next;
    });
  };

  const projectFolders = useMemo<ProjectFolderGroup[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const map = new Map<string, ProjectFolderGroup>();

    for (const rec of records) {
      const matches =
        !q ||
        rec.projectName.toLowerCase().includes(q) ||
        rec.label.toLowerCase().includes(q) ||
        rec.filename.toLowerCase().includes(q) ||
        (rec.hook && rec.hook.toLowerCase().includes(q));
      if (!matches) continue;

      const key = rec.projectId || rec.sourceLabel || 'projek-utama';
      const existing = map.get(key);
      if (existing) {
        existing.items.push(rec);
        existing.totalSizeBytes += rec.sizeBytes;
        if (rec.createdAt > existing.latestAt) existing.latestAt = rec.createdAt;
      } else {
        map.set(key, {
          projectId: key,
          projectName: rec.projectName || rec.sourceLabel || t('utils.zipDefaultProject'),
          items: [rec],
          totalSizeBytes: rec.sizeBytes,
          latestAt: rec.createdAt,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.latestAt - a.latestAt);
  }, [records, searchQuery]);

  const toggleFolder = (projectId: string, idx: number) => {
    setCollapsedFolders((prev) => {
      const currentCollapsed = prev[projectId] ?? idx > 0;
      return { ...prev, [projectId]: !currentCollapsed };
    });
  };

  const setAllFoldersExpanded = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    for (const f of projectFolders) {
      next[f.projectId] = !expand;
    }
    setCollapsedFolders(next);
  };

  const handleDownloadAllZip = async () => {
    if (!records.length || zipBusyKey) return;
    setZipBusyKey('__all__');
    setZipProgressPct(5);
    setZipStatusText(t('studio.packingZip'));
    try {
      await downloadAllProjectsZip(records, (pct, label) => {
        setZipProgressPct(pct);
        setZipStatusText(label);
      });
    } catch (err) {
      setZipStatusText(err instanceof Error ? err.message : t('exports.zipError'));
    } finally {
      setZipBusyKey(null);
    }
  };

  const handleDownloadFolderZip = async (folder: ProjectFolderGroup) => {
    if (!folder.items.length || zipBusyKey) return;
    setZipBusyKey(folder.projectId);
    setZipProgressPct(5);
    setZipStatusText(t('studio.packingZip'));
    try {
      await downloadProjectZip(folder.items, folder.projectName, (pct, label) => {
        setZipProgressPct(pct);
        setZipStatusText(label);
      });
    } catch (err) {
      setZipStatusText(err instanceof Error ? err.message : t('exports.zipError'));
    } finally {
      setZipBusyKey(null);
    }
  };

  const handleCopyCaption = async (rec: ExportedClipRecord) => {
    const text = [rec.label, rec.hook ? `"${rec.hook}"` : '', rec.captionText || '']
      .filter(Boolean)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(rec.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === rec.id ? null : cur)), 1800);
    } catch {}
  };

  const handleShareRecord = async (rec: ExportedClipRecord) => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      await handleCopyCaption(rec);
      return;
    }
    try {
      const res = await fetch(rec.url);
      const blob = await res.blob();
      const file = new File([blob], rec.filename, {
        type: blob.type || (rec.ext === 'mp4' ? 'video/mp4' : 'video/webm'),
      });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: rec.label || rec.filename,
          text: rec.hook || rec.captionText || undefined,
        });
        return;
      }
      await navigator.share({
        title: rec.label || rec.filename,
        text: [rec.label, rec.hook, rec.captionText].filter(Boolean).join('\n'),
      });
    } catch {
      // User dismissed share sheet or share unavailable; silent fallback
    }
  };

  const totalBytes = records.reduce((acc, r) => acc + r.sizeBytes, 0);

  return (
    <section className="space-y-5">
      <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">{t('exports.title')}</h2>
            <p className="text-xs text-[#93a7cc] font-mono tabular-nums">
              {t('exports.summary', {
                folders: projectFolders.length,
                clips: records.length,
                mb: (totalBytes / (1024 * 1024)).toFixed(1),
              })}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {onSendToAutoPost && selectedRecords.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onSendToAutoPost(selectedRecords);
                  setSelectedIds({});
                }}
                className="px-3.5 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                {t('exports.sendBatchAutoPost', { count: selectedRecords.length })}
              </button>
            )}
            {records.length > 0 && (
              <button
                type="button"
                disabled={Boolean(zipBusyKey)}
                onClick={handleDownloadAllZip}
                className="px-3.5 py-2 rounded-lg bg-[#c7ff55] hover:bg-[#d6ff7d] disabled:opacity-50 text-[#111507] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Archive className="w-3.5 h-3.5" />
                {zipBusyKey === '__all__'
                  ? t('exports.packingZipPct', { pct: zipProgressPct })
                  : t('exports.downloadAllZip', { count: records.length })}
              </button>
            )}
            {records.length > 0 && (
              <button
                type="button"
                disabled={Boolean(zipBusyKey)}
                onClick={onClearAll}
                className="px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#e4ecfa] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t('exports.clearGallery')}
              </button>
            )}
            <button
              type="button"
              onClick={onBackToStudio}
              className="px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#e4ecfa] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('exports.backStudio')}
            </button>
          </div>
        </div>

        {records.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-[#1e3159]">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#8ca3cf] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('exports.searchPlaceholder')}
                className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg pl-8 pr-3 py-1.5 text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
              />
            </div>

            {projectFolders.length > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAllFoldersExpanded(true)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0c1733] hover:bg-[#16264d] border border-[#2a4173] text-[11.5px] font-semibold text-[#dce6f7] cursor-pointer"
                >
                  {t('exports.expandAll')}
                </button>
                <button
                  type="button"
                  onClick={() => setAllFoldersExpanded(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0c1733] hover:bg-[#16264d] border border-[#2a4173] text-[11.5px] font-semibold text-[#dce6f7] cursor-pointer"
                >
                  {t('exports.collapseAll')}
                </button>
              </div>
            )}
          </div>
        )}

        {(zipBusyKey || zipStatusText) && (
          <div className="bg-[#0c1733] border border-[#2a4173] rounded-lg p-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#dce6f7]">{zipStatusText}</span>
              <span className="font-mono tabular-nums font-bold text-[#c7ff55]">{zipProgressPct}%</span>
            </div>
            <div className="h-1.5 bg-[#1a2d59] rounded-sm overflow-hidden">
              <div
                className="h-full bg-[#c7ff55] transition-all duration-150"
                style={{ width: `${Math.max(4, Math.min(100, zipProgressPct))}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {records.length === 0 ? (
        <div className="bg-[#101d3d] border border-dashed border-[#2a4173] rounded-xl p-10 text-center space-y-3">
          <Film className="w-8 h-8 text-[#8ca3cf] mx-auto" />
          <div className="text-sm font-semibold text-white">{t('exports.emptyTitle')}</div>
          <p className="text-xs text-[#93a7cc] max-w-md mx-auto">
            {t('exports.emptyDesc')}
          </p>
          <button
            type="button"
            onClick={onBackToStudio}
            className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold cursor-pointer transition-colors"
          >
            {t('home.ctaOpenStudio')}
          </button>
        </div>
      ) : projectFolders.length === 0 ? (
        <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-8 text-center text-xs text-[#93a7cc]">
          {t('exports.noMatch', { query: searchQuery })}
        </div>
      ) : (
        <div className="space-y-4">
          {projectFolders.map((folder, idx) => {
            const isCollapsed = collapsedFolders[folder.projectId] ?? idx > 0;
            const isZippingThis = zipBusyKey === folder.projectId;
            const createdLabel = new Date(folder.latestAt).toLocaleTimeString(bcp47, {
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <section
                key={folder.projectId}
                className="bg-[#101d3d] border border-[#1e3159] rounded-xl overflow-hidden"
              >
                {/* 1 Folder Header */}
                <div className="p-4 flex flex-wrap items-center justify-between gap-3 bg-[#101d3d]">
                  <button
                    type="button"
                    onClick={() => toggleFolder(folder.projectId, idx)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                  >
                    <span className="w-9 h-9 rounded-lg bg-[#16264d] border border-[#2a4173] grid place-items-center shrink-0 text-[#c7ff55]">
                      {isCollapsed ? (
                        <Folder className="w-4 h-4" />
                      ) : (
                        <FolderOpen className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white truncate group-hover:text-[#c7ff55] transition-colors">
                          {folder.projectName}
                        </span>
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-[#93a7cc] shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#93a7cc] shrink-0" />
                        )}
                      </div>
                      <div className="text-[11.5px] font-mono tabular-nums text-[#93a7cc] mt-0.5">
                        {t('exports.folderMeta', {
                          count: folder.items.length,
                          mb: (folder.totalSizeBytes / (1024 * 1024)).toFixed(1),
                          time: createdLabel,
                        })}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {onSendToAutoPost && (
                      <button
                        type="button"
                        onClick={() => toggleSelectFolder(folder.items)}
                        className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        {folder.items.every((it) => selectedIds[it.id])
                          ? t('exports.unselectFolder')
                          : t('exports.selectFolder')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(zipBusyKey)}
                      onClick={() => handleDownloadFolderZip(folder)}
                      className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-[#c7ff55] hover:bg-[#d6ff7d] disabled:opacity-50 text-[#111507] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      {isZippingThis ? `ZIP (${zipProgressPct}%)…` : t('exports.downloadFolderZip')}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(zipBusyKey)}
                      onClick={() => onRemoveProject(folder.projectId)}
                      title={folder.projectName}
                      aria-label={folder.projectName}
                      className="min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] p-2 rounded-lg bg-[#16264d] hover:bg-red-950/50 border border-[#2a4173] text-[#93a7cc] hover:text-red-300 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Folder Contents */}
                {!isCollapsed && (
                  <div className="p-4 pt-3 border-t border-[#1e3159] bg-[#0c1733] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {folder.items.map((rec) => {
                      const isChecked = Boolean(selectedIds[rec.id]);
                      return (
                        <article
                          key={rec.id}
                          className={`bg-[#101d3d] border rounded-xl overflow-hidden flex flex-col transition-colors ${
                            isChecked ? 'border-[#ff6b00]' : 'border-[#1e3159]'
                          }`}
                        >
                          <div className="relative">
                            {onSendToAutoPost && (
                              <label className="absolute top-2 left-2 z-10 inline-flex items-center gap-1.5 bg-[#070e20]/85 border border-[#2a4173] rounded-md px-2 py-1 text-[11px] font-semibold text-white cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleSelectRecord(rec.id)}
                                />
                                <span>{t('exports.pickClip')}</span>
                              </label>
                            )}
                            <video
                              src={rec.url}
                              poster={rec.thumbnailDataUrl || undefined}
                              controls
                              playsInline
                              preload="metadata"
                              style={{
                                aspectRatio: rec.aspectRatio
                                  ? getAiAspectRatioSpec(rec.aspectRatio).cssAspect
                                  : '9 / 16',
                              }}
                              className="w-full bg-[#040915] block"
                            />
                          </div>
                        <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                          <div className="space-y-1 min-w-0">
                            <h3 className="text-xs font-bold text-white truncate" title={rec.label}>
                              {rec.label}
                            </h3>
                            <div className="text-[11px] font-mono tabular-nums text-[#93a7cc] leading-relaxed">
                              <span>
                                {rec.rangeText} · {(rec.sizeBytes / (1024 * 1024)).toFixed(1)} MB · {rec.ext.toUpperCase()}
                              </span>
                              {rec.aspectRatio && (
                                <span className="text-[#dce6f7]"> · {rec.aspectRatio}</span>
                              )}
                              {rec.renderSpeedFactor && rec.renderSpeedFactor >= 1.1 && (
                                <span className="text-emerald-300 font-semibold">
                                  {' '}· {rec.renderSpeedFactor.toFixed(1)}x
                                </span>
                              )}
                              {rec.thumbnailContrastScore !== undefined && (
                                <span className="text-[#c7ff55]">
                                  {t('exports.peakBadge', { score: Math.round(rec.thumbnailContrastScore) })}
                                </span>
                              )}
                            </div>
                            {rec.hook && (
                              <p className="text-[11px] text-[#b8c7e3] line-clamp-2 italic">
                                “{rec.hook}”
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <a
                              href={rec.url}
                              download={rec.filename}
                              className="min-h-[44px] sm:min-h-[34px] flex-1 py-2 sm:py-1.5 px-3 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5 text-[#c7ff55]" />
                              {t('exports.download')}
                            </a>
                            {onSendToAutoPost && (
                              <button
                                type="button"
                                onClick={() => onSendToAutoPost([rec])}
                                title={t('exports.quickAutoPostTip')}
                                aria-label={t('exports.quickAutoPostTip')}
                                className="min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] p-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {rec.thumbnailDataUrl && (
                              <a
                                href={rec.thumbnailDataUrl}
                                download={
                                  rec.thumbnailFilename ||
                                  `${rec.filename.replace(/\.[^.]+$/, '')}-peak.jpg`
                                }
                                title={t('exports.downloadThumbTip')}
                                aria-label={t('exports.downloadThumbAria', { label: rec.label })}
                                className="min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] p-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#c7ff55] hover:text-white inline-flex items-center justify-center transition-colors"
                              >
                                <ImageIcon className="w-3.5 h-3.5" />
                              </a>
                            )}
                            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                              <button
                                type="button"
                                onClick={() => void handleShareRecord(rec)}
                                title={t('exports.shareVideoTip')}
                                aria-label={t('exports.shareVideoAria', { label: rec.label })}
                                className="min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] p-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#c7ff55] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopyCaption(rec)}
                              title={t('exports.copyTitle')}
                              aria-label={rec.label}
                              className="min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] p-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#dce6f7] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer"
                            >
                              {copiedId === rec.id ? (
                                <Check className="w-3.5 h-3.5 text-[#c7ff55]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveRecord(rec.id)}
                              aria-label={rec.filename}
                              className="min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] p-2 rounded-lg bg-[#16264d] hover:bg-red-950/50 border border-[#2a4173] text-[#93a7cc] hover:text-red-300 inline-flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
