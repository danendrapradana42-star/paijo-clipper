import { tActive } from '../i18n/translations';
import type {
  AiAspectRatio,
  AudioEnvelopeData,
  CaptionSettings,
  ClipCandidate,
  ExportFormat,
  ExportResolution,
  FramingMode,
  GamingSplitConfig,
  HookOverlaySettings,
  SubtitleCue,
  WatermarkSettings,
} from '../types/clipper';
import { acquireMobileWakeLock, getMobileSafeExportDimensions } from './mobilePlatform';
import { createMotionState, drawVideoFrame, updateMotionFocus } from './canvasRenderer';
import { resolveClipTimelineSegments, totalTimelineDuration } from './clipTimeline';
import { formatClock } from './subtitles';

interface AudioGraph {
  actx: AudioContext;
  highpass: BiquadFilterNode;
  presence: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  gain: GainNode;
  monitorGain: GainNode;
  dest: MediaStreamAudioDestinationNode;
  voiceEnhance: boolean;
}

// WeakMap prevents InvalidStateError ("HTMLMediaElement already connected") across repeated exports
const elementAudioMap = new WeakMap<HTMLMediaElement, AudioGraph>();

function applyVoiceEnhanceParams(graph: AudioGraph, enabled: boolean) {
  graph.voiceEnhance = enabled;
  const now = graph.actx.currentTime;
  graph.highpass.frequency.setValueAtTime(enabled ? 85 : 10, now);
  graph.presence.gain.setValueAtTime(enabled ? 3.5 : 0, now);
  graph.compressor.threshold.setValueAtTime(enabled ? -20 : 0, now);
  graph.compressor.ratio.setValueAtTime(enabled ? 4 : 1, now);
  graph.compressor.attack.setValueAtTime(0.008, now);
  graph.compressor.release.setValueAtTime(0.16, now);
}

function ensureExportAudio(videoEl: HTMLVideoElement): AudioGraph | null {
  const existing = elementAudioMap.get(videoEl);
  if (existing) return existing;
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    const actx = new AC();
    const src = actx.createMediaElementSource(videoEl);
    const highpass = actx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 10;
    const presence = actx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3000;
    presence.Q.value = 0.9;
    presence.gain.value = 0;
    const compressor = actx.createDynamicsCompressor();
    compressor.threshold.value = 0;
    compressor.ratio.value = 1;
    const gain = actx.createGain();
    const monitorGain = actx.createGain();
    const dest = actx.createMediaStreamDestination();
    src.connect(highpass);
    highpass.connect(presence);
    presence.connect(compressor);
    compressor.connect(gain);
    gain.connect(dest);
    compressor.connect(monitorGain);
    monitorGain.connect(actx.destination);
    const graph: AudioGraph = {
      actx,
      highpass,
      presence,
      compressor,
      gain,
      monitorGain,
      dest,
      voiceEnhance: false,
    };
    elementAudioMap.set(videoEl, graph);
    return graph;
  } catch {
    return null;
  }
}

export async function syncPreviewAudio(
  videoEl: HTMLVideoElement,
  volume: number,
  muted: boolean,
  voiceEnhance?: boolean
): Promise<void> {
  videoEl.muted = muted;
  videoEl.volume = Math.max(0, Math.min(1, volume));
  let graph = elementAudioMap.get(videoEl);
  if (!graph && voiceEnhance) {
    graph = ensureExportAudio(videoEl) ?? undefined;
  }
  if (graph) {
    if (graph.actx.state === 'suspended') {
      void graph.actx.resume().catch(() => {});
    }
    if (typeof voiceEnhance === 'boolean') {
      applyVoiceEnhanceParams(graph, voiceEnhance);
    }
    graph.monitorGain.gain.setValueAtTime(muted ? 0 : Math.max(0, Math.min(1, volume)), graph.actx.currentTime);
  }
}

function scheduleAudioFade(
  graph: AudioGraph | null,
  dur: number,
  gainLevel = 1,
  fadeEnabled = true
) {
  if (!graph) return;
  const g = graph.gain.gain;
  const t0 = graph.actx.currentTime;
  const safeGain = Math.max(0.25, Math.min(2.0, gainLevel));
  g.cancelScheduledValues(t0);
  if (!fadeEnabled) {
    g.setValueAtTime(safeGain, t0);
    return;
  }
  g.setValueAtTime(0, t0);
  g.linearRampToValueAtTime(safeGain, t0 + 0.045);
  if (dur > 0.4) {
    g.setValueAtTime(safeGain, t0 + dur - 0.1);
    g.linearRampToValueAtTime(0, t0 + dur - 0.01);
  }
}

