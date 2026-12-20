import { ArrayBufferTarget as Mp4ArrayBufferTarget, Muxer as Mp4Muxer } from 'mp4-muxer';
import { tActive } from '../i18n/translations';
import { ArrayBufferTarget as WebmArrayBufferTarget, Muxer as WebmMuxer } from 'webm-muxer';
import type {
  AiAspectRatio,
  AiTransitionStyle,
  AiVisualEffect,
  CaptionSettings,
  ExportFormat,
  ExportResolution,
  HookOverlaySettings,
} from '../types/clipper';
import {
  renderTimelineFrame,
  type TimelineSegment,
} from './aiPipeline';
import {
  acquireMobileWakeLock,
  getMobileSafeExportDimensions,
  isAndroidDevice,
} from './mobilePlatform';

export function isWebCodecsRenderSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof VideoEncoder === 'function' &&
    typeof AudioEncoder === 'function' &&
    typeof VideoFrame === 'function' &&
    typeof AudioData === 'function' &&
    typeof OfflineAudioContext !== 'undefined'
  );
}

/**
 * Renders all timeline voice tracks offline (faster than real-time) into a mixed AudioBuffer
 * honoring master gain and dynamic voice compression.
 */
export async function mixTimelineAudioOffline(params: {
  timeline: TimelineSegment[];
  totalSec: number;
  audioGain: number;
  enhanceAudio: boolean;
  sampleRate?: number;
}): Promise<AudioBuffer> {
  const sampleRate = params.sampleRate || 48000;
  const totalSamples = Math.max(sampleRate, Math.ceil(params.totalSec * sampleRate));
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

  const masterGain = offline.createGain();
  masterGain.gain.value = Math.max(0.3, Math.min(2, params.audioGain));

  let inputNode: AudioNode = masterGain;

  if (params.enhanceAudio) {
    const highpass = offline.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 80;
    highpass.Q.value = 0.7;

    const warmth = offline.createBiquadFilter();
    warmth.type = 'lowshelf';
    warmth.frequency.value = 180;
    warmth.gain.value = 1.1;

    const presence = offline.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3000;
    presence.Q.value = 1.1;
    presence.gain.value = 2.4;

    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 12;
    comp.ratio.value = 3.2;
    comp.attack.value = 0.008;
    comp.release.value = 0.16;

    const makeup = offline.createGain();
    makeup.gain.value = 1.14;

    const limiter = offline.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.06;

    masterGain.connect(highpass);
    highpass.connect(warmth);
    warmth.connect(presence);
    presence.connect(comp);
    comp.connect(makeup);
    makeup.connect(limiter);
    limiter.connect(offline.destination);
  } else {
    masterGain.connect(offline.destination);
  }

  for (const seg of params.timeline) {
    if (!seg.voice?.url) continue;
    try {
      const res = await fetch(seg.voice.url);
      const raw = await res.arrayBuffer();
      const decoded = await offline.decodeAudioData(raw);
      const src = offline.createBufferSource();
      src.buffer = decoded;

      // Micro fade-in/out (15ms) to eliminate clicks/pops at scene boundaries
      const clipGain = offline.createGain();
      const t0 = Math.max(0, seg.startSec);
      const dur = Math.max(0.05, decoded.duration);
      const fade = Math.min(0.018, dur * 0.2);
      clipGain.gain.setValueAtTime(0.0001, t0);
      clipGain.gain.linearRampToValueAtTime(1, t0 + fade);
      clipGain.gain.setValueAtTime(1, Math.max(t0 + fade, t0 + dur - fade));
      clipGain.gain.linearRampToValueAtTime(0.0001, t0 + dur);

      src.connect(clipGain);
      clipGain.connect(inputNode);
      src.start(t0);
    } catch {
      // Skip unreadable track cleanly
    }
  }

  return offline.startRendering();
}

export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = Array.from({ length: numChannels }, (_, c) => buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][i] || 0));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([out], { type: 'audio/wav' });
}

