import { tActive } from '../i18n/translations';
import type {
  ClipCandidate,
  FramingMode,
  HookOverlaySettings,
  WatermarkSettings,
} from '../types/clipper';

export interface ParsedStudioEditPlan {
  handled: boolean;
  summary: string;
  nudge?: { edge: 'start' | 'end'; deltaSec: number };
  clipPatch?: Partial<ClipCandidate>;
  framingMode?: FramingMode;
  hookOverlayPatch?: Partial<HookOverlaySettings>;
  watermarkPatch?: Partial<WatermarkSettings>;
  replaceWord?: { from: string; to: string };
  removeDeadAir?: boolean;
}

export function parseLocalStudioEditCommand(rawText: string): ParsedStudioEditPlan {
  const raw = String(rawText || '').trim();
  const low = raw.toLowerCase();
  if (!raw) {
    return { handled: false, summary: '' };
  }

  // 1. Dead air removal
  if (/hapus\s+hening|buang\s+(?:jeda|hening|diam)|remove\s+dead\s*air|cut\s+silence/i.test(low)) {
    return {
      handled: true,
      removeDeadAir: true,
      summary: tActive('utils.editDeadAir'),
    };
  }

  // 2. Extend / Trim clip boundaries: "perpanjang 5 detik", "pangkas akhir 3s", "mundurkan awal 2 detik"
  const extendMatch =
    /(?:perpanjang|tambah(?:\s+akhir)?|extend|longer)\s+(\d+(?:\.\d+)?)\s*(?:d(?:etik)?|s(?:ec(?:onds?)?)?)?/i.exec(
      low
    );
  if (extendMatch) {
    const sec = Math.max(0.5, Math.min(30, Number(extendMatch[1]) || 3));
    return {
      handled: true,
      nudge: { edge: 'end', deltaSec: sec },
      summary: tActive('utils.editExtendEnd', { sec }),
    };
  }

  const trimEndMatch =
    /(?:pangkas|potong|kurangi|shorten|trim)\s*(?:akhir\s*)?(\d+(?:\.\d+)?)\s*(?:d(?:etik)?|s(?:ec(?:onds?)?)?)?/i.exec(
      low
    );
  if (trimEndMatch) {
    const sec = Math.max(0.5, Math.min(30, Number(trimEndMatch[1]) || 3));
    const isStart = /\bawal\b|\bstart\b/i.test(low);
    return {
      handled: true,
      nudge: { edge: isStart ? 'start' : 'end', deltaSec: isStart ? sec : -sec },
      summary: isStart
        ? tActive('utils.editAdvanceStart', { sec })
        : tActive('utils.editTrimEnd', { sec }),
    };
  }

  const rewindStartMatch =
    /(?:mundurkan|majukan\s+ke\s+kiri)\s*(?:awal\s*)?(\d+(?:\.\d+)?)\s*(?:d(?:etik)?|s(?:ec(?:onds?)?)?)?/i.exec(
      low
    );
  if (rewindStartMatch) {
    const sec = Math.max(0.5, Math.min(30, Number(rewindStartMatch[1]) || 3));
    return {
      handled: true,
      nudge: { edge: 'start', deltaSec: -sec },
      summary: tActive('utils.editRewindStart', { sec }),
    };
  }

  // 3. Playback speed: "kecepatan 1.25x", "speed 1.5", "lambatkan 0.85x"
  const speedMatch =
    /(?:kecepatan|speed|laju|cepatkan|lambatkan)\s*(\d+(?:\.\d+)?)\s*x?/i.exec(low) ||
    /^(\d+(?:\.\d+)?)x$/i.exec(low);
  if (speedMatch) {
    const rate = Math.max(0.75, Math.min(1.5, Math.round(Number(speedMatch[1]) * 100) / 100 || 1));
    return {
      handled: true,
      clipPatch: { playbackRate: rate },
      summary: tActive('utils.editSpeed', { rate }),
    };
  }

  // 4. Audio gain / volume: "volume 140%", "gain 1.3"
  const gainPctMatch = /(?:volume|audio|suara|gain)\s*(\d{2,3})\s*%/i.exec(low);
  if (gainPctMatch) {
    const gain = Math.max(0.5, Math.min(2.0, Number(gainPctMatch[1]) / 100));
    return {
      handled: true,
      clipPatch: { audioGain: Math.round(gain * 100) / 100 },
      summary: tActive('utils.editGain', { pct: Math.round(gain * 100) }),
    };
  }
  const gainDecMatch = /(?:volume|gain)\s*(\d+(?:\.\d+)?)x?/i.exec(low);
  if (gainDecMatch) {
    const gain = Math.max(0.5, Math.min(2.0, Number(gainDecMatch[1]) || 1));
    return {
      handled: true,
      clipPatch: { audioGain: Math.round(gain * 100) / 100 },
      summary: tActive('utils.editGain', { pct: Math.round(gain * 100) }),
    };
  }

  // 5. Audio fade toggle
  if (/fade/i.test(low)) {
    const enable = !/matikan|nonaktif|hapus|off|disable/i.test(low);
    return {
      handled: true,
      clipPatch: { audioFade: enable },
      summary: enable ? tActive('utils.editFadeOn') : tActive('utils.editFadeOff'),
    };
  }

  // 6. Hook 5s teaser toggle
  if (/hook\s*5|teaser/i.test(low)) {
    const enable = !/matikan|nonaktif|hapus|off|disable/i.test(low);
    return {
      handled: true,
      clipPatch: { hookTeaserEnabled: enable },
      summary: enable ? tActive('utils.editHookTeaserOn') : tActive('utils.editHookTeaserOff'),
    };
  }

  // 7. Hook intro typography title overlay / watermark toggles
  if (/(?:overlay|kartu|typogra(?:fi|phi|phy)|intro)\s*judul|(?:judul\s*typogra(?:fi|phi|phy))/i.test(low)) {
    const enable = !/matikan|nonaktif|hapus|off|disable/i.test(low);
    const style = /neon/i.test(low)
      ? 'neon_glow'
      : /stabilo|marker/i.test(low)
        ? 'marker_highlight'
        : /komik|comic/i.test(low)
          ? 'comic_pop'
          : /editorial|serif/i.test(low)
            ? 'editorial_serif'
            : /gradient/i.test(low)
              ? 'gradient_flare'
              : /impact|kinetic/i.test(low)
                ? 'kinetic_impact'
                : /banner/i.test(low)
                  ? 'banner'
                  : undefined;
    return {
      handled: true,
      hookOverlayPatch: style ? { enabled: enable, style } : { enabled: enable },
      summary: enable ? tActive('utils.editHookCardOn') : tActive('utils.editHookCardOff'),
    };
  }
  if (/watermark/i.test(low)) {
    const enable = !/matikan|nonaktif|hapus|off|disable/i.test(low);
    return {
      handled: true,
      watermarkPatch: { enabled: enable },
      summary: enable ? tActive('utils.editWatermarkOn') : tActive('utils.editWatermarkOff'),
    };
  }

  // 8. Mute / censor words: "sensor kata sponsor, judol" or "bisukan kata foo"
  const muteMatch = /^(?:sensor|bisukan|mute)(?:\s+kata)?\s+(.+)$/i.exec(raw);
  if (muteMatch) {
    const words = muteMatch[1]
      .split(/[,;]+/)
      .map((w) => w.trim())
      .filter(Boolean);
    if (words.length > 0) {
      return {
        handled: true,
        clipPatch: { mutedWords: words },
        summary: tActive('utils.editMuteWords', { words: words.join(', ') }),
      };
    }
  }

  // 9. Replace subtitle word: "ganti kata X jadi Y" / "ubah X menjadi Y" / "replace X with Y"
  const repMatch =
    /^(?:ganti|ubah|replace)(?:\s+kata)?\s+["']?(.+?)["']?\s+(?:jadi|menjadi|ke|with|to)\s+["']?(.+?)["']?$/i.exec(
      raw
    );
  if (repMatch && repMatch[1].trim() && repMatch[2].trim()) {
    const from = repMatch[1].trim();
    const to = repMatch[2].trim();
    return {
      handled: true,
      replaceWord: { from, to },
      summary: tActive('utils.editReplaceWord', { from, to }),
    };
  }

  // 10. Framing mode switching
  if (/(?:mode|framing)\s+gaming|gaming\s*split/i.test(low)) {
    return { handled: true, framingMode: 'gaming_split', summary: tActive('utils.editFrameGaming') };
  }
  if (/dual\s*speaker|2\s*pembicara|podcast/i.test(low)) {
    return { handled: true, framingMode: 'dual_speaker', summary: tActive('utils.editFrameDual') };
  }
  if (/center\s*black|bar\s*hitam|letterbox\s*cepat/i.test(low)) {
    return { handled: true, framingMode: 'center_black', summary: tActive('utils.editFrameBlack') };
  }
  if (/vertical\s*live|9\s*:\s*16\s*asli/i.test(low)) {
    return { handled: true, framingMode: 'vertical_live', summary: tActive('utils.editFrameVertical') };
  }
  if (/cinema\s*blur|blur\s*bg/i.test(low)) {
    return { handled: true, framingMode: 'blur_bg', summary: tActive('utils.editFrameBlur') };
  }
  if (/(?:mode|framing)\s+motion|face\s*track/i.test(low)) {
    return { handled: true, framingMode: 'motion', summary: tActive('utils.editFrameMotion') };
  }
  if (/(?:mode|framing)\s+fit/i.test(low)) {
    return { handled: true, framingMode: 'fit', summary: tActive('utils.editFrameFit') };
  }

  // 11. Rename active clip title: "ubah judul ...", "judul: ..."
  const titleMatch = /^(?:ubah\s+judul|ganti\s+judul|judul|rename\s+title|title)\s*[:\-]?\s*(.+)$/i.exec(raw);
  if (titleMatch && titleMatch[1].trim()) {
    const nextTitle = titleMatch[1].trim().slice(0, 80);
    return {
      handled: true,
      clipPatch: { title: nextTitle },
      summary: tActive('utils.editRenameClip', { title: nextTitle }),
    };
  }

  return { handled: false, summary: '' };
}