function shouldDuckAudioAtTime(
  t: number,
  cues: SubtitleCue[],
  mutedWords: string[] | undefined
): boolean {
  if (!mutedWords || mutedWords.length === 0 || !cues.length) return false;
  const cue = cues.find((c) => t >= c.start && t < c.end);
  if (!cue) return false;
  const words = cue.text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  const loweredMuted = mutedWords.map((w) => w.trim().toLowerCase()).filter(Boolean);
  if (!loweredMuted.length) return false;

  const weights = words.map((w) => Math.max(1, w.replace(/[^\p{L}\p{N}]/gu, '').length));
  const totalW = weights.reduce((a, b) => a + b, 0) || 1;
  const cueSpan = Math.max(0.2, cue.end - cue.start);
  let cursor = cue.start;
  for (let i = 0; i < words.length; i++) {
    const wordDur = (weights[i] / totalW) * cueSpan;
    const wStart = cursor - 0.04;
    const wEnd = cursor + wordDur + 0.04;
    const normWord = words[i].toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (loweredMuted.some((mw) => normWord === mw || normWord.includes(mw))) {
      if (t >= wStart && t <= wEnd) return true;
    }
    cursor += wordDur;
  }
  return false;
}

export function supportedExportMime(preferred: ExportFormat): string {
  if (typeof window === 'undefined' || !window.MediaRecorder) return '';
  const webm = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const mp4 = [
    'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
    'video/mp4;codecs=avc1.4d4028,mp4a.40.2',
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ];
  const order = preferred === 'mp4' ? mp4.concat(webm) : webm.concat(mp4);
  for (const m of order) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

async function seekVideoSafe(videoEl: HTMLVideoElement, seconds: number): Promise<void> {
  const maxDur = Number.isFinite(videoEl.duration) ? Math.max(0, videoEl.duration - 0.05) : seconds;
  const target = Math.max(0, Math.min(maxDur, seconds));
  if (Math.abs(videoEl.currentTime - target) >= 0.02 || videoEl.readyState < 2) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        videoEl.removeEventListener('seeked', done);
        videoEl.removeEventListener('error', done);
        resolve();
      };
      const timer = setTimeout(done, 3500);
      videoEl.addEventListener('seeked', done, { once: true });
      videoEl.addEventListener('error', done, { once: true });
      videoEl.currentTime = target;
    });
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

export interface ExportSingleClipResult {
  blob: Blob;
  url: string;
  ext: string;
  durationSec: number;
}