async function encodeMixedAudioBuffer(
  audioBuffer: AudioBuffer,
  codec: 'mp4a.40.2' | 'opus',
  encoder: AudioEncoder
): Promise<void> {
  const sampleRate = audioBuffer.sampleRate;
  const numChannels = Math.min(2, audioBuffer.numberOfChannels);
  const chunkFrames = 1024;
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
  const totalSamples = audioBuffer.length;

  for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
    const frames = Math.min(chunkFrames, totalSamples - offset);
    const planar = new Float32Array(frames * numChannels);
    planar.set(ch0.subarray(offset, offset + frames), 0);
    if (numChannels > 1) {
      planar.set(ch1.subarray(offset, offset + frames), frames);
    }

    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: frames,
      numberOfChannels: numChannels,
      timestamp: Math.round((offset / sampleRate) * 1_000_000),
      data: planar,
    });
    encoder.encode(audioData);
    audioData.close();

    while (encoder.encodeQueueSize > 16) {
      await new Promise((r) => setTimeout(r, 1));
    }
  }
  if (codec === 'mp4a.40.2' || codec === 'opus') {
    await encoder.flush();
  }
}

async function pickSupportedVideoConfig(
  format: ExportFormat,
  width: number,
  height: number,
  fps: number,
  preferredBitrate?: number
): Promise<{
  container: 'mp4' | 'webm';
  encoderCodec: string;
  muxerCodec: string;
  audioCodec: 'mp4a.40.2' | 'opus';
  muxerAudioCodec: string;
  bitrate: number;
} | null> {
  const isHighRes = Math.max(width, height) > 1280;
  const isUltraRes = Math.max(width, height) > 2048;
  const mp4Candidates = isUltraRes
    ? [
        {
          container: 'mp4' as const,
          encoderCodec: 'avc1.640033',
          muxerCodec: 'avc',
          audioCodec: 'mp4a.40.2' as const,
          muxerAudioCodec: 'aac',
        },
        {
          container: 'mp4' as const,
          encoderCodec: 'avc1.4d4032',
          muxerCodec: 'avc',
          audioCodec: 'mp4a.40.2' as const,
          muxerAudioCodec: 'aac',
        },
        {
          container: 'mp4' as const,
          encoderCodec: 'avc1.4d4028',
          muxerCodec: 'avc',
          audioCodec: 'mp4a.40.2' as const,
          muxerAudioCodec: 'aac',
        },
      ]
    : isHighRes
      ? [
          {
            container: 'mp4' as const,
            encoderCodec: 'avc1.4d4028',
            muxerCodec: 'avc',
            audioCodec: 'mp4a.40.2' as const,
            muxerAudioCodec: 'aac',
          },
          {
            container: 'mp4' as const,
            encoderCodec: 'avc1.640028',
            muxerCodec: 'avc',
            audioCodec: 'mp4a.40.2' as const,
            muxerAudioCodec: 'aac',
          },
          {
            container: 'mp4' as const,
            encoderCodec: 'avc1.4d401f',
            muxerCodec: 'avc',
            audioCodec: 'mp4a.40.2' as const,
            muxerAudioCodec: 'aac',
          },
        ]
      : [
          {
            container: 'mp4' as const,
            encoderCodec: 'avc1.42001f',
            muxerCodec: 'avc',
            audioCodec: 'mp4a.40.2' as const,
            muxerAudioCodec: 'aac',
          },
          {
            container: 'mp4' as const,
            encoderCodec: 'avc1.4d401f',
            muxerCodec: 'avc',
            audioCodec: 'mp4a.40.2' as const,
            muxerAudioCodec: 'aac',
          },
        ];

  const candidates =
    format === 'mp4'
      ? [
          ...mp4Candidates,
          {
            container: 'webm' as const,
            encoderCodec: 'vp8',
            muxerCodec: 'V_VP8',
            audioCodec: 'opus' as const,
            muxerAudioCodec: 'A_OPUS',
          },
        ]
      : [
          {
            container: 'webm' as const,
            encoderCodec: 'vp09.00.10.08',
            muxerCodec: 'V_VP9',
            audioCodec: 'opus' as const,
            muxerAudioCodec: 'A_OPUS',
          },
          {
            container: 'webm' as const,
            encoderCodec: 'vp8',
            muxerCodec: 'V_VP8',
            audioCodec: 'opus' as const,
            muxerAudioCodec: 'A_OPUS',
          },
          ...mp4Candidates,
        ];

  const baseBitrate = preferredBitrate || 5_000_000;
  const targetBitrate = isAndroidDevice() ? Math.min(baseBitrate, 5_500_000) : baseBitrate;
  for (const cand of candidates) {
    try {
      const vSupport = await VideoEncoder.isConfigSupported({
        codec: cand.encoderCodec,
        width,
        height,
        bitrate: targetBitrate,
        framerate: fps,
      });
      if (!vSupport.supported) continue;

      const aSupport = await AudioEncoder.isConfigSupported({
        codec: cand.audioCodec,
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 128_000,
      });
      if (!aSupport.supported) continue;
      return { ...cand, bitrate: targetBitrate };
    } catch {
      // try next codec tuple
    }
  }
  return null;
}

