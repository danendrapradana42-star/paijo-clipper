import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  probeVoiceStudioLocal,
  resolveVoiceStudioAsset,
  synthesizeWithVoiceStudio,
} from './voiceStudio';

const execFileAsync = promisify(execFile);

export type LocalVoiceProvider =
  | 'local_auto'
  | 'local_voicestudio'
  | 'local_tts'
  | 'local_cadence'
  | 'gemini';

export type TtsEngineQuality =
  | 'studio_neural'
  | 'local_neural'
  | 'os_speech'
  | 'fallback_tone';

export interface LocalSpeechResult {
  audioDataUrl: string;
  engineUsed: string;
  engineQuality: TtsEngineQuality;
  isFallbackTone?: boolean;
}

export interface LocalTtsCapability {
  osSpeechAvailable: boolean;
  osEngineName: string;
  cadenceAvailable: boolean;
  voiceStudioAvailable: boolean;
  voiceStudioEndpoint: string;
  voiceStudioProfilesCount: number;
}

let cachedLinuxBin: string | null | undefined = undefined;

async function detectLinuxSpeechBin(): Promise<string | null> {
  if (cachedLinuxBin !== undefined) return cachedLinuxBin;
  for (const bin of ['espeak-ng', 'espeak']) {
    try {
      await execFileAsync(bin, ['--version'], { timeout: 1500 });
      cachedLinuxBin = bin;
      return bin;
    } catch {
      // try next
    }
  }
  cachedLinuxBin = null;
  return null;
}

export async function probeLocalTtsCapability(): Promise<LocalTtsCapability> {
  const voiceStudio = await probeVoiceStudioLocal();

  if (process.platform === 'win32') {
    return {
      osSpeechAvailable: true,
      osEngineName: 'Windows OneCore / SAPI Voice',
      cadenceAvailable: true,
      voiceStudioAvailable: voiceStudio.available,
      voiceStudioEndpoint: voiceStudio.endpoint,
      voiceStudioProfilesCount: voiceStudio.profiles.length,
    };
  }
  if (process.platform === 'darwin') {
    return {
      osSpeechAvailable: true,
      osEngineName: 'macOS Built-in Voice',
      cadenceAvailable: true,
      voiceStudioAvailable: voiceStudio.available,
      voiceStudioEndpoint: voiceStudio.endpoint,
      voiceStudioProfilesCount: voiceStudio.profiles.length,
    };
  }
  const linuxBin = await detectLinuxSpeechBin();
  if (linuxBin) {
    return {
      osSpeechAvailable: true,
      osEngineName: `Offline ${linuxBin}`,
      cadenceAvailable: true,
      voiceStudioAvailable: voiceStudio.available,
      voiceStudioEndpoint: voiceStudio.endpoint,
      voiceStudioProfilesCount: voiceStudio.profiles.length,
    };
  }
  return {
    osSpeechAvailable: false,
    osEngineName: 'Built-in Cadence Audio (Offline)',
    cadenceAvailable: true,
    voiceStudioAvailable: voiceStudio.available,
    voiceStudioEndpoint: voiceStudio.endpoint,
    voiceStudioProfilesCount: voiceStudio.profiles.length,
  };
}

