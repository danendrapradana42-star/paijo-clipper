import type { AiAspectRatio, AiScene, AiTheme } from '../types/clipper';

export type CustomScriptFormat = 'timestamped' | 'sectioned' | 'paragraphs';

export interface ParsedCustomScript {
  title: string;
  summary: string;
  totalDurationSec: number;
  scenes: AiScene[];
  wordCount: number;
  detectedFormat: CustomScriptFormat;
}

const STOP_WORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'dengan', 'pada', 'adalah', 'atau',
  'dalam', 'secara', 'tentang', 'cara', 'ini', 'itu', 'juga', 'agar', 'serta',
  'oleh', 'bisa', 'akan', 'tidak', 'bukan', 'sangat', 'lebih', 'sudah', 'harus',
  'hanya', 'kita', 'kamu', 'mereka', 'anda', 'kalau', 'jika', 'saat', 'karena',
  'banyak', 'orang', 'merasa', 'selalu', 'kurang', 'padahal', 'masalah', 'utamanya',
  'setiap', 'mulai', 'malam', 'hari', 'lain', 'saja', 'bahkan', 'masih', 'belum',
  'punya', 'membuat', 'menjadi', 'sampai', 'supaya', 'tanpa', 'tetap', 'sebelum',
  'setelah', 'terlalu', 'seperti', 'semua', 'semakin', 'sering', 'biasa', 'dulu',
  'the', 'and', 'for', 'with', 'how', 'to', 'about', 'from', 'into', 'your',
  'that', 'this', 'have', 'will', 'just', 'very', 'more', 'they', 'when', 'what',
  'also', 'only', 'make', 'than', 'been', 'here', 'there', 'each', 'some',
  'many', 'people', 'every', 'always', 'still', 'without', 'before', 'after',
]);

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseClockToken(token: string): number | null {
  const clean = token.trim().replace(/,/g, '.');
  const parts = clean.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function estimateSpokenDurationSec(text: string): number {
  const words = countWords(text);
  const raw = words / 2.65;
  return Math.max(4, Math.min(35, Math.round(raw * 10) / 10));
}

function cleanLineNoise(text: string): string {
  return text
    .replace(/\u2014|\u2013/g, '-')
    .replace(/[*_`~#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractVisualKeywords(text: string, maxCount = 4): string[] {
  const tokens = text
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !STOP_WORDS.has(t.toLowerCase()));
  const unique: string[] = [];
  for (const tok of tokens) {
    if (!unique.some((u) => u.toLowerCase() === tok.toLowerCase())) {
      unique.push(tok);
    }
    if (unique.length >= maxCount) break;
  }
  return unique;
}

function extractConcreteMetrics(text: string): string[] {
  const matches: string[] = [];
  const patterns = [
    /\bRp\.?\s?\d[\d.,]*(?:\s?(?:rb|ribu|jt|juta|m|miliar|milyar))?/gi,
    /\$\s?\d[\d.,]*(?:\s?(?:k|m|b|million|billion))?/gi,
    /\b\d+(?:[.,]\d+)?\s?(?:%|persen)/gi,
    /\b\d+\s?(?:hari|minggu|bulan|tahun|menit|detik|langkah|poin|days?|weeks?|months?|years?|steps?)\b/gi,
  ];
  for (const rx of patterns) {
    const found = text.match(rx) || [];
    for (const item of found) {
      const clean = item.replace(/\s+/g, ' ').trim();
      if (!matches.includes(clean)) matches.push(clean);
      if (matches.length >= 2) return matches;
    }
  }
  return matches;
}

function detectMotifDescription(text: string, isId: boolean): string {
  const lower = text.toLowerCase();
  if (/bocor|habis|rugi|boncos|utang|minus|boros|leak|debt|loss|drain/.test(lower)) {
    return isId
      ? 'diagram arus kas bocor dengan penanda pengeluaran yang disorot merah'
      : 'cash-flow leak diagram highlighting draining expenses in sharp red accent';
  }
  if (/darurat|benteng|proteksi|aman|asuransi|shield|protect|emergency|safety/.test(lower)) {
    return isId
      ? 'perisai proteksi berlapis yang menopang cadangan utama'
      : 'layered protective shield framing a stable reserve metric';
  }
  if (/vs|banding|dibanding|bedanya|mitos|fakta|aset|beban|compare|versus|myth/.test(lower)) {
    return isId
      ? 'infografis perbandingan dua kolom kontras tinggi kiri dan kanan'
      : 'high-contrast side-by-side two-column comparison graphic';
  }
  if (/grafik|naik|tumbuh|majemuk|compound|investasi|growth|curve|chart|progres/.test(lower)) {
    return isId
      ? 'kurva pertumbuhan menanjak dengan titik puncak metrik utama'
      : 'rising growth curve with highlighted peak milestone marker';
  }
  if (/langkah|checklist|catat|audit|pertama|kedua|ketiga|step|list|plan|rutin/.test(lower)) {
    return isId
      ? 'kartu daftar langkah bernomor berurutan yang bersih dan terfokus'
      : 'clean numbered step checklist cards stacked vertically';
  }
  if (/peta|roadmap|jadwal|timeline|waktu|tahap|minggu|hari|schedule|phase/.test(lower)) {
    return isId
      ? 'garis waktu kronologis dengan penanda tonggak pencapaian'
      : 'chronological timeline roadmap with clear milestone nodes';
  }
  return isId
    ? 'komposisi visual editorial tajam yang menggambarkan inti kalimat secara literal'
    : 'sharp editorial visual illustrating the exact core idea literally';
}

function buildGroundedImagePrompt(
  visualTitle: string,
  narration: string,
  theme: AiTheme,
  aspectRatio: AiAspectRatio,
  timestampLabel: string,
  isId: boolean
): string {
  const metrics = extractConcreteMetrics(narration);
  const kw = extractVisualKeywords(`${visualTitle} ${narration}`, 4);
  const motif = detectMotifDescription(`${visualTitle} ${narration}`, isId);
  const moodMap: Record<AiTheme, string> = isId
    ? {
        cinematic: 'pencahayaan sinematik kontras tinggi, latar gelap elegan',
        editorial: 'gaya editorial modern tegas, tipografi rapi',
        tech: 'estetika antarmuka modern biru gelap dengan aksen garis presisi',
        minimal: 'tata letak minimalis bersih dengan ruang kosong lega',
      }
    : {
        cinematic: 'dramatic high-contrast cinematic lighting on deep dark canvas',
        editorial: 'crisp modern editorial framing with sharp contrast',
        tech: 'clean dark-navy technical visual with crisp data lines',
        minimal: 'minimalist balanced layout with generous negative space',
      };
  const metricText = metrics.length
    ? isId
      ? `menampilkan angka kunci ${metrics.join(' dan ')}`
      : `featuring key metrics ${metrics.join(' and ')}`
    : '';
  const focusText = kw.length
    ? isId
      ? `fokus objek: ${kw.join(', ')}`
      : `visual focus: ${kw.join(', ')}`
    : '';
  const snippet = narration.split(/[.!?]/)[0]?.trim().slice(0, 90) || visualTitle;

  return [
    motif,
    metricText,
    focusText,
    isId ? `relevan dengan narasi "${snippet}"` : `aligned to narration "${snippet}"`,
    `${moodMap[theme]}, rasio ${aspectRatio} (${timestampLabel})`,
  ]
    .filter(Boolean)
    .join(', ');
}

function deriveTitleFromNarration(narration: string, idx: number, isId: boolean): string {
  const firstClause = cleanLineNoise(narration.split(/[.!?:\n]/)[0] || '');
  const words = firstClause.split(/\s+/).filter(Boolean);
  if (!words.length) return isId ? `Adegan ${idx + 1}` : `Scene ${idx + 1}`;
  const picked = words.slice(0, 5).join(' ');
  const capped = picked.charAt(0).toUpperCase() + picked.slice(1);
  return capped.length > 52 ? `${capped.slice(0, 49).trim()}...` : capped;
}

interface RawParsedChunk {
  visualTitle?: string;
  narration: string;
  startSec?: number;
  endSec?: number;
}

function tryParseTimestamped(text: string): RawParsedChunk[] | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const rangeRx =
    /^\s*(?:\[|\()?\s*(\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d{1,3})?)?)\s*(?:-->|–|-|—|to|sampai)\s*(\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d{1,3})?)?)\s*(?:\]|\))?(?:\s*[:\-|]\s*(.*))?$/i;
  const singleRx =
    /^\s*(?:\[|\()(\d{1,2}:\d{2}(?::\d{2})?)(?:\]|\))(?:\s*[:\-|]\s*)?(.*)$/;
  const plainSingleRx = /^\s*(\d{1,2}:\d{2}(?::\d{2})?)\s+[:\-|]?\s*(.+)$/;

  const chunks: RawParsedChunk[] = [];
  let current: RawParsedChunk | null = null;
  let timestampHits = 0;

  const pushCurrent = () => {
    if (current && current.narration.trim()) {
      chunks.push({
        ...current,
        narration: cleanLineNoise(current.narration),
      });
    }
    current = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    // Skip pure SRT cue numbers like "1", "2"
    if (/^\d+$/.test(trimmed) && !current?.narration) continue;
    if (/^\d+$/.test(trimmed) && chunks.length >= 0) {
      continue;
    }

    const rangeMatch = trimmed.match(rangeRx);
    if (rangeMatch) {
      const s = parseClockToken(rangeMatch[1]);
      const e = parseClockToken(rangeMatch[2]);
      if (s !== null && e !== null && e > s) {
        timestampHits++;
        pushCurrent();
        current = {
          startSec: Math.round(s * 10) / 10,
          endSec: Math.round(e * 10) / 10,
          narration: (rangeMatch[3] || '').trim(),
        };
        continue;
      }
    }

    const singleMatch = trimmed.match(singleRx) || trimmed.match(plainSingleRx);
    if (singleMatch) {
      const s = parseClockToken(singleMatch[1]);
      if (s !== null) {
        timestampHits++;
        pushCurrent();
        current = {
          startSec: Math.round(s * 10) / 10,
          narration: (singleMatch[2] || '').trim(),
        };
        continue;
      }
    }

    if (current) {
      current.narration = current.narration ? `${current.narration} ${trimmed}` : trimmed;
    }
  }
  pushCurrent();

  if (timestampHits < 2 || chunks.length < 1) return null;

  // Backfill missing endSec from next chunk's startSec
  for (let i = 0; i < chunks.length; i++) {
    const ch = chunks[i];
    if (ch.startSec !== undefined && ch.endSec === undefined) {
      const next = chunks[i + 1];
      if (next?.startSec !== undefined && next.startSec > ch.startSec + 1) {
        ch.endSec = next.startSec;
      } else {
        ch.endSec = Math.round((ch.startSec + estimateSpokenDurationSec(ch.narration)) * 10) / 10;
      }
    }
  }
  return chunks;
}

function tryParseSectioned(text: string): RawParsedChunk[] | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const sectionRx =
    /^\s*(?:###?\s+(.+)|(?:adegan|scene|bab|bagian|segmen|part|poin)\s*#?\d+\s*[:\-–.]?\s*(.*)|(\d{1,2})\.\s+([A-Z][^\n]{2,60}))\s*$/i;

  const chunks: RawParsedChunk[] = [];
  let current: RawParsedChunk | null = null;
  let headingHits = 0;

  const pushCurrent = () => {
    if (current && current.narration.trim()) {
      chunks.push({
        visualTitle: current.visualTitle ? cleanLineNoise(current.visualTitle) : undefined,
        narration: cleanLineNoise(current.narration),
      });
    } else if (current?.visualTitle && !current.narration.trim() && current.visualTitle.split(/\s+/).length >= 6) {
      chunks.push({
        visualTitle: undefined,
        narration: cleanLineNoise(current.visualTitle),
      });
    }
    current = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const m = trimmed.match(sectionRx);
    if (m) {
      headingHits++;
      pushCurrent();
      const rawTitle = (m[1] || m[2] || m[4] || '').trim();
      // If heading line also contains a full sentence after colon/dash, split smartly
      const colonIdx = rawTitle.indexOf(':');
      if (colonIdx > 2 && colonIdx < 48 && rawTitle.length > 62) {
        current = {
          visualTitle: rawTitle.slice(0, colonIdx).trim(),
          narration: rawTitle.slice(colonIdx + 1).trim(),
        };
      } else {
        current = {
          visualTitle: rawTitle || undefined,
          narration: '',
        };
      }
      continue;
    }

    if (current) {
      // Strip common labels like "Narasi:" / "VO:" / "Voiceover:"
      const cleaned = trimmed.replace(/^(?:narasi|voice\s*over|vo|script|dialog)\s*:\s*/i, '');
      current.narration = current.narration ? `${current.narration} ${cleaned}` : cleaned;
    } else {
      current = { narration: trimmed };
    }
  }
  pushCurrent();

  if (headingHits < 2 || chunks.length < 2) return null;
  return chunks;
}

function splitLongTextIntoChunks(text: string, targetWords = 34, maxWords = 52): string[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => cleanLineNoise(s))
    .filter(Boolean);
  if (sentences.length <= 1) {
    const words = cleanLineNoise(text).split(/\s+/).filter(Boolean);
    if (words.length <= maxWords) return [cleanLineNoise(text)];
    const pieces: string[] = [];
    for (let i = 0; i < words.length; i += targetWords) {
      pieces.push(words.slice(i, i + targetWords).join(' '));
    }
    return pieces;
  }

  const out: string[] = [];
  let buffer = '';
  for (const sent of sentences) {
    const combined = buffer ? `${buffer} ${sent}` : sent;
    if (buffer && countWords(combined) > maxWords) {
      out.push(buffer);
      buffer = sent;
    } else {
      buffer = combined;
      if (countWords(buffer) >= targetWords) {
        out.push(buffer);
        buffer = '';
      }
    }
  }
  if (buffer) {
    if (out.length > 0 && countWords(buffer) < 9 && countWords(`${out[out.length - 1]} ${buffer}`) <= maxWords + 8) {
      out[out.length - 1] = `${out[out.length - 1]} ${buffer}`;
    } else {
      out.push(buffer);
    }
  }
  return out;
}

function parseParagraphs(text: string, targetWords = 34): RawParsedChunk[] {
  const rawParas = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => cleanLineNoise(p.replace(/\n+/g, ' ')))
    .filter(Boolean);

  // If user pasted single-newline lines instead of blank lines, split by line first
  const blocks =
    rawParas.length === 1 && text.split('\n').filter((l) => l.trim()).length >= 3
      ? text
          .split('\n')
          .map((l) => cleanLineNoise(l))
          .filter(Boolean)
      : rawParas;

  const chunks: string[] = [];
  let carry = '';

  for (const block of blocks) {
    const wCount = countWords(block);
    if (wCount > 52) {
      if (carry) {
        chunks.push(carry);
        carry = '';
      }
      chunks.push(...splitLongTextIntoChunks(block, targetWords, 52));
      continue;
    }
    if (wCount < 10) {
      carry = carry ? `${carry} ${block}` : block;
      if (countWords(carry) >= targetWords - 6) {
        chunks.push(carry);
        carry = '';
      }
      continue;
    }
    if (carry) {
      if (countWords(`${carry} ${block}`) <= 46) {
        chunks.push(`${carry} ${block}`);
        carry = '';
      } else {
        chunks.push(carry);
        chunks.push(block);
        carry = '';
      }
    } else {
      chunks.push(block);
    }
  }
  if (carry) {
    if (chunks.length > 0 && countWords(carry) < 10 && countWords(`${chunks[chunks.length - 1]} ${carry}`) <= 56) {
      chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${carry}`;
    } else {
      chunks.push(carry);
    }
  }

  return chunks.map((narration) => ({ narration }));
}

export function parseCustomScriptToScenes(
  rawScript: string,
  opts?: {
    title?: string;
    theme?: AiTheme;
    aspectRatio?: AiAspectRatio;
    language?: string;
    targetWordsPerScene?: number;
  }
): ParsedCustomScript {
  const trimmed = String(rawScript || '').trim();
  const theme: AiTheme = opts?.theme || 'cinematic';
  const aspectRatio: AiAspectRatio = opts?.aspectRatio || '9:16';
  const isId = !String(opts?.language || 'id').toLowerCase().startsWith('en');
  const targetWords = opts?.targetWordsPerScene || 34;

  if (!trimmed) {
    return {
      title: opts?.title?.trim() || '',
      summary: '',
      totalDurationSec: 0,
      scenes: [],
      wordCount: 0,
      detectedFormat: 'paragraphs',
    };
  }

  let detectedFormat: CustomScriptFormat = 'paragraphs';
  let rawChunks = tryParseTimestamped(trimmed);
  if (rawChunks) {
    detectedFormat = 'timestamped';
  } else {
    rawChunks = tryParseSectioned(trimmed);
    if (rawChunks) {
      detectedFormat = 'sectioned';
    } else {
      rawChunks = parseParagraphs(trimmed, targetWords);
      detectedFormat = 'paragraphs';
    }
  }

  const usable = rawChunks.filter((c) => c.narration.trim().length > 0).slice(0, 60);
  let cursor = 0;

  const scenes: AiScene[] = usable.map((chunk, idx) => {
    const hasExactRange =
      chunk.startSec !== undefined && chunk.endSec !== undefined && chunk.endSec > chunk.startSec;
    const startSec = hasExactRange ? chunk.startSec! : cursor;
    const durationSec = hasExactRange
      ? Math.max(2, Math.round((chunk.endSec! - chunk.startSec!) * 10) / 10)
      : estimateSpokenDurationSec(chunk.narration);
    const endSec = Math.round((startSec + durationSec) * 10) / 10;
    cursor = endSec;

    const timestampLabel = `${formatClock(startSec)} – ${formatClock(endSec)}`;
    const visualTitle =
      chunk.visualTitle?.slice(0, 72) || deriveTitleFromNarration(chunk.narration, idx, isId);
    const imagePrompt = buildGroundedImagePrompt(
      visualTitle,
      chunk.narration,
      theme,
      aspectRatio,
      timestampLabel,
      isId
    );

    return {
      index: idx,
      visualTitle,
      narration: chunk.narration,
      captionText: chunk.narration,
      imagePrompt,
      durationSec,
      timestampLabel,
    };
  });

  const wordCount = countWords(scenes.map((s) => s.narration).join(' '));
  const totalDurationSec = Math.round(scenes.reduce((acc, s) => acc + s.durationSec, 0) * 10) / 10;
  const fallbackTitle =
    scenes[0]?.visualTitle ||
    (isId ? 'Video Naskah Kustom' : 'Custom Script Video');
  const title = cleanLineNoise(opts?.title || '') || fallbackTitle;
  const summary = isId
    ? `Naskah kustom (${scenes.length} adegan, ${wordCount} kata) siap langsung diproses ke suara & gambar.`
    : `Custom script (${scenes.length} scenes, ${wordCount} words) ready for voice & visuals.`;

  return {
    title,
    summary,
    totalDurationSec,
    scenes,
    wordCount,
    detectedFormat,
  };
}