export async function renderAiVideoWebCodecs(params: {
  timeline: TimelineSegment[];
  aspectRatio: AiAspectRatio;
  visualEffect: AiVisualEffect;
  transitionStyle: AiTransitionStyle;
  includeCaptions: boolean;
  captionSettings: CaptionSettings;
  hookOverlay?: HookOverlaySettings;
  introTitle?: string;
  audioGain: number;
  enhanceAudio: boolean;
  exportFormat: ExportFormat;
  exportResolution?: ExportResolution;
  signal: AbortSignal;
  onProgress: (pct: number, sec: number, totalSec: number, speedFactor?: number) => void;
}): Promise<{
  blob: Blob;
  url: string;
  ext: string;
  durationSec: number;
  sizeBytes: number;
  renderMs: number;
  renderSpeedFactor: number;
  engineUsed: 'webcodecs_turbo';
}> {
  const {
    timeline,
    aspectRatio,
    visualEffect,
    transitionStyle,
    includeCaptions,
    captionSettings,
    hookOverlay,
    introTitle,
    audioGain,
    enhanceAudio,
    exportFormat,
    exportResolution = '1080p',
    signal,
    onProgress,
  } = params;

  const totalSec = timeline[timeline.length - 1]?.endSec || 0;
  if (!timeline.length || totalSec <= 0) {
    throw new Error(tActive('utils.pipeTimelineEmpty'));
  }
  if (!isWebCodecsRenderSupported()) {
    throw new Error(tActive('utils.webcodecsUnsupported'));
  }

  const isAndroid = isAndroidDevice();
  const fps = isAndroid ? 24 : 30;
  const dims = getMobileSafeExportDimensions(aspectRatio, exportResolution);
  const W = dims.width;
  const H = dims.height;
  const codecCfg = await pickSupportedVideoConfig(exportFormat, W, H, fps, dims.bitrate);
  if (!codecCfg) {
    throw new Error(tActive('utils.webcodecsUnavailable'));
  }

  const startedAt = performance.now();
  const mixedAudio = await mixTimelineAudioOffline({
    timeline,
    totalSec,
    audioGain,
    enhanceAudio,
    sampleRate: 48000,
  });
  if (signal.aborted) throw new Error(tActive('utils.pipeRenderCancelled'));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  const mp4Target = codecCfg.container === 'mp4' ? new Mp4ArrayBufferTarget() : null;
  const webmTarget = codecCfg.container === 'webm' ? new WebmArrayBufferTarget() : null;

  const mp4Muxer = mp4Target
    ? new Mp4Muxer({
        target: mp4Target,
        video: {
          codec: codecCfg.muxerCodec as 'avc',
          width: W,
          height: H,
          frameRate: fps,
        },
        audio: {
          codec: codecCfg.muxerAudioCodec as 'aac',
          numberOfChannels: 2,
          sampleRate: 48000,
        },
        fastStart: 'in-memory',
      })
    : null;

  const webmMuxer = webmTarget
    ? new WebmMuxer({
        target: webmTarget,
        video: {
          codec: codecCfg.muxerCodec,
          width: W,
          height: H,
          frameRate: fps,
        },
        audio: {
          codec: codecCfg.muxerAudioCodec,
          numberOfChannels: 2,
          sampleRate: 48000,
        },
      })
    : null;

  let encodeError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (mp4Muxer) mp4Muxer.addVideoChunk(chunk, meta);
      else if (webmMuxer) webmMuxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      if (mp4Muxer) mp4Muxer.addAudioChunk(chunk, meta);
      else if (webmMuxer) webmMuxer.addAudioChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  videoEncoder.configure({
    codec: codecCfg.encoderCodec,
    width: W,
    height: H,
    bitrate: isAndroid ? Math.min(codecCfg.bitrate, 3_600_000) : codecCfg.bitrate,
    framerate: fps,
  });

  audioEncoder.configure({
    codec: codecCfg.audioCodec,
    sampleRate: 48000,
    numberOfChannels: 2,
    bitrate: 128_000,
  });

  const releaseWakeLock = await acquireMobileWakeLock();
  try {
    const totalFrames = Math.max(1, Math.ceil(totalSec * fps));
    const frameDurUs = Math.round(1_000_000 / fps);
    const maxQueueSize = isAndroid ? 4 : 8;
    let lastProgressAt = 0;

    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) {
        throw new Error(tActive('utils.pipeRenderCancelled'));
      }
      if (encodeError) throw encodeError;

      const sec = Math.min(totalSec, f / fps);
      renderTimelineFrame(ctx, W, H, timeline, sec, {
        visualEffect,
        transitionStyle,
        includeCaptions,
        captionSettings,
        hookOverlay,
        introTitle,
      });

      const vf = new VideoFrame(canvas, {
        timestamp: f * frameDurUs,
        duration: frameDurUs,
      });
      videoEncoder.encode(vf, { keyFrame: f % (fps * 2) === 0 });
      vf.close();

      while (videoEncoder.encodeQueueSize > maxQueueSize) {
        if (signal.aborted) throw new Error(tActive('utils.pipeRenderCancelled'));
        await new Promise((r) => setTimeout(r, isAndroid ? 2 : 1));
      }

      const now = performance.now();
      if (now - lastProgressAt >= 120 || f === totalFrames - 1) {
        lastProgressAt = now;
        const elapsedWallSec = Math.max(0.05, (now - startedAt) / 1000);
        const speedFactor = sec / elapsedWallSec;
        onProgress(Math.min(92, (f / totalFrames) * 92), sec, totalSec, speedFactor);
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await videoEncoder.flush();
    onProgress(95, totalSec, totalSec);

    await encodeMixedAudioBuffer(mixedAudio, codecCfg.audioCodec, audioEncoder);
    if (encodeError) throw encodeError;

    if (mp4Muxer) mp4Muxer.finalize();
    if (webmMuxer) webmMuxer.finalize();

    const rawBuffer = mp4Target ? mp4Target.buffer : webmTarget!.buffer;
    const mimeType = codecCfg.container === 'mp4' ? 'video/mp4' : 'video/webm';
    const blob = new Blob([rawBuffer], { type: mimeType });
    const renderMs = performance.now() - startedAt;
    const renderSpeedFactor = totalSec / Math.max(0.05, renderMs / 1000);

    onProgress(100, totalSec, totalSec, renderSpeedFactor);

    return {
      blob,
      url: URL.createObjectURL(blob),
      ext: codecCfg.container,
      durationSec: totalSec,
      sizeBytes: blob.size,
      renderMs,
      renderSpeedFactor,
      engineUsed: 'webcodecs_turbo',
    };
  } finally {
    releaseWakeLock();
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {}
    try {
      if (audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {}
  }
}
