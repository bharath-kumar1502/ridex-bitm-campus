#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import JSZip from 'jszip';
import { createClient } from '@supabase/supabase-js';

const ROOT_DIR = process.cwd();

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, 'utf8');
  const env = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

function parseArgs(argv) {
  const args = {
    apk: false,
    force: false,
    bump: '',
    notes: '',
    minNative: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--apk') args.apk = true;
    else if (token === '--force') args.force = true;
    else if (token === '--bump' && argv[i + 1]) {
      args.bump = String(argv[i + 1]).toLowerCase();
      i += 1;
    } else if (token.startsWith('--bump=')) {
      args.bump = token.slice('--bump='.length).toLowerCase();
    } else if (token === '--notes' && argv[i + 1]) {
      args.notes = String(argv[i + 1]);
      i += 1;
    } else if (token.startsWith('--notes=')) {
      args.notes = token.slice('--notes='.length);
    } else if (token === '--min-native' && argv[i + 1]) {
      args.minNative = Number(argv[i + 1]);
      i += 1;
    } else if (token.startsWith('--min-native=')) {
      args.minNative = Number(token.slice('--min-native='.length));
    }
  }
  return args;
}

function bumpSemver(versionStr, bumpType) {
  const parts = String(versionStr || '1.0.0')
    .split('-')[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const [major = 1, minor = 0, patch = 0] = parts;
  if (bumpType === 'major') return `${major + 1}.0.0`;
  if (bumpType === 'minor') return `${major}.${minor + 1}.0`;
  if (bumpType === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`Invalid bump type "${bumpType}". Expected patch, minor, or major.`);
}

function readGradleVersionCode(gradlePath) {
  if (!fs.existsSync(gradlePath)) {
    throw new Error(`Missing Android Gradle file at ${gradlePath}`);
  }
  const raw = fs.readFileSync(gradlePath, 'utf8');
  const match = raw.match(/versionCode\s+(\d+)/);
  if (!match) {
    throw new Error('Could not locate versionCode in android/app/build.gradle');
  }
  return Number.parseInt(match[1], 10);
}

function addDirToZipRoot(zip, dirPath, baseDir = dirPath) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const relPath = path.relative(baseDir, fullPath).split(path.sep).join('/');
    if (entry.isDirectory()) {
      addDirToZipRoot(zip, fullPath, baseDir);
    } else if (entry.isFile()) {
      zip.file(relPath, fs.readFileSync(fullPath));
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const localEnv = loadDotEnv(path.join(ROOT_DIR, '.env'));

  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    localEnv.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    localEnv.VITE_SUPABASE_URL ||
    ''
  ).trim();
  const serviceRoleKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    localEnv.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      'Error: Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env / environment.'
    );
    process.exit(1);
  }

  const pkgPath = path.join(ROOT_DIR, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const currentVersion = pkg.version || '1.0.0';

  let bumpType = args.bump;
  let notes = args.notes;
  let force = args.force;

  if (!bumpType || !notes) {
    const rl = readline.createInterface({ input, output });
    try {
      if (!bumpType) {
        const answer = (
          await rl.question(
            `Current version is ${currentVersion}. Bump type (patch/minor/major) [patch]: `
          )
        )
          .trim()
          .toLowerCase();
        bumpType = answer || 'patch';
      }
      if (!notes) {
        notes = (
          await rl.question('Release notes (shown in OTA prompt): ')
        ).trim();
      }
      if (!args.force && process.stdin.isTTY) {
        const forceAns = (
          await rl.question('Force update (hide Later button)? (y/N): ')
        )
          .trim()
          .toLowerCase();
        force = forceAns === 'y' || forceAns === 'yes';
      }
    } finally {
      rl.close();
    }
  }

  const nextVersion = bumpSemver(currentVersion, bumpType);
  pkg.version = nextVersion;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  console.log(`\n1. Bumped package.json version: ${currentVersion} -> ${nextVersion}`);

  console.log('2. Building production web bundle (`npm run build`)...');
  execSync('npm run build', { cwd: ROOT_DIR, stdio: 'inherit' });

  const distDir = path.join(ROOT_DIR, 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error('dist/index.html missing after build.');
  }

  console.log('3. Packaging dist/ contents into zip root...');
  const zip = new JSZip();
  addDirToZipRoot(zip, distDir, distDir);
  if (!zip.file('index.html')) {
    throw new Error('Archive validation failed: index.html must sit at zip root.');
  }
  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });
  const bundleChecksum = crypto.createHash('sha256').update(zipBuffer).digest('hex');

  // Node 20 does not expose a global WebSocket class; shim it cleanly so @supabase/supabase-js v2.119
  // initializes storage/REST clients without requiring Node 22+.
  if (typeof globalThis.WebSocket === 'undefined') {
    globalThis.WebSocket = class NoopWebSocket {};
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const bundleStoragePath = `bundle-${nextVersion}.zip`;
  console.log(`4. Uploading ${bundleStoragePath} (${(zipBuffer.length / 1024).toFixed(1)} KB)...`);
  const { error: uploadErr } = await supabase.storage
    .from('releases')
    .upload(bundleStoragePath, zipBuffer, {
      contentType: 'application/zip',
      upsert: true,
    });
  if (uploadErr) {
    throw new Error(`Failed to upload bundle zip: ${uploadErr.message}`);
  }
  const { data: bundlePublicData } = supabase.storage
    .from('releases')
    .getPublicUrl(bundleStoragePath);
  const bundleUrl = bundlePublicData.publicUrl;

  const gradlePath = path.join(ROOT_DIR, 'android', 'app', 'build.gradle');
  const installedGradleCode = fs.existsSync(gradlePath)
    ? readGradleVersionCode(gradlePath)
    : 1;
  let minNativeVersionCode =
    Number.isFinite(args.minNative) && args.minNative > 0
      ? args.minNative
      : installedGradleCode;

  let apkUrl = null;
  if (args.apk) {
    const apkPath = path.join(
      ROOT_DIR,
      'android',
      'app',
      'build',
      'outputs',
      'apk',
      'release',
      'app-release.apk'
    );
    if (!fs.existsSync(apkPath)) {
      throw new Error(
        `--apk passed, but release APK not found at ${apkPath}. Build it first with ./gradlew assembleRelease.`
      );
    }
    const apkStoragePath = `ridex-v${nextVersion}-build-${installedGradleCode}.apk`;
    const apkBytes = fs.readFileSync(apkPath);
    console.log(
      `5. Uploading native APK ${apkStoragePath} (${(apkBytes.length / (1024 * 1024)).toFixed(2)} MB)...`
    );
    const { error: apkUploadErr } = await supabase.storage
      .from('releases')
      .upload(apkStoragePath, apkBytes, {
        contentType: 'application/vnd.android.package-archive',
        upsert: true,
      });
    if (apkUploadErr) {
      throw new Error(`Failed to upload APK: ${apkUploadErr.message}`);
    }
    const { data: apkPublicData } = supabase.storage
      .from('releases')
      .getPublicUrl(apkStoragePath);
    apkUrl = apkPublicData.publicUrl;
    minNativeVersionCode = installedGradleCode;
  }

  console.log('6. Recording release metadata in public.app_releases...');
  const { data: releaseRow, error: insertErr } = await supabase
    .from('app_releases')
    .insert({
      version_name: nextVersion,
      bundle_url: bundleUrl,
      apk_url: apkUrl,
      min_native_version_code: minNativeVersionCode,
      force: Boolean(force),
      notes: notes || `RIDEX v${nextVersion}`,
      checksum: bundleChecksum,
    })
    .select()
    .single();

  if (insertErr) {
    throw new Error(`Failed to insert into app_releases: ${insertErr.message}`);
  }

  console.log('\n========================================');
  console.log('RIDEX RELEASE PUBLISHED');
  console.log('========================================');
  console.log(`Version Name        : ${releaseRow.version_name}`);
  console.log(`Min Native Code     : ${releaseRow.min_native_version_code}`);
  console.log(`Force Update        : ${releaseRow.force}`);
  console.log(`Bundle Zip URL      : ${releaseRow.bundle_url}`);
  if (releaseRow.apk_url) {
    console.log(`APK Download URL    : ${releaseRow.apk_url}`);
  }
  console.log(`Release Notes       : ${releaseRow.notes}`);
  console.log(`Published At        : ${releaseRow.created_at}`);
  console.log('========================================\n');
}

main().catch((err) => {
  console.error('\nRelease failed:', err.message || err);
  process.exit(1);
});
