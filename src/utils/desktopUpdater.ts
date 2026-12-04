import type { DesktopArtifactInfo } from './desktopDownloader';
import { compareVersions } from './firestoreSync';

export const DEFAULT_DESKTOP_GITHUB_REPOS = [
  'danendrapradana42-star/paijo-clipper',
  'danendrapradana42-star/paijo-clip-v2-',
];

export const REPO_STORAGE_KEY = 'autoclipper.update.githubRepo';
export const SKIPPED_VERSION_STORAGE_KEY = 'paijoclip.desktop.skippedUpdateVersion';

export interface AppUpdateCheckResult {
  source: 'server' | 'github';
  repo?: string;
  clientVersion: string;
  serverVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string | null;
  publishedAt: string | null;
  artifacts?: DesktopArtifactInfo[];
  checkedAt: string;
}

export function sanitizeExternalHttpUrl(rawUrl: string | null | undefined): string | null {
  const clean = String(rawUrl || '').trim();
  if (!clean) return null;
  try {
    const u = new URL(clean);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return u.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return null;
}

export function getSavedGithubRepo(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (localStorage.getItem(REPO_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function getAutoConfiguredGithubRepo(): string {
  const fromBuild = String(
    import.meta.env.VITE_AUTO_GITHUB_REPO || import.meta.env.VITE_DESKTOP_GITHUB_REPO || ''
  ).trim();
  return fromBuild || getSavedGithubRepo() || DEFAULT_DESKTOP_GITHUB_REPOS[0];
}

export function getSkippedUpdateVersion(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (localStorage.getItem(SKIPPED_VERSION_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setSkippedUpdateVersion(version: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = String(version || '').replace(/^v/i, '').trim();
    if (clean) localStorage.setItem(SKIPPED_VERSION_STORAGE_KEY, clean);
    else localStorage.removeItem(SKIPPED_VERSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function pickPreferredDesktopArtifact(
  artifacts: DesktopArtifactInfo[] | undefined,
  preferredKind: 'installer' | 'portable' = 'installer'
): DesktopArtifactInfo | null {
  if (!Array.isArray(artifacts) || artifacts.length === 0) return null;
  const secondaryKind = preferredKind === 'portable' ? 'installer' : 'portable';
  return (
    artifacts.find((a) => a.kind === preferredKind) ||
    artifacts.find((a) => a.kind === secondaryKind) ||
    artifacts[0] ||
    null
  );
}

export function filterArtifactsForInstalledDesktop(
  artifacts: DesktopArtifactInfo[],
  installedVariant?: 'installer' | 'portable' | null
): DesktopArtifactInfo[] {
  if (!installedVariant || artifacts.length <= 1) return artifacts;
  const matching = artifacts.filter((a) => a.kind === installedVariant);
  return matching.length > 0 ? matching : artifacts;
}

interface GithubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  draft?: boolean;
  assets?: Array<{
    name?: string;
    size?: number;
    browser_download_url?: string;
    updated_at?: string;
  }>;
}

function parseGithubReleasePayload(
  repo: string,
  rel: GithubReleasePayload,
  clientVersion: string
): AppUpdateCheckResult {
  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const ver =
    String(rel.tag_name || rel.name || clientVersion)
      .replace(/^v/i, '')
      .trim() || clientVersion;

  const validExeAssets = assets.filter(
    (a) =>
      a.name &&
      a.browser_download_url &&
      /\.exe$/i.test(a.name) &&
      !/uninstaller/i.test(a.name)
  );
  const portableAsset = validExeAssets.find((a) => /portable/i.test(a.name || ''));
  const setupAsset =
    validExeAssets.find((a) => /setup/i.test(a.name || '') && !/portable/i.test(a.name || '')) ||
    validExeAssets.find((a) => !/portable/i.test(a.name || ''));

  const out: DesktopArtifactInfo[] = [];
  if (setupAsset?.name && setupAsset.browser_download_url) {
    out.push({
      id: 'setup-exe',
      kind: 'installer',
      source: 'github',
      version: ver,
      filename: setupAsset.name,
      sizeBytes: Number(setupAsset.size) || 0,
      downloadUrl: setupAsset.browser_download_url,
      updatedAtMs: Date.parse(setupAsset.updated_at || rel.published_at || '') || Date.now(),
    });
  }
  if (portableAsset?.name && portableAsset.browser_download_url) {
    out.push({
      id: 'portable-exe',
      kind: 'portable',
      source: 'github',
      version: ver,
      filename: portableAsset.name,
      sizeBytes: Number(portableAsset.size) || 0,
      downloadUrl: portableAsset.browser_download_url,
      updatedAtMs: Date.parse(portableAsset.updated_at || rel.published_at || '') || Date.now(),
    });
  }

  return {
    source: 'github',
    repo,
    clientVersion,
    serverVersion: clientVersion,
    latestVersion: ver,
    updateAvailable: compareVersions(ver, clientVersion) > 0,
    releaseName: rel.name || `v${ver}`,
    releaseNotes: String(rel.body || '').slice(0, 1600),
    releaseUrl: sanitizeExternalHttpUrl(rel.html_url) || `https://github.com/${repo}/releases`,
    publishedAt: rel.published_at || null,
    artifacts: out,
    checkedAt: new Date().toISOString(),
  };
}

async function fetchGithubReleaseDirect(
  repo: string,
  clientVersion: string
): Promise<AppUpdateCheckResult | null> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));

    if (res.ok) {
      const parsed = parseGithubReleasePayload(
        repo,
        (await res.json()) as GithubReleasePayload,
        clientVersion
      );
      if (parsed.releaseUrl || (parsed.artifacts && parsed.artifacts.length > 0)) {
        return parsed;
      }
    }

    const listCtrl = new AbortController();
    const listTimer = setTimeout(() => listCtrl.abort(), 7000);
    const listRes = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=5`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: listCtrl.signal,
    }).finally(() => clearTimeout(listTimer));

    if (listRes.ok) {
      const list = (await listRes.json()) as GithubReleasePayload[];
      for (const rel of Array.isArray(list) ? list : []) {
        if (rel.draft) continue;
        const parsed = parseGithubReleasePayload(repo, rel, clientVersion);
        if (parsed.artifacts && parsed.artifacts.length > 0) return parsed;
        if (parsed.releaseUrl) return parsed;
      }
    }
  } catch {
    // Ignore transient GitHub network errors
  }
  return null;
}

export async function checkDesktopGithubOrServerUpdate(params: {
  clientVersion: string;
  githubRepo?: string;
  packageUrl?: string;
}): Promise<AppUpdateCheckResult | null> {
  const explicitRepo = String(params.githubRepo || '').trim();
  const autoRepo = getAutoConfiguredGithubRepo();

  try {
    const res = await fetch('/api/app/check-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        clientVersion: params.clientVersion,
        githubRepo: explicitRepo || autoRepo || undefined,
        packageUrl: params.packageUrl || undefined,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as AppUpdateCheckResult;
      if (data.source === 'github' || data.updateAvailable) {
        return data;
      }
      // If server returned local/no-github fallback, still probe GitHub directly as client fallback
      const repoCandidates = Array.from(
        new Set(
          [explicitRepo, autoRepo, ...DEFAULT_DESKTOP_GITHUB_REPOS].filter((r) =>
            /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r)
          )
        )
      );
      for (const repo of repoCandidates) {
        const direct = await fetchGithubReleaseDirect(repo, params.clientVersion);
        if (direct && (direct.updateAvailable || (direct.artifacts && direct.artifacts.length > 0))) {
          return direct;
        }
      }
      return data;
    }
  } catch {
    // Fall through to direct GitHub check
  }

  const repoCandidates = Array.from(
    new Set(
      [explicitRepo, autoRepo, ...DEFAULT_DESKTOP_GITHUB_REPOS].filter((r) =>
        /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r)
      )
    )
  );
  for (const repo of repoCandidates) {
    const direct = await fetchGithubReleaseDirect(repo, params.clientVersion);
    if (direct) return direct;
  }
  return null;
}
