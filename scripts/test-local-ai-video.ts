import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApiApp } from '../server/apiApp';
import {
  classifyGpuVendor,
  computeResourceBudget,
  inferGpuArchitectureAndBackends,
  type DesktopHardwareProfile,
} from '../server/desktopHardware';
import { selectHardwareOrFastCodec } from '../server/ffmpegPipeline';
import {
  finalizeLocalLlmScenes,
  parseJsonFromLlmText,
} from '../server/localAi';
import {
  validateAiVideoScriptInput,
  validateGeneratedScriptOutput,
  verifyLocalAiVideoPipelinePreflight,
} from '../server/localAiPreflight';
import {
  getRankedLlamaAssetPlansForHardware,
  optimizeDesktopHardwareForAi,
} from '../server/localLlmRuntime';

const STRICT_MODEL = process.argv.includes('--strict-model');

let passedCount = 0;
let warnCount = 0;
let failedCount = 0;

function pass(name: string, detail = '') {
  passedCount++;
  console.log(`[PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

function warn(name: string, detail = '') {
  warnCount++;
  console.log(`[WARN] ${name}${detail ? ` — ${detail}` : ''}`);
}

function fail(name: string, err: unknown) {
  failedCount++;
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[FAIL] ${name} — ${msg}`);
}

async function runCheck(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    pass(name);
  } catch (err) {
    fail(name, err);
  }
}

function makeMockHardware(overrides: Partial<DesktopHardwareProfile>): DesktopHardwareProfile {
  const gpus = overrides.gpus || [];
  const primary = gpus[0];
  return {
    scannedAt: Date.now(),
    platform: 'win32',
    arch: 'x64',
    cpuModel: 'Test Multi-Core CPU',
    cpuCores: 12,
    totalRamMb: 16384,
    freeRamMb: 10240,
    usedRamMb: 6144,
    totalRamGb: 16,
    freeRamGb: 10,
    usedRamGb: 6,
    ramUsagePct: 37.5,
    gpus,
    primaryGpuName: primary?.name || 'CPU / Integrated',
    primaryGpuVendor: primary?.vendor || 'other',
    primaryGpuArchitecture: primary?.architecture || 'cpu-integrated',
    supportedGpuBackends: primary?.supportedBackends || ['cpu'],
    vramMb: primary?.vramMb || 0,
    vramGb: primary?.vramGb || 0,
    hasDedicatedGpu: Boolean(primary?.dedicated),
    freeDiskGb: 120,
    totalDiskGb: 512,
    ...overrides,
  };
}

