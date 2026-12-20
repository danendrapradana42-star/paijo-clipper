import {
  STICKMAN_CHARACTER_CONTINUITY,
  STICKMAN_NEGATIVE_PROMPT,
  STICKMAN_STYLE_CONTINUITY,
  buildStickmanRestrictions,
  buildStructuredStickmanScenePrompt,
  deriveCharacterSheetFromScript,
  isAlreadyFlowStructured,
} from '../src/utils/stickmanPromptKnowledge';

export type SupportedImageStyle = 'stickman';

export function buildStickmanArtDirectionPrompt(params: {
  videoTitle?: string;
  sceneIndex?: number;
  totalScenes?: number;
  timestampLabel?: string;
  visualTitle?: string;
  narration?: string;
  imagePrompt?: string;
  prevVisualTitle?: string;
  aspectRatio?: string;
}): string {
  const {
    videoTitle = '',
    sceneIndex = 0,
    totalScenes,
    timestampLabel = '',
    visualTitle = '',
    narration = '',
    imagePrompt = '',
    prevVisualTitle = '',
    aspectRatio = '16:9',
  } = params;

  const sheet = deriveCharacterSheetFromScript(
    videoTitle || visualTitle,
    `${visualTitle} ${narration} ${imagePrompt}`
  );

  const baseFlowPrompt = isAlreadyFlowStructured(imagePrompt)
    ? imagePrompt.trim()
    : buildStructuredStickmanScenePrompt({
        sceneIndex,
        visualTitle,
        narration,
        rawCue: imagePrompt,
        aspectRatio,
        characterSheet: sheet,
      });

  const continuityNotes = [
    videoTitle ? `Story context: "${videoTitle.slice(0, 120)}".` : '',
    typeof totalScenes === 'number' && totalScenes > 0
      ? `Timeline slot: scene ${sceneIndex + 1} of ${totalScenes}${timestampLabel ? ` (${timestampLabel})` : ''}.`
      : timestampLabel
        ? `Timeline slot: ${timestampLabel}.`
        : '',
    prevVisualTitle ? `Visual continuity from previous scene: "${prevVisualTitle.slice(0, 80)}".` : '',
    narration ? `PRIMARY SCRIPT DIRECTIVE (must depict literally — do NOT invent unrelated settings/props): "${narration.slice(0, 380)}".` : '',
    STICKMAN_CHARACTER_CONTINUITY,
    `Style lock: ${STICKMAN_STYLE_CONTINUITY}`,
    `Hard restrictions: ${buildStickmanRestrictions(aspectRatio, { unreadableAncientOrSigns: sheet.containsAncientScript })} Avoid: ${STICKMAN_NEGATIVE_PROMPT}. Keep lower fifth slightly calmer for subtitle readability.`,
  ]
    .filter(Boolean)
    .join(' ');

  return `${baseFlowPrompt} ${continuityNotes}`;
}
