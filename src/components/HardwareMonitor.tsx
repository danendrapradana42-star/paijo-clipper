import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Cpu,
  Gauge,
  MemoryStick,
  MonitorCheck,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type {
  AiAspectRatio,
  AiTransitionStyle,
  AiVisualEffect,
  ExportFormat,
} from '../types/clipper';
import { getAiAspectRatioSpec } from '../utils/aiPipeline';
import {
  fetchLiveHardwareTelemetry,
  type LiveHardwareTelemetry,
  type LocalAiTierId,
  type RamCapPercent,
} from '../utils/localAiEngine';

export type AiPipelineStage =
  | 'idle'
  | 'script'
  | 'visuals'
  | 'voice'
  | 'render'
  | 'preview';

export interface HardwareMonitorProps {
  pipelineStage: AiPipelineStage;
  pipelineStageLabel: string;
  pipelineBusy: boolean;
  pipelineProgressPct: number;
  activeEngineLabel: string;
  activeModelLabel?: string;
  sceneCount: number;
  totalDurationSec: number;
  visualEffect: AiVisualEffect;
  transitionStyle: AiTransitionStyle;
  exportFormat: ExportFormat;
  ramCapPct: RamCapPercent;
  activeTierId: LocalAiTierId;
  aspectRatio?: AiAspectRatio;
  isDesktop: boolean;
  onOpenTierSelector?: () => void;
}

type PollIntervalMs = 1000 | 2000 | 5000;

interface TelemetrySample {
  ts: number;
  cpuPct: number;
  ramPct: number;
  ramUsedGb: number;
  gpuPct: number | null;
  vramPct: number | null;
  renderLoadPct: number;
  frameTimeMs: number;
  jsHeapMb: number | null;
  processRssMb: number;
  stage: AiPipelineStage;
}

interface IdleBaseline {
  sampleCount: number;
  cpuPct: number;
  ramPct: number;
  ramUsedGb: number;
  gpuPct: number | null;
  jsHeapMb: number | null;
  processRssMb: number;
}

const MAX_HISTORY_SAMPLES = 36;

interface BrowserPerfMemory {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

function readBrowserHeap(): { usedMb: number | null; limitMb: number | null } {
  if (typeof performance === 'undefined') return { usedMb: null, limitMb: null };
  const mem = (performance as Performance & { memory?: BrowserPerfMemory }).memory;
  if (!mem || !Number.isFinite(mem.usedJSHeapSize)) {
    return { usedMb: null, limitMb: null };
  }
  return {
    usedMb: Math.round((mem.usedJSHeapSize / (1024 * 1024)) * 10) / 10,
    limitMb: Math.round((mem.jsHeapSizeLimit / (1024 * 1024)) * 10) / 10,
  };
}

function formatSignedDelta(val: number, unit: string, decimals = 1): string {
  const rounded = Math.round(val * Math.pow(10, decimals)) / Math.pow(10, decimals);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(decimals)} ${unit}`;
}

interface SparklineChartProps {
  samples: TelemetrySample[];
  valueSelector: (s: TelemetrySample) => number | null;
  strokeColor: string;
  fillColor: string;
  ceilingPct?: number;
  ariaLabel: string;
  waitingText: string;
}

function SparklineChart({
  samples,
  valueSelector,
  strokeColor,
  fillColor,
  ceilingPct,
  ariaLabel,
  waitingText,
}: SparklineChartProps) {
  const width = 260;
  const height = 46;
  const padX = 2;
  const padY = 4;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const validPoints = useMemo(() => {
    if (!samples.length) return [];
    const total = Math.max(samples.length - 1, 1);
    return samples
      .map((sample, idx) => {
        const val = valueSelector(sample);
        if (val === null || !Number.isFinite(val)) return null;
        const clamped = Math.max(0, Math.min(100, val));
        const x = padX + (samples.length === 1 ? innerW : (idx / total) * innerW);
        const y = padY + innerH - (clamped / 100) * innerH;
        return { x, y, val: clamped, active: sample.stage !== 'idle' };
      })
      .filter((pt): pt is { x: number; y: number; val: number; active: boolean } => pt !== null);
  }, [samples, valueSelector, innerW, innerH]);

  const activeBands = useMemo(() => {
    if (samples.length < 2) return [];
    const stepW = innerW / (samples.length - 1);
    const bands: Array<{ x: number; w: number }> = [];
    samples.forEach((sample, idx) => {
      if (sample.stage !== 'idle') {
        const x = padX + Math.max(0, (idx - 0.5) * stepW);
        const w = Math.min(width - x, stepW);
        bands.push({ x, w });
      }
    });
    return bands;
  }, [samples, innerW, width]);

  if (validPoints.length === 0) {
    return (
      <div
        aria-label={ariaLabel}
        className="h-[46px] w-full rounded bg-[#070e20] border border-[#1e3159]/80 flex items-center justify-center text-[10.5px] font-mono text-[#8ca3cf]"
      >
        {waitingText}
      </div>
    );
  }

  const linePath = validPoints
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const first = validPoints[0];
  const last = validPoints[validPoints.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${(padY + innerH).toFixed(1)} L ${first.x.toFixed(1)} ${(padY + innerH).toFixed(1)} Z`;

