import { inflateRawSync } from 'node:zlib';

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_ENTRIES = 20_000;
const MAX_INFLATE_BYTES = 2 * 1024 * 1024;

function findEndOfCentralDirectory(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65_557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) {
      return i;
    }
  }
  return -1;
}

function readZipCentralDirectory(buf: Buffer): ZipEntry[] {
  const eocdOffset = findEndOfCentralDirectory(buf);
  if (eocdOffset === -1) {
    throw new Error('Invalid APK/ZIP file: central directory not found.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset >= buf.length) {
    throw new Error('Invalid APK/ZIP file: central directory offset out of range.');
  }

  const entries: ZipEntry[] = [];
  let cursor = cdOffset;
  const count = Math.min(totalEntries, MAX_ENTRIES);

  for (let i = 0; i < count; i++) {
    if (cursor + 46 > buf.length) break;
    if (buf.readUInt32LE(cursor) !== CD_SIGNATURE) break;

    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buf.length) break;

    const name = buf.subarray(nameStart, nameEnd).toString('utf-8');
    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    cursor = nameEnd + extraLen + commentLen;
  }

  return entries;
}

function readEntryBuffer(buf: Buffer, entry: ZipEntry): Buffer | null {
  if (entry.uncompressedSize > MAX_INFLATE_BYTES || entry.compressedSize > MAX_INFLATE_BYTES) {
    return null;
  }
  const offset = entry.localHeaderOffset;
  if (offset + 30 > buf.length) return null;
  if (buf.readUInt32LE(offset) !== LOCAL_SIGNATURE) return null;

  const nameLen = buf.readUInt16LE(offset + 26);
  const extraLen = buf.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buf.length) return null;

  const raw = buf.subarray(dataStart, dataEnd);
  try {
    if (entry.compressionMethod === 0) {
      return raw.length <= MAX_INFLATE_BYTES ? raw : null;
    }
    if (entry.compressionMethod === 8) {
      return inflateRawSync(raw, { maxOutputLength: MAX_INFLATE_BYTES });
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Extracts readable UTF-16LE and ASCII strings from Android binary XML (AXML)
 * string pools without needing external native binaries like aapt2.
 */
function extractAxmlStrings(axml: Buffer): string[] {
  const found = new Set<string>();

  // UTF-16LE runs (standard AXML string pool encoding)
  const utf16Re = /(?:[\x20-\x7e]\x00){4,}/g;
  const latin1 = axml.toString('latin1');
  let match: RegExpExecArray | null;
  while ((match = utf16Re.exec(latin1)) !== null) {
    const str = Buffer.from(match[0], 'latin1').toString('utf16le').trim();
    if (str.length >= 4 && str.length <= 200) found.add(str);
  }

  // ASCII runs (UTF-8 AXML string pools)
  const asciiRe = /[\x20-\x7e]{4,}/g;
  while ((match = asciiRe.exec(latin1)) !== null) {
    const str = match[0].trim();
    if (str.length >= 4 && str.length <= 200) found.add(str);
  }

  return Array.from(found);
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isApkZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05);
}

export function inspectApkBuffer(buf: Buffer, filename: string): string {
  if (!isApkZipBuffer(buf)) {
    throw new Error('This file is not a valid APK (ZIP archive header missing).');
  }

  const entries = readZipCentralDirectory(buf);
  const entryNames = new Set(entries.map((e) => e.name));
  const hasManifest = entryNames.has('AndroidManifest.xml');
  const hasDex = entries.some((e) => /^classes\d*\.dex$/.test(e.name));
  const hasResources = entryNames.has('resources.arsc');

  const dexFiles = entries.filter((e) => /^classes\d*\.dex$/.test(e.name));
  const nativeLibs = entries.filter((e) => e.name.startsWith('lib/') && e.name.endsWith('.so'));
  const abis = Array.from(
    new Set(
      nativeLibs
        .map((e) => e.name.split('/')[1])
        .filter((abi): abi is string => Boolean(abi)),
    ),
  ).sort();
  const assetFiles = entries.filter((e) => e.name.startsWith('assets/') && !e.name.endsWith('/'));
  const layoutFiles = entries.filter((e) => e.name.startsWith('res/layout'));
  const drawableFiles = entries.filter(
    (e) => e.name.startsWith('res/drawable') || e.name.startsWith('res/mipmap'),
  );
  const certFiles = entries.filter((e) =>
    /^META-INF\/[^/]+\.(RSA|DSA|EC|SF)$/i.test(e.name),
  );

  const totalUncompressed = entries.reduce((sum, e) => sum + e.uncompressedSize, 0);
  const topEntries = [...entries]
    .filter((e) => !e.name.endsWith('/'))
    .sort((a, b) => b.uncompressedSize - a.uncompressedSize)
    .slice(0, 20);

  let permissions: string[] = [];
  let features: string[] = [];
  let componentHints: string[] = [];
  let packageHints: string[] = [];

  const manifestEntry = entries.find((e) => e.name === 'AndroidManifest.xml');
  if (manifestEntry) {
    const manifestBuf = readEntryBuffer(buf, manifestEntry);
    if (manifestBuf) {
      const strings = extractAxmlStrings(manifestBuf);
      permissions = strings
        .filter((s) => /^android\.permission\.[A-Z0-9_]+$/.test(s))
        .sort();
      features = strings
        .filter((s) => /^android\.hardware\.[a-z0-9_.]+$/i.test(s))
        .sort();
      componentHints = strings
        .filter((s) => /^[a-z][a-z0-9_]*(\.[a-zA-Z0-9_]+){2,}(Activity|Service|Receiver|Provider|Application)$/.test(s))
        .slice(0, 40);
      packageHints = strings
        .filter(
          (s) =>
            /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/.test(s) &&
            !s.startsWith('android.') &&
            !s.startsWith('http'),
        )
        .slice(0, 12);
    }
  }

  let manifestMfPreview = '';
  const mfEntry = entries.find((e) => e.name === 'META-INF/MANIFEST.MF');
  if (mfEntry) {
    const mfBuf = readEntryBuffer(buf, mfEntry);
    if (mfBuf) {
      manifestMfPreview = mfBuf.toString('utf-8').slice(0, 1200).trim();
    }
  }

  const lines: string[] = [
    `# Android APK Inspection Report: ${filename}`,
    '',
    '## Overview',
    `- **File size (compressed APK):** ${formatSize(buf.length)}`,
    `- **Total uncompressed content:** ${formatSize(totalUncompressed)}`,
    `- **Archive entries:** ${entries.length}`,
    `- **Has AndroidManifest.xml:** ${hasManifest ? 'Yes' : 'No'}`,
    `- **Has DEX bytecode:** ${hasDex ? `Yes (${dexFiles.length} file(s))` : 'No'}`,
    `- **Has resources.arsc:** ${hasResources ? 'Yes' : 'No'}`,
    `- **Signing metadata files:** ${certFiles.length > 0 ? certFiles.map((c) => c.name).join(', ') : 'None found (v2/v3 APK Signature Scheme only or unsigned)'}`,
    '',
    '## Structure Summary',
    `- **DEX files:** ${dexFiles.map((d) => `${d.name} (${formatSize(d.uncompressedSize)})`).join(', ') || 'None'}`,
    `- **Native CPU ABIs:** ${abis.length > 0 ? abis.join(', ') : 'None (pure Java/Kotlin/Web)'}`,
    `- **Native libraries (.so):** ${nativeLibs.length}`,
    `- **Layout resources:** ${layoutFiles.length}`,
    `- **Drawable / Mipmap resources:** ${drawableFiles.length}`,
    `- **Assets files:** ${assetFiles.length}`,
  ];

  if (packageHints.length > 0) {
    lines.push('', '## Detected Package / Namespace Strings');
    for (const p of packageHints) lines.push(`- ${p}`);
  }

  if (permissions.length > 0) {
    lines.push('', `## Requested Permissions (${permissions.length})`);
    for (const perm of permissions) lines.push(`- ${perm}`);
  } else {
    lines.push('', '## Requested Permissions', '- None detected in binary AndroidManifest.xml.');
  }

  if (features.length > 0) {
    lines.push('', `## Declared Hardware Features (${features.length})`);
    for (const feat of features) lines.push(`- ${feat}`);
  }

  if (componentHints.length > 0) {
    lines.push('', `## Detected Components (${componentHints.length})`);
    for (const comp of componentHints) lines.push(`- ${comp}`);
  }

  if (nativeLibs.length > 0) {
    lines.push('', '## Native Libraries (Sample)');
    for (const lib of nativeLibs.slice(0, 30)) {
      lines.push(`- ${lib.name} (${formatSize(lib.uncompressedSize)})`);
    }
  }

  if (assetFiles.length > 0) {
    lines.push('', '## Assets (Sample)');
    for (const asset of assetFiles.slice(0, 40)) {
      lines.push(`- ${asset.name} (${formatSize(asset.uncompressedSize)})`);
    }
  }

  lines.push('', '## Largest Files Inside APK');
  for (const item of topEntries) {
    lines.push(`- ${item.name} — ${formatSize(item.uncompressedSize)} (${formatSize(item.compressedSize)} compressed)`);
  }

  if (manifestMfPreview) {
    lines.push('', '## META-INF/MANIFEST.MF (Excerpt)', '```', manifestMfPreview, '```');
  }

  return lines.join('\n');
}