export function normalizeTextForNaturalSpeech(rawText: string, language = 'id'): string {
  const isId = !String(language || 'id').toLowerCase().startsWith('en');
  let text = String(rawText || '')
    // Remove markdown / stage directions / HTML tags / emojis noise
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/[*_`~#]+/g, ' ')
    .replace(/[\u2014\u2013]/g, ', ')
    .replace(/\u2026/g, '...')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/\s*•\s*/g, '. ')
    .replace(/https?:\/\/\S+/gi, '')
    .trim();

  if (isId) {
    // Expand Indonesian currency cleanly: Rp 1.500.000 -> 1500000 rupiah (TTS reads naturally)
    text = text.replace(/\bRp\.?\s*(\d{1,3}(?:\.\d{3})+)(?:\s*(?:rb|ribu))?\b/gi, (_, num: string) => {
      const n = Number(num.replace(/\./g, ''));
      if (Number.isFinite(n) && n >= 1_000_000_000) {
        return `${(n / 1_000_000_000).toString().replace(/\.0$/, '').replace('.', ' koma ')} miliar rupiah`;
      }
      if (Number.isFinite(n) && n >= 1_000_000) {
        return `${(n / 1_000_000).toString().replace(/\.0$/, '').replace('.', ' koma ')} juta rupiah`;
      }
      if (Number.isFinite(n) && n >= 1_000) {
        return `${(n / 1_000).toString().replace(/\.0$/, '').replace('.', ' koma ')} ribu rupiah`;
      }
      return `${num.replace(/\./g, '')} rupiah`;
    });
    text = text
      .replace(/\bRp\.?\s*(\d+(?:[.,]\d+)?)\s*(jt|juta)\b/gi, '$1 juta rupiah')
      .replace(/\bRp\.?\s*(\d+(?:[.,]\d+)?)\s*(rb|ribu)\b/gi, '$1 ribu rupiah')
      .replace(/\bRp\.?\s*(\d+(?:[.,]\d+)?)\s*(m|miliar|milyar)\b/gi, '$1 miliar rupiah')
      .replace(/\bRp\.?\s*(\d+)\b/gi, '$1 rupiah')
      .replace(/(\d+)\s*%/g, '$1 persen')
      .replace(/(\d+)\s*-\s*(\d+)/g, '$1 sampai $2')
      .replace(/\bs\/d\b/gi, 'sampai dengan')
      .replace(/\byang\b/gi, 'yang')
      .replace(/\byg\b/gi, 'yang')
      .replace(/\bdgn\b/gi, 'dengan')
      .replace(/\butk\b/gi, 'untuk')
      .replace(/\bkrn\b/gi, 'karena')
      .replace(/\btdk\b/gi, 'tidak')
      .replace(/\bgak\b|\bnggak\b/gi, 'tidak')
      .replace(/\bjd\b/gi, 'jadi')
      .replace(/\bdll\.?/gi, 'dan lain-lain')
      .replace(/\bdst\.?/gi, 'dan seterusnya')
      .replace(/\bdsb\.?/gi, 'dan sebagainya')
      .replace(/\bdkk\.?/gi, 'dan kawan-kawan')
      .replace(/\bmis\.?/gi, 'misalnya')
      .replace(/\bcth\.?/gi, 'contohnya')
      .replace(/\bthn\.?/gi, 'tahun')
      .replace(/\bbln\.?/gi, 'bulan')
      .replace(/\bmnt\.?/gi, 'menit')
      .replace(/\bdtk\.?/gi, 'detik')
      .replace(/\b&\b/g, 'dan')
      .replace(/\s&\s/g, ' dan ')
      .replace(/\s\/\s/g, ' atau ')
      .replace(/\bNo\.?\s*(\d+)/gi, 'nomor $1')
      .replace(/\bDr\.?\s+/g, 'Dokter ')
      .replace(/\bProf\.?\s+/g, 'Profesor ');
  } else {
    text = text
      .replace(/\$(\d[\d,]*)/g, '$1 dollars')
      .replace(/(\d+)\s*%/g, '$1 percent')
      .replace(/\be\.g\.,?/gi, 'for example,')
      .replace(/\bi\.e\.,?/gi, 'that is,')
      .replace(/\betc\.?/gi, 'etcetera')
      .replace(/\bvs\.?\b/gi, 'versus')
      .replace(/\s&\s/g, ' and ')
      .replace(/(\d+)\s*-\s*(\d+)/g, '$1 to $2');
  }

  // Smooth punctuation spacing for natural breathing pauses
  text = text
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])([^\s\d])/g, '$1 $2')
    .replace(/([.!?])([A-Za-zÀ-ÿ])/g, '$1 $2')
    .replace(/\.{4,}/g, '...')
    .replace(/\s+/g, ' ')
    .trim();

  if (text && !/[.!?]$/.test(text)) {
    text += '.';
  }
  return text;
}

function sanitizeNarrationForSpeech(rawText: string, language = 'id'): string {
  return normalizeTextForNaturalSpeech(rawText, language);
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function encodePcm16MonoWav(samples: Int16Array, sampleRate: number): Buffer {
  const dataBytes = samples.length * 2;
  const buf = Buffer.allocUnsafe(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(samples[i], 44 + i * 2);
  }
  return buf;
}

/**
 * Pure-Node offline audio fallback: synthesizes a soft, warm ambient narrative bed
 * with gentle syllable cadence pulses timed accurately to the scene's spoken reading length.
 */
export function generateLocalCadenceWav(text: string, voiceName = 'ricky'): LocalSpeechResult {
  const asset = resolveVoiceStudioAsset(voiceName);
  const words = Math.max(4, text.trim().split(/\s+/).filter(Boolean).length);
  const durationSec = Math.max(4.5, Math.min(35, words / 2.65));
  const sampleRate = 16000;
  const totalSamples = Math.floor(durationSec * sampleRate);
  const pcm = new Int16Array(totalSamples);

  const isFemale =
    asset?.gender === 'Female' ||
    new Set(['sikedewo', 'nichalia', 'Kore', 'Aoede', 'Leda', 'Zephyr', 'Vindemiatrix', 'Autonoe', 'Sulafat']).has(voiceName);
  const voiceKey = String(voiceName || 'ricky').toLowerCase();
  const baseFreq =
    voiceKey === 'ricky'
      ? 120
      : voiceKey === 'sikedewo'
        ? 202
        : voiceKey === 'todd'
          ? 151
          : voiceKey === 'nichalia'
            ? 232
            : isFemale
              ? 220
              : 146.83;
  const fifthFreq = baseFreq * 1.5;

  const syllablePeriod = 0.24;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const edgeIn = Math.min(1, t / 0.18);
    const edgeOut = Math.min(1, (durationSec - t) / 0.28);
    const wordBeat = 0.55 + 0.45 * Math.sin((2 * Math.PI * t) / syllablePeriod);
    const env = edgeIn * edgeOut * (0.28 + 0.35 * wordBeat);

    const tone =
      0.65 * Math.sin(2 * Math.PI * baseFreq * t) +
      0.25 * Math.sin(2 * Math.PI * fifthFreq * t) +
      0.1 * Math.sin(2 * Math.PI * baseFreq * 2 * t);

    const chimeEnv = t < 0.45 ? Math.exp(-t * 7) * 0.35 : 0;
    const chime = chimeEnv * Math.sin(2 * Math.PI * baseFreq * 3 * t);

    const sample = Math.max(-1, Math.min(1, tone * env * 0.14 + chime));
    pcm[i] = Math.round(sample * 32767);
  }

  const wav = encodePcm16MonoWav(pcm, sampleRate);
  return {
    audioDataUrl: `data:audio/wav;base64,${wav.toString('base64')}`,
    engineUsed: 'builtin-cadence-offline',
    engineQuality: 'fallback_tone',
    isFallbackTone: true,
  };
}

async function synthesizeWindowsOneCoreWav(params: {
  text: string;
  voiceName: string;
  style: string;
  language?: string;
}): Promise<Buffer> {
  const tmpFile = path.join(os.tmpdir(), `paijo-onecore-${crypto.randomUUID()}.wav`);
  const asset = resolveVoiceStudioAsset(params.voiceName);
  const wantFemale =
    asset?.gender === 'Female' ||
    new Set(['sikedewo', 'nichalia', 'Kore', 'Aoede', 'Leda', 'Zephyr', 'Vindemiatrix', 'Autonoe', 'Sulafat']).has(params.voiceName);
  const langPrefix = String(params.language || (asset?.language.startsWith('en') ? 'en' : 'id'))
    .toLowerCase()
    .slice(0, 2);
  const cleanText = sanitizeNarrationForSpeech(params.text, langPrefix);
  const rateVal = /energetic|fast/i.test(params.style)
    ? 1.09
    : /bright|friendly/i.test(params.style)
      ? 1.03
      : /calm|warm|storyteller|documentary|tender|soft/i.test(params.style)
        ? 0.93
        : 1.0;

  const psScript = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
    '[Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime] | Out-Null',
    '$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq "IAsyncOperation`1" })[0]',
    'Function AwaitWinRT($Op, $ResultType) { $m = $asTaskGeneric.MakeGenericMethod($ResultType); $t = $m.Invoke($null, @($Op)); $t.Wait(); return $t.Result }',
    '$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer',
    `$wantGender = '${wantFemale ? 'Female' : 'Male'}'`,
    `$wantLang = '${langPrefix}*'`,
    '$voices = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices',
    '$pick = $voices | Where-Object { $_.Language -like $wantLang -and $_.Gender.ToString() -eq $wantGender } | Select-Object -First 1',
    'if (-not $pick) { $pick = $voices | Where-Object { $_.Language -like $wantLang } | Select-Object -First 1 }',
    'if (-not $pick) { throw "No matching OneCore voice for language" }',
    '$synth.Voice = $pick',
    `$synth.Options.SpeakingRate = ${rateVal}`,
    '$stream = AwaitWinRT ($synth.SynthesizeTextToStreamAsync($env:PAIJO_TTS_TEXT)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])',
    '$netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)',
    '$fs = [System.IO.File]::Create($env:PAIJO_TTS_OUT)',
    '$netStream.CopyTo($fs)',
    '$fs.Dispose(); $netStream.Dispose(); $stream.Dispose(); $synth.Dispose()',
  ].join('; ');

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      {
        timeout: 25_000,
        env: {
          ...process.env,
          PAIJO_TTS_OUT: tmpFile,
          PAIJO_TTS_TEXT: cleanText,
        },
      }
    );
    const wavBuf = await fs.promises.readFile(tmpFile);
    if (wavBuf.length < 128) {
      throw new Error('Output OneCore kosong.');
    }
    return wavBuf;
  } finally {
    fs.promises.unlink(tmpFile).catch(() => {});
  }
}

