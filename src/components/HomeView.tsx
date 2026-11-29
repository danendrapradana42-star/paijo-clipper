import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Clapperboard,
  Clipboard,
  Cookie,
  Download,
  Film,
  FolderUp,
  Layers,
  Link2,
  ListPlus,
  Play,
  Scissors,
  Square,
  Subtitles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type {
  BatchQueueItem,
  LinkImportProgressState,
  SubtitleMode,
  YoutubeCookiesStatus,
  YoutubePreviewInfo,
} from '../types/clipper';
import { formatClock } from '../utils/subtitles';
import { extractMultipleVideoUrls } from '../utils/videoLinks';

interface HomeViewProps {
  activeFile: File | null;
  activeLabel: string;
  clipsCount: number;
  subtitleMode: SubtitleMode;
  onChangeSubtitleMode: (mode: SubtitleMode) => void;
  clipLengthRange: string;
  onEnqueueFiles: (files: FileList | File[]) => void;
  onPickSubtitleFile: (file: File) => void;
  subtitleFileName: string;
  ytPreview: YoutubePreviewInfo | null;
  ytStatusMsg: string;
  ytStatusTone: 'idle' | 'ok' | 'error';
  onInspectYoutube: (url: string) => void;
  onImportYoutube: (url: string, quality: string, mode?: 'studio' | 'batch') => void;
  onCancelLinkImport?: () => void;
  linkImportProgress?: LinkImportProgressState;
  linkEngineReady?: boolean;
  linkEngineServerless?: boolean;
  linkEngineInstalling?: boolean;
  onInstallLinkEngine?: () => void;
  youtubeCookiesStatus?: YoutubeCookiesStatus;
  onSaveYoutubeCookies?: (cookiesText: string) => Promise<void>;
  onClearYoutubeCookies?: () => Promise<void>;
  ytImporting: boolean;
  batchQueue: BatchQueueItem[];
  batchRunning: boolean;
  batchGoal: 'auto-export' | 'analyze-only';
  onChangeBatchGoal: (goal: 'auto-export' | 'analyze-only') => void;
  batchBannerText: string;
  batchGlobalPct: number;
  exportedCount: number;
  onStartBatch: () => void;
  onStopBatch: () => void;
  onClearDoneBatch: () => void;
  onOpenBatchItem: (id: string) => void;
  onRemoveBatchItem: (id: string) => void;
  onGoStudio: () => void;
  onGoExports: () => void;
  onGoAiVideo: () => void;
}

