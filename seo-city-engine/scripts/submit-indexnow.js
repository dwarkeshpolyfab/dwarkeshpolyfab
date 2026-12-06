/**
 * Submits changed or specified canonical site URLs to IndexNow (Bing / Copilot / Search)
 * without triggering IndexNow "Batch Mode" throttling warnings.
 *
 * Usage:
 *   node seo-city-engine/scripts/submit-indexnow.js [--dry-run] [--urls=https://...,https://...]
 *   node seo-city-engine/scripts/submit-indexnow.js --changed [--base=HEAD~1] [--dry-run]
 *   node seo-city-engine/scripts/submit-indexnow.js --all [--dry-run]
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const { execSync } = require('child_process');

const siteRoot = path.resolve(__dirname, '..', '..');
const dryRun = process.argv.includes('--dry-run');
const submitAll = process.argv.includes('--all');
const keyArg = process.argv.find(a => a.startsWith('--key='));
const urlsArg = process.argv.find(a => a.startsWith('--urls='));
const baseArg = process.argv.find(a => a.startsWith('--base='));
const indexNowKey = keyArg ? keyArg.split('=')[1].trim() : '9c8b7a6e5d4f3a2b1c0e9d8f7a6b5c4d';
const host = 'www.dwarkeshpolyfab.com';
const keyLocation = `https://${host}/${indexNowKey}.txt`;

function toCanonicalUrl(relPath) {
  const clean = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean || clean.startsWith('components/') || clean.startsWith('seo-city-engine/')) return null;
  if (!(clean.endsWith('.html') || clean === 'llms.txt' || clean === 'llms-full.txt')) return null;
  const fullPath = path.join(siteRoot, clean);
  if (!fs.existsSync(fullPath)) return null;
  if (clean.endsWith('.html')) {
    const html = fs.readFileSync(fullPath, 'utf8');
    const m = html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)
      || html.match(/<link[^>]*href=["']([^"']+)["'][^>]*rel=["']canonical["']/i);
    if (m && m[1].startsWith(`https://${host}/`)) return m[1].trim();
  }
  if (clean === 'index.html') return `https://${host}/`;
  if (clean.endsWith('/index.html')) return `https://${host}/${clean.slice(0, -'index.html'.length)}`;
  return `https://${host}/${clean}`;
}

function collectGitChangedUrls(baseRef) {
  const urls = new Set();
  const cmds = [];
  if (baseRef) {
    cmds.push(`git diff --name-only ${baseRef} HEAD`);
  } else {
    cmds.push('git diff --name-only HEAD~1 HEAD');
    cmds.push('git status --porcelain');
  }
  for (const cmd of cmds) {
    try {
      const out = execSync(cmd, { cwd: siteRoot, encoding: 'utf8' });
      for (const rawLine of out.split(/\r?\n/)) {
        const line = cmd.includes('--porcelain') ? rawLine.slice(3).trim() : rawLine.trim();
        if (!line) continue;
        const u = toCanonicalUrl(line);
        if (u) urls.add(u);
      }
    } catch {
      // Ignore git errors if shallow/detached and fall back gracefully
    }
  }
  return Array.from(urls);
}

function extractLocs(xmlPath) {
  if (!fs.existsSync(xmlPath)) return [];
  const xml = fs.readFileSync(xmlPath, 'utf8');
  const locs = [];
  const re = /<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) {
    locs.push(m[1].trim());
  }
  return locs;
}

const sitemapFiles = [
  'sitemap-main.xml',
  'sitemap-manufacturers-1.xml',
  'sitemap-manufacturers-2.xml',
  'sitemap-manufacturers-3.xml',
  'sitemap-manufacturers-4.xml'
];

const urlSet = new Set([
  `https://${host}/llms.txt`,
  `https://${host}/llms-full.txt`,
  `https://${host}/manufacturers/printed-pp-bags/changodar.html`,
  `https://${host}/manufacturers/printed-pp-bags/anand.html`,
  `https://${host}/manufacturers/pp-woven-bags/hazaribagh.html`,
  `https://${host}/manufacturers/multicolour-pp-woven-bags/agra.html`
]);

for (const file of sitemapFiles) {
  for (const url of extractLocs(path.join(siteRoot, file))) {
    urlSet.add(url);
  }
}

const allManifestUrls = Array.from(urlSet);

// Update indexnow-submit.json with core site pages + sample hub URLs (keep compact)
const mainLocs = extractLocs(path.join(siteRoot, 'sitemap-main.xml'));
const coreManifestUrls = Array.from(new Set([
  ...mainLocs,
  `https://${host}/llms.txt`,
  `https://${host}/llms-full.txt`,
  `https://${host}/manufacturers/printed-pp-bags/changodar.html`,
  `https://${host}/manufacturers/printed-pp-bags/anand.html`,
  `https://${host}/manufacturers/pp-woven-bags/hazaribagh.html`,
  `https://${host}/manufacturers/multicolour-pp-woven-bags/agra.html`
]));

fs.writeFileSync(
  path.join(siteRoot, 'indexnow-submit.json'),
  JSON.stringify({ host, key: indexNowKey, keyLocation, urlList: coreManifestUrls }, null, 2) + '\n',
  'utf8'
);

let targetUrls = [];
if (urlsArg) {
  targetUrls = urlsArg
    .slice('--urls='.length)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(u => (u.startsWith('http') ? u : toCanonicalUrl(u) || `https://${host}/${u.replace(/^\/+/, '')}`));
} else if (submitAll) {
  targetUrls = allManifestUrls;
} else {
  const baseRef = baseArg ? baseArg.split('=')[1].trim() : null;
  targetUrls = collectGitChangedUrls(baseRef);
}

targetUrls = Array.from(new Set(targetUrls));
console.log(
  submitAll
    ? `Collected ${targetUrls.length} URLs (--all mode).`
    : `Collected ${targetUrls.length} changed/targeted URL(s) (non-batch IndexNow mode).`
);

if (targetUrls.length === 0) {
  console.log('No changed canonical HTML/llms URLs to submit. Pass --urls=... or --all to override.');
  process.exit(0);
}

if (!submitAll && targetUrls.length > 100) {
  console.log(`Capping incremental submission from ${targetUrls.length} to 100 URLs to avoid IndexNow Batch Mode throttling.`);
  targetUrls = targetUrls.slice(0, 100);
}

if (dryRun) {
  console.log(`Dry run complete. Ready to submit ${targetUrls.length} URL(s) using key ${indexNowKey}:`);
  for (const u of targetUrls.slice(0, 25)) console.log(`  - ${u}`);
  if (targetUrls.length > 25) console.log(`  ... and ${targetUrls.length - 25} more.`);
  process.exit(0);
}

function postJson(endpoint, payloadObj) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payloadObj);
    const urlObj = new URL(endpoint);
    const req = https.request({
      hostname: urlObj.hostname,
      port: 443,
      path: urlObj.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body)
      }
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ endpoint, status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

(async () => {
  // IndexNow accepts up to 10,000 URLs per POST; small changed batches avoid Batch Mode warnings
  const batchSize = submitAll ? 5000 : 100;
  for (let i = 0; i < targetUrls.length; i += batchSize) {
    const batch = targetUrls.slice(i, i + batchSize);
    const payload = { host, key: indexNowKey, keyLocation, urlList: batch };
    const res = await postJson('https://api.indexnow.org/indexnow', payload);
    console.log(`IndexNow submit (${batch.length} URLs) -> HTTP ${res.status} ${res.body || 'OK'}`);
  }
})();