async function synthesizeWindowsSapiWav(params: {
  text: string;
  voiceName: string;
  style: string;
  language?: string;
}): Promise<Buffer> {
  const tmpFile = path.join(os.tmpdir(), `paijo-sapi-${crypto.randomUUID()}.wav`);
  const asset = resolveVoiceStudioAsset(params.voiceName);
  const wantFemale =
    asset?.gender === 'Female' ||
    new Set(['sikedewo', 'nichalia', 'Kore', 'Aoede', 'Leda', 'Zephyr', 'Vindemiatrix', 'Autonoe', 'Sulafat']).has(params.voiceName);
  const baseRateOffset = asset?.sapiRateOffset ?? 0;
  const styleRate = /energetic|fast/i.test(params.style)
    ? 1
    : /calm|warm|storyteller|documentary|tender|soft/i.test(params.style)
      ? -1
      : 0;
  const rate = Math.max(-3, Math.min(3, baseRateOffset + styleRate));
  const langPrefix = String(params.language || (asset?.language.startsWith('en') ? 'en' : 'id'))
    .toLowerCase()
    .slice(0, 2);

  const cleanText = sanitizeNarrationForSpeech(params.text, langPrefix);
  const prosodyRate = rate > 0 ? '+8%' : rate < 0 ? '-6%' : '0%';
  const prosodyPitch = asset?.sapiPitch || '0%';
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${
    langPrefix === 'id' ? 'id-ID' : 'en-US'
  }"><prosody rate="${prosodyRate}" pitch="${prosodyPitch}">${escapeXml(cleanText)}</prosody></speak>`;

  const psScript = [
    'Add-Type -AssemblyName System.Speech',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    `$wantGender = '${wantFemale ? 'Female' : 'Male'}'`,
    `$wantLang = '${langPrefix}*'`,
    '$voices = $s.GetInstalledVoices() | Where-Object { $_.Enabled }',
    '$pick = $voices | Where-Object { $_.VoiceInfo.Culture.Name -like $wantLang -and $_.VoiceInfo.Gender.ToString() -eq $wantGender } | Select-Object -First 1',
    'if (-not $pick) { $pick = $voices | Where-Object { $_.VoiceInfo.Culture.Name -like $wantLang } | Select-Object -First 1 }',
    'if (-not $pick) { $pick = $voices | Where-Object { $_.VoiceInfo.Gender.ToString() -eq $wantGender } | Select-Object -First 1 }',
    'if ($pick) { $s.SelectVoice($pick.VoiceInfo.Name) }',
    `$s.Rate = ${rate}`,
    '$s.SetOutputToWaveFile($env:PAIJO_TTS_OUT)',
    'try { $s.SpeakSsml($env:PAIJO_TTS_SSML) } catch { $s.Speak($env:PAIJO_TTS_TEXT) }',
    '$s.Dispose()',
  ].join('; ');

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      {
        timeout: 25_000,
        env: {
          ...process.env,
          PAIJO_TTS_OUT: tmpFile,
          PAIJO_TTS_TEXT: cleanText,
          PAIJO_TTS_SSML: ssml,
        },
      }
    );
    const wavBuf = await fs.promises.readFile(tmpFile);
    if (wavBuf.length < 64) {
      throw new Error('Output SAPI kosong.');
    }
    return wavBuf;
  } finally {
    fs.promises.unlink(tmpFile).catch(() => {});
  }
}

