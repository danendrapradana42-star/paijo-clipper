#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
  console.error('GEMINI_API_KEY belum diisi di .env');
  process.exit(1);
}

const args = process.argv.slice(2);
const getArg = (flag) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : '';
};
const onlyVoice = getArg('--voice').trim().toLowerCase();
const limit = Number(getArg('--limit')) || 0;
const model = getArg('--model') || 'gemini-3.8-flash-lite-tts';
const force = args.includes('--force');

const outDir = path.resolve(process.cwd(), 'public', 'assets', 'voice-previews');
const manifestPath = path.join(outDir, 'manifest.json');
fs.mkdirSync(outDir, { recursive: true });

const VOICES = [
  { id: 'ricky', name: 'Ricky', baseVoice: 'Algieba', lang: 'id-ID', persona: 'Soft, gentle, warm, calm, authentic young-adult Indonesian male narrator (~120 Hz), relaxed natural pacing and clear diction' },
  { id: 'sikedewo', name: 'Sikedewo', baseVoice: 'Sulafat', lang: 'id-ID', persona: 'Tender, calm, serene, crystal-clear Indonesian female storyteller (~202 Hz), gentle emotional warmth and soothing clarity' },
  { id: 'todd', name: 'Todd', baseVoice: 'Orus', lang: 'en-US', persona: 'Clear, engaging, articulate, friendly educational American male host (~151 Hz) with crisp pronunciation' },
  { id: 'nichalia', name: 'Nichalia Schwartz', baseVoice: 'Autonoe', lang: 'en-US', persona: 'Smart, confident, bright, friendly young adult American female narrator (~232 Hz) with upbeat warmth' },
  { id: 'bima', name: 'Bima', baseVoice: 'Charon', lang: 'id-ID', persona: 'Deep, resonant, authoritative Indonesian male documentary narrator' },
  { id: 'sari', name: 'Sari', baseVoice: 'Aoede', lang: 'id-ID', persona: 'Bright, upbeat, friendly, persuasive Indonesian female creator host' },
  { id: 'dimas', name: 'Dimas', baseVoice: 'Fenrir', lang: 'id-ID', persona: 'Sharp, assertive, punchy Indonesian male short-form news presenter' },
  { id: 'maya', name: 'Maya', baseVoice: 'Leda', lang: 'id-ID', persona: 'Expressive, emotive, cinematic Indonesian female storyteller' },
  { id: 'arjun', name: 'Arjun', baseVoice: 'Orus', lang: 'id-ID', persona: 'Relaxed, conversational, relatable Indonesian male podcast speaker' },
  { id: 'nadia', name: 'Nadia', baseVoice: 'Zephyr', lang: 'id-ID', persona: 'Crisp, clear, structured Indonesian female explainer narrator' },
  { id: 'Kore', name: 'Kore', baseVoice: 'Kore', lang: 'id-ID', persona: 'Natural, clear, well-balanced female narrator' },
  { id: 'Puck', name: 'Puck', baseVoice: 'Puck', lang: 'id-ID', persona: 'Bright, energetic, upbeat male creator voice' },
  { id: 'Charon', name: 'Charon', baseVoice: 'Charon', lang: 'id-ID', persona: 'Deep, authoritative, resonant male narrator' },
  { id: 'Fenrir', name: 'Fenrir', baseVoice: 'Fenrir', lang: 'id-ID', persona: 'Assertive, crisp, high-impact male host' },
  { id: 'Zephyr', name: 'Zephyr', baseVoice: 'Zephyr', lang: 'id-ID', persona: 'Calm, warm, soothing female storyteller' },
  { id: 'Aoede', name: 'Aoede', baseVoice: 'Aoede', lang: 'id-ID', persona: 'Expressive, lyrical, vibrant female narrator' },
  { id: 'Orus', name: 'Orus', baseVoice: 'Orus', lang: 'id-ID', persona: 'Firm, confident, grounded male speaker' },
];

const STYLES = [
  { value: 'original', slug: 'original' },
  { value: 'Calm, warm documentary storyteller', slug: 'storytelling' },
  { value: 'Clear, engaging short-form video narrator', slug: 'shorts' },
  { value: 'Bright, friendly and engaging host', slug: 'bright' },
  { value: 'Energetic, fast-paced YouTube creator', slug: 'energetic' },
  { value: 'Confident professional presenter', slug: 'presenter' },
];

function buildSampleText(name, style, lang) {
  const isId = lang.startsWith('id');
  if (style === 'original') {
    return isId
      ? `Halo, saya ${name}. Ini adalah contoh karakter suara asli saya untuk narasi video kamu.`
      : `Hello, I'm ${name}. This is my natural original voice ready for your video narration.`;
  }
  if (/energetic|fast/i.test(style)) {
    return isId
      ? `Halo semuanya, saya ${name}! Hari ini kita bahas fakta seru yang bakal bikin kamu langsung terkejut.`
      : `Hey everyone, I'm ${name}! Today we're diving into a wild fact that's going to blow your mind.`;
  }
  if (/bright|friendly/i.test(style)) {
    return isId
      ? `Hai, saya ${name}! Senang banget bisa menemani kamu hari ini. Yuk, kita mulai ceritanya sekarang.`
      : `Hi there, I'm ${name}! So happy to be here with you today. Let's jump right into the story!`;
  }
  if (/professional|presenter/i.test(style)) {
    return isId
      ? `Selamat datang, saya ${name}. Pada laporan kali ini, kita akan membahas poin penting secara jelas dan terstruktur.`
      : `Welcome, I'm ${name}. In this briefing, we will break down the key facts clearly and concisely.`;
  }
  if (/short-form/i.test(style)) {
    return isId
      ? `Tahukah kamu? Saya ${name}, dan dalam satu menit ini kita kupas tuntas intinya dengan cepat.`
      : `Did you know? I'm ${name}, and in under a minute, here is the exact breakdown you need.`;
  }
  return isId
    ? `Halo, saya ${name}. Pada malam yang tenang ini, ada sebuah kisah menarik yang jarang diketahui banyak orang.`
    : `Hello, I'm ${name}. On a quiet night like this, there is a remarkable story very few people ever hear.`;
}

