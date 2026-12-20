import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const outPath = path.join(projectRoot, 'src', 'data', 'offlineDict.json');

const CORE_TAGS = new Set([
  'zk',
  'gk',
  'cet4',
  'cet6',
  'ky',
  'toefl',
  'ielts',
  'gre',
]);

const WORD_REGEX = /^[a-z][a-z'-]{1,24}$/;
const MAX_ENTRIES = 22000;

/**
 * RFC-4180 streaming CSV parser handling quoted fields, escaped "" quotes, and CRLF/LF.
 */
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function cleanTranslation(raw) {
  const normalized = String(raw ?? '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('['));

  // Keep up to 3 concise POS lines and trim overly verbose glosses
  return normalized.slice(0, 3).join('\n').slice(0, 140).trim();
}

function formatIpa(raw) {
  const clean = String(raw ?? '').trim().replace(/^\/+|\/+$/g, '').replace(/^\[+|\]+$/g, '');
  if (!clean) return '';
  return `/${clean}/`;
}

function extractZhFromJsonItem(item) {
  if (Array.isArray(item.translations)) {
    const lines = item.translations
      .map((t) => {
        if (!t) return '';
        const text = String(t.translation ?? '').trim();
        if (!text) return '';
        const pos = String(t.type ?? '').trim().replace(/\.+$/, '');
        return pos ? `${pos}. ${text}` : text;
      })
      .filter(Boolean);
    return cleanTranslation(lines.join('\n'));
  }
  if (Array.isArray(item.trans)) {
    return cleanTranslation(item.trans.join('\n'));
  }
  if (typeof item.translation === 'string') {
    return cleanTranslation(item.translation);
  }
  return '';
}

function parseJsonOrJsonlFile(filePath, filePriority, byWord) {
  let raw = fs.readFileSync(filePath, 'utf8');
  if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);

  let items = [];
  if (filePath.toLowerCase().endsWith('.jsonl')) {
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        items.push(JSON.parse(trimmed));
      } catch {
        // Skip malformed lines
      }
    }
  } else {
    const parsed = JSON.parse(raw);
    items = Array.isArray(parsed) ? parsed : [];
  }

  let parsedCount = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const rawWord = String(item.word ?? item.headWord ?? item.name ?? '').trim();
    if (!rawWord || rawWord !== rawWord.toLowerCase() || !WORD_REGEX.test(rawWord)) {
      continue;
    }
    const zh = extractZhFromJsonItem(item);
    if (!zh) continue;
    const ipa = formatIpa(
      item.us || item.uk || item.usphone || item.ukphone || item.phonetic || '',
    );

    parsedCount++;
    const existing = byWord.get(rawWord);
    if (!existing) {
      byWord.set(rawWord, {
        word: rawWord,
        ipa,
        zh,
        score: filePriority + (ipa ? 500 : 0),
      });
    } else {
      // Keep higher core-file priority; upgrade IPA or richer Chinese gloss if missing
      const bestPriority = Math.max(existing.score, filePriority + (ipa ? 500 : 0));
      const bestIpa = existing.ipa || ipa;
      const bestZh =
        existing.zh.length < 10 && zh.length > existing.zh.length ? zh : existing.zh;
      byWord.set(rawWord, {
        word: rawWord,
        ipa: bestIpa,
        zh: bestZh,
        score: bestPriority,
      });
    }
  }
  return parsedCount;
}