async function synthesizeMacSayWav(text: string, style = ''): Promise<Buffer> {
  const tmpFile = path.join(os.tmpdir(), `paijo-say-${crypto.randomUUID()}.wav`);
  const rateWpm = /energetic|fast/i.test(style)
    ? '190'
    : /bright|friendly/i.test(style)
      ? '178'
      : /calm|warm|storyteller|documentary|tender|soft/i.test(style)
        ? '158'
        : '170';
  try {
    await execFileAsync(
      'say',
      ['-r', rateWpm, '-o', tmpFile, '--data-format=LEI16@22050', sanitizeNarrationForSpeech(text)],
      { timeout: 25_000 }
    );
    return await fs.promises.readFile(tmpFile);
  } finally {
    fs.promises.unlink(tmpFile).catch(() => {});
  }
}

async function synthesizeLinuxEspeakWav(
  bin: string,
  text: string,
  voiceName: string,
  language?: string,
  style = ''
): Promise<Buffer> {
  const tmpFile = path.join(os.tmpdir(), `paijo-espeak-${crypto.randomUUID()}.wav`);
  const asset = resolveVoiceStudioAsset(voiceName);
  const isFemale =
    asset?.gender === 'Female' ||
    new Set(['sikedewo', 'nichalia', 'Kore', 'Aoede', 'Leda', 'Zephyr', 'Vindemiatrix', 'Autonoe', 'Sulafat']).has(voiceName);
  const lang = String(language || (asset?.language.startsWith('en') ? 'en' : 'id')).slice(0, 2);
  const voiceCode = `${lang === 'en' ? 'en' : 'id'}+${isFemale ? 'f3' : 'm3'}`;
  const speed = /energetic|fast/i.test(style)
    ? '168'
    : /bright|friendly/i.test(style)
      ? '156'
      : /calm|warm|storyteller|documentary|tender|soft/i.test(style)
        ? '138'
        : '150';
  try {
    await execFileAsync(
      bin,
      ['-v', voiceCode, '-s', speed, '-w', tmpFile, sanitizeNarrationForSpeech(text)],
      { timeout: 25_000 }
    );
    return await fs.promises.readFile(tmpFile);
  } finally {
    fs.promises.unlink(tmpFile).catch(() => {});
  }
}