export async function exportSingleClip(params: {
  videoEl: HTMLVideoElement;
  cut: ClipCandidate;
  mime: string;
  aspectRatio?: AiAspectRatio;
  exportResolution?: ExportResolution;
  framingMode: FramingMode;
  manualPanX: number;
  cues: SubtitleCue[];
  captionSettings: CaptionSettings;
  audioEnv: AudioEnvelopeData | null;
  gamingCrop?: GamingSplitConfig;
  hookOverlay?: HookOverlaySettings;
  watermark?: WatermarkSettings;
  signal: AbortSignal;
  onProgress: (ratio: number, statusText: string) => void;
}): Promise<ExportSingleClipResult> {
  const {
    videoEl,
    cut,
    mime,
    aspectRatio = '9:16',
    exportResolution = '1080p',
    framingMode,
    manualPanX,
    cues,
    captionSettings,
    audioEnv,
    gamingCrop,
    hookOverlay,
    watermark,
    signal,
    onProgress,
  } = params;

  if (signal.aborted) throw new Error(tActive('utils.exportAborted'));

  const dims = getMobileSafeExportDimensions(aspectRatio, exportResolution);
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = dims.width;
  exportCanvas.height = dims.height;
  const exportCtx = exportCanvas.getContext('2d', { alpha: false });
  if (!exportCtx) throw new Error(tActive('utils.exportCanvasInitFail'));

  const segments = resolveClipTimelineSegments(
    cut,
    Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : undefined
  );
  if (!segments.length) {
    throw new Error(tActive('utils.exportInvalidSegment'));
  }
  const rate = Math.max(0.75, Math.min(1.5, Number(cut.playbackRate) || 1));
  const gainLevel = Math.max(0.25, Math.min(2.0, Number(cut.audioGain) || 1));
  const fadeEnabled = cut.audioFade !== false;
  const clipDur = Math.max(0.5, totalTimelineDuration(segments));
  const outputDur = clipDur / rate;
  const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  const motionState = createMotionState();

  const prevMuted = videoEl.muted;
  const prevVolume = videoEl.volume;
  const prevPlaybackRate = videoEl.playbackRate;
  videoEl.muted = false;
  videoEl.volume = 1;
  videoEl.playbackRate = rate;

  const audioGraph = ensureExportAudio(videoEl);
  const prevEnhance = audioGraph?.voiceEnhance ?? false;
  if (audioGraph) {
    if (audioGraph.actx.state === 'suspended') {
      await audioGraph.actx.resume().catch(() => {});
    }
    applyVoiceEnhanceParams(audioGraph, Boolean(cut.voiceEnhance));
    audioGraph.monitorGain.gain.setValueAtTime(0, audioGraph.actx.currentTime);
  }

  videoEl.pause();
  await seekVideoSafe(videoEl, segments[0].srcStart);

  const resolvedGamingCrop = cut.gamingCrop || gamingCrop;
  const drawAtVirtualTime = (virtualTime: number) =>
    drawVideoFrame(videoEl, exportCanvas, exportCtx, {
      framingMode,
      manualPanX,
      motionState,
      cues,
      captionSettings,
      audioEnv,
      gamingCrop: resolvedGamingCrop,
      hookOverlay,
      clipTitle: cut.title,
      clipVirtualTime: virtualTime,
      watermark,
      mutedWords: cut.mutedWords,
    });

  drawAtVirtualTime(0);

  const stream = exportCanvas.captureStream(30);
  const videoTrack = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
  const trackedStreams: MediaStreamTrack[] = [...stream.getTracks()];

  if (audioGraph) {
    audioGraph.dest.stream.getAudioTracks().forEach((t) => {
      const cloned = t.clone();
      stream.addTrack(cloned);
      trackedStreams.push(cloned);
    });
  } else {
    const captureCapable = videoEl as HTMLVideoElement & { captureStream?: () => MediaStream };
    if (typeof captureCapable.captureStream === 'function') {
      captureCapable.captureStream().getAudioTracks().forEach((t) => {
        const cloned = t.clone();
        stream.addTrack(cloned);
        trackedStreams.push(cloned);
      });
    }
  }

  const releaseWakeLock = await acquireMobileWakeLock();

  const chunks: BlobPart[] = [];
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: dims.bitrate,
    });
  } catch {
    try {
      recorder = new MediaRecorder(stream, { mimeType: mime });
    } catch {
      recorder = new MediaRecorder(stream);
    }
  }

  return new Promise<ExportSingleClipResult>((resolve, reject) => {
    let active = true;
    let transitioningSegment = false;
    let segIdx = 0;
    let rafId = 0;
    let intervalId = 0;
    let rvfcId = 0;
    let watchdogTimer = 0;
    let lastDrawAt = 0;

    const cleanup = () => {
      active = false;
      releaseWakeLock();
      cancelAnimationFrame(rafId);
      clearInterval(intervalId);
      clearTimeout(watchdogTimer);
      const vidRvfc = videoEl as HTMLVideoElement & { cancelVideoFrameCallback?: (id: number) => void };
      if (rvfcId && typeof vidRvfc.cancelVideoFrameCallback === 'function') {
        try {
          vidRvfc.cancelVideoFrameCallback(rvfcId);
        } catch {}
      }
      signal.removeEventListener('abort', handleAbort);
      videoEl.removeEventListener('ended', handleEnded);
      trackedStreams.forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      videoEl.muted = prevMuted;
      videoEl.volume = prevVolume;
      videoEl.playbackRate = prevPlaybackRate;
      if (audioGraph) {
        applyVoiceEnhanceParams(audioGraph, prevEnhance);
        audioGraph.gain.gain.setValueAtTime(1, audioGraph.actx.currentTime);
        audioGraph.monitorGain.gain.setValueAtTime(
          prevMuted ? 0 : prevVolume,
          audioGraph.actx.currentTime
        );
      }
    };

    const finishCut = () => {
      if (!active) return;
      active = false;
      drawAtVirtualTime(clipDur);
      if (videoTrack && typeof videoTrack.requestFrame === 'function') {
        try {
          videoTrack.requestFrame();
        } catch {}
      }
      videoEl.pause();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {}
      }
    };

    const advanceToNextSegment = () => {
      if (!active || transitioningSegment) return;
      if (segIdx + 1 >= segments.length) {
        finishCut();
        return;
      }
      transitioningSegment = true;
      segIdx += 1;
      const nextSeg = segments[segIdx];
      videoEl.pause();
      seekVideoSafe(videoEl, nextSeg.srcStart)
        .then(() => {
          if (!active || signal.aborted) return;
          drawAtVirtualTime(nextSeg.outStart);
          return videoEl.play();
        })
        .then(() => {
          if (!active) return;
          const realSegDur = Math.max(0.2, (nextSeg.srcEnd - nextSeg.srcStart) / rate);
          scheduleAudioFade(audioGraph, realSegDur, gainLevel, fadeEnabled);
          transitioningSegment = false;
        })
        .catch(() => {
          transitioningSegment = false;
          finishCut();
        });
    };

    const handleEnded = () => {
      if (!active) return;
      if (segIdx + 1 < segments.length) {
        advanceToNextSegment();
      } else {
        finishCut();
      }
    };

    const handleAbort = () => {
      cleanup();
      videoEl.pause();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {}
      }
      reject(new Error(tActive('utils.exportStoppedByUser')));
    };

    signal.addEventListener('abort', handleAbort, { once: true });
    videoEl.addEventListener('ended', handleEnded);

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onerror = () => {
      cleanup();
      reject(new Error(tActive('utils.exportRecorderFailed')));
    };

    recorder.onstop = () => {
      cleanup();
      if (signal.aborted) {
        reject(new Error(tActive('utils.exportStoppedByUser')));
        return;
      }
      const blob = new Blob(chunks, { type: mime.split(';')[0] });
      if (!blob.size) {
        reject(new Error(tActive('utils.exportEmptyFile')));
        return;
      }
      const url = URL.createObjectURL(blob);
      resolve({ blob, url, ext, durationSec: outputDur });
    };

    let currentlyDucked = false;
    const pump = (force = false) => {
      if (!active || transitioningSegment) return;
      const curSeg = segments[segIdx];
      if (!curSeg) {
        finishCut();
        return;
      }
      const segElapsed = Math.max(0, Math.min(curSeg.srcEnd - curSeg.srcStart, videoEl.currentTime - curSeg.srcStart));
      const virtualNow = curSeg.outStart + segElapsed;

      if (audioGraph && cut.mutedWords && cut.mutedWords.length > 0) {
        const duck = shouldDuckAudioAtTime(videoEl.currentTime, cues, cut.mutedWords);
        if (duck !== currentlyDucked) {
          currentlyDucked = duck;
          audioGraph.gain.gain.setTargetAtTime(duck ? 0.02 : gainLevel, audioGraph.actx.currentTime, 0.015);
        }
      }

      const now = performance.now();
      if (videoEl.readyState >= 2 && (force || now - lastDrawAt >= 28)) {
        lastDrawAt = now;
        if (framingMode === 'motion') updateMotionFocus(videoEl, motionState);
        if (drawAtVirtualTime(virtualNow)) {
          if (videoTrack && typeof videoTrack.requestFrame === 'function') {
            try {
              videoTrack.requestFrame();
            } catch {}
          }
        }
      }

      const progress = Math.min(1, Math.max(0, virtualNow / clipDur));
      const segSuffix = segments.length > 1 ? tActive('utils.exportSegSuffix', { cur: segIdx + 1, total: segments.length }) : '';
      onProgress(progress, `${formatClock(virtualNow)} / ${formatClock(clipDur)}${segSuffix}`);

      if (videoEl.ended || videoEl.currentTime >= curSeg.srcEnd - 0.025) {
        if (segIdx + 1 < segments.length) {
          advanceToNextSegment();
        } else {
          finishCut();
        }
      }
    };

    recorder.start(250);
    videoEl
      .play()
      .then(() => {
        if (!active) return;
        const firstSeg = segments[0];
        const realFirstDur = Math.max(0.2, (firstSeg.srcEnd - videoEl.currentTime) / rate);
        scheduleAudioFade(audioGraph, realFirstDur, gainLevel, fadeEnabled);

        const rafStep = () => {
          if (!active) return;
          pump(false);
          if (active) rafId = requestAnimationFrame(rafStep);
        };
        rafId = requestAnimationFrame(rafStep);
        intervalId = window.setInterval(() => {
          if (active) pump(false);
        }, 33);

        const vidRvfc = videoEl as HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: () => void) => number;
        };
        if (typeof vidRvfc.requestVideoFrameCallback === 'function') {
          const vfcStep = () => {
            if (!active) return;
            pump(true);
            if (active) rvfcId = vidRvfc.requestVideoFrameCallback!(vfcStep);
          };
          rvfcId = vidRvfc.requestVideoFrameCallback(vfcStep);
        }

        watchdogTimer = window.setTimeout(() => finishCut(), Math.max(4000, (outputDur + 22) * 1000));
      })
      .catch((err) => {
        cleanup();
        reject(new Error(tActive('utils.exportPlayFail', { msg: err instanceof Error ? err.message : String(err) })));
      });
  });
}