export function HomeView(props: HomeViewProps) {
  const { t } = useTranslation();
  const {
    activeFile,
    activeLabel,
    clipsCount,
    subtitleMode,
    onChangeSubtitleMode,
    clipLengthRange,
    onEnqueueFiles,
    onPickSubtitleFile,
    subtitleFileName,
    ytPreview,
    ytStatusMsg,
    ytStatusTone,
    onInspectYoutube,
    onImportYoutube,
    onCancelLinkImport,
    linkImportProgress,
    linkEngineReady = false,
    linkEngineServerless = false,
    linkEngineInstalling = false,
    onInstallLinkEngine,
    youtubeCookiesStatus,
    onSaveYoutubeCookies,
    onClearYoutubeCookies,
    ytImporting,
    batchQueue,
    batchRunning,
    batchGoal,
    onChangeBatchGoal,
    batchBannerText,
    batchGlobalPct,
    exportedCount,
    onStartBatch,
    onStopBatch,
    onClearDoneBatch,
    onOpenBatchItem,
    onRemoveBatchItem,
    onGoStudio,
    onGoExports,
    onGoAiVideo,
  } = props;

  const [sourceTab, setSourceTab] = useState<'local' | 'youtube'>('local');
  const [dragOver, setDragOver] = useState(false);
  const [ytInput, setYtInput] = useState('');
  const [ytQuality, setYtQuality] = useState('720');
  const [thumbFailed, setThumbFailed] = useState(false);
  const [cookiesDrawerOpen, setCookiesDrawerOpen] = useState(false);
  const [cookiesDraft, setCookiesDraft] = useState('');
  const [cookiesBusy, setCookiesBusy] = useState(false);
  const [cookiesNotice, setCookiesNotice] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);
  const cookiesInputRef = useRef<HTMLInputElement>(null);

  const detectedLinksCount = extractMultipleVideoUrls(ytInput).length;

  const handlePasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) return;
      const text = await navigator.clipboard.readText();
      if (!text.trim()) return;
      const next = ytInput.trim() ? `${ytInput.trim()}\n${text.trim()}` : text.trim();
      setYtInput(next);
      setThumbFailed(false);
      onInspectYoutube(next);
    } catch {
      // Clipboard read permission denied; user can paste manually via Ctrl+V
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onEnqueueFiles(e.dataTransfer.files);
    }
  };

  const doneCount = batchQueue.filter((i) => i.status === 'done').length;
  const queuedCount = batchQueue.filter(
    (i) => i.status === 'queued' || i.status === 'stopped' || i.status === 'error'
  ).length;
  const totalMb = (batchQueue.reduce((sum, i) => sum + i.size, 0) / (1024 * 1024)).toFixed(1);

  const activeModeLabel =
    subtitleMode === 'none'
      ? t('home.modeNone')
      : subtitleMode === 'external'
        ? t('home.modeExternal')
        : t('home.modeAuto');

  return (
    <div className="space-y-6">
      {/* Studio Intake Header + 2-Column Workspace */}
      <section className="space-y-5">
        <div className="max-w-2xl space-y-2">
          <h1 className="text-2xl sm:text-3xl lg:text-[2rem] font-extrabold tracking-tight leading-[1.15] text-white [text-wrap:balance]">
            {t('home.heroTitleBefore')}
            <span className="text-[#ff6b00]">{t('home.heroTitleHighlight')}</span>
            {t('home.heroTitleAfter')}
          </h1>
          <p className="text-sm text-[#93a7cc] leading-relaxed">
            {t('home.heroDesc')}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_340px] gap-6 items-start">
          {/* Left Focal Composer with Integrated Source Switcher */}
          <div className="bg-[#101d3d] border border-[#243966] focus-within:border-[#ff6b00]/75 rounded-2xl overflow-hidden transition-colors">
            {/* Segmented Source Tabs */}
            <div
              role="tablist"
              aria-label="Sumber Video"
              className="grid grid-cols-2 bg-[#0a1329] border-b border-[#1e3159] p-1.5 gap-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={sourceTab === 'local'}
                onClick={() => setSourceTab('local')}
                className={`min-h-[44px] sm:min-h-0 px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                  sourceTab === 'local'
                    ? 'bg-[#16264d] text-white border border-[#2a4173]'
                    : 'text-[#93a7cc] hover:text-white border border-transparent'
                }`}
              >
                <Upload className={`w-3.5 h-3.5 ${sourceTab === 'local' ? 'text-[#ff6b00]' : ''}`} />
                {t('home.tabLocal')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sourceTab === 'youtube'}
                onClick={() => setSourceTab('youtube')}
                className={`min-h-[44px] sm:min-h-0 px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                  sourceTab === 'youtube'
                    ? 'bg-[#16264d] text-white border border-[#2a4173]'
                    : 'text-[#93a7cc] hover:text-white border border-transparent'
                }`}
              >
                <Link2 className={`w-3.5 h-3.5 ${sourceTab === 'youtube' ? 'text-[#ff6b00]' : ''}`} />
                {t('home.tabYoutube')}
              </button>
            </div>

            <div className="p-4 sm:p-5">
              {sourceTab === 'local' ? (
                <div className="space-y-4">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragEnter={(e) => e.preventDefault()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={handleDrop}
                    className={`border border-dashed rounded-xl px-5 py-9 text-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224] ${
                      dragOver
                        ? 'border-[#ff6b00] bg-[#ff6b00]/10'
                        : 'border-[#2a4173] bg-[#0c1733] hover:border-[#ff6b00]/75 hover:bg-[#0e1b3b]'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-xl bg-[#16264d] border border-[#2a4173] grid place-items-center mx-auto mb-3">
                      <FolderUp className="w-5 h-5 text-[#ff6b00]" />
                    </div>
                    <div className="text-sm font-bold text-white">
                      {t('home.dropTitle')}
                    </div>
                    <div className="text-xs text-[#93a7cc] mt-1">
                      {t('home.dropDesc')}
                    </div>
                    {activeFile && (
                      <div className="text-xs font-mono text-[#c7ff55] mt-3 truncate">
                        {t('home.activeFile', { name: activeFile.name })}
                      </div>
                    )}
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="video/*,.mp4,.webm,.mov,.m4v,.mkv,.avi,.mpeg,.mpg,.mts,.m2ts,.ts,.3gp"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        onEnqueueFiles(e.target.files);
                      }
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={srtInputRef}
                    type="file"
                    accept=".srt,.vtt,text/vtt,application/x-subrip"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onPickSubtitleFile(f);
                      e.target.value = '';
                    }}
                  />

                  <div className="pt-3.5 border-t border-[#1e3159] flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Subtitle mode"
                        value={subtitleMode}
                        onChange={(e) => onChangeSubtitleMode(e.target.value as SubtitleMode)}
                        className="min-h-[44px] sm:min-h-[36px] bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
                      >
                        <option value="auto">{t('home.subModeAuto')}</option>
                        <option value="external">{t('home.subModeExternal')}</option>
                        <option value="none">{t('home.subModeNone')}</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => srtInputRef.current?.click()}
                        className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#f1f5fc] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <Subtitles className="w-3.5 h-3.5 text-[#c7ff55]" />
                        {subtitleFileName ? subtitleFileName : t('home.pickSrt')}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {t('home.pickLocalVideo')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="bg-[#0c1733] border border-[#2a4173] focus-within:border-[#ff6b00] rounded-xl p-2 transition-colors space-y-2">
                    <textarea
                      rows={2}
                      value={ytInput}
                      disabled={ytImporting}
                      onChange={(e) => {
                        setYtInput(e.target.value);
                        setThumbFailed(false);
                        onInspectYoutube(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          if (!ytImporting) {
                            onImportYoutube(ytInput, ytQuality, detectedLinksCount > 1 ? 'batch' : 'studio');
                          }
                        }
                      }}
                      placeholder={t('home.ytPlaceholder')}
                      className="w-full min-w-0 resize-y bg-transparent text-white placeholder:text-[#8ca3cf] text-sm px-2 py-1.5 rounded-lg focus-visible:outline-none disabled:opacity-60"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#16264d]">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={ytImporting}
                          onClick={handlePasteFromClipboard}
                          className="min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11.5px] font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                          <Clipboard className="w-3.5 h-3.5 text-[#c7ff55]" />
                          Tempel
                        </button>
                        {ytInput.trim() && !ytImporting && (
                          <button
                            type="button"
                            onClick={() => {
                              setYtInput('');
                              setThumbFailed(false);
                              onInspectYoutube('');
                            }}
                            aria-label="Bersihkan link"
                            className="min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11.5px] font-semibold text-[#93a7cc] hover:text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                            Bersihkan
                          </button>
                        )}
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-[#93a7cc]">
                        {detectedLinksCount > 0
                          ? `${detectedLinksCount} link siap diproses`
                          : 'YouTube · TikTok · Instagram · Facebook · X · Vimeo · MP4'}
                      </span>
                    </div>
                  </div>

                  {ytPreview && ytPreview.id && (
                    <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[#0c1733] border border-[#1e3159]">
                      {ytPreview.thumbnail && !thumbFailed ? (
                        <img
                          src={ytPreview.thumbnail}
                          alt={ytPreview.title}
                          referrerPolicy="no-referrer"
                          onError={() => setThumbFailed(true)}
                          className="w-24 h-14 object-cover rounded-md bg-[#070e20] shrink-0"
                        />
                      ) : (
                        <div className="w-24 h-14 rounded-md bg-[#16264d] border border-[#2a4173] grid place-items-center shrink-0">
                          <Film className="w-5 h-5 text-[#ff6b00]" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] font-mono font-bold text-[#ff6b00] shrink-0">
                            {ytPreview.platformLabel || 'Video Link'}
                          </span>
                          <span className="text-xs font-bold text-white truncate">
                            {ytPreview.title}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#93a7cc] font-mono truncate">
                          {ytPreview.channel}
                          {ytPreview.duration > 0 ? ` · ${formatClock(ytPreview.duration)}` : ''}
                          {ytPreview.aspectRatioHint ? ` · ${ytPreview.aspectRatioHint}` : ''}
                          {ytPreview.subtitlesAvailable ? ' · Subtitle tersedia' : ''}
                          {ytPreview.canDownloadDirect ? ` · ${t('home.ytReady')}` : ` · ${t('home.ytMetaReady')}`}
                        </div>
                      </div>
                    </div>
                  )}

                  {linkImportProgress?.active && (
                    <div className="bg-[#0c1733] border border-[#ff6b00]/50 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#f1f5fc] font-medium truncate">
                          {linkImportProgress.stage || 'Mengunduh video…'}
                        </span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          {(linkImportProgress.speedText || linkImportProgress.etaText) && (
                            <span className="font-mono tabular-nums text-[11px] text-[#93a7cc]">
                              {[linkImportProgress.speedText, linkImportProgress.etaText]
                                .filter(Boolean)
                                .join(' · ETA ')}
                            </span>
                          )}
                          <span className="font-mono tabular-nums font-bold text-[#c7ff55]">
                            {Math.round(linkImportProgress.pct)}%
                          </span>
                          {onCancelLinkImport && (
                            <button
                              type="button"
                              onClick={onCancelLinkImport}
                              className="px-2 py-0.5 rounded-md bg-red-950/60 hover:bg-red-900/70 border border-red-500/40 text-[11px] font-semibold text-red-200 cursor-pointer"
                            >
                              Batalkan
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="h-1.5 bg-[#1a2d59] rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-[#ff6b00] transition-all duration-200"
                          style={{ width: `${Math.max(3, Math.min(100, linkImportProgress.pct))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {ytStatusMsg && (
                    <div
                      className={`text-xs px-3 py-2.5 rounded-lg border ${
                        ytStatusTone === 'error'
                          ? 'bg-red-950/30 border-red-500/40 text-red-200'
                          : ytStatusTone === 'ok'
                            ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                            : 'bg-[#0c1733] border-[#1e3159] text-[#dce6f7]'
                      }`}
                    >
                      {ytStatusMsg}
                    </div>
                  )}

                  {/* Optional YouTube / Platform Cookies (.txt) Drawer */}
                  <div className="bg-[#0c1733] border border-[#1e3159] rounded-xl px-3 py-2 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setCookiesDrawerOpen((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#dce6f7] hover:text-white cursor-pointer"
                      >
                        <Cookie className="w-3.5 h-3.5 text-[#ff8224]" />
                        <span>Cookies YouTube (.txt) Anti-403</span>
                        {youtubeCookiesStatus?.configured && (
                          <span className="font-mono text-[10.5px] text-[#c7ff55] ml-1">
                            · Aktif ({youtubeCookiesStatus.lineCount} baris)
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-1.5">
                        {youtubeCookiesStatus?.configured && onClearYoutubeCookies && (
                          <button
                            type="button"
                            disabled={cookiesBusy}
                            onClick={async () => {
                              setCookiesBusy(true);
                              setCookiesNotice('');
                              try {
                                await onClearYoutubeCookies();
                                setCookiesDraft('');
                                setCookiesNotice('Cookies dihapus.');
                              } catch (e) {
                                setCookiesNotice(e instanceof Error ? e.message : String(e));
                              } finally {
                                setCookiesBusy(false);
                              }
                            }}
                            className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-red-950/60 border border-[#2a4173] text-[10.5px] font-semibold text-[#93a7cc] hover:text-red-200 cursor-pointer"
                          >
                            Hapus
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCookiesDrawerOpen((v) => !v)}
                          className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[10.5px] font-semibold text-[#dce6f7] cursor-pointer"
                        >
                          {cookiesDrawerOpen ? 'Tutup' : 'Atur Cookies'}
                        </button>
                      </div>
                    </div>

                    {cookiesDrawerOpen && (
                      <div className="pt-2 border-t border-[#1e3159] space-y-2">
                        <p className="text-[11px] text-[#93a7cc]">
                          Unggah file <code className="text-[#dce6f7]">cookies.txt</code> (format Netscape) jika unduhan YouTube terkena batas umur atau error 403 / Sign-in required.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={cookiesInputRef}
                            type="file"
                            accept=".txt,text/plain"
                            className="hidden"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (!f || !onSaveYoutubeCookies) return;
                              setCookiesBusy(true);
                              setCookiesNotice('');
                              try {
                                const txt = await f.text();
                                setCookiesDraft(txt);
                                await onSaveYoutubeCookies(txt);
                                setCookiesNotice('File cookies.txt berhasil disimpan untuk yt-dlp.');
                              } catch (err) {
                                setCookiesNotice(err instanceof Error ? err.message : String(err));
                              } finally {
                                setCookiesBusy(false);
                              }
                            }}
                          />
                          <button
                            type="button"
                            disabled={cookiesBusy}
                            onClick={() => cookiesInputRef.current?.click()}
                            className="px-2.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Upload className="w-3.5 h-3.5 text-[#c7ff55]" />
                            Pilih File cookies.txt
                          </button>
                        </div>
                        <textarea
                          rows={3}
                          value={cookiesDraft}
                          onChange={(e) => setCookiesDraft(e.target.value)}
                          placeholder="# Netscape HTTP Cookie File (opsional tempel isi cookies.txt di sini)..."
                          className="w-full bg-[#070e20] text-[#dce6f7] border border-[#2a4173] rounded-lg p-2 font-mono text-[11px] focus:border-[#ff6b00] focus-visible:outline-none"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-[#c7ff55]">{cookiesNotice}</span>
                          <button
                            type="button"
                            disabled={cookiesBusy || !cookiesDraft.trim() || !onSaveYoutubeCookies}
                            onClick={async () => {
                              if (!onSaveYoutubeCookies || !cookiesDraft.trim()) return;
                              setCookiesBusy(true);
                              setCookiesNotice('');
                              try {
                                await onSaveYoutubeCookies(cookiesDraft);
                                setCookiesNotice('Cookies berhasil disimpan.');
                              } catch (err) {
                                setCookiesNotice(err instanceof Error ? err.message : String(err));
                              } finally {
                                setCookiesBusy(false);
                              }
                            }}
                            className="px-3 py-1 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-45 text-[#070e20] text-[11px] font-bold cursor-pointer disabled:cursor-not-allowed"
                          >
                            Simpan Cookies
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[#1e3159] flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Kualitas Video Link"
                        value={ytQuality}
                        disabled={ytImporting}
                        onChange={(e) => setYtQuality(e.target.value)}
                        className="min-h-[44px] sm:min-h-[36px] bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224] disabled:opacity-50"
                      >
                        <option value="720">{t('home.ytQuality720')}</option>
                        <option value="1080">{t('home.ytQuality1080')}</option>
                        <option value="360">{t('home.ytQuality360')}</option>
                      </select>

                      {linkEngineReady ? (
                        <span className="text-[11px] font-mono text-[#c7ff55]">
                          Engine Link: Siap · {t('home.ytTargetInfo', { range: clipLengthRange })}
                        </span>
                      ) : !linkEngineServerless && onInstallLinkEngine ? (
                        <button
                          type="button"
                          disabled={linkEngineInstalling || ytImporting}
                          onClick={onInstallLinkEngine}
                          className="min-h-[44px] sm:min-h-[34px] px-2.5 py-1 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11.5px] font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                          <Download className="w-3.5 h-3.5 text-[#ff6b00]" />
                          {linkEngineInstalling ? 'Memasang Engine…' : 'Pasang Engine Link'}
                        </button>
                      ) : (
                        <span className="text-xs font-mono tabular-nums text-[#93a7cc]">
                          {t('home.ytTargetInfo', { range: clipLengthRange })}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={ytImporting || detectedLinksCount === 0}
                        onClick={() => onImportYoutube(ytInput, ytQuality, 'batch')}
                        className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] disabled:opacity-40 border border-[#2a4173] text-xs font-semibold text-[#f1f5fc] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
                      >
                        <ListPlus className="w-3.5 h-3.5 text-[#c7ff55]" />
                        + Antrean Batch
                      </button>
                      <button
                        type="button"
                        disabled={ytImporting || detectedLinksCount === 0}
                        onClick={() =>
                          onImportYoutube(
                            ytInput,
                            ytQuality,
                            detectedLinksCount > 1 ? 'batch' : 'studio'
                          )
                        }
                        className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-40 text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
                      >
                        <ArrowUp className="w-3.5 h-3.5 stroke-[2.5]" />
                        {detectedLinksCount > 1
                          ? `Import ${detectedLinksCount} Link`
                          : t('home.ytImportTitle')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Studio Rail: Active Session & Direct Workflow Launchers */}
          <aside className="space-y-4">
            <div className="bg-[#101d3d] border border-[#1e3159] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Film className="w-4 h-4 text-[#ff6b00]" />
                  {t('home.sessionTitle')}
                </h2>
                {activeFile && (
                  <span className="text-[11px] font-mono tabular-nums font-bold text-[#c7ff55]">
                    {t('session.clipsCount', { count: clipsCount })}
                  </span>
                )}
              </div>

              <div className="bg-[#0c1733] border border-[#1e3159] rounded-xl p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-white truncate">
                  {activeFile ? activeLabel || activeFile.name : t('home.sessionNoVideo')}
                </div>
                <div className="text-[11.5px] text-[#93a7cc] leading-relaxed">
                  {activeFile
                    ? t('home.sessionReadyInfo', {
                        count: clipsCount,
                        mode: activeModeLabel,
                      })
                    : t('home.sessionEmptyInfo')}
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={onGoStudio}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  {activeFile ? t('home.ctaEditStudio') : t('home.ctaOpenStudio')}
                </button>

                {exportedCount > 0 && (
                  <button
                    type="button"
                    onClick={onGoExports}
                    className="w-full min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] inline-flex items-center justify-between cursor-pointer transition-colors"
                  >
                    <span>{t('nav.exports')}</span>
                    <span className="font-mono tabular-nums text-[#c7ff55]">{exportedCount}</span>
                  </button>
                )}
              </div>

              <div className="pt-3 border-t border-[#1e3159] space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#93a7cc] font-medium">Mode Subtitle Cepat</span>
                  <button
                    type="button"
                    onClick={() => onChangeSubtitleMode(subtitleMode === 'none' ? 'auto' : 'none')}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer transition-colors ${
                      subtitleMode === 'none'
                        ? 'bg-[#16264d] border-[#c7ff55]/60 text-[#c7ff55]'
                        : 'bg-[#0c1733] border-[#2a4173] text-[#dce6f7] hover:text-white'
                    }`}
                  >
                    {subtitleMode === 'none' ? t('home.tabNoSub') : activeModeLabel}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onGoAiVideo}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0c1733] hover:bg-[#142347] border border-[#1e3159] hover:border-[#2a4173] text-left flex items-center justify-between gap-3 cursor-pointer transition-colors group"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clapperboard className="w-4 h-4 text-[#ff6b00] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {t('home.tabAiVideo')}
                      </div>
                      <div className="text-[11px] text-[#93a7cc] truncate">
                        Naskah, gambar adegan, voice &amp; render
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-[#93a7cc] group-hover:text-white shrink-0" />
                </button>
              </div>
            </div>
          </aside>
        </div>
      </section>

      {/* Batch Queue Section */}
      {batchQueue.length > 0 && (
        <section className="bg-[#101d3d] border border-[#1e3159] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#ff6b00]" />
                {t('home.batchTitle')}
              </h2>
              <div className="text-xs font-mono tabular-nums text-[#93a7cc]">
                {t('home.batchMeta', { total: batchQueue.length, done: doneCount, mb: totalMb })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={t('home.batchTitle')}
                value={batchGoal}
                disabled={batchRunning}
                onChange={(e) => onChangeBatchGoal(e.target.value as 'auto-export' | 'analyze-only')}
                className="min-h-[44px] sm:min-h-[34px] bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224] disabled:opacity-50"
              >
                <option value="auto-export">{t('home.batchGoalExport')}</option>
                <option value="analyze-only">{t('home.batchGoalAnalyze')}</option>
              </select>
              <button
                type="button"
                disabled={batchRunning}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#f1f5fc] disabled:opacity-40 cursor-pointer"
              >
                {t('home.batchAdd')}
              </button>
              <button
                type="button"
                disabled={batchRunning || doneCount === 0}
                onClick={onClearDoneBatch}
                className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#f1f5fc] disabled:opacity-40 cursor-pointer"
              >
                {t('home.batchClearDone')}
              </button>
              {batchRunning ? (
                <button
                  type="button"
                  onClick={onStopBatch}
                  className="min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  {t('home.batchStop')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={queuedCount === 0}
                  onClick={onStartBatch}
                  className="min-h-[44px] sm:min-h-[34px] px-4 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-40 text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3 h-3 fill-current" />
                  {t('home.batchStart', { count: queuedCount || batchQueue.length })}
                </button>
              )}
            </div>
          </div>

          {batchBannerText && (
            <div className="bg-[#0c1733] border border-[#2a4173] rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-[#dce6f7]">{batchBannerText}</span>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-mono tabular-nums font-bold text-[#c7ff55]">
                    {Math.round(batchGlobalPct)}%
                  </span>
                  {exportedCount > 0 && (
                    <button
                      type="button"
                      onClick={onGoExports}
                      className="text-xs font-semibold text-[#c7ff55] hover:underline cursor-pointer"
                    >
                      {t('home.batchViewExports', { count: exportedCount })}
                    </button>
                  )}
                </div>
              </div>
              <div className="h-1.5 bg-[#1a2d59] rounded-sm overflow-hidden">
                <div
                  className="h-full bg-[#ff6b00] transition-all duration-200"
                  style={{ width: `${Math.max(0, Math.min(100, batchGlobalPct))}%` }}
                />
              </div>
            </div>
          )}

          <div className="space-y-2">
            {batchQueue.map((item, idx) => {
              const active =
                item.status === 'loading' ||
                item.status === 'analyzing' ||
                item.status === 'exporting';
              return (
                <div
                  key={item.id}
                  className={`bg-[#0c1733] border rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 ${
                    active
                      ? 'border-[#ff6b00]/70'
                      : item.status === 'done'
                        ? 'border-emerald-500/40'
                        : item.status === 'error'
                          ? 'border-red-500/45'
                          : 'border-[#1e3159]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="font-mono tabular-nums text-xs font-bold text-[#8ca3cf] w-6 shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-xs font-bold text-white truncate">{item.name}</div>
                      <div className="text-[11.5px] text-[#93a7cc] flex flex-wrap items-center gap-1.5">
                        <span className="font-mono tabular-nums">
                          {(item.size / (1024 * 1024)).toFixed(1)} MB
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            active
                              ? 'text-[#c7ff55] font-semibold'
                              : item.status === 'done'
                                ? 'text-emerald-400 font-semibold'
                                : item.status === 'error'
                                  ? 'text-red-400 font-semibold'
                                  : 'text-[#dce6f7]'
                          }
                        >
                          {item.statusText}
                        </span>
                        {item.clipsCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {t('session.clipsCount', { count: item.clipsCount })}
                            </span>
                          </>
                        )}
                        {item.exportedCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-emerald-400">
                              {t('home.batchExportedCount', { count: item.exportedCount })}
                            </span>
                          </>
                        )}
                      </div>
                      {active && (
                        <div className="h-1 bg-[#1a2d59] rounded-sm overflow-hidden">
                          <div
                            className="h-full bg-[#ff6b00] transition-all duration-150"
                            style={{ width: `${Math.max(5, Math.min(100, item.progress))}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={batchRunning}
                      onClick={() => onOpenBatchItem(item.id)}
                      className="min-h-[44px] sm:min-h-[32px] px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#f1f5fc] disabled:opacity-40 cursor-pointer"
                    >
                      {t('home.batchOpenStudio')}
                    </button>
                    <button
                      type="button"
                      disabled={batchRunning || active}
                      onClick={() => onRemoveBatchItem(item.id)}
                      aria-label={item.name}
                      className="min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] p-1.5 rounded-lg bg-[#16264d] hover:bg-red-950/50 border border-[#2a4173] text-[#93a7cc] hover:text-red-300 disabled:opacity-40 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