  const ceilingY =
    ceilingPct !== undefined
      ? padY + innerH - (Math.max(0, Math.min(100, ceilingPct)) / 100) * innerH
      : null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      className="w-full h-[46px] rounded bg-[#070e20] border border-[#1e3159]/80 block overflow-hidden"
    >
      {/* Midpoint 50% gridline */}
      <line
        x1={padX}
        y1={padY + innerH / 2}
        x2={width - padX}
        y2={padY + innerH / 2}
        stroke="#1e3159"
        strokeWidth="0.75"
        strokeDasharray="2 3"
      />

      {/* Active AI Video Pipeline shaded intervals */}
      {activeBands.map((b, i) => (
        <rect
          key={i}
          x={b.x}
          y={0}
          width={Math.max(2, b.w)}
          height={height}
          fill="#ff6b00"
          fillOpacity="0.11"
        />
      ))}

      {/* Optional RAM ceiling reference line */}
      {ceilingY !== null && (
        <line
          x1={padX}
          y1={ceilingY}
          x2={width - padX}
          y2={ceilingY}
          stroke="#f59e0b"
          strokeWidth="1"
          strokeDasharray="3 2"
        />
      )}

      {/* Filled curve + crisp stroke */}
      <path d={areaPath} fill={fillColor} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Latest data point dot */}
      <circle cx={last.x} cy={last.y} r="2.5" fill={strokeColor} />
    </svg>
  );
}

const PIPELINE_STAGE_META: Array<{
  id: Exclude<AiPipelineStage, 'idle' | 'preview'>;
  step: string;
}> = [
  { id: 'script', step: '1' },
  { id: 'visuals', step: '2' },
  { id: 'voice', step: '3' },
  { id: 'render', step: '4' },
];

