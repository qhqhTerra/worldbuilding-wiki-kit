/**
 * Lightweight regression test suite (zero external test frameworks; Node.js built-ins only).
 * Copies repository files into isolated temporary directories so canonical data/ is never modified.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const registeredTests = [];
function test(name, fn) {
  registeredTests.push({ name, fn });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function copyRecursive(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function createIsolatedCopy() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbk-test-'));
  for (const item of ['data', 'scripts', 'src', 'site.config.mjs', 'astro.config.mjs', 'package.json']) {
    const src = path.join(REPO_ROOT, item);
    const dst = path.join(tmpDir, item);
    if (fs.existsSync(src)) {
      copyRecursive(src, dst);
    }
  }
  const genDir = path.join(tmpDir, 'src', 'generated');
  if (fs.existsSync(genDir)) fs.rmSync(genDir, { recursive: true, force: true });

  const nmSrc = path.join(REPO_ROOT, 'node_modules');
  const nmDst = path.join(tmpDir, 'node_modules');
  fs.symlinkSync(nmSrc, nmDst, process.platform === 'win32' ? 'junction' : 'dir');
  return tmpDir;
}

function cleanupDir(dir) {
  if (!dir || !fs.existsSync(dir)) return;
  const nmDst = path.join(dir, 'node_modules');
  try {
    if (fs.existsSync(nmDst)) {
      if (process.platform === 'win32') fs.rmdirSync(nmDst);
      else fs.unlinkSync(nmDst);
    }
  } catch {
    // ignore
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

function runNode(cwd, scriptRel, args = [], extraEnv = {}) {
  try {
    const stdout = execFileSync(process.execPath, [path.join(cwd, scriptRel), ...args], {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ...extraEnv },
    });
    return { status: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      status: err.status ?? 1,
      stdout: String(err.stdout || ''),
      stderr: String(err.stderr || ''),
    };
  }
}

test('1. Baseline dummy world compiles with 0 warnings, string heading anchors, and robots.txt', () => {
  const dir = createIsolatedCopy();
  try {
    const res = runNode(dir, 'scripts/compile-db.mjs', ['--strict']);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /Warnings: 0/);

    const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    const alphania = db.entities.find((e) => e.id === 'alphania');
    assert.ok(alphania);
    assert.ok(alphania.toc.length > 0);
    // Heading anchor should be text-based, not sec-1
    assert.notEqual(alphania.toc[0].id, 'sec-1');
    assert.ok(alphania.body_html.includes(`id="${alphania.toc[0].id}"`));

    const robots = fs.readFileSync(path.join(dir, 'public/robots.txt'), 'utf-8');
    assert.match(robots, /Allow: \//);
    assert.ok(!robots.includes('Disallow: /'), 'noindexTestMode should keep Allow: / so crawlers can read meta noindex');
    assert.ok(!robots.includes('Sitemap:'), 'noindexTestMode should not emit Sitemap in robots.txt');

    const llms = fs.readFileSync(path.join(dir, 'public/llms.txt'), 'utf-8');
    assert.match(llms, /管理上の正本性/);
    assert.match(llms, /canon_level/);
  } finally {
    cleanupDir(dir);
  }
});

test('2. XML Importer: stable <prefix>_<page_id>, --id-map, U1 overwrite protection, U2 <ip> only, U3 --forked-by required', () => {
  const dir = createIsolatedCopy();
  try {
    const xmlPath = path.join(dir, 'sample.xml');
    const outDir = path.join(dir, 'imported_entities');
    const idMapPath = path.join(dir, 'id-map.yaml');

    fs.writeFileSync(
      xmlPath,
      `\uFEFF<mediawiki>
  <page>
    <title>架空帝国サンプル</title>
    <ns>0</ns>
    <id>420</id>
    <revision>
      <id>10</id>
      <timestamp>2026-01-01T00:00:00Z</timestamp>
      <contributor><username>Cafe</username></contributor>
      <text>初版本文</text>
    </revision>
    <revision>
      <id>11</id>
      <timestamp>2026-01-02T00:00:00Z</timestamp>
      <contributor><username>2024</username></contributor>
      <text>改訂版本文</text>
    </revision>
    <revision>
      <id>12</id>
      <timestamp>2026-01-03T00:00:00Z</timestamp>
      <contributor><ip>203.0.113.10</ip></contributor>
      <text>最終本文</text>
    </revision>
  </page>
  <page>
    <title>カスタム割当国家</title>
    <ns>0</ns>
    <id>999</id>
    <revision>
      <id>20</id>
      <timestamp>2026-01-04T00:00:00Z</timestamp>
      <contributor><username>Alice</username></contributor>
      <text>マップ対象本文</text>
    </revision>
  </page>
</mediawiki>`,
      'utf-8'
    );

    fs.writeFileSync(idMapPath, '"カスタム割当国家": custom_mapped_nation\n', 'utf-8');

    // U3: missing --forked-by fails
    const noFork = runNode(dir, 'scripts/import-mw-xml.mjs', [xmlPath, '--interwiki', 'oldwiki', '--out-dir', outDir]);
    assert.notEqual(noFork.status, 0);

    // Normal import with --id-map
    const okRes = runNode(dir, 'scripts/import-mw-xml.mjs', [
      xmlPath,
      '--interwiki',
      'oldwiki',
      '--forked-by',
      'hogehoge',
      '--id-map',
      idMapPath,
      '--out-dir',
      outDir,
    ]);
    assert.equal(okRes.status, 0, okRes.stderr);

    // Verify stable <interwiki>_<page_id> and --id-map IDs
    const page1MetaPath = path.join(outDir, 'oldwiki_420', 'meta.yaml');
    const page2MetaPath = path.join(outDir, 'custom_mapped_nation', 'meta.yaml');
    assert.ok(fs.existsSync(page1MetaPath), 'Expected oldwiki_420/meta.yaml');
    assert.ok(fs.existsSync(page2MetaPath), 'Expected custom_mapped_nation/meta.yaml');

    // U2: Cafe & 2024 preserved as named contributors, only <ip> counted as 匿名編集者
    const meta1Text = fs.readFileSync(page1MetaPath, 'utf-8');
    assert.match(meta1Text, /name: Cafe/);
    assert.match(meta1Text, /name: '2024'|name: "2024"|name: 2024/);
    assert.match(meta1Text, /name: 匿名編集者/);
    assert.match(meta1Text, /edits: 1/);

    // U1: Re-running without --force aborts and preserves manual edits
    fs.writeFileSync(path.join(outDir, 'oldwiki_420', 'body.md'), 'MANUAL_EDIT_MARKER', 'utf-8');
    const collide = runNode(dir, 'scripts/import-mw-xml.mjs', [
      xmlPath,
      '--interwiki',
      'oldwiki',
      '--forked-by',
      'hogehoge',
      '--id-map',
      idMapPath,
      '--out-dir',
      outDir,
    ]);
    assert.notEqual(collide.status, 0);
    assert.equal(fs.readFileSync(path.join(outDir, 'oldwiki_420', 'body.md'), 'utf-8'), 'MANUAL_EDIT_MARKER');

    // --force overwrites intentionally
    const forced = runNode(dir, 'scripts/import-mw-xml.mjs', [
      xmlPath,
      '--interwiki',
      'oldwiki',
      '--forked-by',
      'hogehoge',
      '--id-map',
      idMapPath,
      '--out-dir',
      outDir,
      '--force',
    ]);
    assert.equal(forced.status, 0, forced.stderr);
    assert.match(fs.readFileSync(path.join(outDir, 'oldwiki_420', 'body.md'), 'utf-8'), /最終本文/);
  } finally {
    cleanupDir(dir);
  }
});

test('3. U4 BOM, U5 boundary cases (explicit_only/idea stub collision), ambiguous auto-link withholding, U6/U7/U8', () => {
  const dir = createIsolatedCopy();
  try {
    // U4: Add BOM to betaland body.md
    const betaBodyPath = path.join(dir, 'data/entities/betaland/body.md');
    fs.writeFileSync(betaBodyPath, '\uFEFF' + fs.readFileSync(betaBodyPath, 'utf-8'), 'utf-8');

    // U5 boundary: Create explicit_only entity + idea entity + matching stubs in stubs.yaml
    const explicitDir = path.join(dir, 'data/entities/explicit_ent');
    fs.mkdirSync(explicitDir, { recursive: true });
    fs.writeFileSync(
      path.join(explicitDir, 'meta.yaml'),
      `id: explicit_ent\nname: 明示専用国\nlink_mode: explicit_only\ncanon_level: canonical\ncategories: [nations]\n`,
      'utf-8'
    );

    const ideaDir = path.join(dir, 'data/entities/idea_ent');
    fs.mkdirSync(ideaDir, { recursive: true });
    fs.writeFileSync(
      path.join(ideaDir, 'meta.yaml'),
      `id: idea_ent\nname: 構想案帝国\nlink_mode: auto\ncanon_level: idea\ncategories: [nations]\n`,
      'utf-8'
    );

    // Ambiguous auto-link targets sharing alias "共通略称"
    const amb1 = path.join(dir, 'data/entities/amb_one');
    const amb2 = path.join(dir, 'data/entities/amb_two');
    fs.mkdirSync(amb1, { recursive: true });
    fs.mkdirSync(amb2, { recursive: true });
    fs.writeFileSync(
      path.join(amb1, 'meta.yaml'),
      `id: amb_one\nname: 曖昧国A\naliases: ["共通略称"]\ncanon_level: canonical\ncategories: [nations]\n`,
      'utf-8'
    );
    fs.writeFileSync(
      path.join(amb2, 'meta.yaml'),
      `id: amb_two\nname: 曖昧国B\naliases: ["共通略称"]\ncanon_level: canonical\ncategories: [nations]\n`,
      'utf-8'
    );

    // Add colliding stubs (same id as explicit_ent & idea_ent, plus separate-id stub with same term)
    const stubsPath = path.join(dir, 'data/stubs.yaml');
    const origStubs = fs.readFileSync(stubsPath, 'utf-8');
    fs.writeFileSync(
      stubsPath,
      origStubs +
        `\n  - id: explicit_ent\n    name: 明示専用国\n    note: 衝突テスト\n  - id: idea_ent\n    name: 構想案帝国\n    note: 衝突テスト\n  - id: other_stub_id\n    name: 明示専用国\n    note: 別ID同名テスト\n`,
      'utf-8'
    );

    // Test entity for U6/U7 + ambiguous & boundary mentions + duplicate headings
    const testerDir = path.join(dir, 'data/entities/tester_folder_mismatch');
    fs.mkdirSync(testerDir, { recursive: true });
    fs.writeFileSync(
      path.join(testerDir, 'meta.yaml'),
      `id: tester_ent\nname: テスト記事\nparent_id: nonexistent_parent\ncategories: [nations]\n`,
      'utf-8'
    );
    fs.writeFileSync(
      path.join(testerDir, 'body.md'),
      `---\nbody_kind: article\n---\n## 概要\n\n明示専用国 と 構想案帝国 と 共通略称 と [[amb_two|確定リンク]] と [[存在しない対象]]。\n脚注参照1[^a] と 脚注参照2[^a] と 未定義脚注[^missing]。\n\n## 概要\n\n重複見出しテスト。\n\n[^a]: 最初の定義\n[^a]: 異なる内容の重複定義\n[^unused]: 未使用の脚注定義\n`,
      'utf-8'
    );

    const res = runNode(dir, 'scripts/compile-db.mjs');
    assert.equal(res.status, 0, res.stderr);

    const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    const betaland = db.entities.find((e) => e.id === 'betaland');
    assert.equal(betaland.body_kind, 'factsheet', 'U4: BOM should not break frontmatter');

    const tester = db.entities.find((e) => e.id === 'tester_ent');
    // U5 boundary: neither 明示専用国 nor 構想案帝国 should be auto-linked to stubs
    assert.ok(!tester.body_html.includes('/stubs/#explicit_ent'), 'explicit_only entity must not fall back to stub auto-link');
    assert.ok(!tester.body_html.includes('/stubs/#idea_ent'), 'idea entity must not fall back to stub auto-link');
    assert.ok(!tester.body_html.includes('/stubs/#other_stub_id'), 'stub sharing term with entity must not auto-link');

    // Ambiguous term "共通略称" must be withheld from auto-linking, while explicit [[amb_two]] works
    assert.ok(!tester.body_html.includes('>共通略称</a>'), 'Ambiguous term must not be auto-linked');
    assert.ok(tester.body_html.includes('/wiki/amb_two">確定リンク</a>'));

    // Duplicate heading anchors -> 概要 and 概要_2
    assert.deepEqual(
      tester.toc.map((t) => t.id),
      ['概要', '概要_2']
    );

    // U7: Unique fnref IDs
    assert.ok(tester.body_html.includes('id="fnref-1-1"'));
    assert.ok(tester.body_html.includes('id="fnref-1-2"'));

    // Warnings checks (U5, U6, ambiguous)
    const joinedWarn = db.warnings.join('\n');
    assert.match(joinedWarn, /Stub "explicit_ent".*collides/);
    assert.match(joinedWarn, /Stub "idea_ent".*collides/);
    assert.match(joinedWarn, /Ambiguous auto-link term "共通略称"/);
    assert.match(joinedWarn, /Folder name "tester_folder_mismatch" does not match/);
    assert.match(joinedWarn, /undefined parent_id "nonexistent_parent"/);
    assert.match(joinedWarn, /unresolved explicit link "\[\[存在しない対象\]\]"/);
    assert.match(joinedWarn, /duplicate footnote definition/);
    assert.match(joinedWarn, /undefined footnote "\[\^missing\]"/);
    assert.match(joinedWarn, /unused footnote "\[\^unused\]"/);

    // --strict fails when warnings exist
    const strictRes = runNode(dir, 'scripts/compile-db.mjs', ['--strict']);
    assert.notEqual(strictRes.status, 0);

    // U8: broken YAML reports file path
    fs.writeFileSync(path.join(testerDir, 'meta.yaml'), 'id: [broken\n', 'utf-8');
    const badYaml = runNode(dir, 'scripts/compile-db.mjs');
    assert.notEqual(badYaml.status, 0);
    assert.match(badYaml.stderr, /tester_folder_mismatch\/meta\.yaml/);
  } finally {
    cleanupDir(dir);
  }
});

test('4. HTML Sanitization: allows ruby/details/wikitable/local img, strips script/iframe/style/raw h2/external img/js href with warnings', () => {
  const dir = createIsolatedCopy();
  try {
    const entDir = path.join(dir, 'data/entities/sanitize_case');
    fs.mkdirSync(path.join(entDir, 'images'), { recursive: true });
    // Minimal 1x1 PNG header bytes for local image resolution verification
    fs.writeFileSync(path.join(entDir, 'images/local-map.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
    fs.writeFileSync(
      path.join(entDir, 'meta.yaml'),
      `id: sanitize_case\nname: サニタイズ検証\ncategories: [nations]\n`,
      'utf-8'
    );
    fs.writeFileSync(
      path.join(entDir, 'body.md'),
      `---
body_kind: article
---
## 正常見出し

<!-- 内部コメントは警告なしで消える -->
<ruby>漢字<rt>かんじ</rt></ruby>と<sup>上</sup>と<sub>下</sub>。<br>

<details><summary>開閉枠</summary>折りたたみ本文</details>

<table class="wikitable evil-table"><tr><th scope="col">見出し</th><td colspan="2">セル結合</td></tr></table>

![ローカル図](./images/local-map.png)
![外部画像](https://evil.example/tracker.png)

<script>alert('xss')</script>
<iframe src="https://evil.example/embed"></iframe>
<h2 id="raw-id">生HTML見出し</h2>
<p style="color:red" class="evil-class" id="p-id">スタイル付き</p>
<a href="javascript:alert(1)">危険リンク</a>

[要検討: サニタイズ確認] と脚注[^1] と アルファニア共和国。

[^1]: 脚注の<ruby>出典<rt>しゅってん</rt></ruby>
`,
      'utf-8'
    );

    const res = runNode(dir, 'scripts/compile-db.mjs');
    assert.equal(res.status, 0, res.stderr);
    const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    const ent = db.entities.find((e) => e.id === 'sanitize_case');

    // Allowed elements preserved
    assert.ok(ent.body_html.includes('<ruby>漢字<rt>かんじ</rt></ruby>'));
    assert.ok(ent.body_html.includes('<details><summary>開閉枠</summary>'));
    assert.ok(ent.body_html.includes('<table class="wikitable">'));
    assert.ok(ent.body_html.includes('colspan="2"'));
    assert.ok(ent.body_html.includes(`src="${db.base_prefix}/media/entities/sanitize_case/images/local-map.png"`));

    // Compiler HTML intact
    assert.ok(ent.body_html.includes('<h2 id="正常見出し">正常見出し</h2>'));
    assert.ok(ent.body_html.includes('class="needs-review" id="review-1"'));
    assert.ok(ent.body_html.includes('class="fn-ref" id="fnref-1-1"'));
    assert.ok(ent.body_html.includes('/wiki/alphania">アルファニア共和国</a>'));

    // Disallowed stripped
    assert.ok(!ent.body_html.includes('<script'));
    assert.ok(!ent.body_html.includes('<iframe'));
    assert.ok(!ent.body_html.includes('evil.example/tracker.png'));
    assert.ok(!ent.body_html.includes('id="raw-id"'));
    assert.ok(!ent.body_html.includes('style="color:red"'));
    assert.ok(!ent.body_html.includes('evil-class'));
    assert.ok(!ent.body_html.includes('javascript:alert'));
    assert.ok(!ent.body_html.includes('内部コメント'));

    // Actionable warnings emitted (and NOT for HTML comment)
    const warnText = db.warnings.join('\n');
    assert.match(warnText, /Raw HTML heading tag/);
    assert.match(warnText, /Disallowed HTML tag.*<script>/);
    assert.match(warnText, /Disallowed HTML attribute/);
    assert.match(warnText, /Disallowed CSS class/);
    assert.match(warnText, /Rejected unsafe <a href="javascript:alert\(1\)">/);
    assert.match(warnText, /Rejected disallowed <img src="https:\/\/evil\.example\/tracker\.png">/);
  } finally {
    cleanupDir(dir);
  }
});

test('5. Custom navigation.yaml, siteUrl/basePath override, backlink separation, kind:create, GITHUB_STEP_SUMMARY, and Astro page toggles', () => {
  const dir = createIsolatedCopy();
  try {
    // Configure custom siteUrl/basePath, enable openIssues, disable stubs & rss, production mode (sitemap)
    const cfgPath = path.join(dir, 'site.config.mjs');
    const origCfg = fs.readFileSync(cfgPath, 'utf-8');
    const modCfg = origCfg
      .replace('  noindexTestMode: true,', '  noindexTestMode: false,')
      .replace("  siteUrl: '',", "  siteUrl: 'https://wiki.example.org',")
      .replace('  basePath: null,', "  basePath: '',")
      .replace('    stubs: true,', '    stubs: false,')
      .replace('    openIssues: false,', '    openIssues: true,')
      .replace('    rss: true,', '    rss: false,');
    fs.writeFileSync(cfgPath, modCfg, 'utf-8');

    // Add data/navigation.yaml (valid query link + disabled page link + unsafe url)
    fs.writeFileSync(
      path.join(dir, 'data/navigation.yaml'),
      `sidebar:
  - title: 世界を知る
    items:
      - label: 国家一覧
        path: /db/?type=country
      - label: 外部リンク
        url: https://example.org/rules
      - label: 無効な未作成語リンク
        path: /stubs/
      - label: 危険リンク
        url: javascript:alert(1)
`,
      'utf-8'
    );

    // Add kind: create to alphania edit_history
    const alphaMetaPath = path.join(dir, 'data/entities/alphania/meta.yaml');
    const alphaMeta = fs.readFileSync(alphaMetaPath, 'utf-8');
    fs.writeFileSync(
      alphaMetaPath,
      alphaMeta.replace('    summary: "サンプル完成品Wiki記事として整備"', '    kind: create\n    summary: "サンプル完成品Wiki記事として整備"'),
      'utf-8'
    );

    const summaryFile = path.join(dir, 'step-summary.md');
    const compRes = runNode(dir, 'scripts/compile-db.mjs', [], { GITHUB_STEP_SUMMARY: summaryFile });
    assert.equal(compRes.status, 0, compRes.stderr);

    const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    assert.equal(db.absolute_base, 'https://wiki.example.org');

    // robots.txt in production mode includes Allow & Sitemap
    const robots = fs.readFileSync(path.join(dir, 'public/robots.txt'), 'utf-8');
    assert.match(robots, /Allow: \//);
    assert.match(robots, /Sitemap: https:\/\/wiki\.example\.org\/sitemap-index\.xml/);

    // Navigation resolved and warnings emitted for disabled /stubs/ and unsafe url
    assert.equal(db.navigation[0].title, '世界を知る');
    assert.equal(db.navigation[0].items[0].href, '/db/?type=country');
    assert.ok(db.warnings.some((w) => w.includes('pages.stubs is false')));
    assert.ok(db.warnings.some((w) => w.includes('rejected unsafe url')));

    // pages.stubs === false -> red links rendered as <span class="stub-link">, not <a>
    const alphania = db.entities.find((e) => e.id === 'alphania');
    assert.ok(!alphania.body_html.includes('href="/stubs/'));

    // Backlink internal separation + public JSON compatibility
    const pubEntities = JSON.parse(fs.readFileSync(path.join(dir, 'public/entities.json'), 'utf-8'));
    const pubAlpha = pubEntities.find((e) => e.id === 'alphania');
    assert.equal(pubAlpha.url, 'https://wiki.example.org/wiki/alphania');
    assert.ok(Array.isArray(pubAlpha.backlinks));
    assert.ok(Array.isArray(alphania.body_backlinks));
    assert.ok(Array.isArray(alphania.addenda_mentions));

    // Recent changes includes is_new: true for kind: create
    assert.ok(db.recent_changes.some((rc) => rc.entity_id === 'alphania' && rc.is_new === true));

    // GITHUB_STEP_SUMMARY written with warnings & open issues
    const summaryText = fs.readFileSync(summaryFile, 'utf-8');
    assert.match(summaryText, /Worldbuilding Wiki Kit/);
    assert.match(summaryText, /Open Issues/);

    // Run real Astro static build to verify page generation/suppression & @astrojs/sitemap
    const astroBin = path.join(dir, 'node_modules/astro/astro.js');
    const buildOut = execFileSync(process.execPath, [astroBin, 'build'], {
      cwd: dir,
      encoding: 'utf-8',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    });
    assert.match(buildOut, /Complete!/);

    assert.ok(fs.existsSync(path.join(dir, 'dist/open-issues/index.html')), 'open-issues should be generated when enabled');
    assert.ok(fs.existsSync(path.join(dir, 'dist/recent/index.html')), 'recent should be generated');
    const recentHtml = fs.readFileSync(path.join(dir, 'dist/recent/index.html'), 'utf-8');
    assert.ok(recentHtml.includes('mw-rc-new'), 'recent page should render 新 badge for kind: create');
    assert.ok(fs.existsSync(path.join(dir, 'dist/404.html')), '404.html should be generated');
    assert.ok(fs.existsSync(path.join(dir, 'dist/sitemap-index.xml')), '@astrojs/sitemap should generate sitemap-index.xml when noindexTestMode=false');
    assert.ok(!fs.existsSync(path.join(dir, 'dist/stubs/index.html')), 'stubs page must NOT be generated when pages.stubs=false');
    assert.ok(!fs.existsSync(path.join(dir, 'dist/rss.xml')), 'rss.xml must NOT be generated when pages.rss=false');
  } finally {
    cleanupDir(dir);
  }
});

test('6. Media pipeline: local/shared copy, SVG safety guard, case mismatch warning, deletion cleanup, alt/caption separation, Commons toggle, infobox_images, and /media/ page', () => {
  const dir = createIsolatedCopy();
  try {
    // 1. Create shared media with Japanese + space filename and data/media.yaml credit
    const sharedDir = path.join(dir, 'data/media');
    fs.mkdirSync(sharedDir, { recursive: true });
    const dummyPng = Buffer.from('89504e470d0a1a0a', 'hex');
    fs.writeFileSync(path.join(sharedDir, '世界 地図.png'), dummyPng);
    fs.writeFileSync(
      path.join(dir, 'data/media.yaml'),
      `media:\n  - file: "世界 地図.png"\n    title: 世界全図\n    author: hogehoge\n    license: CC BY-SA 4.0\n    source: https://example.org/map\n    description: 共有テスト地図\n`,
      'utf-8'
    );

    // 2. Create entity media: safe SVG, subfolder PNG, unsafe SVG (with <script>), and non-image secret.txt
    const entDir = path.join(dir, 'data/entities/media_case');
    fs.mkdirSync(path.join(entDir, 'maps'), { recursive: true });
    fs.writeFileSync(
      path.join(entDir, 'flag.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#c00"/></svg>',
      'utf-8'
    );
    fs.writeFileSync(path.join(entDir, 'maps/loc.png'), dummyPng);
    fs.writeFileSync(
      path.join(entDir, 'evil.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="10" height="10"/></svg>',
      'utf-8'
    );
    fs.writeFileSync(path.join(entDir, 'secret.txt'), 'DO_NOT_COPY', 'utf-8');

    fs.writeFileSync(
      path.join(entDir, 'meta.yaml'),
      `id: media_case
name: 画像検証国
categories: [nations]
infobox_images:
  - file: flag.svg
    alt: 赤い単色旗
    caption: 国旗
  - file: commons:Example.jpg
    alt: コモンズ風景
    caption: 風景イメージ
media:
  - file: flag.svg
    title: 画像検証国の国旗
    author: hogehoge
    license: CC0 1.0
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(entDir, 'body.md'),
      `---
body_kind: article
---
## 画像テスト

![代替テキストのみの旗](./flag.svg)

![キャプション付き旗](./flag.svg "正式な国旗")

![大文字小文字不一致テスト](./maps/LOC.png)

<figure class="mw-thumb mw-thumb-right"><img src="/media/世界 地図.png" alt="世界図"><figcaption>共有地図キャプション</figcaption></figure>

![アルプス風山岳](commons:Sample_Mountain.jpg "北部山岳イメージ（CC BY-SA 4.0）")
`,
      'utf-8'
    );

    // Run with default allowWikimediaCommons: false
    const res1 = runNode(dir, 'scripts/compile-db.mjs');
    assert.equal(res1.status, 0, res1.stderr);

    // Non-image & unsafe SVG must NOT be copied to public/media/
    assert.ok(!fs.existsSync(path.join(dir, 'public/media/entities/media_case/secret.txt')));
    assert.ok(!fs.existsSync(path.join(dir, 'public/media/entities/media_case/evil.svg')));
    assert.ok(fs.existsSync(path.join(dir, 'public/media/entities/media_case/flag.svg')));
    assert.ok(fs.existsSync(path.join(dir, 'public/media/entities/media_case/maps/loc.png')));
    assert.ok(fs.existsSync(path.join(dir, 'public/media/世界 地図.png')));

    const db1 = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    const warn1 = db1.warnings.join('\n');
    assert.match(warn1, /Rejected unsafe SVG.*evil\.svg/);
    assert.match(warn1, /case-mismatches actual file.*maps\/loc\.png/);

    const ent1 = db1.entities.find((e) => e.id === 'media_case');
    // alt-only image must NOT duplicate alt into figcaption
    assert.ok(!ent1.body_html.includes('<figcaption>代替テキストのみの旗</figcaption>'));
    // titled standalone image becomes figure/figcaption
    const bp = db1.base_prefix || '';
    assert.ok(ent1.body_html.includes(`<figure class="mw-thumb"><img src="${bp}/media/entities/media_case/flag.svg" alt="キャプション付き旗" loading="lazy"><figcaption>正式な国旗</figcaption></figure>`));
    // explicit figure class preserved and encoded shared URL resolved
    assert.ok(ent1.body_html.includes('<figure class="mw-thumb mw-thumb-right">'));
    assert.ok(ent1.body_html.includes(`${bp}/media/%E4%B8%96%E7%95%8C%20%E5%9C%B0%E5%9B%B3.png`));
    // allowWikimediaCommons: false degrades Commons image into text link (no Special:FilePath img)
    assert.ok(!ent1.body_html.includes('Special:FilePath'));
    assert.ok(ent1.body_html.includes('https://commons.wikimedia.org/wiki/File:Sample_Mountain.jpg'));
    assert.equal(ent1.infobox_images_resolved[0].kind, 'local');
    assert.equal(ent1.infobox_images_resolved[1].kind, 'commons_link');

    // Verify media-report.md & media registry backlinks
    const mediaReport = fs.readFileSync(path.join(dir, 'public/media-report.md'), 'utf-8');
    assert.match(mediaReport, /世界全図/);
    assert.match(mediaReport, /画像検証国/);

    // Now enable allowWikimediaCommons: true, delete maps/loc.png, and rebuild Astro
    const cfgPath = path.join(dir, 'site.config.mjs');
    fs.writeFileSync(
      cfgPath,
      fs.readFileSync(cfgPath, 'utf-8').replace('allowWikimediaCommons: false,', 'allowWikimediaCommons: true,'),
      'utf-8'
    );
    fs.unlinkSync(path.join(entDir, 'maps/loc.png'));

    const res2 = runNode(dir, 'scripts/compile-db.mjs');
    assert.equal(res2.status, 0, res2.stderr);
    // Deleted source image must be cleaned from public/media/
    assert.ok(!fs.existsSync(path.join(dir, 'public/media/entities/media_case/maps/loc.png')));

    const db2 = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    const ent2 = db2.entities.find((e) => e.id === 'media_case');
    assert.ok(ent2.body_html.includes('https://commons.wikimedia.org/wiki/Special:FilePath/Sample_Mountain.jpg?width=640'));
    assert.ok(ent2.body_html.includes('referrerpolicy="no-referrer"'));
    assert.equal(ent2.infobox_images_resolved[1].kind, 'commons');

    // Run Astro build to confirm /media/ and wiki page with Infobox images render cleanly
    const astroBin = path.join(dir, 'node_modules/astro/astro.js');
    execFileSync(process.execPath, [astroBin, 'build'], {
      cwd: dir,
      encoding: 'utf-8',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    });
    const mediaPage = fs.readFileSync(path.join(dir, 'dist/media/index.html'), 'utf-8');
    assert.ok(mediaPage.includes('世界全図'));
    assert.ok(mediaPage.includes('画像検証国の国旗'));
    const wikiPage = fs.readFileSync(path.join(dir, 'dist/wiki/media_case/index.html'), 'utf-8');
    assert.ok(wikiPage.includes('mw-infobox-media'));
    assert.ok(wikiPage.includes('使用画像・メディア出典'));
  } finally {
    cleanupDir(dir);
  }
});

test('7. Page Marks: 2-tier authority (registry-only vs allow_in_meta), definition order, body hash check (CRLF/BOM safe), outdated grayscale, JSON/llms outputs, and edit_history.recorded_by', () => {
  const dir = createIsolatedCopy();
  try {
    // 1. Place safe SVG icons & one unsafe SVG icon under data/media/marks/
    const marksMediaDir = path.join(dir, 'data/media/marks');
    fs.mkdirSync(marksMediaDir, { recursive: true });
    const safeSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#36c"/></svg>';
    fs.writeFileSync(path.join(marksMediaDir, 'reviewed.svg'), safeSvg, 'utf-8');
    fs.writeFileSync(path.join(marksMediaDir, 'major_power.svg'), safeSvg, 'utf-8');
    fs.writeFileSync(path.join(marksMediaDir, 'novel.svg'), safeSvg, 'utf-8');
    fs.writeFileSync(
      path.join(marksMediaDir, 'evil.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle cx="8" cy="8" r="6"/></svg>',
      'utf-8'
    );

    // 2. Define data/marks.yaml (order: reviewed -> major_power -> novel -> evil_mark)
    fs.writeFileSync(
      path.join(dir, 'data/marks.yaml'),
      `marks:
  reviewed:
    label: 審査済み（テスト運営）
    icon: /media/marks/reviewed.svg
    link: /wiki/alphania
    license: CC0
    allow_in_meta: false
    require_date: true
  major_power:
    label: 公認大国
    icon: /media/marks/major_power.svg
    link: /db/?type=country
  novel:
    label: 小説
    icon: /media/marks/novel.svg
    link: /db/
    allow_in_meta: true
  evil_mark:
    label: 危険アイコンテスト
    icon: /media/marks/evil.svg
    link: /db/
`,
      'utf-8'
    );

    // 3. First compile once to read exact body_sha256 for alphania, then convert alphania body.md to BOM+CRLF
    const preRes = runNode(dir, 'scripts/compile-db.mjs');
    assert.equal(preRes.status, 0, preRes.stderr);
    const preDb = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    const alphaHash = preDb.entities.find((e) => e.id === 'alphania').body_sha256;
    assert.ok(alphaHash && alphaHash.length === 64);

    const alphaBodyPath = path.join(dir, 'data/entities/alphania/body.md');
    const alphaBodyOrig = fs.readFileSync(alphaBodyPath, 'utf-8').replace(/\r\n/g, '\n');
    fs.writeFileSync(alphaBodyPath, '\uFEFF' + alphaBodyOrig.replace(/\n/g, '\r\n'), 'utf-8');

    // 4. Add marks (ordinary + disallowed registry-only) and recorded_by to alphania meta.yaml
    const alphaMetaPath = path.join(dir, 'data/entities/alphania/meta.yaml');
    const alphaMeta = fs.readFileSync(alphaMetaPath, 'utf-8');
    fs.writeFileSync(
      alphaMetaPath,
      alphaMeta.replace(
        '    summary: "サンプル完成品Wiki記事として整備"',
        '    summary: "サンプル完成品Wiki記事として整備"\n    recorded_by: bot_transcriber'
      ) + '\nmarks:\n  - novel\n  - major_power\n',
      'utf-8'
    );

    // 5. Write data/page_marks.yaml (valid prefix hash on alphania, outdated hash on betaland, duplicate & unknown mark)
    fs.writeFileSync(
      path.join(dir, 'data/page_marks.yaml'),
      `assignments:
  - entity: alphania
    mark: reviewed
    by: hogehoge
    date: "2026-12-10"
    hash: "sha256:0000000000000000"
  - entity: alphania
    mark: reviewed
    by: hogehoge
    date: "2026-12-16"
    evidence: "https://example.org/review/1"
    hash: "sha256:${alphaHash.slice(0, 16)}"
  - entity: alphania
    mark: major_power
  - entity: betaland
    mark: reviewed
    by: hogehoge
    date: "2026-12-15"
    hash: "sha256:deadbeef12345678"
  - entity: betaland
    mark: unknown_mark
    date: "2026-12-15"
`,
      'utf-8'
    );

    const res = runNode(dir, 'scripts/compile-db.mjs');
    assert.equal(res.status, 0, res.stderr);

    const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    const warnText = db.warnings.join('\n');

    // Verify expected warnings
    assert.match(warnText, /Rejected unsafe SVG.*evil\.svg/);
    assert.match(warnText, /registry-only mark "major_power"/);
    assert.match(warnText, /duplicate assignment for \(alphania, reviewed\)/);
    assert.match(warnText, /undefined mark "unknown_mark"/);
    assert.match(warnText, /Mark "reviewed" on entity "betaland" is outdated.*Current body hash: sha256:/);

    // Verify alphania resolved_marks order (reviewed -> major_power -> novel) and statuses
    const alpha = db.entities.find((e) => e.id === 'alphania');
    assert.deepEqual(
      alpha.resolved_marks.map((m) => m.id),
      ['reviewed', 'major_power', 'novel']
    );
    assert.equal(alpha.resolved_marks[0].status, 'valid', 'BOM+CRLF body.md must still match LF-normalized SHA-256');
    assert.equal(alpha.resolved_marks[0].date, '2026-12-16', 'Newer duplicate date should win');
    assert.equal(alpha.resolved_marks[1].source, 'registry');
    assert.equal(alpha.resolved_marks[1].status, 'unverified');
    assert.equal(alpha.resolved_marks[2].source, 'meta');

    // Verify betaland outdated mark
    const beta = db.entities.find((e) => e.id === 'betaland');
    assert.equal(beta.resolved_marks.length, 1);
    assert.equal(beta.resolved_marks[0].status, 'outdated');
    assert.match(beta.resolved_marks[0].tooltip, /2026-12-15・確認後に変更あり/);

    // Verify public JSON outputs (structured marks without icon_url) & llms.txt definitions
    const pubEntities = JSON.parse(fs.readFileSync(path.join(dir, 'public/entities.json'), 'utf-8'));
    const pubAlpha = pubEntities.find((e) => e.id === 'alphania');
    assert.equal(pubAlpha.marks.length, 3);
    assert.equal(pubAlpha.marks[0].icon_url, undefined);
    assert.equal(pubAlpha.marks[0].status, 'valid');

    const llms = fs.readFileSync(path.join(dir, 'public/llms.txt'), 'utf-8');
    assert.match(llms, /ページマーク（インジケーター）定義/);
    assert.match(llms, /`reviewed`: 審査済み（テスト運営） \[重要マーク（台帳専用）\]/);
    assert.match(llms, /`novel`: 小説 \[普通マーク（記事側付与可）\]/);

    // Build Astro and verify rendered HTML indicators & recorded_by
    const astroBin = path.join(dir, 'node_modules/astro/astro.js');
    execFileSync(process.execPath, [astroBin, 'build'], {
      cwd: dir,
      encoding: 'utf-8',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    });
    const alphaHtml = fs.readFileSync(path.join(dir, 'dist/wiki/alphania/index.html'), 'utf-8');
    assert.ok(alphaHtml.includes('class="mw-indicators"'));
    assert.ok(alphaHtml.includes('審査済み（テスト運営）（2026-12-16）'));
    assert.ok(alphaHtml.includes('転記: bot_transcriber'));

    const betaHtml = fs.readFileSync(path.join(dir, 'dist/wiki/betaland/index.html'), 'utf-8');
    assert.ok(betaHtml.includes('mw-indicator-outdated'));
    assert.ok(betaHtml.includes('確認後に変更あり'));
  } finally {
    cleanupDir(dir);
  }
});

let passed = 0;
let failed = 0;
for (const { name, fn } of registeredTests) {
  const start = Date.now();
  try {
    await fn();
    passed += 1;
    console.log(`PASS (${Date.now() - start}ms): ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL (${Date.now() - start}ms): ${name}`);
    console.error(err?.stack || err);
  }
}
console.log(`\nRegression tests finished: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
