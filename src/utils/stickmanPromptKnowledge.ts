/**
 * Stickman Doodle Prompt Architecture.
 * Shared across Desktop Local AI (Built-in, Ollama, llama.cpp), Android Local AI,
 * Custom Script Parser, Cloud Script/Image AI, and Local SD / ComfyUI.
 *
 * CORE CONTRACT:
 * - User's script/narration is ALWAYS the #1 source of truth.
 * - Character design (round white face, eyes/eyebrows/mouth ONLY, no nose, no hair,
 *   thin line limbs) + role clothing from the video's Character Sheet are repeated
 *   VERBATIM in every standalone prompt (never say "same character as before").
 * - No text, letters, numbers, labels, logos, or watermarks in scene artwork.
 * - One single image per scene (no collages or multi-panels), flat 2D colors (3-5 max).
 */

export interface StickmanCharacterSheet {
  mainCharacter: string;
  mainClothing: string;
  secondaryCharacters: string[];
  palette: string[];
  settingNotes: string;
  containsAncientScript: boolean;
}

export const STICKMAN_STYLE_BLOCK =
  'hand-drawn 2D cartoon doodle with clean black outlines and flat colors';

export const STICKMAN_STYLE_CONTINUITY =
  'hand-drawn 2D cartoon doodle with clean black outlines and flat colors, minimal shading; every stickman has a round white face with only eyes, eyebrows and a mouth (no nose), no hair, thin line arms and legs.';

export const STICKMAN_NEGATIVE_PROMPT =
  'nose, hair, realistic, 3D render, photo, anime, text, letters, numbers, watermark, logo, collage, multiple panels, shading gradients, blurry';

export const STICKMAN_CHARACTER_CONTINUITY =
  'Every stickman has a round white face with only eyes, eyebrows and a mouth (no nose), no hair, thin line arms and legs, wearing the exact same role-appropriate flat-colored clothing across every scene of the video.';

export const STICKMAN_DATASET_CAPTION_TEMPLATE =
  '{trigger_token}, stickman, round white face, eyes eyebrows mouth only, no nose, no hair, thin line limbs, {clothing}, {action}, {setting}, flat colors, clean black outlines, 16:9';

export const STICKMAN_MAX_PROMPTS_PER_BATCH = 20;

export const STICKMAN_QUALITY_CHECKLIST = [
  'Single image, single scene, matching target aspect ratio (default 16:9 horizontal).',
  'Round white face with only eyes, eyebrows and a mouth (no nose, no hair by default).',
  'Same role clothing and color palette across every scene.',
  'Clean black outlines, flat colors (3-5 dominant), minimal shading, no 3D/realistic/anime.',
  'Zero text, letters, numbers, logos, watermarks, or readable signs/hieroglyphs.',
  'Content supported strictly by the narration — no hallucinated facts, objects, or numbers.',
  'Readable at small thumbnail scale with clear action and matching facial emotion.',
  'Starts with [SCENE xx] tag so exported assets stay strictly ordered.',
] as const;

export function formatAspectRatioPhrase(aspectRatio?: string): string {
  const r = String(aspectRatio || '16:9').trim();
  if (r === '16:9') return '16:9 horizontal';
  if (r === '1:1') return '1:1 square';
  if (r === '4:5') return '4:5 vertical portrait';
  return '9:16 vertical';
}

export function buildStickmanRestrictions(
  aspectRatio?: string,
  extra?: { unreadableAncientOrSigns?: boolean }
): string {
  const unreadableNote = extra?.unreadableAncientOrSigns
    ? ' blank signs, blank papers and envelopes, no readable hieroglyphs;'
    : '';
  return `ONE single image, not a collage or multi-panel; ${formatAspectRatioPhrase(aspectRatio)}; no text, letters, numbers, labels, logos or watermarks;${unreadableNote} no realistic, anime, Disney/Pixar or 3D rendering.`;
}