export function HardwareMonitor({
  pipelineStage,
  pipelineStageLabel,
  pipelineBusy,
  pipelineProgressPct,
  activeEngineLabel,
  activeModelLabel,
  sceneCount,
  totalDurationSec,
  visualEffect,
  transitionStyle,
  exportFormat,
  ramCapPct,
  activeTierId,
  aspectRatio = '9:16',
  isDesktop,
  onOpenTierSelector,
}: HardwareMonitorProps) {
  const { t } = useTranslation();
  const [liveData, setLiveData] = useState<LiveHardwareTelemetry | null>(null);
  const [history, setHistory] = useState<TelemetrySample[]>([]);
  const [baseline, setBaseline] = useState<IdleBaseline | null>(null);
  const [pollingActive, setPollingActive] = useState(true);
  const [intervalMs, setIntervalMs] = useState<PollIntervalMs>(1000);
  const [expanded, setExpanded] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string>('');
  const [browserHeap, setBrowserHeap] = useState<{ usedMb: number | null; limitMb: number | null }>(
    () => readBrowserHeap()
  );

  // Real client-side rAF frame timing monitor to capture actual GPU/Canvas compositor stress
  const frameStatsRef = useRef<{ fps: number; avgFrameMs: number; renderLoadPct: number }>({
    fps: 0,
    avgFrameMs: 0,
    renderLoadPct: 0,
  });
  const [frameMetrics, setFrameMetrics] = useState<{
    fps: number;
    avgFrameMs: number;
    renderLoadPct: number;
  }>({ fps: 0, avgFrameMs: 0, renderLoadPct: 0 });

  const stageRef = useRef<AiPipelineStage>(pipelineStage);
  stageRef.current = pipelineStage;

  useEffect(() => {
    if (!isDesktop || !pollingActive) return;
    let rafId = 0;
    let active = true;
    let lastTs = performance.now();
    let frameCount = 0;
    let accumMs = 0;
    let maxGapMs = 0;

    const loop = (now: number) => {
      if (!active) return;
      const dt = now - lastTs;
      lastTs = now;
      if (dt > 0 && dt < 1000) {
        frameCount += 1;
        accumMs += dt;
        if (dt > maxGapMs) maxGapMs = dt;
      }

      if (accumMs >= 650 && frameCount > 0) {
        const avgMs = accumMs / frameCount;
        const fps = Math.min(120, Math.round((1000 / Math.max(1, avgMs)) * 10) / 10);
        // Compositor duty estimate based on frame time vs 16.6ms nominal 60Hz budget + active canvas pipeline
        const st = stageRef.current;
        const rawFramePressure = Math.max(0, Math.min(100, ((avgMs - 14) / 22) * 100));
        const stageFloor =
          st === 'render' ? 42 : st === 'preview' ? 28 : st === 'visuals' ? 24 : 0;
        const loadPct = Math.max(stageFloor, Math.round(rawFramePressure));
        const nextMetrics = {
          fps,
          avgFrameMs: Math.round(avgMs * 10) / 10,
          renderLoadPct: Math.min(100, loadPct),
        };
        frameStatsRef.current = nextMetrics;
        setFrameMetrics(nextMetrics);
        frameCount = 0;
        accumMs = 0;
        maxGapMs = 0;
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
    };
  }, [isDesktop, pollingActive]);

  const pollOnce = useCallback(async () => {
    if (!isDesktop) return;
    setFetching(true);
    try {
      const snap = await fetchLiveHardwareTelemetry({
        ramCapPct,
        tierId: activeTierId,
      });
      const heap = readBrowserHeap();
      setBrowserHeap(heap);
      setLiveData(snap);
      setFetchError('');

      const curStage = stageRef.current;
      const fm = frameStatsRef.current;
      const sample: TelemetrySample = {
        ts: snap.timestamp,
        cpuPct: snap.cpu.usagePct,
        ramPct: snap.ram.usagePct,
        ramUsedGb: snap.ram.usedGb,
        gpuPct: snap.gpu.usagePct,
        vramPct: snap.gpu.vramUsagePct,
        renderLoadPct: fm.renderLoadPct,
        frameTimeMs: fm.avgFrameMs,
        jsHeapMb: heap.usedMb,
        processRssMb: snap.ram.processRssMb,
        stage: curStage,
      };

      setHistory((prev) => [...prev.slice(-(MAX_HISTORY_SAMPLES - 1)), sample]);

      if (curStage === 'idle') {
        setBaseline((prev) => {
          if (!prev) {
            return {
              sampleCount: 1,
              cpuPct: sample.cpuPct,
              ramPct: sample.ramPct,
              ramUsedGb: sample.ramUsedGb,
              gpuPct: sample.gpuPct,
              jsHeapMb: sample.jsHeapMb,
              processRssMb: sample.processRssMb,
            };
          }
          const n = Math.min(prev.sampleCount + 1, 12);
          const avg = (oldV: number, newV: number) =>
            Math.round(((oldV * (n - 1) + newV) / n) * 100) / 100;
          return {
            sampleCount: n,
            cpuPct: avg(prev.cpuPct, sample.cpuPct),
            ramPct: avg(prev.ramPct, sample.ramPct),
            ramUsedGb: avg(prev.ramUsedGb, sample.ramUsedGb),
            gpuPct:
              sample.gpuPct !== null
                ? avg(prev.gpuPct ?? sample.gpuPct, sample.gpuPct)
                : prev.gpuPct,
            jsHeapMb:
              sample.jsHeapMb !== null
                ? avg(prev.jsHeapMb ?? sample.jsHeapMb, sample.jsHeapMb)
                : prev.jsHeapMb,
            processRssMb: avg(prev.processRssMb, sample.processRssMb),
          };
        });
      }
    } catch (err) {
      setFetchError(
        err instanceof Error ? err.message : t('hw.fetchError')
      );
    } finally {
      setFetching(false);
    }
  }, [isDesktop, ramCapPct, activeTierId, t]);

  useEffect(() => {
    if (!isDesktop) return;
    void pollOnce();
    if (!pollingActive) return;
    const timer = window.setInterval(() => {
      void pollOnce();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isDesktop, pollingActive, intervalMs, pollOnce]);

  // Immediately sample when AI video pipeline transitions between active stages
  useEffect(() => {
    if (!isDesktop) return;
    if (pipelineStage !== 'idle') {
      void pollOnce();
    }
  }, [isDesktop, pipelineStage, pollOnce]);

  const handleResetBaseline = () => {
    if (!liveData) {
      setBaseline(null);
      return;
    }
    setBaseline({
      sampleCount: 1,
      cpuPct: liveData.cpu.usagePct,
      ramPct: liveData.ram.usagePct,
      ramUsedGb: liveData.ram.usedGb,
      gpuPct: liveData.gpu.usagePct,
      jsHeapMb: browserHeap.usedMb,
      processRssMb: liveData.ram.processRssMb,
    });
  };

  const cpuDeltaPct = baseline && liveData ? liveData.cpu.usagePct - baseline.cpuPct : 0;
  const ramDeltaMb =
    baseline && liveData ? (liveData.ram.usedGb - baseline.ramUsedGb) * 1024 : 0;
  const heapDeltaMb =
    baseline?.jsHeapMb !== null &&
    baseline?.jsHeapMb !== undefined &&
    browserHeap.usedMb !== null
      ? browserHeap.usedMb - baseline.jsHeapMb
      : null;
  const rssDeltaMb =
    baseline && liveData ? liveData.ram.processRssMb - baseline.processRssMb : 0;
  const gpuDeltaPct =
    baseline?.gpuPct !== null &&
    baseline?.gpuPct !== undefined &&
    liveData?.gpu.usagePct !== null &&
    liveData?.gpu.usagePct !== undefined
      ? liveData.gpu.usagePct - baseline.gpuPct
      : null;

  const peakStats = useMemo(() => {
    const activeSamples = history.filter((s) => s.stage !== 'idle');
    const pool = activeSamples.length > 0 ? activeSamples : history;
    if (!pool.length) {
      return { peakCpu: 0, peakRam: 0, peakGpuOrRender: 0 };
    }
    return {
      peakCpu: Math.round(Math.max(...pool.map((s) => s.cpuPct)) * 10) / 10,
      peakRam: Math.round(Math.max(...pool.map((s) => s.ramPct)) * 10) / 10,
      peakGpuOrRender: Math.round(
        Math.max(...pool.map((s) => s.gpuPct ?? s.renderLoadPct)) * 10
      ) / 10,
    };
  }, [history]);

  const cpuUsage = liveData?.cpu.usagePct ?? 0;
  const ramUsagePct = liveData?.ram.usagePct ?? 0;
  const effectiveCap = liveData?.ram.ramCapPct ?? ramCapPct;
  const ramBarColor =
    (effectiveCap === 100 ? ramUsagePct >= 98 : ramUsagePct >= effectiveCap)
      ? 'bg-red-500'
      : ramUsagePct >= effectiveCap - 10
        ? 'bg-amber-500'
        : 'bg-emerald-500';
  const cpuBarColor =
    cpuUsage >= 88
      ? 'bg-red-500'
      : cpuUsage >= 68
        ? 'bg-amber-500'
        : 'bg-[#c7ff55]';

  const gpuDisplayPct =
    liveData?.gpu.sensorAvailable && liveData.gpu.usagePct !== null
      ? liveData.gpu.usagePct
      : frameMetrics.renderLoadPct;
  const gpuBarColor =
    gpuDisplayPct >= 85
      ? 'bg-red-500'
      : gpuDisplayPct >= 60
        ? 'bg-amber-500'
        : 'bg-[#ff6b00]';

  const isPipelineActive = pipelineStage !== 'idle';

  if (!isDesktop) {
    return null;
  }

  return (
    <section
      aria-label={t('hw.ariaSection')}
      className="bg-[#101d3d] border border-[#1e3159] rounded-xl overflow-hidden"
    >
      {/* Single-elevation top header bar */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#1e3159]">
        <div className="flex items-center gap-2.5 min-w-0">
          <Activity
            className={`w-4 h-4 shrink-0 ${
              isPipelineActive ? 'text-[#ff6b00]' : 'text-[#c7ff55]'
            }`}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-white whitespace-nowrap">
                {t('hw.title')}
              </h3>
              <span className="text-xs text-[#93a7cc] font-mono tabular-nums truncate">
                {isPipelineActive
                  ? t('hw.activePrefix', { stage: pipelineStageLabel })
                  : t('hw.idleStandby')}
              </span>
            </div>
            <div className="text-[11px] text-[#93a7cc] flex flex-wrap items-center gap-1.5 mt-0.5 font-mono tabular-nums">
              <span>{t('hw.desktopLocal')}</span>
              <span aria-hidden="true">·</span>
              <span>{activeEngineLabel}</span>
              {activeModelLabel ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#dce6f7]">{activeModelLabel}</span>
                </>
              ) : null}
              <span aria-hidden="true">·</span>
              <span>{t('hw.ramCeiling', { cap: effectiveCap })}</span>
            </div>
          </div>
        </div>

        {/* Single-line interactive controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Segmented poll interval control */}
          <div
            role="group"
            aria-label={t('hw.ariaInterval')}
            className="inline-flex items-center p-0.5 rounded-lg bg-[#070e20] border border-[#1e3159]"
          >
            {([1000, 2000, 5000] as const).map((ms) => {
              const active = intervalMs === ms;
              return (
                <button
                  key={ms}
                  type="button"
                  onClick={() => setIntervalMs(ms)}
                  className={`px-2 py-1 rounded text-[11px] font-mono tabular-nums font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#16264d] text-[#c7ff55]'
                      : 'text-[#93a7cc] hover:text-white'
                  }`}
                >
                  {ms / 1000}s
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setPollingActive((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {pollingActive ? (
              <>
                <Pause className="w-3 h-3 text-[#c7ff55]" />
                {t('hw.pause')}
              </>
            ) : (
              <>
                <Play className="w-3 h-3 text-[#ff6b00]" />
                {t('hw.resume')}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleResetBaseline}
            title={t('hw.resetBaselineTip')}
            className="px-2.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            {t('hw.resetBaseline')}
          </button>

          <button
            type="button"
            disabled={fetching}
            onClick={() => void pollOnce()}
            aria-label={t('hw.refreshAria')}
            className="p-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#dce6f7] disabled:opacity-50 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fetching ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="px-2.5 py-1.5 rounded-lg bg-[#0c1733] hover:bg-[#16264d] border border-[#1e3159] text-[11px] font-semibold text-[#dce6f7] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {expanded ? t('hw.collapse') : t('hw.expand')}
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Error / Serverless notice */}
      {fetchError && (
        <div className="px-4 py-2.5 bg-red-950/35 border-b border-red-800/50 flex items-center justify-between gap-3 text-xs text-red-200">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            {fetchError}
          </span>
          <button
            type="button"
            onClick={() => void pollOnce()}
            className="px-2.5 py-1 rounded bg-red-900/50 hover:bg-red-900 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('hw.retry')}
          </button>
        </div>
      )}

      {/* Primary 3-column CPU / GPU / RAM live telemetry grid separated cleanly with hairline dividers */}
      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#1e3159]">
        {/* 1. CPU Telemetry */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
              <Cpu className="w-3.5 h-3.5 text-[#c7ff55] shrink-0" />
              {t('hw.cpuUtil')}
            </span>
            <span className="font-mono tabular-nums text-sm font-extrabold text-white">
              {liveData ? `${cpuUsage.toFixed(1)}%` : '--'}
            </span>
          </div>

          <div className="h-1.5 w-full rounded-full bg-[#070e20] overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${cpuBarColor}`}
              style={{ width: `${Math.min(100, cpuUsage)}%` }}
            />
          </div>

          <SparklineChart
            samples={history}
            valueSelector={(s) => s.cpuPct}
            strokeColor="#c7ff55"
            fillColor="rgba(199, 255, 85, 0.14)"
            ariaLabel={t('hw.cpuChartAria')}
            waitingText={t('hw.waitingSample')}
          />

          <div className="space-y-1 text-[11px] font-mono tabular-nums text-[#93a7cc]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans">{t('hw.pipelineImpact')}</span>
              <span
                className={
                  isPipelineActive && cpuDeltaPct > 3
                    ? 'text-[#ff8224] font-bold'
                    : 'text-[#dce6f7] font-semibold'
                }
              >
                {baseline
                  ? t('hw.vsIdle', { delta: formatSignedDelta(cpuDeltaPct, '%') })
                  : t('hw.calcIdle')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans">{t('hw.appThreadLimit')}</span>
              <span className="text-[#dce6f7]">
                {liveData
                  ? `${liveData.cpu.processCpuPct.toFixed(1)}% · ${liveData.budget.maxSafeThreads}/${liveData.cpu.cores} thread`
                  : '--'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans">{t('hw.peakLoad1m')}</span>
              <span className="text-[#dce6f7]">
                {peakStats.peakCpu.toFixed(1)}% · {liveData ? liveData.cpu.loadAvg1m.toFixed(2) : '--'}
              </span>
            </div>
          </div>
        </div>

        {/* 2. GPU & Video Compositor Telemetry */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
              <MonitorCheck className="w-3.5 h-3.5 text-[#ff6b00] shrink-0" />
              {liveData?.gpu.sensorAvailable ? t('hw.gpuLive') : t('hw.gpuCanvas')}
            </span>
            <span className="font-mono tabular-nums text-sm font-extrabold text-white">
              {liveData?.gpu.sensorAvailable && liveData.gpu.usagePct !== null
                ? `${liveData.gpu.usagePct}%`
                : t('hw.loadSuffix', { pct: frameMetrics.renderLoadPct })}
            </span>
          </div>

          <div className="h-1.5 w-full rounded-full bg-[#070e20] overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${gpuBarColor}`}
              style={{ width: `${Math.min(100, gpuDisplayPct)}%` }}
            />
          </div>

          <SparklineChart
            samples={history}
            valueSelector={(s) => s.gpuPct ?? s.renderLoadPct}
            strokeColor="#ff6b00"
            fillColor="rgba(255, 107, 0, 0.16)"
            ariaLabel={t('hw.gpuChartAria')}
            waitingText={t('hw.waitingSample')}
          />

          <div className="space-y-1 text-[11px] font-mono tabular-nums text-[#93a7cc]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans truncate" title={liveData?.gpu.name}>
                {t('hw.gpuDevice')}
              </span>
              <span className="text-[#dce6f7] truncate max-w-[165px]" title={liveData?.gpu.name}>
                {liveData ? liveData.gpu.name : t('hw.scanning')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans">{t('hw.vramLayers')}</span>
              <span className="text-[#dce6f7]">
                {liveData && liveData.gpu.vramUsedMb !== null && liveData.gpu.vramTotalMb > 0
                  ? `${(liveData.gpu.vramUsedMb / 1024).toFixed(1)}/${liveData.gpu.vramTotalGb} GB (${(liveData.budget.preferredGpuBackend || 'gpu').toUpperCase()})`
                  : liveData?.gpu.vramTotalGb
                    ? `${liveData.gpu.vramTotalGb} GB · ${liveData.budget.recommendedNumGpu} layer (${(liveData.budget.preferredGpuBackend || 'cpu').toUpperCase()})`
                    : `${liveData?.budget.recommendedNumGpu ?? 0} layer (${(liveData?.budget.preferredGpuBackend || 'cpu').toUpperCase()})`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans">
                {gpuDeltaPct !== null ? t('hw.gpuTempImpact') : t('hw.compositorFrame')}
              </span>
              <span className="text-[#dce6f7]">
                {gpuDeltaPct !== null
                  ? `${formatSignedDelta(gpuDeltaPct, '%', 0)}${
                      liveData?.gpu.temperatureC !== null ? ` · ${liveData?.gpu.temperatureC}°C` : ''
                    }`
                  : `${frameMetrics.fps.toFixed(0)} FPS (${frameMetrics.avgFrameMs.toFixed(1)} ms)`}
              </span>
            </div>
          </div>
        </div>

        {/* 3. RAM & Plafon 80-100% Telemetry */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
              <MemoryStick className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              {t('hw.ramSystem')}
            </span>
            <span className="font-mono tabular-nums text-sm font-extrabold text-white">
              {liveData
                ? `${liveData.ram.usedGb}/${liveData.ram.totalGb} GB (${ramUsagePct}%)`
                : '--'}
            </span>
          </div>

          <div className="relative h-1.5 w-full rounded-full bg-[#070e20] overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${ramBarColor}`}
              style={{ width: `${Math.min(100, ramUsagePct)}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white/90"
              style={{ left: `min(${effectiveCap}%, calc(100% - 2px))` }}
              title={t('hw.ramCeiling', { cap: effectiveCap })}
            />
          </div>

          <SparklineChart
            samples={history}
            valueSelector={(s) => s.ramPct}
            strokeColor={ramUsagePct >= effectiveCap ? '#ef4444' : '#34d399'}
            fillColor={
              ramUsagePct >= effectiveCap
                ? 'rgba(239, 68, 68, 0.16)'
                : 'rgba(52, 211, 153, 0.14)'
            }
            ceilingPct={effectiveCap}
            ariaLabel={t('hw.ramChartAria')}
            waitingText={t('hw.waitingSample')}
          />

          <div className="space-y-1 text-[11px] font-mono tabular-nums text-[#93a7cc]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans">{t('hw.ramRssImpact')}</span>
              <span
                className={
                  Math.abs(ramDeltaMb) > 120 || Math.abs(rssDeltaMb) > 40
                    ? 'text-[#ff8224] font-bold'
                    : 'text-[#dce6f7] font-semibold'
                }
              >
                {baseline
                  ? `${formatSignedDelta(ramDeltaMb, 'MB', 0)} sys · ${formatSignedDelta(rssDeltaMb, 'MB', 0)} srv`
                  : t('hw.calcIdle')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans">{t('hw.jsHeap')}</span>
              <span className="text-[#dce6f7]">
                {browserHeap.usedMb !== null
                  ? `${browserHeap.usedMb} MB${
                      heapDeltaMb !== null ? ` (${formatSignedDelta(heapDeltaMb, 'MB', 1)})` : ''
                    }`
                  : t('hw.browserProtected')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans">{t('hw.headroomBelow', { cap: effectiveCap })}</span>
              <span
                className={
                  liveData?.ram.isOverCap ? 'text-red-300 font-bold' : 'text-emerald-300 font-semibold'
                }
              >
                {liveData ? `${liveData.ram.safeHeadroomGb} GB` : '--'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Expanded Section: Active AI Video Processing Pipeline Impact Attribution */}
      {expanded && (
        <div className="border-t border-[#1e3159] bg-[#0c1733] px-4 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Gauge className="w-3.5 h-3.5 text-[#c7ff55] shrink-0" />
              <span className="font-bold text-white">
                {t('hw.pipelineSectionTitle')}
              </span>
              <span className="text-[#93a7cc] font-mono tabular-nums text-[11px]">
                {sceneCount > 0
                  ? t('hw.scenesSummary', {
                      scenes: sceneCount,
                      dur: Math.round(totalDurationSec),
                      fx: visualEffect,
                      tr: transitionStyle,
                      fmt: exportFormat.toUpperCase(),
                    })
                  : t('hw.presetReady', {
                      fx: visualEffect,
                      tr: transitionStyle,
                      fmt: exportFormat.toUpperCase(),
                    })}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {isPipelineActive && (
                <span className="text-[11px] font-mono tabular-nums font-bold text-[#ff8224]">
                  {t('hw.runningPct', { pct: Math.round(pipelineProgressPct) })}
                </span>
              )}
              {onOpenTierSelector && (
                <button
                  type="button"
                  onClick={onOpenTierSelector}
                  className="px-2.5 py-1 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#c7ff55] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  {t('hw.adjustTierBtn')}
                </button>
              )}
            </div>
          </div>

          {/* 4-Stage Pipeline Attribution Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
            {PIPELINE_STAGE_META.map((spec) => {
              const isStageActive = pipelineStage === spec.id;
              const ratioSpec = getAiAspectRatioSpec(aspectRatio);
              const stagePrefix = `hw.stage${spec.step}`;
              const stageLabel =
                spec.id === 'visuals'
                  ? t('hw.stage2Label', { ratio: ratioSpec.label })
                  : t(`${stagePrefix}Label` as TranslationKey);
              const cpuFocusText = t(`${stagePrefix}Cpu` as TranslationKey);
              const gpuFocusText = t(`${stagePrefix}Gpu` as TranslationKey);
              const ramFocusText =
                spec.id === 'visuals'
                  ? t('hw.stage2Ram', { dims: `${ratioSpec.width}×${ratioSpec.height}` })
                  : t(`${stagePrefix}Ram` as TranslationKey);
              return (
                <div
                  key={spec.id}
                  className={`rounded-lg border px-3 py-2 space-y-1 transition-colors ${
                    isStageActive
                      ? 'bg-[#171d12] border-[#ff6b00]'
                      : 'bg-[#070e20] border-[#1e3159]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-bold ${
                        isStageActive ? 'text-[#c7ff55]' : 'text-white'
                      }`}
                    >
                      {spec.step}. {stageLabel}
                    </span>
                    <span
                      className={`text-[10.5px] font-mono tabular-nums ${
                        isStageActive ? 'text-[#ff8224] font-bold' : 'text-[#8ca3cf]'
                      }`}
                    >
                      {isStageActive ? t('hw.statusActive') : t('hw.statusIdle')}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-[#93a7cc] leading-snug space-y-0.5">
                    <div>
                      <span className="text-[#dce6f7]">CPU:</span> {cpuFocusText}
                    </div>
                    <div>
                      <span className="text-[#dce6f7]">GPU:</span> {gpuFocusText}
                    </div>
                    <div>
                      <span className="text-[#dce6f7]">RAM:</span> {ramFocusText}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer hardware guard & warning if RAM approaches ceiling */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#93a7cc] font-mono tabular-nums pt-1 border-t border-[#1e3159]/80">
            <span>
              {t('hw.guardSummary', {
                ctx: liveData?.budget.recommendedNumCtx ?? 3072,
                keep: liveData?.budget.keepAlive ?? '90s',
                cpu: peakStats.peakCpu.toFixed(1),
                ram: peakStats.peakRam.toFixed(0),
              })}
            </span>
            {liveData?.ram.isOverCap ? (
              <span className="text-red-300 font-bold">
                {t('hw.overCapWarn', { cap: effectiveCap })}
              </span>
            ) : (
              <span className="text-emerald-300">
                {t('hw.stableBelowCap', { cap: effectiveCap })}
                {pipelineBusy ? t('hw.activeMonitoring') : ''}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