function parseEcdictCsv(filePath, byWord) {
  let csvText = fs.readFileSync(filePath, 'utf8');
  if (csvText.charCodeAt(0) === 0xfeff) csvText = csvText.slice(1);

  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new Error('CSV appears empty or malformed');
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name) => headers.indexOf(name);
  const idxWord = col('word');
  const idxPhonetic = col('phonetic');
  const idxTranslation = col('translation');
  const idxCollins = col('collins');
  const idxOxford = col('oxford');
  const idxTag = col('tag');
  const idxBnc = col('bnc');
  const idxFrq = col('frq');

  if (idxWord < 0 || idxTranslation < 0) {
    throw new Error(`Unexpected CSV header: ${headers.join(', ')}`);
  }

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length <= idxTranslation) continue;

    const rawWord = (r[idxWord] ?? '').trim();
    if (!rawWord || rawWord !== rawWord.toLowerCase() || !WORD_REGEX.test(rawWord)) {
      continue;
    }

    const zh = cleanTranslation(r[idxTranslation] ?? '');
    if (!zh) continue;

    const ipa = formatIpa(idxPhonetic >= 0 ? (r[idxPhonetic] ?? '') : '');
    const collins = Number(idxCollins >= 0 ? r[idxCollins] : 0) || 0;
    const oxford = (idxOxford >= 0 ? r[idxOxford] : '') === '1';
    const tags = (idxTag >= 0 ? (r[idxTag] ?? '') : '')
      .split(/\s+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const hasCoreTag = tags.some((t) => CORE_TAGS.has(t));
    const bnc = Number(idxBnc >= 0 ? r[idxBnc] : 0) || 0;
    const frq = Number(idxFrq >= 0 ? r[idxFrq] : 0) || 0;

    let score = 0;
    if (hasCoreTag) score += 100000;
    if (oxford) score += 50000;
    if (collins > 0) score += collins * 10000;
    const bestRank =
      bnc > 0 && frq > 0 ? Math.min(bnc, frq) : bnc > 0 ? bnc : frq > 0 ? frq : 999999;
    if (bestRank <= 25000) {
      score += 30000 - bestRank;
    }
    if (score === 0) continue;

    const existing = byWord.get(rawWord);
    if (!existing || score > existing.score) {
      byWord.set(rawWord, { word: rawWord, ipa, zh, score });
    }
  }
  return rows.length - 1;
}

async function main() {
  const inputArg = process.argv[2];
  if (!inputArg || !fs.existsSync(inputArg)) {
    throw new Error(
      'Usage: node scripts/build-offline-dict.mjs <dir-of-json/jsonl | file.jsonl | file.json | ecdict.csv>',
    );
  }

  const stat = fs.statSync(inputArg);
  const byWord = new Map();
  let totalParsed = 0;

  if (stat.isDirectory()) {
    const files = fs
      .readdirSync(inputArg)
      .filter((f) => /\.(json|jsonl|csv)$/i.test(f))
      .sort((a, b) => a.localeCompare(b));

    if (files.length === 0) {
      throw new Error(`No .json/.jsonl/.csv files found in ${inputArg}`);
    }

    for (let i = 0; i < files.length; i++) {
      const fullPath = path.join(inputArg, files[i]);
      // Earlier files (e.g. 01_chuzhong, 02_gaozhong, 03_cet4...) get higher core priority
      const priority = 100000 - i * 5000;
      const count = files[i].toLowerCase().endsWith('.csv')
        ? parseEcdictCsv(fullPath, byWord)
        : parseJsonOrJsonlFile(fullPath, priority, byWord);
      totalParsed += count;
      console.log(`[offline-dict] Loaded ${files[i]}: ${count} entries`);
    }
  } else if (inputArg.toLowerCase().endsWith('.csv')) {
    totalParsed = parseEcdictCsv(inputArg, byWord);
  } else {
    totalParsed = parseJsonOrJsonlFile(inputArg, 100000, byWord);
  }

  const candidates = Array.from(byWord.values());
  candidates.sort((a, b) => b.score - a.score || a.word.localeCompare(b.word));

  const selected = candidates.slice(0, MAX_ENTRIES);
  selected.sort((a, b) => a.word.localeCompare(b.word));

  const entries = selected.map((item) => [item.word, item.ipa || '', item.zh]);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const jsonStr = JSON.stringify(entries);
  fs.writeFileSync(outPath, jsonStr, 'utf8');

  const sizeKb = Math.round(Buffer.byteLength(jsonStr, 'utf8') / 1024);
  const withIpa = entries.filter((e) => e[1].length > 0).length;
  console.log(
    `[offline-dict] Parsed ${totalParsed} total rows -> wrote ${entries.length} unique entries (${withIpa} with IPA) to ${outPath} (${sizeKb} KB raw)`,
  );
}

main().catch((err) => {
  console.error('[offline-dict] Failed:', err);
  process.exit(1);
});