export function isAlreadyFlowStructured(prompt: string): boolean {
  const p = String(prompt || '');
  return (
    /\[SCENE\s+\d+/i.test(p) &&
    /Setting:/i.test(p) &&
    /Composition:/i.test(p) &&
    /Style and continuity:/i.test(p) &&
    /Restrictions:/i.test(p)
  );
}

/**
 * Derives ONE locked Character Sheet for the entire video from the user's topic
 * and full script text so every standalone scene prompt repeats identical outfits,
 * role colors, palette, and era/setting consistency.
 */
export function deriveCharacterSheetFromScript(
  topic: string,
  fullScriptText: string
): StickmanCharacterSheet {
  const corpus = `${topic} ${fullScriptText}`;
  const containsAncientScript =
    /(mesir|firaun|piramida|hieroglif|kerajaan|kuno|romawi|yunani|candi|sejarah|ancient|egypt|pharaoh|hieroglyph|empire|kingdom|temple|1150 bc)/i.test(
      corpus
    );

  if (/(mesir|firaun|piramida|ancient egypt|egyptian|pharaoh)/i.test(corpus)) {
    return {
      mainCharacter: 'ancient Egyptian worker',
      mainClothing: 'a plain white linen kilt',
      secondaryCharacters: ['overseer: brown sash over white linen kilt', 'villagers: plain off-white linen wraps'],
      palette: ['sand beige', 'terracotta', 'soft blue sky', 'warm gold', 'stone gray'],
      settingNotes: 'simple rocky desert valley, stone huts, reed baskets, sacks of grain',
      containsAncientScript: true,
    };
  }
  if (/(sejarah|kerajaan|kuno|romawi|yunani|candi|pahlawan|history|ancient|empire|medieval|temple)/i.test(corpus)) {
    return {
      mainCharacter: 'historical protagonist',
      mainClothing: 'simple flat-colored period tunic matching the narrated era',
      secondaryCharacters: ['supporting villagers: muted earth-tone tunics'],
      palette: ['sand beige', 'terracotta', 'soft sky blue', 'stone gray', 'warm ochre'],
      settingNotes: 'simplified historical architecture and everyday era-appropriate tools',
      containsAncientScript: true,
    };
  }
  if (/(warung|kedai makan|rumah makan|restoran|warteg|kuliner|nasi goreng|ayam goreng|food stall|eatery|diner)/i.test(corpus)) {
    return {
      mainCharacter: 'warung owner',
      mainClothing: 'a flat red apron over a white shirt',
      secondaryCharacters: ['helper: flat blue apron', 'customer: flat green t-shirt'],
      palette: ['cream', 'warm wood brown', 'gold', 'orange', 'soft green'],
      settingNotes: 'simple roadside eatery with wooden tables, benches, and everyday kitchen props',
      containsAncientScript: false,
    };
  }
  if (/(dokter|rumah sakit|klinik|medis|kesehatan|pasien|doctor|hospital|clinic|patient|health|medicine)/i.test(corpus)) {
    return {
      mainCharacter: 'health protagonist',
      mainClothing: 'a flat light-blue shirt (or plain white coat if depicting a doctor)',
      secondaryCharacters: ['doctor: plain white coat', 'everyday people: muted green t-shirt'],
      palette: ['white', 'soft mint green', 'light blue', 'warm cream', 'slate gray'],
      settingNotes: 'clean simple clinic, park path, or home wellness setting matching the narration',
      containsAncientScript: false,
    };
  }
  if (/(kantor|karyawan|bos|rapat|perusahaan|startup|bisnis|kerja|office|employee|manager|corporate|meeting)/i.test(corpus)) {
    return {
      mainCharacter: 'office worker',
      mainClothing: 'a flat light-blue collared shirt',
      secondaryCharacters: ['manager: dark slate vest over white shirt', 'colleague: muted green shirt'],
      palette: ['cream', 'light blue', 'slate gray', 'warm wood brown', 'soft orange'],
      settingNotes: 'tidy simple office or workspace with desks, blank papers, and everyday props',
      containsAncientScript: false,
    };
  }
  if (/(sekolah|kelas|kampus|guru|murid|mahasiswa|belajar|ujian|school|classroom|teacher|student|study)/i.test(corpus)) {
    return {
      mainCharacter: 'learner or teacher',
      mainClothing: 'a flat soft-green t-shirt',
      secondaryCharacters: ['instructor: flat navy vest over white shirt', 'peers: plain muted shirts'],
      palette: ['pastel yellow', 'white', 'soft blue', 'light gray', 'warm wood brown'],
      settingNotes: 'clean simple classroom or study desk with notebooks and blank whiteboard',
      containsAncientScript: false,
    };
  }
  if (/(uang|gaji|tabung|investasi|saham|dompet|bank|hutang|utang|cicilan|hemat|boros|ekonomi|finance|money|salary|saving|budget|debt)/i.test(corpus)) {
    return {
      mainCharacter: 'everyday earner',
      mainClothing: 'a flat muted-blue shirt',
      secondaryCharacters: ['advisor or helper: flat green shirt'],
      palette: ['cream', 'soft blue', 'gold', 'wood brown', 'muted red accent'],
      settingNotes: 'simple everyday room or desk using visual metaphors (coins, wallet, balance scale, rope splits) instead of printed numbers',
      containsAncientScript: false,
    };
  }
  if (/(teknologi|kode|coding|program|aplikasi|software|internet|server|ai\b|robot|digital|hp|smartphone|tech|app|data)/i.test(corpus)) {
    return {
      mainCharacter: 'everyday tech user',
      mainClothing: 'a flat teal t-shirt',
      secondaryCharacters: ['teammate: flat slate-gray shirt'],
      palette: ['off-white', 'light blue', 'slate gray', 'soft orange', 'muted green'],
      settingNotes: 'simple modern desk with clean simplified devices and blank screens (zero readable UI text)',
      containsAncientScript: false,
    };
  }

  return {
    mainCharacter: 'main stickman protagonist',
    mainClothing: 'a simple flat-colored light-blue shirt matching the script role',
    secondaryCharacters: ['other characters: plain muted green or beige shirts'],
    palette: ['cream', 'beige', 'light blue', 'soft green', 'wood brown'],
    settingNotes: 'simple everyday environment drawn strictly from what the user narration describes',
    containsAncientScript,
  };
}

export function formatCharacterSheetForPrompt(sheet: StickmanCharacterSheet): string {
  return [
    `MAIN CHARACTER: ${sheet.mainCharacter}, clothing: ${sheet.mainClothing}`,
    `SECONDARY CHARACTERS: ${sheet.secondaryCharacters.join('; ') || 'plain white stickmen in muted flat shirts'}`,
    `PALETTE: ${sheet.palette.slice(0, 5).join(', ')}`,
    `SETTING NOTES: ${sheet.settingNotes}`,
  ].join('\n');
}

function cleanInlineText(raw: string, maxLen = 190): string {
  const s = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/[—–]+/g, '-')
    .replace(/^\s*\[SCENE\s*\d+\]\s*/i, '')
    .replace(/["'“”]+/g, '')
    .trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 3).trim()}...` : s;
}

function replaceNumericJargonWithVisualCue(text: string): string {
  if (/(\d+\s?%|persen|setengah|sepertiga|dua pertiga|ribu|juta|miliar|rp\s?\d|\$\s?\d|half|third|percent)/i.test(text)) {
    return ' (show quantity visually using stacks of coins, sacks, rope splits, or balance scales — never printed digits)';
  }
  return '';
}

function inferSceneLighting(corpus: string, sheet: StickmanCharacterSheet): string {
  const palStr = sheet.palette.slice(0, 4).join(', ');
  if (/(malam|tengah malam|larut|gelap|tidur|night|midnight|dark|late evening|closing)/i.test(corpus)) {
    return `soft evening light with warm lamp glow, muted slate blue, deep navy and warm yellow`;
  }
  if (/(pagi|subuh|sarapan|terbit|early morning|morning|dawn|sunrise)/i.test(corpus)) {
    return `warm golden morning light, ${palStr}`;
  }
  if (/(sore|senja|sunset|dusk|afternoon)/i.test(corpus)) {
    return `soft warm afternoon light, ${palStr}`;
  }
  if (/(khawatir|sedih|lelah|rugi|gagal|panik|bahaya|krisis|worried|sad|tired|loss|panic|warning|danger)/i.test(corpus)) {
    return `soft muted flat light for tension, ${palStr}`;
  }
  return `bright flat daylight, ${palStr}`;
}

function inferEmotionWord(corpus: string): string {
  if (/(terkejut|kaget|melonjak|shock|surprised|amazed)/i.test(corpus)) return 'shocked and wide-eyed';
  if (/(sedih|rugi|gagal|hancur|sad|loss|broken|failed|crying)/i.test(corpus)) return 'sad and downcast';
  if (/(lelah|capek|penat|sibuk|tired|exhausted|busy)/i.test(corpus)) return 'busy and slightly tired';
  if (/(khawatir|takut|cemas|bingung|worried|anxious|confused|uncertain)/i.test(corpus)) return 'worried and thoughtful';
  if (/(marah|kesal|angry|frustrated)/i.test(corpus)) return 'frustrated with furrowed brows';
  if (/(senang|bahagia|sukses|berhasil|untung|happy|cheerful|excited|success)/i.test(corpus)) return 'happy and relieved';
  if (/(yakin|solusi|aman|tips|confident|calm|reassured)/i.test(corpus)) return 'calm and confident';
  return 'focused and expressive';
}

function inferCompositionByIndex(sceneIndex: number, corpus: string): string {
  if (/(banding|timbangan|vs\b|versus|sebelum|sesudah|compare|balance|seesaw|split|bagi)/i.test(corpus)) {
    return 'wide straight-on shot balancing one visual element on the left and the contrasting element on the right, character clearly centered';
  }
  if (/(antri|ramai|luas|kota|lembah|pemandangan|queue|crowd|valley|wide|landscape|street)/i.test(corpus)) {
    return 'wide shot from slightly above, main action moving cleanly from left to right with breathing room around the frame edges';
  }
  const presets = [
    'medium shot from slightly above, main stickman on the left, key focal object on the right',
    'wide shot with balanced uncluttered space, main character in the foreground center-left and environment extending behind',
    'medium-wide eye-level shot placing the reacting stickman on the right and the visual metaphor object large on the left',
  ];
  return presets[sceneIndex % presets.length];
}

function inferSettingLine(corpus: string, sheet: StickmanCharacterSheet): string {
  if (/(warung|kedai makan|rumah makan|restoran|warteg|food stall|eatery)/i.test(corpus)) {
    return 'a simple roadside food stall counter with basic everyday props strictly supported by the narration';
  }
  if (/(kantor|rapat|meja kerja|office|desk|meeting)/i.test(corpus)) {
    return 'a clean simple office interior with desk, chair, and blank documents matching the narration';
  }
  if (/(kelas|sekolah|kampus|papan tulis|classroom|school|whiteboard)/i.test(corpus)) {
    return 'a minimal bright room with a standing blank whiteboard and simple study props';
  }
  if (/(rumah|kamar|dapur|gubuk|home|bedroom|kitchen|hut)/i.test(corpus)) {
    return 'a simple modest interior matching the exact room and era described in the narration';
  }
  return `${sheet.settingNotes}, matching the exact moment in the narration without adding unrelated objects`;
}

/**
 * Generates a standalone 7-part Stickman Doodle English prompt
 * (~80-120 words) grounded STRICTLY in the user's narration and locked Character Sheet.
 */
export function buildStructuredStickmanScenePrompt(params: {
  sceneIndex?: number;
  visualTitle?: string;
  narration?: string;
  rawCue?: string;
  aspectRatio?: string;
  characterSheet?: StickmanCharacterSheet;
}): string {
  const {
    sceneIndex = 0,
    visualTitle = '',
    narration = '',
    rawCue = '',
    aspectRatio = '16:9',
  } = params;

  const trimmedRaw = String(rawCue || '').trim();
  if (isAlreadyFlowStructured(trimmedRaw)) {
    return trimmedRaw;
  }

  const corpus = `${visualTitle} ${trimmedRaw} ${narration}`;
  const sheet =
    params.characterSheet || deriveCharacterSheetFromScript(visualTitle, `${trimmedRaw} ${narration}`);

  const sceneTag = `[SCENE ${String(sceneIndex + 1).padStart(2, '0')}]`;
  const emotion = inferEmotionWord(corpus);
  const narrationBeat = cleanInlineText(narration, 165);
  const cueBeat =
    trimmedRaw && trimmedRaw.toLowerCase() !== visualTitle.toLowerCase()
      ? cleanInlineText(trimmedRaw, 120)
      : '';
  const visualSubject = cueBeat || narrationBeat || cleanInlineText(visualTitle, 90) || 'the narrated event';
  const metricHint = replaceNumericJargonWithVisualCue(corpus);
  const setting = inferSettingLine(corpus, sheet);
  const composition = inferCompositionByIndex(sceneIndex, corpus);
  const lighting = inferSceneLighting(corpus, sheet);
  const unreadableAncientOrSigns =
    sheet.containsAncientScript || /(hieroglif|hieroglyph|surat|dokumen|papan|amplop|sign|banner|paper|document|envelope)/i.test(corpus);

  const styleBlock = `${STICKMAN_STYLE_BLOCK}, minimal shading; every stickman has a round white face with only eyes, eyebrows and a mouth (no nose), no hair, thin line arms and legs, and ${sheet.mainClothing}.`;

  return [
    `${sceneTag} A simple stickman (${sheet.mainCharacter}) looks ${emotion} while illustrating: ${visualSubject}${metricHint}.`,
    `Setting: ${setting}.`,
    `Composition: ${composition}.`,
    `Lighting and color: ${lighting}.`,
    `Style and continuity: ${styleBlock}`,
    `Restrictions: ${buildStickmanRestrictions(aspectRatio, { unreadableAncientOrSigns })}`,
  ].join(' ');
}

/**
 * Separate Section 9 Thumbnail Prompt builder (16:9, 1280x720, bold reaction,
 * clean upper empty space, 2-3 exact words yellow w/ black outline OR "NO TEXT").
 */
export function buildStickmanThumbnailPrompt(params: {
  title: string;
  headlineWords?: string; // 2-3 exact words, or empty -> "NO TEXT"
  characterSheet?: StickmanCharacterSheet;
}): string {
  const sheet =
    params.characterSheet || deriveCharacterSheetFromScript(params.title, params.title);
  const cleanText = String(params.headlineWords || '').trim();
  const hasText = cleanText.length > 0 && cleanText.toUpperCase() !== 'NO TEXT';
  const textDirective = hasText
    ? `Include exact bold readable text "${cleanText.split(/\s+/).slice(0, 3).join(' ')}" in slightly slim sans-serif bright yellow letters with a medium black outline placed cleanly in the empty upper area, never covering the face or main action.`
    : 'NO TEXT anywhere in the image, leaving clean uncluttered empty space in the upper area for editing text later.';

  return [
    `[THUMBNAIL] One large foreground stickman (${sheet.mainCharacter}) showing a clear strong reaction matching the topic "${cleanInlineText(params.title, 90)}", single readable visual moment understandable even without reading the video title.`,
    `Setting: ${sheet.settingNotes}, simplified props only where directly relevant.`,
    'Composition: 16:9 horizontal (1280x720), large focal character in the front with generous clean empty space in the upper third.',
    `Lighting and color: vivid controlled flat palette (${sheet.palette.slice(0, 4).join(', ')}).`,
    `Style and continuity: ${STICKMAN_STYLE_BLOCK}; the stickman has a round white face with only eyes, eyebrows and a mouth (no nose), no hair, thin line arms and legs, and ${sheet.mainClothing}.`,
    textDirective,
    'Restrictions: ONE single image, not a collage or multi-panel; no watermarks, no logos, no realistic, anime, Disney/Pixar or 3D rendering.',
  ].join(' ');
}

/**
 * Section 7 — System prompt taught verbatim to Local LLMs (Ollama / llama.cpp /
 * Android Termux) and Cloud LLMs so every generated scene prompt strictly obeys
 * the Stickman Doodle specification.
 */
export const STICKMAN_LOCAL_LLM_RULES = `You write image prompts for a YouTube channel that uses a consistent stickman doodle style.

RULES
1. Keep timestamps and scene order exactly as given. Never invent or shift timings.
2. Start every prompt with the scene tag, e.g. [SCENE 07].
3. Use this exact order: subject/action, setting/time period, composition/camera angle, lighting/color, art style/character continuity, restrictions.
4. Re-describe the character design in EVERY standalone prompt (never say "same character as before"): round white face, only eyes, eyebrows and a mouth (no nose), no hair by default, thin line arms and legs, plus role-appropriate clothing from the video's Character Sheet. Keep clothing and colors identical across scenes.
5. Style: hand-drawn 2D cartoon doodle, clean black outlines, flat colors (max 4-5 dominant colors), minimal shading. Never realistic, 3D, anime, or Disney/Pixar style.
6. Match video aspect ratio (default 16:9 horizontal). ONE single image per prompt, not a collage or multi-panel.
7. No text, letters, numbers, labels, logos, watermarks. Use symbols (coins, scales, arrows, question marks) instead of writing. Any signs, papers, envelopes or hieroglyphs must be blank or unreadable ("no readable hieroglyphs", "blank sign/envelope").
8. PRIORITY #1 — FOLLOW THE USER'S NARRATION LITERALLY: Do not add facts, objects, animals, buildings, aprons, warungs, or modern items that the narration does not support. If a detail is uncertain, use a general, non-misleading depiction.
9. For numbers and data, show quantity with simple visual metaphors (stacks of coins, sacks, rope splits, balance scales), never with printed digits.
10. Keep each prompt 80 to 120 words in English, concrete, positive sentences, with no contradictory instructions.
11. Match facial expression to the narration's real emotion (do not make everyone smile).

REQUIRED TEMPLATE:
[SCENE {nn}] {SUBJECT + ACTION + EXPRESSION}. Setting: {LOCATION, ERA, ENVIRONMENT DETAILS}. Composition: {SHOT TYPE, POSITION OF ELEMENTS}. Lighting and color: {LIGHT TYPE, 3-5 COLORS}. Style and continuity: hand-drawn 2D cartoon doodle with clean black outlines and flat colors; every stickman has a round white face with only eyes, eyebrows and a mouth (no nose), no hair, thin line arms and legs, and {CLOTHING}. Restrictions: ONE single image, not a collage or multi-panel; {ASPECT RATIO}; no text, letters, numbers, labels, logos or watermarks; no realistic or 3D rendering.`;

/**
 * Shared elite 2D Stickman Comic SVG illustration prompt used by Gemini (Free Tier)
 * and BYOK text/code LLMs (Claude, OpenRouter, Groq, DeepSeek, Custom) when raster
 * image generation is unavailable. Produces crisp flat-color cartoon doodle SVGs
 * strictly grounded in the user's narration and locked Character Sheet — ZERO dark
 * neon infographics, ZERO text/numbers/labels, ZERO noses/hair.
 */
export function buildStickmanSvgArtPrompt(params: {
  videoTitle?: string;
  sceneIndex?: number;
  totalScenes?: number;
  timestampLabel?: string;
  visualTitle?: string;
  narration?: string;
  imagePrompt?: string;
  aspectRatio: string;
  width: number;
  height: number;
  retryHint?: string;
}): string {
  const {
    videoTitle = '',
    sceneIndex,
    totalScenes,
    timestampLabel = '',
    visualTitle = '',
    narration = '',
    imagePrompt = '',
    aspectRatio,
    width,
    height,
    retryHint,
  } = params;

  const sheet = deriveCharacterSheetFromScript(
    videoTitle || visualTitle,
    `${visualTitle} ${narration} ${imagePrompt}`
  );
  const scenePos =
    typeof sceneIndex === 'number' && typeof totalScenes === 'number' && totalScenes > 0
      ? `Scene ${sceneIndex + 1} of ${totalScenes}`
      : '';

  return `You are a lead 2D cartoon illustrator specializing in clean, charming hand-drawn stickman comic explainer artwork (YouTube storytelling style).
Draw a polished, expressive, full-bleed SVG illustration that LITERALLY depicts what is happening in the narration below.

Canvas: EXACT viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" (${formatAspectRatioPhrase(aspectRatio)}).
${scenePos || timestampLabel ? `Timeline: ${[scenePos, timestampLabel ? `@ ${timestampLabel}` : ''].filter(Boolean).join(' ')}.` : ''}
Video Topic: "${cleanInlineText(videoTitle || visualTitle, 110)}"
Scene Headline: "${cleanInlineText(visualTitle, 80)}"
Spoken Narration (PRIMARY TRUTH — illustrate THIS scene literally): "${cleanInlineText(narration || imagePrompt, 420)}"
Structured Visual Brief: "${cleanInlineText(imagePrompt, 420)}"

LOCKED CHARACTER SHEET (keep identical across the whole video):
- Main Character: ${sheet.mainCharacter}, wearing ${sheet.mainClothing}.
- Secondary Characters: ${sheet.secondaryCharacters.join('; ')}.
- Controlled Flat Palette (max 4-5 dominant colors): ${sheet.palette.slice(0, 5).join(', ')}.
- Setting Context: ${sheet.settingNotes}.
${retryHint ? `\nFix previous issue (${retryHint}): output a complete, richly composed SVG with 30-55 clean shapes, grounded characters with proper contact shadows, clear storytelling props matching the narration, and clean rounded ink strokes.` : ''}

MANDATORY VISUAL CRAFT RULES:
1. STYLE: Warm, bright, friendly 2D hand-drawn cartoon doodle (NOT dark navy neon, NOT sci-fi HUD, NOT corporate infographic boxes). Use flat color fills with minimal soft cel-shadow shapes and crisp dark ink outlines (stroke="#1c1d21" stroke-linecap="round" stroke-linejoin="round" stroke-width="${Math.max(2, Math.round(Math.min(width, height) / 220))}").
2. STICKMAN ANATOMY (strictly enforce):
   - Large round pure-white head (fill="#ffffff") with subtle curved cheek cel-shadow ellipse inside if desired.
   - Face has ONLY eyes, eyebrows, and mouth expressing the EXACT emotion in the narration (worried, shocked, tired, thinking, sad, happy, focused).
   - ABSOLUTELY NO NOSE. ABSOLUTELY NO HAIR.
   - Thin dark stick arms & legs drawn with smooth slightly-curved quadratic <path d="M... Q... ..."/> strokes (NOT stiff straight lines), ending in small rounded white cartoon hands and simple flat oval feet.
   - Flat-colored clothing matching the locked Character Sheet above.
3. DEPTH & COMPOSITION (3 clean layers, 32 to 58 shapes total):
   - Background layer: full-bleed sky/wall + distinct floor/horizon plane + simple contextual architecture/scenery matching the EXACT script location (do NOT add warungs, aprons, or food unless the script mentions them).
   - Midground hero layer: 1–2 expressive stickman characters + large recognizable concrete storytelling props/metaphors directly illustrating the spoken narration (e.g., coins, balance scale, rope split, sacks, desk, whiteboard icons, window, clock, tree, tool, vehicle, etc. strictly tied to the script).
   - Grounding layer: soft translucent elliptical contact shadows (fill="rgba(28,29,33,0.14)") directly beneath characters' feet and resting props so nothing floats.
   - Leave breathing room near frame edges and keep the bottom 18% slightly calmer for subtitles.
4. ZERO TEXT: Do NOT include ANY <text>, <tspan>, letters, digits, numbers, labels, signs with words, or logos anywhere in the SVG. Represent quantities visually with symbols (stacks of coins, sacks, scales, arrows, question marks drawn as paths). Blank papers/signs/envelopes only.
5. OUTPUT ONLY raw valid <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">...</svg>. No markdown fences, no commentary, no <script>, no <foreignObject>, no external URLs.`;
}