export async function synthesizeLocalSpeechWav(params: {
  text: string;
  voiceName: string;
  style: string;
  language?: string;
  provider?: LocalVoiceProvider;
}): Promise<LocalSpeechResult> {
  const cleanText = sanitizeNarrationForSpeech(params.text, params.language || 'id');
  if (!cleanText) {
    throw new Error('Teks narasi kosong.');
  }

  if (params.provider === 'local_cadence') {
    return generateLocalCadenceWav(cleanText, params.voiceName);
  }

  if (params.provider === 'local_voicestudio') {
    const vs = await synthesizeWithVoiceStudio({
      text: cleanText,
      voiceName: params.voiceName,
      style: params.style,
      language: params.language,
    });
    return {
      ...vs,
      engineQuality: 'local_neural',
      isFallbackTone: false,
    };
  }

  // In local_auto, prefer running VoiceStudio (127.0.0.1:3900) if active on the desktop machine
  if (params.provider === 'local_auto' || !params.provider) {
    try {
      const vsStatus = await probeVoiceStudioLocal();
      if (vsStatus.available) {
        const vs = await synthesizeWithVoiceStudio({
          text: cleanText,
          voiceName: params.voiceName,
          style: params.style,
          language: params.language,
        });
        return {
          ...vs,
          engineQuality: 'local_neural',
          isFallbackTone: false,
        };
      }
    } catch {
      // Fall through cleanly to Windows OneCore / SAPI / OS Speech
    }
  }

  if (process.platform === 'win32') {
    try {
      const oneCoreBuf = await synthesizeWindowsOneCoreWav({
        text: cleanText,
        voiceName: params.voiceName,
        style: params.style,
        language: params.language,
      });
      return {
        audioDataUrl: `data:audio/wav;base64,${oneCoreBuf.toString('base64')}`,
        engineUsed: 'windows-onecore-neural',
        engineQuality: 'os_speech',
        isFallbackTone: false,
      };
    } catch {
      // Fallback to classic SAPI5
    }
    try {
      const buf = await synthesizeWindowsSapiWav({
        text: cleanText,
        voiceName: params.voiceName,
        style: params.style,
        language: params.language,
      });
      return {
        audioDataUrl: `data:audio/wav;base64,${buf.toString('base64')}`,
        engineUsed: 'windows-sapi',
        engineQuality: 'os_speech',
        isFallbackTone: false,
      };
    } catch {
      return generateLocalCadenceWav(cleanText, params.voiceName);
    }
  }

  if (process.platform === 'darwin') {
    try {
      const buf = await synthesizeMacSayWav(cleanText, params.style);
      return {
        audioDataUrl: `data:audio/wav;base64,${buf.toString('base64')}`,
        engineUsed: 'macos-say',
        engineQuality: 'os_speech',
        isFallbackTone: false,
      };
    } catch {
      return generateLocalCadenceWav(cleanText, params.voiceName);
    }
  }

  const linuxBin = await detectLinuxSpeechBin();
  if (linuxBin) {
    try {
      const buf = await synthesizeLinuxEspeakWav(
        linuxBin,
        cleanText,
        params.voiceName,
        params.language,
        params.style
      );
      return {
        audioDataUrl: `data:audio/wav;base64,${buf.toString('base64')}`,
        engineUsed: linuxBin,
        engineQuality: 'os_speech',
        isFallbackTone: false,
      };
    } catch {
      return generateLocalCadenceWav(cleanText, params.voiceName);
    }
  }

  return generateLocalCadenceWav(cleanText, params.voiceName);
}
