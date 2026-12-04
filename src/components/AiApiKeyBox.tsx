import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type { CloudAiProviderId } from '../types/clipper';
import {
  BYOK_PROVIDER_PRESETS,
  getProviderPreset,
  testByokConnection,
  updateByokState,
  useByokAiConfig,
} from '../utils/byokStore';
import {
  deleteDesktopCloudApiKey,
  fetchDesktopCloudConfig,
  isDesktopRuntime,
  saveDesktopCloudApiKey,
  type DesktopCloudConfigSummary,
} from '../utils/localAiEngine';

interface AiApiKeyBoxProps {
  compact?: boolean;
  defaultOpen?: boolean;
  title?: string;
  subtitle?: string;
  onStatusMessage?: (msg: string) => void;
  onDesktopCloudUpdated?: (summary: DesktopCloudConfigSummary) => void;
}

export function AiApiKeyBox({
  compact = false,
  defaultOpen = false,
  title,
  subtitle,
  onStatusMessage,
  onDesktopCloudUpdated,
}: AiApiKeyBoxProps) {
  const { t } = useTranslation();
  const isDesktop = isDesktopRuntime();
  const { prefs, apiKey, hasUserKey, activePreset, setPrefs, setApiKey, clearKey } = useByokAiConfig();

  const [expanded, setExpanded] = useState(defaultOpen);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showKeyText, setShowKeyText] = useState(false);
  const [keyDraft, setKeyDraft] = useState(apiKey);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [desktopVaultSummary, setDesktopVaultSummary] = useState<DesktopCloudConfigSummary | null>(null);

  const resolvedTitle = title ?? t('byok.defaultTitle');
  const resolvedSubtitle = subtitle ?? t('byok.defaultSubtitle');

  const presetLabel = (id: CloudAiProviderId) => t(`byok.preset.${id}.label` as TranslationKey);
  const presetShortLabel = (id: CloudAiProviderId) => t(`byok.preset.${id}.shortLabel` as TranslationKey);
  const presetPlaceholder = (id: CloudAiProviderId) => t(`byok.preset.${id}.keyPlaceholder` as TranslationKey);
  const presetHelperNote = (id: CloudAiProviderId) => t(`byok.preset.${id}.helperNote` as TranslationKey);

  useEffect(() => {
    setKeyDraft(apiKey);
  }, [apiKey]);

  useEffect(() => {
    if (!isDesktop) return;
    fetchDesktopCloudConfig()
      .then((summary) => {
        setDesktopVaultSummary(summary);
        if (summary.vaultConfigured && summary.provider && summary.provider !== 'server_default') {
          updateByokState({
            prefs: {
              provider: summary.provider,
              model: summary.model || '',
              imageModel: summary.imageModel || '',
              ttsModel: summary.ttsModel || '',
              ttsVoice: summary.ttsVoice || '',
              baseUrl: summary.baseUrl || '',
            },
          });
        }
      })
      .catch(() => {});
  }, [isDesktop]);

  const handleSelectProvider = (nextProvider: CloudAiProviderId) => {
    setNotice(null);
    setPrefs({ provider: nextProvider });
    if (nextProvider === 'custom') {
      setShowAdvanced(true);
    }
  };

  const handleSaveAndTest = async (testToo: boolean) => {
    const cleanKey = keyDraft.trim();
    const activeShort = presetShortLabel(activePreset.id);
    if (prefs.provider !== 'server_default' && !cleanKey && !(isDesktop && desktopVaultSummary?.vaultConfigured)) {
      setNotice({
        ok: false,
        text: t('byok.errEnterKey', { provider: activeShort }),
      });
      return;
    }

    if (prefs.provider === 'custom' && !prefs.baseUrl.trim()) {
      setShowAdvanced(true);
      setNotice({
        ok: false,
        text: t('byok.errCustomBaseUrl'),
      });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      if (cleanKey) {
        setApiKey(cleanKey);
      }

      if (isDesktop && prefs.provider !== 'server_default') {
        const saved = await saveDesktopCloudApiKey({
          ...(cleanKey ? { apiKey: cleanKey } : {}),
          provider: prefs.provider,
          model: prefs.model,
          imageModel: prefs.imageModel,
          ttsModel: prefs.ttsModel,
          ttsVoice: prefs.ttsVoice,
          baseUrl: prefs.baseUrl,
        });
        setDesktopVaultSummary(saved);
        onDesktopCloudUpdated?.(saved);
      }

      if (testToo) {
        const res = await testByokConnection({
          provider: prefs.provider,
          apiKey: cleanKey || undefined,
          model: prefs.model,
          baseUrl: prefs.baseUrl,
          clientMode: isDesktop ? 'desktop' : 'web',
        });
        const msg = t('byok.msgConnected', {
          provider: activeShort || res.providerLabel,
          model: res.model,
          reply: res.reply,
        });
        setNotice({ ok: true, text: msg });
        onStatusMessage?.(msg);
      } else {
        const msg =
          prefs.provider === 'server_default'
            ? t('byok.msgDefaultServer')
            : isDesktop
              ? t('byok.msgSavedVault', { provider: activeShort })
              : t('byok.msgSavedBrowser', { provider: activeShort });
        setNotice({ ok: true, text: msg });
        onStatusMessage?.(msg);
      }
    } catch (err) {
      setNotice({
        ok: false,
        text: err instanceof Error ? err.message : t('byok.errSaveTest'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setNotice(null);
    try {
      setKeyDraft('');
      clearKey();
      if (isDesktop) {
        const updated = await deleteDesktopCloudApiKey();
        setDesktopVaultSummary(updated);
        onDesktopCloudUpdated?.(updated);
      }
      setNotice({ ok: true, text: t('byok.msgCleared') });
    } catch (err) {
      setNotice({
        ok: false,
        text: err instanceof Error ? err.message : t('byok.errClear'),
      });
    } finally {
      setBusy(false);
    }
  };

  const isCustomKeyActive =
    prefs.provider !== 'server_default' &&
    (hasUserKey || Boolean(isDesktop && desktopVaultSummary?.vaultConfigured));

  const badgeText = isCustomKeyActive
    ? t('byok.badgeActive', { provider: presetShortLabel(activePreset.id) })
    : isDesktop && desktopVaultSummary?.vaultConfigured
      ? t('byok.badgeVault', {
          provider: presetShortLabel(getProviderPreset(desktopVaultSummary.provider).id),
        })
      : t('byok.badgeDefault');

  return (
    <div className="bg-[#0c1733] border border-[#1e3159] rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#122146] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <KeyRound className="w-4 h-4 text-[#ff8224] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">{resolvedTitle}</div>
            {!compact && (
              <div className="text-[11px] text-[#93a7cc] truncate">
                {t('byok.headerHint')}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold whitespace-nowrap ${
              isCustomKeyActive
                ? 'border-emerald-700/60 bg-emerald-950/45 text-emerald-300'
                : 'border-[#2a4173] bg-[#070e20] text-[#dce6f7]'
            }`}
          >
            {badgeText}
          </span>
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-[#93a7cc]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#93a7cc]" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-[#1e3159] space-y-3">
          <p className="text-[11px] text-[#93a7cc] leading-relaxed">{resolvedSubtitle}</p>

          {/* Provider Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#b8c7e3] mb-1">
                {t('byok.providerLabel')}
              </label>
              <select
                value={prefs.provider}
                onChange={(e) => handleSelectProvider(e.target.value as CloudAiProviderId)}
                className="w-full min-h-[40px] bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
              >
                {BYOK_PROVIDER_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {presetLabel(p.id)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#b8c7e3] mb-1">
                {t('byok.keyLabel', { provider: presetShortLabel(activePreset.id) })}
              </label>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <input
                    type={showKeyText ? 'text' : 'password'}
                    value={keyDraft}
                    disabled={prefs.provider === 'server_default'}
                    onChange={(e) => {
                      setKeyDraft(e.target.value);
                      setApiKey(e.target.value);
                    }}
                    placeholder={
                      isDesktop && desktopVaultSummary?.vaultConfigured && !keyDraft
                        ? t('byok.vaultPlaceholder', { masked: desktopVaultSummary.maskedKey })
                        : presetPlaceholder(activePreset.id)
                    }
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full min-h-[40px] bg-[#070e20] text-white border border-[#2a4173] rounded-lg pl-2.5 pr-9 py-2 text-xs font-mono disabled:opacity-50 focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
                  />
                  {prefs.provider !== 'server_default' && (
                    <button
                      type="button"
                      onClick={() => setShowKeyText((v) => !v)}
                      aria-label={showKeyText ? t('byok.hideKey') : t('byok.showKey')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded text-[#93a7cc] hover:text-white cursor-pointer"
                    >
                      {showKeyText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Capability Chips + Provider Info */}
          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-2.5 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
              <span className="text-[#93a7cc] font-semibold mr-1">{t('byok.supportLabel')}</span>
              {(
                [
                  ['script', t('byok.capScript')],
                  ['image', t('byok.capImage')],
                  ['tts', t('byok.capTts')],
                  ['transcribe', t('byok.capTranscribe')],
                ] as const
              ).map(([capKey, capLabel]) => {
                const ok = activePreset.capabilities[capKey];
                return (
                  <span
                    key={capKey}
                    className={`px-2 py-0.5 rounded border ${
                      ok
                        ? 'border-emerald-700/60 bg-emerald-950/35 text-emerald-300'
                        : 'border-[#2a4173] bg-[#0c1733] text-[#8ca3cf]'
                    }`}
                  >
                    {capLabel}
                  </span>
                );
              })}
            </div>
            <p className="text-[11px] text-[#93a7cc] leading-snug">{presetHelperNote(activePreset.id)}</p>
          </div>

          {/* Advanced Model / Custom Base URL Settings */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-[11px] font-semibold text-[#c7ff55] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {showAdvanced ? t('byok.hideAdvanced') : t('byok.showAdvanced')}
            </button>

            {showAdvanced && (
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-[#070e20] border border-[#1e3159] rounded-lg p-3">
                <div>
                  <label className="block text-[10.5px] text-[#b8c7e3] mb-1">
                    {t('byok.textModelLabel')}
                  </label>
                  <input
                    type="text"
                    value={prefs.model}
                    onChange={(e) => setPrefs({ model: e.target.value })}
                    placeholder={activePreset.defaultModel}
                    className="w-full bg-[#0c1733] text-white border border-[#2a4173] rounded-md px-2.5 py-1.5 text-xs font-mono focus:border-[#ff6b00] focus-visible:outline-none"
                  />
                </div>

                {prefs.provider === 'custom' && (
                  <div>
                    <label className="block text-[10.5px] text-[#b8c7e3] mb-1">
                      {t('byok.baseUrlLabel')}
                    </label>
                    <input
                      type="url"
                      value={prefs.baseUrl}
                      onChange={(e) => setPrefs({ baseUrl: e.target.value })}
                      placeholder="https://api.together.xyz/v1"
                      className="w-full bg-[#0c1733] text-white border border-[#2a4173] rounded-md px-2.5 py-1.5 text-xs font-mono focus:border-[#ff6b00] focus-visible:outline-none"
                    />
                  </div>
                )}

                {(prefs.provider === 'openai' || prefs.provider === 'xai' || prefs.provider === 'custom') && (
                  <div>
                    <label className="block text-[10.5px] text-[#b8c7e3] mb-1">
                      {t('byok.imageModelLabel')}
                    </label>
                    <input
                      type="text"
                      value={prefs.imageModel}
                      onChange={(e) => setPrefs({ imageModel: e.target.value })}
                      placeholder={activePreset.defaultImageModel || 'gpt-image-1 / dall-e-3'}
                      className="w-full bg-[#0c1733] text-white border border-[#2a4173] rounded-md px-2.5 py-1.5 text-xs font-mono focus:border-[#ff6b00] focus-visible:outline-none"
                    />
                  </div>
                )}

                {(prefs.provider === 'openai' || prefs.provider === 'custom') && (
                  <div>
                    <label className="block text-[10.5px] text-[#b8c7e3] mb-1">
                      {t('byok.openaiVoiceLabel')}
                    </label>
                    <select
                      value={prefs.ttsVoice}
                      onChange={(e) => setPrefs({ ttsVoice: e.target.value })}
                      className="w-full bg-[#0c1733] text-white border border-[#2a4173] rounded-md px-2.5 py-1.5 text-xs"
                    >
                      <option value="">{t('byok.voiceAuto')}</option>
                      <option value="onyx">{t('byok.voiceOnyx')}</option>
                      <option value="alloy">{t('byok.voiceAlloy')}</option>
                      <option value="echo">{t('byok.voiceEcho')}</option>
                      <option value="fable">{t('byok.voiceFable')}</option>
                      <option value="nova">{t('byok.voiceNova')}</option>
                      <option value="shimmer">{t('byok.voiceShimmer')}</option>
                      <option value="ash">ash</option>
                      <option value="coral">coral</option>
                      <option value="sage">sage</option>
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveAndTest(true)}
                className="min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {busy
                  ? t('byok.testing')
                  : isDesktop
                    ? t('byok.saveVaultTest')
                    : t('byok.enableTest')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveAndTest(false)}
                className="min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] cursor-pointer disabled:opacity-50"
              >
                {t('byok.applyOnly')}
              </button>
              {(isCustomKeyActive || keyDraft) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleClear()}
                  className="min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-red-950/40 hover:bg-red-950/70 border border-red-800/60 text-xs font-semibold text-red-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('byok.deleteKey')}
                </button>
              )}
            </div>
            <span className="text-[10.5px] text-[#8ca3cf]">
              {isDesktop ? t('byok.footerDesktop') : t('byok.footerWeb')}
            </span>
          </div>

          {notice && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
                notice.ok
                  ? 'border-emerald-700/60 bg-emerald-950/35 text-emerald-200'
                  : 'border-red-700/60 bg-red-950/35 text-red-200'
              }`}
            >
              {notice.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{notice.text}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface AiApiKeyModalProps {
  open: boolean;
  onClose: () => void;
  onStatusMessage?: (msg: string) => void;
}

export function AiApiKeyModal({ open, onClose, onStatusMessage }: AiApiKeyModalProps) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl bg-[#0a1329] border border-[#2a4173] p-4 sm:p-5 space-y-3 shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1e3159]">
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound className="w-4 h-4 text-[#ff8224] shrink-0" />
            <h2 id="byok-modal-title" className="text-sm font-bold text-white truncate">
              {t('byok.modalTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('byok.modalClose')}
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] text-[#dce6f7] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <AiApiKeyBox defaultOpen onStatusMessage={onStatusMessage} />
      </div>
    </div>
  );
}