function loadManifest() {
  try {
    if (fs.existsSync(manifestPath)) {
      return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    }
  } catch {}
  return { version: 1, updatedAt: new Date().toISOString(), styles: STYLES.map((s) => s.value), entries: {} };
}

function saveManifest(manifest) {
  manifest.updatedAt = new Date().toISOString();
  manifest.styles = STYLES.map((s) => s.value);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

function encodeToCompactMp3(rawBuf, mimeType, outMp3) {
  const tmpRaw = path.join(os.tmpdir(), `paijo-pregen-${Date.now()}-${Math.random().toString(16).slice(2)}.raw`);
  fs.writeFileSync(tmpRaw, rawBuf);
  try {
    const isRiff =
      rawBuf.length >= 12 &&
      rawBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      rawBuf.subarray(8, 12).toString('ascii') === 'WAVE';
    const rateMatch = /rate=(\d+)/i.exec(mimeType || '');
    const sr = rateMatch ? rateMatch[1] : '24000';
    const inputArgs = isRiff
      ? ['-i', tmpRaw]
      : ['-f', 's16le', '-ar', sr, '-ac', '1', '-i', tmpRaw];
    execFileSync('ffmpeg', ['-y', ...inputArgs, '-ac', '1', '-ar', '24000', '-b:a', '48k', outMp3], {
      stdio: 'ignore',
    });
    const dur = Number(
      execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', outMp3])
        .toString()
        .trim()
    ) || 0;
    return { bytes: fs.statSync(outMp3).size, durationSec: Math.round(dur * 100) / 100 };
  } finally {
    fs.unlinkSync(tmpRaw);
  }
}

const ai = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const manifest = loadManifest();
let generated = 0;
let skipped = 0;

for (const v of VOICES) {
  if (onlyVoice && v.id.toLowerCase() !== onlyVoice) continue;
  for (const st of STYLES) {
    const key = `${v.id}|${st.value}`;
    if (!force && manifest.entries[key]) {
      skipped++;
      continue;
    }
    if (limit > 0 && generated >= limit) {
      console.log(`Mencapai batas --limit ${limit}. Selesai: ${generated} baru, ${skipped} dilewati.`);
      process.exit(0);
    }

    const text = buildSampleText(v.name, st.value, v.lang);
    const direction =
      st.value === 'original'
        ? `Natural ${v.lang.startsWith('id') ? 'Indonesian' : 'English'} pronunciation, authentic breathing pauses: ${v.persona}.`
        : `Keep the core vocal identity and timbre consistent: ${v.persona}. Natural ${v.lang.startsWith('id') ? 'Indonesian' : 'English'} pronunciation, clear diction, authentic human breathing pauses, zero robotic cadence. Speaking style and pacing direction: ${st.value}.`;

    console.log(`Generating ${key} (${model})...`);
    try {
      const r = await ai.interactions.create({
        model,
        input: [
          {
            type: 'text',
            text,
            annotations: [{ type: 'speech_metadata', style: direction }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ language: v.lang, voice: v.baseVoice }] },
        store: false,
      });
      const outAudio = r.output_audio;
      if (!outAudio?.data) throw new Error('Audio output kosong.');
      const rawBuf = Buffer.from(outAudio.data, 'base64');
      const filename = `${v.id.toLowerCase()}__${st.slug}.mp3`;
      const outPath = path.join(outDir, filename);
      const stats = encodeToCompactMp3(rawBuf, outAudio.mime_type || 'audio/wav', outPath);

      manifest.entries[key] = {
        voiceId: v.id,
        style: st.value,
        url: `/assets/voice-previews/${filename}`,
        language: v.lang.slice(0, 2),
        durationSec: stats.durationSec,
        bytes: stats.bytes,
        engineUsed: model,
      };
      saveManifest(manifest);
      generated++;
      console.log(`  OK -> ${filename} (${stats.durationSec}s, ${stats.bytes}B)`);
      await new Promise((res) => setTimeout(res, 1100));
    } catch (err) {
      const msg = String(err?.message || err);
      console.error(`  FAIL ${key}: ${msg.slice(0, 220)}`);
      if (/429|rate limit|quota/i.test(msg)) {
        console.error('Kuota TTS tercapai. Jalankan ulang perintah ini setelah kuota di-reset atau gunakan API Key berbayar.');
        process.exit(1);
      }
    }
  }
}

console.log(`Selesai: ${generated} klip baru dibuat, ${skipped} sudah ada.`);