async function main() {
  console.log('=== Paijo Clip Local AI (Qwen2.5) Pre-Run Verification & Multi-GPU Test ===\n');

  // 1. Input Format Validation Tests
  await runCheck('Input Validation: valid 9:16 ID & 16:9 EN script payloads', () => {
    const validId = validateAiVideoScriptInput({
      prompt: 'Strategi menabung gaji UMR agar punya dana darurat dalam 12 bulan',
      targetDurationMin: 5,
      sceneCount: 22,
      aspectRatio: '9:16',
      language: 'id',
      videoType: 'finance',
      visualTheme: 'cinematic',
    });
    assert.equal(validId.valid, true, validId.errors.join('; '));
    assert.equal(validId.normalized.targetTotalSec, 300);

    const validEn = validateAiVideoScriptInput({
      prompt: 'How semiconductor fabrication works in modern factories',
      targetDurationMin: 8,
      sceneCount: 34,
      aspectRatio: '16:9',
      language: 'en',
      videoType: 'general',
      visualTheme: 'tech',
    });
    assert.equal(validEn.valid, true, validEn.errors.join('; '));
    assert.equal(validEn.normalized.aspectRatio, '16:9');
  });

  await runCheck('Input Validation: rejects empty prompt, bad duration, bad sceneCount, bad aspectRatio', () => {
    const emptyRes = validateAiVideoScriptInput({ prompt: '   ', targetDurationMin: 5 });
    assert.equal(emptyRes.valid, false);

    const shortRes = validateAiVideoScriptInput({ prompt: 'ab' });
    assert.equal(shortRes.valid, false);

    const badDur = validateAiVideoScriptInput({
      prompt: 'Belajar investasi reksadana pemula',
      targetDurationMin: 2,
    });
    assert.equal(badDur.valid, false);

    const badScenes = validateAiVideoScriptInput({
      prompt: 'Belajar investasi reksadana pemula',
      sceneCount: 4,
    });
    assert.equal(badScenes.valid, false);

    const badRatio = validateAiVideoScriptInput({
      prompt: 'Belajar investasi reksadana pemula',
      aspectRatio: '21:9',
    });
    assert.equal(badRatio.valid, false);

    const badTheme = validateAiVideoScriptInput({
      prompt: 'Belajar investasi reksadana pemula',
      visualTheme: 'neon-invalid',
    });
    assert.equal(badTheme.valid, false);
  });

  // 2. Output Schema & Qwen2.5 JSON Recovery Validation
  await runCheck('Output Schema: Qwen2.5 JSON parser + finalizeLocalLlmScenes expands cleanly', () => {
    const mockQwenRaw = JSON.stringify({
      title: 'Panduan Praktis Manajemen Waktu Kerja',
      summary: 'Cara menyusun fokus harian tanpa lembur berlebihan.',
      scenes: Array.from({ length: 8 }, (_, idx) => ({
        visualTitle: `Langkah Kunci ${idx + 1}`,
        narration: `Ini adalah penjelasan praktis tahap ke ${idx + 1} agar produktivitas tetap terjaga sepanjang hari.`,
        imagePrompt: `Clean workspace lighting scene ${idx + 1}`,
        durationSec: 15,
      })),
    });
    const parsed = parseJsonFromLlmText(`\`\`\`json\n${mockQwenRaw}\n\`\`\``);
    const finalized = finalizeLocalLlmScenes(
      parsed,
      'Manajemen waktu kerja',
      22,
      300,
      'id',
      'cinematic',
      'general',
      'local-openai:qwen2.5:3b'
    );
    const schemaCheck = validateGeneratedScriptOutput(finalized);
    assert.equal(schemaCheck.valid, true, schemaCheck.errors.join('; '));
    assert.equal(finalized.scenes.length, 22);
    assert.ok(finalized.totalDurationSec >= 300);
  });

  await runCheck('Output Schema: rejects malformed scenes or em dashes', () => {
    const badOutput = validateGeneratedScriptOutput({
      title: 'Judul — Salah',
      scenes: [
        {
          visualTitle: 'Hook',
          narration: 'Teks mengandung — em dash',
          imagePrompt: 'Scene',
          durationSec: 12,
        },
      ],
    });
    assert.equal(badOutput.valid, false);
    assert.ok(badOutput.errors.length >= 2);
  });

  // 3. Multi-Platform / Multi-Vendor / Multi-Arch Hardware & GPU Optimization Matrix
  await runCheck('Hardware Matrix: Windows x64 NVIDIA RTX selects CUDA/Vulkan + NVENC', () => {
    assert.equal(classifyGpuVendor('NVIDIA GeForce RTX 3060 Laptop GPU'), 'nvidia');
    const archMeta = inferGpuArchitectureAndBackends({
      name: 'NVIDIA GeForce RTX 3060',
      vendor: 'nvidia',
      platform: 'win32',
      arch: 'x64',
    });
    assert.equal(archMeta.architecture, 'nvidia-cuda');
    assert.ok(archMeta.supportedBackends.includes('cuda'));
    assert.ok(archMeta.supportedBackends.includes('vulkan'));

    const hw = makeMockHardware({
      platform: 'win32',
      arch: 'x64',
      gpus: [
        {
          name: 'NVIDIA GeForce RTX 3060',
          vramMb: 12288,
          vramGb: 12,
          vendor: 'nvidia',
          dedicated: true,
          architecture: archMeta.architecture,
          supportedBackends: archMeta.supportedBackends,
        },
      ],
    });
    const budget = computeResourceBudget(hw, 85, 'tier_compact_3b', 'qwen2.5:3b');
    assert.ok(budget.recommendedNumGpu > 0, `expected numGpu > 0, got ${budget.recommendedNumGpu}`);
    assert.equal(budget.preferredGpuBackend, 'cuda');

    const plans = getRankedLlamaAssetPlansForHardware(hw);
    assert.ok(plans.some((p) => p.backend === 'vulkan' || p.backend === 'cuda'));
    assert.notEqual(plans[0].backend, 'cpu');

    const codec = selectHardwareOrFastCodec('mp4', ['cuda'], 'tier_compact_3b', ['h264_nvenc']);
    assert.equal(codec.hardwareVendor, 'nvidia');
    assert.ok(codec.videoArgs.includes('h264_nvenc'));
  });

  await runCheck('Hardware Matrix: Windows x64 AMD Radeon selects Vulkan llama-server + AMD AMF', () => {
    assert.equal(classifyGpuVendor('AMD Radeon RX 6700 XT'), 'amd');
    const archMeta = inferGpuArchitectureAndBackends({
      name: 'AMD Radeon RX 6700 XT',
      vendor: 'amd',
      platform: 'win32',
      arch: 'x64',
    });
    assert.equal(archMeta.architecture, 'amd-rdna-rocm');
    assert.ok(archMeta.supportedBackends.includes('vulkan'));

    const hw = makeMockHardware({
      platform: 'win32',
      arch: 'x64',
      gpus: [
        {
          name: 'AMD Radeon RX 6700 XT',
          vramMb: 12288,
          vramGb: 12,
          vendor: 'amd',
          dedicated: true,
          architecture: archMeta.architecture,
          supportedBackends: archMeta.supportedBackends,
        },
      ],
    });
    const budget = computeResourceBudget(hw, 85, 'tier_compact_3b', 'qwen2.5:3b');
    assert.ok(budget.recommendedNumGpu > 0);
    assert.equal(budget.preferredGpuBackend, 'vulkan');

    const plans = getRankedLlamaAssetPlansForHardware(hw);
    assert.equal(plans[0].backend, 'vulkan');
    assert.ok(plans[0].suffixes.includes('-bin-win-vulkan-x64.zip'));

    const codec = selectHardwareOrFastCodec('mp4', ['dxva2'], 'tier_compact_3b', ['h264_amf']);
    assert.equal(codec.hardwareVendor, 'amd');
    assert.ok(codec.videoArgs.includes('h264_amf'));
  });

  await runCheck('Hardware Matrix: Windows x64 Intel Arc/Iris Xe selects Vulkan offload + QSV', () => {
    assert.equal(classifyGpuVendor('Intel(R) Arc(TM) A750 Graphics'), 'intel');
    const archMeta = inferGpuArchitectureAndBackends({
      name: 'Intel(R) Iris(R) Xe Graphics',
      vendor: 'intel',
      platform: 'win32',
      arch: 'x64',
      unifiedMemory: true,
    });
    assert.equal(archMeta.architecture, 'intel-arc-xe');

    const hw = makeMockHardware({
      platform: 'win32',
      arch: 'x64',
      gpus: [
        {
          name: 'Intel(R) Iris(R) Xe Graphics',
          vramMb: 2048,
          vramGb: 2,
          vendor: 'intel',
          dedicated: false,
          unifiedMemory: true,
          architecture: archMeta.architecture,
          supportedBackends: archMeta.supportedBackends,
        },
      ],
    });
    const budget = computeResourceBudget(hw, 85, 'tier_compact_3b', 'qwen2.5:3b');
    assert.ok(budget.recommendedNumGpu > 0, 'Intel Iris Xe integrated GPU should offload small layers');
    assert.equal(budget.preferredGpuBackend, 'vulkan');

    const codec = selectHardwareOrFastCodec('mp4', ['qsv'], 'tier_compact_3b', ['h264_qsv']);
    assert.equal(codec.hardwareVendor, 'intel');
    assert.ok(codec.videoArgs.includes('h264_qsv'));
  });

  await runCheck('Hardware Matrix: macOS arm64 Apple Silicon selects Metal + VideoToolbox', () => {
    assert.equal(classifyGpuVendor('Apple M3 Pro'), 'apple');
    const archMeta = inferGpuArchitectureAndBackends({
      name: 'Apple M3 Pro',
      vendor: 'apple',
      platform: 'darwin',
      arch: 'arm64',
      unifiedMemory: true,
    });
    assert.equal(archMeta.architecture, 'apple-metal');
    assert.deepEqual(archMeta.supportedBackends, ['metal', 'cpu']);

    const hw = makeMockHardware({
      platform: 'darwin',
      arch: 'arm64',
      gpus: [
        {
          name: 'Apple M3 Pro',
          vramMb: 11264,
          vramGb: 11,
          vendor: 'apple',
          dedicated: false,
          unifiedMemory: true,
          architecture: archMeta.architecture,
          supportedBackends: archMeta.supportedBackends,
        },
      ],
    });
    const budget = computeResourceBudget(hw, 85, 'tier_compact_3b', 'qwen2.5:3b');
    assert.equal(budget.preferredGpuBackend, 'metal');
    assert.ok(budget.recommendedNumGpu >= 30);

    const plans = getRankedLlamaAssetPlansForHardware(hw);
    assert.equal(plans[0].backend, 'metal');
    assert.ok(plans[0].suffixes.includes('-bin-macos-arm64.tar.gz'));

    const codec = selectHardwareOrFastCodec('mp4', ['videotoolbox'], 'tier_compact_3b', [
      'h264_videotoolbox',
    ]);
    assert.equal(codec.hardwareVendor, 'apple');
    assert.ok(codec.videoArgs.includes('h264_videotoolbox'));
  });

  await runCheck('Hardware Matrix: Linux x64 GPU selects Vulkan/ROCm + VA-API & ARM64 selects OpenCL/ARM64 plan', () => {
    const linuxHw = makeMockHardware({
      platform: 'linux',
      arch: 'x64',
      gpus: [
        {
          name: 'AMD Radeon RX 7800 XT',
          vramMb: 16384,
          vramGb: 16,
          vendor: 'amd',
          dedicated: true,
          architecture: 'amd-rdna-rocm',
          supportedBackends: ['vulkan', 'rocm', 'cpu'],
        },
      ],
    });
    const linuxPlans = getRankedLlamaAssetPlansForHardware(linuxHw);
    assert.equal(linuxPlans[0].backend, 'vulkan');
    assert.ok(linuxPlans.some((p) => p.backend === 'rocm'));

    const vaapiCodec = selectHardwareOrFastCodec('mp4', ['vaapi'], 'tier_compact_3b', ['h264_vaapi']);
    assert.equal(vaapiCodec.hardwareVendor, 'vaapi');
    assert.ok(vaapiCodec.videoArgs.includes('h264_vaapi'));

    const armWinHw = makeMockHardware({
      platform: 'win32',
      arch: 'arm64',
      gpus: [
        {
          name: 'Qualcomm Adreno X1-85 GPU',
          vramMb: 4096,
          vramGb: 4,
          vendor: 'other',
          dedicated: false,
          unifiedMemory: true,
          architecture: 'arm-adreno-mali',
          supportedBackends: ['opencl', 'vulkan', 'cpu'],
        },
      ],
    });
    const armPlans = getRankedLlamaAssetPlansForHardware(armWinHw);
    assert.equal(armPlans[0].backend, 'opencl');
  });

  await runCheck('Hardware Matrix: CPU-only fallback selects libx264 & informs user clearly', () => {
    const cpuHw = makeMockHardware({ platform: 'linux', arch: 'x64', gpus: [] });
    const budget = computeResourceBudget(cpuHw, 85, 'tier_compact_3b', 'qwen2.5:3b');
    assert.equal(budget.preferredGpuBackend, 'cpu');
    assert.equal(budget.gpuExecutionMode, 'cpu_only');
    assert.ok(budget.maxSafeThreads >= 1);

    const codec = selectHardwareOrFastCodec('mp4', [], 'tier_compact_3b', []);
    assert.equal(codec.isHardwareAccelerated, false);
    assert.ok(codec.videoArgs.includes('libx264'));

    const compiledOnlyCodec = selectHardwareOrFastCodec(
      'mp4',
      ['cuda', 'vaapi'],
      'tier_compact_3b',
      ['h264_nvenc', 'h264_vaapi'],
      cpuHw
    );
    assert.equal(compiledOnlyCodec.isHardwareAccelerated, false);
    assert.ok(compiledOnlyCodec.videoArgs.includes('libx264'));
  });

  // 4. End-to-End Express API Tests (Preflight, Hardware Optimize, Script Input Guard, Mock Qwen2.5 Ollama, Graceful Fallback)
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await runCheck('API E2E: POST /api/desktop/ai-video/preflight & /api/desktop/hardware/optimize', async () => {
      const preRes = await fetch(`${baseUrl}/api/desktop/ai-video/preflight`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientMode: 'desktop',
          tierId: 'tier_compact_3b',
          scriptInput: {
            prompt: 'Kebiasaan finansial cerdas di usia dua puluh lima tahun',
            targetDurationMin: 5,
            sceneCount: 22,
            aspectRatio: '9:16',
            language: 'id',
            visualTheme: 'cinematic',
          },
        }),
      });
      assert.equal(preRes.status, 200);
      const preData = (await preRes.json()) as {
        inputValidation?: { valid?: boolean };
        hardwareOptimization?: { attemptedSteps?: string[]; userNotice?: string };
      };
      assert.equal(preData.inputValidation?.valid, true);
      assert.ok(Array.isArray(preData.hardwareOptimization?.attemptedSteps));
      assert.ok(Boolean(preData.hardwareOptimization?.userNotice));

      const optRes = await fetch(`${baseUrl}/api/desktop/hardware/optimize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientMode: 'desktop', allowBinaryUpgrade: false }),
      });
      assert.equal(optRes.status, 200);
      const optData = (await optRes.json()) as { status?: string; userNotice?: string };
      assert.ok(
        optData.status === 'gpu_optimized' ||
          optData.status === 'cpu_fallback_with_notice' ||
          optData.status === 'cpu_only_no_gpu'
      );
      assert.ok(Boolean(optData.userNotice));
    });

    await runCheck('API E2E: POST /api/ai-video/text rejects invalid format before running LLM', async () => {
      const badRes = await fetch(`${baseUrl}/api/ai-video/text`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientMode: 'desktop',
          prompt: '',
          targetDurationMin: 1,
          aspectRatio: '99:1',
        }),
      });
      assert.equal(badRes.status, 400);
      const errBody = (await badRes.json()) as { error?: string; validationErrors?: string[] };
      assert.ok(Array.isArray(errBody.validationErrors) && errBody.validationErrors.length >= 1);
    });

    await runCheck('API E2E: POST /api/ai-video/text executes Qwen2.5 pipeline & returns valid scenes + GPU metadata', async () => {
      let seenModel = '';
      const mockOllama = http.createServer((req, res) => {
        if (req.url === '/api/tags') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ models: [{ name: 'qwen2.5:3b' }] }));
          return;
        }
        if (req.url === '/api/chat') {
          let body = '';
          req.on('data', (c) => {
            body += String(c);
          });
          req.on('end', () => {
            const parsedReq = JSON.parse(body || '{}') as { model?: string };
            seenModel = String(parsedReq.model || '');
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                message: {
                  content: JSON.stringify({
                    title: 'Rahasia Kebiasaan Pagi Produktif',
                    summary: 'Ringkasan terstruktur tentang rutinitas pagi.',
                    scenes: Array.from({ length: 10 }, (_, idx) => ({
                      visualTitle: `Babak ${idx + 1}: Fokus Utama`,
                      narration: `Penjelasan mendalam langkah ke ${idx + 1} tentang membangun rutinitas pagi yang berkelanjutan tanpa stres.`,
                      imagePrompt: `Warm sunrise minimalist desk scene ${idx + 1}`,
                      durationSec: 16,
                    })),
                  }),
                },
              })
            );
          });
          return;
        }
        res.writeHead(404).end();
      });

      await new Promise<void>((resolve) => mockOllama.listen(0, '127.0.0.1', resolve));
      const ollamaPort = (mockOllama.address() as AddressInfo).port;
      try {
        const res = await fetch(`${baseUrl}/api/ai-video/text`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientMode: 'desktop',
            aiProvider: 'local_ollama',
            localEndpoint: `http://127.0.0.1:${ollamaPort}`,
            localModel: 'qwen2.5:3b',
            localTierId: 'tier_compact_3b',
            prompt: 'Rahasia kebiasaan pagi orang produktif',
            targetDurationMin: 5,
            sceneCount: 22,
            aspectRatio: '9:16',
            language: 'id',
            visualTheme: 'cinematic',
          }),
        });
        assert.equal(res.status, 200);
        const body = (await res.json()) as {
          title?: string;
          scenes?: unknown[];
          engineUsed?: string;
          hardwareOptimization?: { backendUsed?: string };
        };
        assert.equal(seenModel, 'qwen2.5:3b');
        assert.equal(body.engineUsed, 'ollama:qwen2.5:3b');
        const schema = validateGeneratedScriptOutput(body);
        assert.equal(schema.valid, true, schema.errors.join('; '));
        assert.ok(Boolean(body.hardwareOptimization?.backendUsed));
      } finally {
        await new Promise<void>((resolve) => mockOllama.close(() => resolve()));
      }
    });

    await runCheck('API E2E: Unreachable local LLM gracefully falls back to Built-in Story AI with notice', async () => {
      const res = await fetch(`${baseUrl}/api/ai-video/text`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientMode: 'desktop',
          aiProvider: 'local_ollama',
          localEndpoint: 'http://127.0.0.1:1',
          localModel: 'qwen2.5:3b',
          localTierId: 'tier_compact_3b',
          prompt: 'Tips mengatur waktu belajar efektif di rumah',
          targetDurationMin: 5,
          sceneCount: 22,
          aspectRatio: '9:16',
          language: 'id',
        }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        engineUsed?: string;
        resourceNotice?: string;
        scenes?: unknown[];
      };
      assert.equal(body.engineUsed, 'builtin-local');
      assert.ok(Boolean(body.resourceNotice));
      const schema = validateGeneratedScriptOutput(body);
      assert.equal(schema.valid, true, schema.errors.join('; '));
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // 5. Live Host Inspection (User's Real Machine Check)
  console.log('\n--- Live Host Environment Inspection ---');
  const livePreflight = await verifyLocalAiVideoPipelinePreflight({ verifyGguf: true });
  const liveOpt = await optimizeDesktopHardwareForAi({ allowBinaryUpgrade: false });
  console.log(`Platform / Arch : ${liveOpt.platformArch}`);
  console.log(`Primary GPU     : ${liveOpt.gpuName} (Vendor: ${liveOpt.gpuVendor}, Arch: ${liveOpt.gpuArchitecture}, VRAM: ${liveOpt.vramGb} GB)`);
  console.log(`GPU Opt Status  : ${liveOpt.status} | Active Backend: ${liveOpt.activeComputeBackend} | Offload Layers: ${liveOpt.recommendedNumGpu}`);
  console.log(`Hardware Notice : ${liveOpt.userNotice}`);
  console.log(`FFmpeg Status   : ${livePreflight.ffmpeg.available ? `Installed (encoders: ${livePreflight.ffmpeg.encoders.join(', ') || 'cpu-only'})` : 'Not Installed'}`);
  console.log(`Ollama Active   : ${livePreflight.ollama.available ? `Yes (${livePreflight.ollama.models.join(', ') || 'no models'})` : 'No'}`);
  console.log(
    `Qwen2.5:3B GGUF : ${
      livePreflight.embeddedQwen3b.modelInstalled
        ? `Installed & Valid (${livePreflight.embeddedQwen3b.modelPath})`
        : 'Not Installed on this host'
    }`
  );
  console.log(
    `llama-server    : ${
      livePreflight.embeddedQwen3b.engineInstalled
        ? `${livePreflight.embeddedQwen3b.enginePath} (GPU: ${liveOpt.llamaSupportsGpu})`
        : 'Not Installed on this host'
    }`
  );

  if (livePreflight.readyForQwen25) {
    pass('Live Host Qwen2.5 Model Availability', livePreflight.qwen25ModelsDetected.join(', '));
  } else if (STRICT_MODEL) {
    fail(
      'Live Host Qwen2.5 Model Availability (--strict-model)',
      new Error(livePreflight.recommendations.join(' | ') || 'Qwen2.5 belum terpasang di mesin ini.')
    );
  } else {
    warn(
      'Live Host Qwen2.5 Model Availability',
      'Model Qwen2.5 belum terpasang di container/host ini (jalankan dengan AI Bawaan atau unduh Qwen2.5:3B GGUF).'
    );
  }

  console.log(`\nSummary: ${passedCount} passed, ${warnCount} warnings, ${failedCount} failed.`);
  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

void main();
