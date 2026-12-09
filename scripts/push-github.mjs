import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function runGit(args, opts = {}) {
  const res = spawnSync('git', args, {
    stdio: opts.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    shell: false,
  });
  if (res.status !== 0 && !opts.ignoreError) {
    const errOut = opts.capture ? (res.stderr || res.stdout || '').trim() : '';
    throw new Error(errOut || `git ${args.join(' ')} exited with code ${res.status}`);
  }
  return res;
}

function usage() {
  console.log('Usage:');
  console.log('  npm run github:push -- <github_repo_url> [commit_message]');
  console.log('');
  console.log('Example:');
  console.log('  npm run github:push -- https://github.com/username/paijo-clip.git "feat: ready for android apk build"');
}

const args = process.argv.slice(2).filter(Boolean);
const remoteUrl = args[0] || process.env.GITHUB_REMOTE_URL || '';
const customMsg = args.slice(1).join(' ').trim();

if (!remoteUrl || remoteUrl === '--help' || remoteUrl === '-h') {
  usage();
  process.exit(remoteUrl ? 0 : 1);
}

if (!/^(https:\/\/|git@)[^\s]+/i.test(remoteUrl)) {
  console.error('URL repository GitHub tidak valid. Contoh: https://github.com/user/repo.git');
  process.exit(1);
}

const cwd = process.cwd();
if (!fs.existsSync(path.join(cwd, 'package.json'))) {
  console.error('Jalankan perintah ini dari folder root proyek Paijo Clip.');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
const commitMsg = customMsg || `chore(release): prepare Paijo Clip v${pkg.version || '1.7.0'} for GitHub & Android APK`;

if (!fs.existsSync(path.join(cwd, '.git'))) {
  console.log('Initializing local git repository (branch: main)...');
  runGit(['init', '-b', 'main']);
}

// Verify git identity exists locally so commit does not fail on fresh environments
const nameCheck = runGit(['config', 'user.name'], { capture: true, ignoreError: true });
const emailCheck = runGit(['config', 'user.email'], { capture: true, ignoreError: true });
if (!String(nameCheck.stdout || '').trim() || !String(emailCheck.stdout || '').trim()) {
  console.error('Git user.name atau user.email belum diatur. Jalankan:');
  console.error('  git config --global user.name "Nama Anda"');
  console.error('  git config --global user.email "email@anda.com"');
  process.exit(1);
}

runGit(['branch', '-M', 'main'], { ignoreError: true });

const existingOrigin = runGit(['remote', 'get-url', 'origin'], { capture: true, ignoreError: true });
if (existingOrigin.status === 0) {
  runGit(['remote', 'set-url', 'origin', remoteUrl]);
} else {
  runGit(['remote', 'add', 'origin', remoteUrl]);
}

console.log('Staging minimal APK codebase (respecting .gitignore, excluding .env)...');
runGit(['add', '-A']);

const stagedList = runGit(['diff', '--cached', '--name-only'], { capture: true, ignoreError: true });
const stagedFiles = String(stagedList.stdout || '')
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean);

const blockedSensitive = stagedFiles.filter((file) =>
  /(^|\/)\.env($|\.)|\.env$|\.(jks|keystore)$/i.test(file)
);
if (blockedSensitive.length > 0) {
  runGit(['reset', '--', ...blockedSensitive], { ignoreError: true });
  console.error('Dibatalkan: file sensitif (.env / keystore) terdeteksi dan otomatis di-unstage:');
  for (const f of blockedSensitive) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(`Files ready to push: ${stagedFiles.length}`);

const diffCheck = runGit(['diff', '--cached', '--quiet'], { capture: true, ignoreError: true });
if (diffCheck.status !== 0) {
  runGit(['commit', '-m', commitMsg]);
} else {
  console.log('No new file changes to commit; pushing current HEAD...');
}

console.log(`Pushing branch main to ${remoteUrl}...`);
runGit(['push', '-u', 'origin', 'main']);

try {
  const cleanWeb = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' })
    .trim()
    .replace(/\.git$/i, '');
  if (cleanWeb.startsWith('https://github.com/')) {
    console.log('');
    console.log('Push berhasil! Cek proses build APK otomatis di:');
    console.log(`  ${cleanWeb}/actions`);
    console.log('Dan unduh hasilnya setelah selesai di:');
    console.log(`  ${cleanWeb}/releases`);
  }
} catch {
  // ignore non-critical printout
}
