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
    assert.match(llms, /ラベル定義/);
    assert.match(llms, /bundles\/all-main\.md/);
    assert.ok(fs.existsSync(path.join(dir, 'public/bundles/index.json')));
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
    assert.ok(tester.body_html.includes('/wiki/amb_two/">確定リンク</a>'));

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
    assert.ok(ent.body_html.includes('class="mw-inline-label mw-tone-warning" id="label-inline-1"'));
    assert.ok(ent.body_html.includes('class="fn-ref" id="fnref-1-1"'));
    assert.ok(ent.body_html.includes('/wiki/alphania/">アルファニア共和国</a>'));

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
    assert.equal(pubAlpha.url, 'https://wiki.example.org/wiki/alphania/');
    assert.ok(Array.isArray(pubAlpha.backlinks));
    assert.ok(Array.isArray(alphania.body_backlinks));
    assert.ok(Array.isArray(alphania.addenda_mentions));

    // Recent changes includes is_new: true for kind: create
    assert.ok(db.recent_changes.some((rc) => rc.entity_id === 'alphania' && rc.is_new === true));

    // GITHUB_STEP_SUMMARY written with warnings & listed inline labels
    const summaryText = fs.readFileSync(summaryFile, 'utf-8');
    assert.match(summaryText, /Worldbuilding Wiki Kit/);
    assert.match(summaryText, /Listed inline labels/);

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
    const siteConfig = path.join(dir, 'site.config.mjs');
    fs.writeFileSync(siteConfig, fs.readFileSync(siteConfig, 'utf-8').replace('images: true,', 'images: false,')); // test 19 covers image pages
    // 1. Create shared media with Japanese + space filename and data/media.yaml credit
    const sharedDir = path.join(dir, 'data/media');
    fs.mkdirSync(sharedDir, { recursive: true });
    const dummyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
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

test('8. YAML type normalization: unquoted dates -> YYYY-MM-DD, numeric id/code/name/aliases coerced to string with [WARN]', () => {
  const dir = createIsolatedCopy();
  try {
    const entDir = path.join(dir, 'data/entities/2026');
    fs.mkdirSync(entDir, { recursive: true });
    fs.writeFileSync(
      path.join(entDir, 'meta.yaml'),
      `id: 2026
code: 117
name: 20260101
aliases:
  - 999
  - "文字列別名"
categories: [nations]
reviewed_by: hogehoge
reviewed_at: 2026-12-19
edit_history:
  - date: 2026-12-20
    editor: hogehoge
    summary: "クォート無し日付テスト"
addenda:
  - id: add_1
    date: 2026-12-18
    author: hogehoge
    kind: 補足
    text: "クォート無し追記日付"
`,
      'utf-8'
    );

    const res = runNode(dir, 'scripts/compile-db.mjs');
    assert.equal(res.status, 0, res.stderr);
    const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    const ent = db.entities.find((e) => e.id === '2026');
    assert.ok(ent, 'Numeric id should be coerced to string "2026"');
    assert.equal(typeof ent.id, 'string');
    assert.equal(ent.code, '117');
    assert.equal(ent.name, '20260101');
    assert.deepEqual(ent.aliases, ['999', '文字列別名']);
    assert.equal(ent.reviewed_at, '2026-12-19');
    assert.equal(ent.edit_history[0].date, '2026-12-20');
    assert.equal(ent.addenda[0].date, '2026-12-18');

    const warnText = db.warnings.join('\n');
    assert.match(warnText, /field "id" was parsed as number/);
    assert.match(warnText, /field "code" was parsed as number/);
    assert.match(warnText, /field "name" was parsed as number/);
    assert.match(warnText, /field "aliases\[0\]" was parsed as number/);
  } finally {
    cleanupDir(dir);
  }
});

test('9. Labels & UI Messages: multi-label, canon_level alias, unknown label/tone fallback, no status heuristic, inline code protection, HTML escaping, absent labels.yaml, and /labels/ toggle', () => {
  const dir = createIsolatedCopy();
  try {
    // Custom labels.yaml including an invalid tone and HTML-looking text
    fs.writeFileSync(
      path.join(dir, 'data/labels.yaml'),
      `page:
  caption: "独自区分"
  values:
    canonical:   { text: "公式採用", tone: notice }
    provisional: { text: "仮設定 <unsafe>", tone: bogus_tone }
    idea:        { text: "構想", tone: muted, autolink: false, export: separate }
section:
  old: { match: [旧設定], text: "旧設定節", tone: muted, autolink: false, export: exclude }
inline:
  要検討: { tone: warning, list: true }
`,
      'utf-8'
    );

    // Custom messages.yaml (hiding header.notice.test, renaming reviewed_label and open_issues.title)
    fs.writeFileSync(
      path.join(dir, 'data/messages.yaml'),
      `header.notice.test:
  text: テスト公開モード (noindex)
  tone: hidden
article.infobox.reviewed_label: "確認メモ欄 <b>escaped</b>"
open_issues.title: "未解決タスク一覧"
`,
      'utf-8'
    );

    // Entity A: multi-label + unknown label + inline code/link/wikilink/footnote protection test
    const entADir = path.join(dir, 'data/entities/label_case_a');
    fs.mkdirSync(entADir, { recursive: true });
    fs.writeFileSync(
      path.join(entADir, 'meta.yaml'),
      `id: label_case_a
name: ラベル検証国A
labels: [canonical, provisional, undefined_lbl]
categories: [nations]
reviewed_by: hogehoge
reviewed_at: "2026-12-17"
`,
      'utf-8'
    );
    fs.writeFileSync(
      path.join(entADir, 'body.md'),
      `---
body_kind: article
---
## 本文テスト

通常文の [要検討: 変換対象] は変換される。
インラインコードの \`[要検討: コード内は非変換]\` と、リンクの [要検討](https://example.org) と、内部リンク [[要検討]] と、脚注 [^要検討] は変換しない。

\`\`\`markdown
[要検討: コードブロック内は非変換]
\`\`\`

[^要検討]: 脚注本文テスト

## 旧設定の補足

アルファニア共和国への自動リンクは旧設定節なので抑止される。
`,
      'utf-8'
    );

    // Entity B: status: 正史確定 WITHOUT labels/canon_level must NOT auto-infer canonical
    const entBDir = path.join(dir, 'data/entities/label_case_b');
    fs.mkdirSync(entBDir, { recursive: true });
    fs.writeFileSync(
      path.join(entBDir, 'meta.yaml'),
      `id: label_case_b
name: ステータス推測廃止検証
status: 正史確定
categories: [nations]
`,
      'utf-8'
    );

    const res = runNode(dir, 'scripts/compile-db.mjs');
    assert.equal(res.status, 0, res.stderr);
    const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    const warnText = db.warnings.join('\n');

    assert.match(warnText, /unknown tone "bogus_tone"/);
    assert.match(warnText, /undefined page label "undefined_lbl"/);

    const entA = db.entities.find((e) => e.id === 'label_case_a');
    assert.deepEqual(
      entA.resolved_labels.map((l) => [l.id, l.tone]),
      [
        ['canonical', 'notice'],
        ['provisional', 'default'],
        ['undefined_lbl', 'muted'],
      ]
    );

    // Exactly ONE inline label converted (the plain text one)
    const entAIssues = db.open_issues.filter((i) => i.entity_id === 'label_case_a');
    assert.equal(entAIssues.length, 1);
    assert.equal(entAIssues[0].detail, '変換対象');
    assert.ok(entA.body_html.includes('id="label-inline-1"'));
    assert.ok(!entA.body_html.includes('id="label-inline-2"'));
    assert.ok(entA.body_html.includes('<code>[要検討: コード内は非変換]</code>'));
    assert.ok(entA.body_html.includes('[要検討: コードブロック内は非変換]'));
    assert.match(entA.body_html, /<a href="https:\/\/example\.org"[^>]*>要検討<\/a>/);
    // Section label badge rendered and autolink suppressed under 旧設定の補足
    assert.ok(entA.body_html.includes('mw-section-label'));
    const oldSecIdx = entA.body_html.indexOf('旧設定の補足');
    assert.ok(oldSecIdx > 0);
    assert.ok(!entA.body_html.slice(oldSecIdx).includes('/wiki/alphania/'), 'autolink: false section must suppress links');

    // Entity B must have empty resolved_labels (no status === 正史確定 heuristic)
    const entB = db.entities.find((e) => e.id === 'label_case_b');
    assert.equal(entB.resolved_labels.length, 0);

    // Enable openIssues and run Astro build to verify messages, escaping, hidden notice, and /labels/
    const cfgPath = path.join(dir, 'site.config.mjs');
    fs.writeFileSync(
      cfgPath,
      fs.readFileSync(cfgPath, 'utf-8').replace('openIssues: false,', 'openIssues: true,'),
      'utf-8'
    );
    const comp2 = runNode(dir, 'scripts/compile-db.mjs');
    assert.equal(comp2.status, 0, comp2.stderr);

    const astroBin = path.join(dir, 'node_modules/astro/astro.js');
    execFileSync(process.execPath, [astroBin, 'build'], {
      cwd: dir,
      encoding: 'utf-8',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    });

    const entAHtml = fs.readFileSync(path.join(dir, 'dist/wiki/label_case_a/index.html'), 'utf-8');
    assert.ok(!entAHtml.includes('data-slot="header-notice"'), 'tone: hidden must omit header-notice');
    assert.ok(entAHtml.includes('確認メモ欄 &lt;b&gt;escaped&lt;/b&gt;'), 'Message HTML must be escaped');
    assert.ok(entAHtml.includes('仮設定 &lt;unsafe&gt;'), 'Label HTML must be escaped');
    assert.ok(fs.existsSync(path.join(dir, 'dist/labels/index.html')), '/labels/ should be generated when pages.labels=true');
    const openIssuesHtml = fs.readFileSync(path.join(dir, 'dist/open-issues/index.html'), 'utf-8');
    assert.ok(openIssuesHtml.includes('未解決タスク一覧'));

    // Now delete data/labels.yaml and data/messages.yaml and set pages.labels: false
    // -> compiles cleanly with no label warnings, uses generic open_issues defaults, and writes generic Step Summary without hardcoded keywords
    fs.unlinkSync(path.join(dir, 'data/labels.yaml'));
    if (fs.existsSync(path.join(dir, 'data/messages.yaml'))) {
      fs.unlinkSync(path.join(dir, 'data/messages.yaml'));
    }
    fs.writeFileSync(
      cfgPath,
      fs.readFileSync(cfgPath, 'utf-8').replace('labels: true,', 'labels: false,'),
      'utf-8'
    );
    const stepSummaryNoLabels = path.join(dir, 'step-summary-no-labels.md');
    const compNoLabels = runNode(dir, 'scripts/compile-db.mjs', [], { GITHUB_STEP_SUMMARY: stepSummaryNoLabels });
    assert.equal(compNoLabels.status, 0, compNoLabels.stderr);
    const dbNoLabels = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    assert.ok(!dbNoLabels.warnings.some((w) => w.includes('undefined page label')), 'No undefined label warnings when labels.yaml is absent');
    assert.equal(dbNoLabels.entities.find((e) => e.id === 'alphania').resolved_labels.length, 0);
    assert.equal(dbNoLabels.messages['open_issues.title'].text, '文中ラベルの一覧');
    assert.equal(dbNoLabels.messages['open_issues.nav_label'].text, '文中ラベル一覧');
    const noLabelsSummaryText = fs.readFileSync(stepSummaryNoLabels, 'utf-8');
    assert.match(noLabelsSummaryText, /- \*\*Listed inline labels\*\*: 0/);
    assert.ok(!noLabelsSummaryText.includes('Listed inline labels (`[要検討]`'), 'Step Summary heading must not hardcode [要検討] when labels.yaml is absent');

    execFileSync(process.execPath, [astroBin, 'build'], {
      cwd: dir,
      encoding: 'utf-8',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    });
    assert.ok(!fs.existsSync(path.join(dir, 'dist/labels/index.html')), '/labels/ must NOT be generated when pages.labels=false');
    const genericOpenIssuesHtml = fs.readFileSync(path.join(dir, 'dist/open-issues/index.html'), 'utf-8');
    assert.ok(genericOpenIssuesHtml.includes('文中ラベルの一覧'));
  } finally {
    cleanupDir(dir);
  }
});

test('10. Vocabularies, Per-Type Infobox, LLM Bundles (export main/separate/exclude + CLI), and WBK_DATA_DIR / WBK_SITE_CONFIG overrides', () => {
  const dir = createIsolatedCopy();
  const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbk-ext-'));
  try {
    // 1. Add data/vocabularies.yaml with intentional mismatch on betaland type/region
    fs.writeFileSync(
      path.join(dir, 'data/vocabularies.yaml'),
      `type: [country, continent, landform, sea, person]
region: [北部大陸]
`,
      'utf-8'
    );

    // 2. Customize data/infobox.yaml for person type and add a person entity with custom fields + export test entities
    fs.writeFileSync(
      path.join(dir, 'data/infobox.yaml'),
      `default:
  - { key: region, label: 地域 }
  - { key: era, label: 時代 }
types:
  person:
    - { key: birth_year, label: 生年, unit: 年 }
    - { key: affiliation, label: 所属機関 }
`,
      'utf-8'
    );

    const pDir = path.join(dir, 'data/entities/custom_person');
    fs.mkdirSync(pDir, { recursive: true });
    fs.writeFileSync(
      path.join(pDir, 'meta.yaml'),
      `id: custom_person
type: person
name: カスタム人物
region: 北部大陸
birth_year: 1984
affiliation: 中央研究院
labels: [canonical]
categories: [figures]
extra_infobox:
  特記事項: 併用フィールド確認
`,
      'utf-8'
    );
    fs.writeFileSync(
      path.join(pDir, 'body.md'),
      `---
body_kind: article
---
## 経歴

メイン出力に含まれる経歴テキスト。

## 未確定の噂

セパレート出力に分離される噂テキスト。

## 旧設定メモ

除外されるべき旧設定テキスト。
`,
      'utf-8'
    );

    // Add a separate-page entity and an exclude-page entity
    const ideaEntDir = path.join(dir, 'data/entities/bundle_idea_page');
    fs.mkdirSync(ideaEntDir, { recursive: true });
    fs.writeFileSync(
      path.join(ideaEntDir, 'meta.yaml'),
      `id: bundle_idea_page
type: country
name: 分離構想国
region: 北部大陸
labels: [idea]
categories: [nations]
`,
      'utf-8'
    );
    fs.writeFileSync(
      path.join(ideaEntDir, 'body.md'),
      `---\nbody_kind: article\n---\n## 構想\n\n分離ページ本文。\n`,
      'utf-8'
    );

    const depEntDir = path.join(dir, 'data/entities/bundle_deprecated_page');
    fs.mkdirSync(depEntDir, { recursive: true });
    fs.writeFileSync(
      path.join(depEntDir, 'meta.yaml'),
      `id: bundle_deprecated_page
type: country
name: 除外旧国家
region: 北部大陸
labels: [deprecated]
categories: [nations]
`,
      'utf-8'
    );
    fs.writeFileSync(
      path.join(depEntDir, 'body.md'),
      `---\nbody_kind: article\n---\n## 旧概要\n\n除外ページ本文。\n`,
      'utf-8'
    );

    const res = runNode(dir, 'scripts/compile-db.mjs');
    assert.equal(res.status, 0, res.stderr);
    const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));

    // Vocabulary warnings emitted for entities outside [北部大陸]
    assert.ok(db.warnings.some((w) => w.includes('is not in data/vocabularies.yaml')));

    // Per-type Infobox rows generated for custom_person
    const cp = db.entities.find((e) => e.id === 'custom_person');
    assert.deepEqual(
      cp.infobox_rows.map((r) => [r.label, r.formatted]),
      [
        ['生年', '1984年'],
        ['所属機関', '中央研究院'],
      ]
    );
    assert.equal(cp.extra_infobox['特記事項'], '併用フィールド確認');

    // Verify public/bundles/ export filtering
    const allMain = fs.readFileSync(path.join(dir, 'public/bundles/all-main.md'), 'utf-8');
    const allSep = fs.readFileSync(path.join(dir, 'public/bundles/all-separate.md'), 'utf-8');
    const bundleIdx = JSON.parse(fs.readFileSync(path.join(dir, 'public/bundles/index.json'), 'utf-8'));

    assert.ok(allMain.includes('メイン出力に含まれる経歴テキスト'));
    assert.ok(!allMain.includes('セパレート出力に分離される噂テキスト'), 'separate section must not appear in all-main.md');
    assert.ok(!allMain.includes('除外されるべき旧設定テキスト'), 'exclude section must not appear in all-main.md');
    assert.ok(!allMain.includes('分離ページ本文'), 'separate page must not appear in all-main.md');
    assert.ok(!allMain.includes('除外ページ本文'), 'exclude page must not appear in all-main.md');

    assert.ok(allSep.includes('セパレート出力に分離される噂テキスト'), 'separate section must appear in all-separate.md');
    assert.ok(allSep.includes('分離ページ本文'), 'separate page must appear in all-separate.md');
    assert.ok(!allSep.includes('除外されるべき旧設定テキスト'), 'exclude section must not appear in all-separate.md');
    assert.ok(!allSep.includes('除外ページ本文'), 'exclude page must not appear in all-separate.md');

    assert.ok(bundleIdx.files.some((f) => f.path.startsWith('bundles/by-region/')));
    const personBundle = bundleIdx.files.find((f) => f.path === 'bundles/by-type/person.md');
    assert.ok(personBundle);
    const personMd = fs.readFileSync(path.join(dir, 'public', personBundle.path), 'utf-8');
    assert.ok(personMd.includes('カスタム人物'));

    // Standalone CLI run of scripts/export-bundles.mjs
    const cliBundle = runNode(dir, 'scripts/export-bundles.mjs');
    assert.equal(cliBundle.status, 0, cliBundle.stderr);

    // 3. Test WBK_DATA_DIR & WBK_SITE_CONFIG pointing to a completely separate external directory
    const extData = path.join(extDir, 'my-world-data');
    fs.mkdirSync(path.join(extData, 'entities/ext_world_one'), { recursive: true });
    fs.writeFileSync(path.join(extData, 'categories.md'), '- 外部世界 [id: ext_cat]\n', 'utf-8');
    fs.writeFileSync(path.join(extData, 'stubs.yaml'), 'stubs: []\n', 'utf-8');
    fs.writeFileSync(path.join(extData, 'authors.yaml'), 'authors: []\n', 'utf-8');
    fs.writeFileSync(path.join(extData, 'interwiki.yaml'), 'prefixes: {}\n', 'utf-8');
    fs.writeFileSync(
      path.join(extData, 'entities/ext_world_one/meta.yaml'),
      `id: ext_world_one\ntype: country\nname: 外部差し替え国家\ncategories: [ext_cat]\n`,
      'utf-8'
    );
    fs.writeFileSync(
      path.join(extData, 'entities/ext_world_one/body.md'),
      `---\nbody_kind: article\n---\n## 概要\n\n環境変数で差し替えた外部世界の本文です。\n`,
      'utf-8'
    );

    const extCfgPath = path.join(extDir, 'ext.site.config.mjs');
    fs.writeFileSync(
      extCfgPath,
      `export const siteConfig = {
  siteName: '外部世界テストWiki',
  siteSubtitle: 'WBK_SITE_CONFIG 差し替え検証',
  noindexTestMode: true,
  siteUrl: 'https://ext.example.org',
  basePath: '',
  pages: { labels: false, openIssues: false },
};
export default siteConfig;
`,
      'utf-8'
    );

    const envOverride = { WBK_DATA_DIR: extData, WBK_SITE_CONFIG: extCfgPath };
    const extComp = runNode(dir, 'scripts/compile-db.mjs', ['--strict'], envOverride);
    assert.equal(extComp.status, 0, extComp.stderr || extComp.stdout);

    const astroBin = path.join(dir, 'node_modules/astro/astro.js');
    const extBuild = execFileSync(process.execPath, [astroBin, 'build'], {
      cwd: dir,
      encoding: 'utf-8',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ...envOverride },
    });
    assert.match(extBuild, /Complete!/);

    const extIndex = fs.readFileSync(path.join(dir, 'dist/index.html'), 'utf-8');
    assert.ok(extIndex.includes('外部世界テストWiki'));
    const extWiki = fs.readFileSync(path.join(dir, 'dist/wiki/ext_world_one/index.html'), 'utf-8');
    assert.ok(extWiki.includes('外部差し替え国家'));
    assert.ok(!fs.existsSync(path.join(dir, 'dist/wiki/alphania/index.html')), 'Original dummy world entity must not leak into external build');
  } finally {
    cleanupDir(dir);
    cleanupDir(extDir);
  }
});

test('11. LLM Bundles: section export applies to ##/### only, and footnotes stay distinct across entities', () => {
  const dir = createIsolatedCopy();
  const world = fs.mkdtempSync(path.join(os.tmpdir(), 'wbk-bundle-'));
  try {
    const writeEntity = (id, name, body) => {
      fs.mkdirSync(path.join(world, 'entities', id), { recursive: true });
      fs.writeFileSync(path.join(world, 'entities', id, 'meta.yaml'), `id: ${id}\nname: ${name}\ntype: country\n`, 'utf-8');
      fs.writeFileSync(path.join(world, 'entities', id, 'body.md'), `---\nbody_kind: article\n---\n${body}`, 'utf-8');
    };
    writeEntity('land_a', '甲国', '## 概要\n甲の本文[^1]、再掲[^1]。未定義[^zz]。\n\n[^1]: 甲の出典\n');
    writeEntity(
      'land_b',
      '乙国',
      [
        '## 概要',
        '乙の本文[^1]。',
        '#### 旧設定の扱い',
        '小見出し配下の現行文。',
        '### 旧設定',
        '除外される文。',
        '#### 補足',
        '除外節の小見出し配下の文。',
        '### 現在',
        '現在の文。',
        '',
        '[^1]: 乙の出典',
        '',
      ].join('\n')
    );
    fs.writeFileSync(
      path.join(world, 'labels.yaml'),
      'section:\n  old: { match: [旧設定], text: 旧設定, autolink: false, export: exclude }\n',
      'utf-8'
    );

    const res = runNode(dir, 'scripts/compile-db.mjs', [], { WBK_DATA_DIR: world });
    assert.equal(res.status, 0, res.stderr || res.stdout);

    for (const rel of ['all-main.md', 'by-type/country.md']) {
      const md = fs.readFileSync(path.join(dir, 'public/bundles', rel), 'utf-8');
      // Section labels are defined for ## / ### headings only (guides/LABELS_AND_MESSAGES_CARD.md)
      assert.ok(md.includes('小見出し配下の現行文。'), `${rel}: #### headings must not trigger section export`);
      assert.ok(!md.includes('除外される文。'), `${rel}: ### excluded section must be dropped`);
      assert.ok(!md.includes('除外節の小見出し配下の文。'), `${rel}: #### inside an excluded section stays excluded`);
      assert.ok(md.includes('現在の文。'), `${rel}: next ### section must resume main output`);

      assert.ok(md.includes('甲の本文[^land_a-1]、再掲[^land_a-1]。未定義[^zz]。'));
      assert.ok(md.includes('[^land_a-1]: 甲の出典'));
      assert.ok(md.includes('乙の本文[^land_b-1]。'));
      assert.ok(md.includes('[^land_b-1]: 乙の出典'));
      const defs = md.match(/^\[\^[^\]]+\]:/gm) || [];
      assert.equal(new Set(defs).size, defs.length, `${rel}: footnote definitions must be unique`);
    }

    // Source text exposed through JSON stays verbatim
    const api = JSON.parse(fs.readFileSync(path.join(dir, 'public/api/wiki/land_a.json'), 'utf-8'));
    assert.ok(api.layers.human_body.content_md.includes('[^1]: 甲の出典'));
  } finally {
    cleanupDir(dir);
    cleanupDir(world);
  }
});

test('12. LLM Bundles: footnote definitions follow the sections that use them', () => {
  const dir = createIsolatedCopy();
  const world = fs.mkdtempSync(path.join(os.tmpdir(), 'wbk-fn-'));
  try {
    const writeEntity = (id, lines) => {
      fs.mkdirSync(path.join(world, 'entities', id), { recursive: true });
      fs.writeFileSync(path.join(world, 'entities', id, 'meta.yaml'), `id: ${id}\nname: ${id}\n`, 'utf-8');
      fs.writeFileSync(path.join(world, 'entities', id, 'body.md'), ['---', 'body_kind: article', '---', ...lines, ''].join('\n'), 'utf-8');
    };
    const defs = ['', '[^1]: 現行の出典', '[^2]: 案の出典', '[^3]: 旧設定の出典', '[^c]: 共通の出典'];
    const main = ['## 概要', '現行[^1]、共通[^c]。'];
    const idea = ['## 未確定', '案[^2]、共通[^c]。'];
    const old = ['## 旧設定', '旧[^3]。'];
    writeEntity('main_last', [...old, ...idea, ...main, ...defs]);
    writeEntity('idea_last', [...main, ...old, ...idea, ...defs]);
    writeEntity('old_last', [...main, ...idea, ...old, ...defs]);
    writeEntity('unsplit', ['## 概要', '冒頭[^1]。', '', '[^1]: 途中に置いた出典', '', '続きの文。']);
    fs.writeFileSync(
      path.join(world, 'labels.yaml'),
      'section:\n  old: { match: [旧設定], export: exclude }\n  idea: { match: [未確定], export: separate }\n',
      'utf-8'
    );

    const res = runNode(dir, 'scripts/compile-db.mjs', ['--strict'], { WBK_DATA_DIR: world });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const allMain = fs.readFileSync(path.join(dir, 'public/bundles/all-main.md'), 'utf-8');
    const allSep = fs.readFileSync(path.join(dir, 'public/bundles/all-separate.md'), 'utf-8');
    const count = (text, needle) => text.split(needle).length - 1;

    for (const id of ['main_last', 'idea_last', 'old_last']) {
      assert.equal(count(allMain, `[^${id}-1]: 現行の出典`), 1, `${id}: main keeps its source`);
      assert.equal(count(allMain, `[^${id}-c]: 共通の出典`), 1, `${id}: main keeps the shared source`);
      assert.equal(count(allSep, `[^${id}-2]: 案の出典`), 1, `${id}: separate keeps its source`);
      assert.equal(count(allSep, `[^${id}-c]: 共通の出典`), 1, `${id}: separate keeps the shared source`);
      assert.ok(!allMain.includes(`[^${id}-2]`), `${id}: main must not carry sources of separated sections`);
      assert.ok(!allSep.includes(`[^${id}-1]`), `${id}: separate must not carry sources of main sections`);
    }
    assert.ok(!allMain.includes('旧設定の出典') && !allSep.includes('旧設定の出典'), 'sources used only in excluded sections are dropped');
    assert.ok(allMain.includes('冒頭[^unsplit-1]。\n\n[^unsplit-1]: 途中に置いた出典\n\n続きの文。'), 'unsplit bodies keep their layout');
  } finally {
    cleanupDir(dir);
    cleanupDir(world);
  }
});

test('13. LLM Bundles: footnote syntax inside code stays verbatim, and sources cited by other sources are kept', () => {
  const dir = createIsolatedCopy();
  const world = fs.mkdtempSync(path.join(os.tmpdir(), 'wbk-fncode-'));
  try {
    const writeEntity = (id, lines) => {
      fs.mkdirSync(path.join(world, 'entities', id), { recursive: true });
      fs.writeFileSync(path.join(world, 'entities', id, 'meta.yaml'), `id: ${id}\nname: ${id}\n`, 'utf-8');
      fs.writeFileSync(path.join(world, 'entities', id, 'body.md'), ['---', 'body_kind: article', '---', ...lines, ''].join('\n'), 'utf-8');
    };
    const example = ['書き方は `[^1]`。', '', '```', '[^1]: コード例の定義', '```'];
    const source = ['', '[^1]: 本物の出典'];
    writeEntity('code_split', ['## 概要', '本文[^1]。', ...example, '## 旧設定', '旧。', ...source]);
    writeEntity('code_plain', ['## 概要', '本文[^1]。', ...example, ...source]);
    writeEntity('nested', ['## 概要', '本文[^1]。', '## 旧設定', '旧。', '', '[^1]: 親の出典。[^2]も参照', '[^2]: 孫の出典']);
    fs.writeFileSync(path.join(world, 'labels.yaml'), 'section:\n  old: { match: [旧設定], export: exclude }\n', 'utf-8');

    const res = runNode(dir, 'scripts/compile-db.mjs', [], { WBK_DATA_DIR: world });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const allMain = fs.readFileSync(path.join(dir, 'public/bundles/all-main.md'), 'utf-8');

    for (const id of ['code_split', 'code_plain']) {
      assert.ok(
        allMain.includes(`本文[^${id}-1]。\n${example.join('\n')}`),
        `${id}: footnote syntax shown inside code must stay verbatim`
      );
      assert.equal(allMain.split(`[^${id}-1]: 本物の出典`).length - 1, 1, `${id}: the real source is kept once`);
    }
    assert.ok(allMain.includes('[^nested-1]: 親の出典。[^nested-2]も参照\n[^nested-2]: 孫の出典'), 'sources cited by other sources are kept');
  } finally {
    cleanupDir(dir);
    cleanupDir(world);
  }
});

/** Build a tiny external world for WBK_DATA_DIR. `entities` maps id -> { meta, body }. */
function writeWorld(entities, files = {}) {
  const world = fs.mkdtempSync(path.join(os.tmpdir(), 'wbk-world-'));
  for (const [id, { meta, body }] of Object.entries(entities)) {
    fs.mkdirSync(path.join(world, 'entities', id), { recursive: true });
    fs.writeFileSync(path.join(world, 'entities', id, 'meta.yaml'), `id: ${id}\n${meta}\n`, 'utf-8');
    if (body) {
      fs.writeFileSync(path.join(world, 'entities', id, 'body.md'), `---\nbody_kind: article\n---\n${body}\n`, 'utf-8');
    }
  }
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(world, name), text, 'utf-8');
  return world;
}

/** Links to pages must end with "/": without it, static hosts answer with a redirect first. */
function assertTrailingSlashes(dir) {
  const dist = path.join(dir, 'dist');
  const found = fs.readdirSync(dist, { recursive: true }).map(String).filter((f) => /\.(html|xml|json|txt)$/.test(f)).flatMap((f) =>
    // JSON also holds the source of the articles, which stays as written
    [...(fs.readFileSync(path.join(dist, f), 'utf-8').match(f.endsWith('.json') ? /"url": ?"[^"]*"/g : /[^]+/g) || []).join('\n').matchAll(/(?<!\/api)\/(?:wiki|categories|authors|image)\/[^\s"'<>()?#/]+(?=["'<)\s?#])/g)].map((m) => `${f}: ${m[0]}`)
  );
  assert.deepEqual(found, [], 'links to pages without a trailing slash');
}

function compileWorld(dir, world) {
  const res = runNode(dir, 'scripts/compile-db.mjs', [], { WBK_DATA_DIR: world });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
  return { db, get: (id) => db.entities.find((e) => e.id === id), warnings: db.warnings.join('\n') };
}

test('14. Namespaces: red links offer same-named pages from every fallback namespace, and articles take priority', () => {
  const dir = createIsolatedCopy();
  const worlds = [];
  const compile = (entities, files) => {
    const world = writeWorld(entities, files);
    worlds.push(world);
    return compileWorld(dir, world);
  };
  try {
    const entities = {
      both: { meta: 'name: 両方国', body: '記事。' },
      'db-both': { meta: 'name: 両方国\nnamespace: db', body: '項目。' },
      'db-only': { meta: 'name: 項目国\nnamespace: db\naliases: [項目国の別名]', body: '自分は [[項目国]]。' },
      'idea-only': { meta: 'name: 項目国\nnamespace: idea', body: '案。' },
      'memo-only': { meta: 'name: メモ国\nnamespace: memo', body: 'メモ。' },
      'db-stub': { meta: 'name: 登録語\nnamespace: db', body: '項目。' },
      p_article: { meta: 'name: P1', body: '[[両方国]] と [[データベース:両方国]]。' },
      p_only: { meta: 'name: P2', body: '[[項目国]]、[[項目国|表示]]、[[項目国の別名]]。' },
      p_alias: { meta: 'name: P3', body: '[[項目国の別名]]' },
      p_none: { meta: 'name: P4', body: '[[どこにもない国]] [[データベース:どこにもない国]] [[案:両方国]] [[メモ国]]' },
      p_direct: { meta: 'name: P5', body: '[[db:項目国]] [[db:項目国の別名|別名]] [[memo:メモ国]]' },
      p_plain: { meta: 'name: P6', body: '項目国と項目国の別名と登録語。' },
      p_stub: { meta: 'name: P7', body: '## [[登録語の略]]\n\n[[登録語]]' },
      p_note: { meta: 'name: P8', body: '本文[^1]。\n\n[^1]: 出典は [[項目国]]' },
    };
    const stubs = 'stubs:\n  - { id: stub_word, name: 登録語, aliases: [登録語の略] }\n';
    const namespaces = (dbName) => `namespaces:
  - { id: db, name: ${dbName}, mark: DB, fallback: true }
  - { id: idea, name: 案, fallback: true }
  - { id: memo, name: メモ }
`;
    const { get, warnings } = compile(entities, { 'namespaces.yaml': namespaces('データベース'), 'stubs.yaml': stubs });
    const html = (id) => get(id).body_html;
    const count = (text, part) => text.split(part).length - 1;

    assert.equal(get('db-only').name, 'データベース:項目国');
    assert.equal(get('db-only').base_name, '項目国');

    // An article exists: plain link only. The prefixed form still reaches the namespaced page
    assert.ok(html('p_article').includes('/wiki/both/">両方国</a> と <a'));
    assert.ok(html('p_article').includes('/wiki/db-both/">データベース:両方国</a>'));
    assert.ok(!html('p_article').includes('stub-link'));

    // No article: every link is red, and both namespaces are offered once, in the configured order
    assert.equal(count(html('p_only'), 'class="stub-link"'), 3);
    assert.match(html('p_only'), /<sup class="mw-ns-marks"><a [^>]*\/wiki\/db-only\/"[^>]*>［DB］<\/a><a [^>]*\/wiki\/idea-only\/"[^>]*>［案］<\/a><\/sup>/);
    assert.equal(count(html('p_only'), 'mw-ns-marks'), 1);
    assert.ok(html('p_alias').includes('［DB］') && !html('p_alias').includes('［案］'));

    // Nothing to offer: unknown name, a prefixed name without a page, and `fallback` not enabled
    assert.equal(count(html('p_none'), 'class="stub-link"'), 4);
    assert.ok(!html('p_none').includes('mw-ns-marks'));
    assert.ok(html('db-only').includes('［案］') && !html('db-only').includes('［DB］'), 'a page must not offer itself');

    assert.ok(html('p_direct').includes('/wiki/db-only/">データベース:項目国</a>'));
    assert.ok(html('p_direct').includes('/wiki/db-only/">別名</a>'));
    assert.ok(html('p_direct').includes('/wiki/memo-only/">メモ:メモ国</a>'));

    // Plain text never links to a namespaced page by its bare name, but registered stubs offer it
    assert.equal(count(html('p_plain'), '<a '), 2);
    assert.ok(html('p_plain').includes('/stubs/#stub_word') && html('p_plain').includes('/wiki/db-stub/"'));
    assert.equal(count(html('p_stub'), 'mw-ns-marks'), 1);
    assert.equal(get('p_stub').toc[0].text, '登録語の略', 'marks must not appear in the table of contents');
    assert.ok(get('p_note').footnotes[0].html.includes('［DB］'));

    const backlinks = get('db-only').body_backlinks.map((b) => b.id);
    for (const id of ['p_only', 'p_alias', 'p_direct', 'p_note']) assert.ok(backlinks.includes(id), `backlink from ${id}`);
    assert.ok(!backlinks.includes('p_plain'));

    // A name that a namespace knows is not reported as unresolved; unknown names still are
    assert.ok(!warnings.includes('[[項目国]]'));
    assert.match(warnings, /"p_none" contains unresolved explicit link "\[\[どこにもない国\]\]"/);

    // Renaming the namespace keeps [[db:...]] working
    const renamed = compile(entities, { 'namespaces.yaml': namespaces('資料'), 'stubs.yaml': stubs });
    assert.ok(renamed.get('p_direct').body_html.includes('/wiki/db-only/">資料:項目国</a>'));

    // Without namespaces.yaml nothing is offered, and the leftover `namespace` field is reported
    const without = compile({ a: { meta: 'name: A', body: '[[B国]]' }, b: { meta: 'name: B\nnamespace: db', body: 'b' } });
    assert.ok(!without.get('a').body_html.includes('mw-ns-marks'));
    assert.equal(without.get('b').name, 'B');
    assert.match(without.warnings, /"b" uses undefined namespace "db"/);

    const invalid = compile({ a: { meta: 'name: A', body: 'a' } }, {
      'interwiki.yaml': 'prefixes:\n  wp: { name: W, url: "https://example.org/$1" }\n',
      'namespaces.yaml': 'namespaces:\n  - { id: wp, name: 甲 }\n  - { id: x, name: 甲 }\n  - { id: "a:b", name: 乙 }\n',
    });
    assert.match(invalid.warnings, /"wp" is also a prefix in data\/interwiki\.yaml/);
    assert.match(invalid.warnings, /"甲" is already used by another namespace/);
    assert.match(invalid.warnings, /namespaces\[2\]: "id" and "name" are required/);
  } finally {
    cleanupDir(dir);
    worlds.forEach(cleanupDir);
  }
});

test('15. Markdown source: code stays verbatim, links in footnotes, Japanese bold and URLs, table class, infobox without config', () => {
  const dir = createIsolatedCopy();
  let world;
  try {
    world = writeWorld({
      target: { meta: 'name: ガンマ国\nregion: 北方地域', body: '本文。' },
      page: {
        meta: 'name: P',
        body: `書き方は \`[[ガンマ国]]\` と \`[^1]\`。本文[^1]。閉じない \` 記号。

[[ガンマ国|本物のリンク]] と別の \` 記号。

\`\`\`\`
[[ガンマ国]] [^1]
\`\`\`
[^1]: コード例の定義
\`\`\`\`

共和国**「第二共和国」**として、**普通の太字**と***両方***と \`**「コード」**\`。

https://example.com/a_(b)を参照。（https://example.com/c）と https://example.com/d[^2]。[表示](https://example.com/日本)

| A | B |
| :--- | :--- |
| [[ガンマ国]] | 2 |

<table><tr><td>生のHTML</td></tr></table>

[^1]: 出典は [[ガンマ国]] と \`[[ガンマ国]]\`
[^2]: 二つ目`,
      },
    });
    const { get, warnings } = compileWorld(dir, world);
    const page = get('page');
    const html = page.body_html;

    assert.ok(html.includes('<code>[[ガンマ国]]</code> と <code>[^1]</code>'));
    assert.ok(html.includes('[[ガンマ国]] [^1]\n```\n[^1]: コード例の定義'), 'a longer fence contains shorter ones');
    assert.ok(html.includes('/wiki/target/">本物のリンク</a>'), 'stray backticks in different paragraphs are not code');
    assert.ok(!html.includes('WBKCODE') && !html.includes('WBKTOKEN'));

    const note = page.footnotes[0];
    assert.match(note.html, /^出典は <a class="wiki-link" href="[^"]*\/wiki\/target\/">ガンマ国<\/a> と <code>\[\[ガンマ国\]\]<\/code>$/);
    assert.equal(note.text, '出典は [[ガンマ国]] と `[[ガンマ国]]`');

    assert.ok(html.includes('共和国<strong>「第二共和国」</strong>として、<strong>普通の太字</strong>'));
    assert.ok(html.includes('<em><strong>両方</strong></em>') && html.includes('<code>**「コード」**</code>'));

    assert.match(html, /<a href="https:\/\/example\.com\/a_\(b\)"[^>]*>https:\/\/example\.com\/a_\(b\)<\/a>を参照/);
    assert.match(html, /（<a href="https:\/\/example\.com\/c"[^>]*>https:\/\/example\.com\/c<\/a>）/);
    assert.match(html, /<a href="https:\/\/example\.com\/d"[^>]*>https:\/\/example\.com\/d<\/a><sup class="fn-ref"/);
    assert.match(html, /<a href="https:\/\/example\.com\/(日本|%E6%97%A5%E6%9C%AC)"[^>]*>表示<\/a>/);

    assert.match(html, /<table class="wikitable">\s*<thead>/);
    assert.match(html, /<table>\s*(<tbody>)?<tr><td>生のHTML/, 'author-written HTML tables are left alone');

    // No infobox.yaml: built-in fields without a unit must not print "undefined"
    assert.equal(get('target').infobox_rows.find((r) => r.key === 'region').formatted, '北方地域');
    assert.equal(warnings, '');
  } finally {
    cleanupDir(dir);
    if (world) cleanupDir(world);
  }
});

test('16. UI wording: every key in DEFAULT_MESSAGES reaches the output, parts can be hidden, and edit history roles', async () => {
  const dir = createIsolatedCopy();
  const worlds = [];
  const outputOf = (sub) =>
    fs
      .readdirSync(path.join(dir, sub), { recursive: true })
      .map(String)
      .filter((f) => /\.(html|txt|md|xml)$/.test(f))
      .map((f) => fs.readFileSync(path.join(dir, sub, f), 'utf-8'))
      .join('\n');
  const build = (dataDir, configText) => {
    fs.writeFileSync(path.join(dir, 'test.config.mjs'), `export const siteConfig = { siteName: 'T', ${configText} };\n`, 'utf-8');
    const env = { WBK_DATA_DIR: dataDir, WBK_SITE_CONFIG: path.join(dir, 'test.config.mjs') };
    for (const [script, args] of [['scripts/compile-db.mjs', []], ['node_modules/astro/astro.js', ['build']]]) {
      const res = runNode(dir, script, args, env);
      assert.equal(res.status, 0, res.stderr || res.stdout);
    }
    return outputOf('dist');
  };
  try {
    const { DEFAULT_MESSAGES } = await import('../scripts/labels-and-messages.mjs');

    // 1) Replace every wording with its own key, and look for all of them in the built site
    const all = writeWorld({
      full: {
        meta: `name: F
aliases: [別名]
last_major_edit: "2026-01-02"
primary_author: someone
reviewed_by: someone
activity_status: active
contributors: [{ author: someone }]
ideas: [{ text: 案 }]
deprecated_notes: [{ text: 旧 }]
edit_history: [{ date: "2026-01-02", editor: someone, recorded_by: helper, summary: 更新 }]`,
        body: '本文[^1] と [[S]] [要検討: 確認]\n\n[^1]: 注',
      },
      sub: { meta: 'name: S\nparent_id: full\ncategories: [c]' },
      sheet: { meta: 'name: D', body: '項目' },
    }, {
      'categories.md': '- C [id: c, main: full]\n  - D [id: d]\n',
      'namespaces.yaml': 'namespaces: [{ id: project, content: false }]\n',
      'labels.yaml': 'inline:\n  要検討: { list: true }\n',
      'messages.yaml': Object.keys(DEFAULT_MESSAGES).map((k) => `${k}: "<<${k}>>"`).join('\n'),
    });
    worlds.push(all);
    fs.writeFileSync(path.join(all, 'entities/sheet/body.md'), '---\nbody_kind: factsheet\n---\n項目\n', 'utf-8');
    fs.writeFileSync(path.join(all, 'entities/full/ai_summary.md'), '要約\n', 'utf-8');
    fs.mkdirSync(path.join(all, 'media'));
    fs.writeFileSync(path.join(all, 'media/a.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>', 'utf-8');
    let html = build(all, "noindexTestMode: true, repositoryUrl: 'https://example.org/r', pages: { openIssues: true, images: true }, homepage: { showSearch: true, groupBy: 'region' }, database: { fullTextSearch: true }");
    const missing = Object.keys(DEFAULT_MESSAGES).filter(
      (k) => !['header.notice.public', 'media.empty'].includes(k) && !html.includes(`&lt;&lt;${k}&gt;&gt;`) && !html.includes(`<<${k}>>`)
    );
    assert.deepEqual(missing, [], 'defined but not shown anywhere');
    assertTrailingSlashes(dir);

    // 2) Hidden parts, renamed body kind, roles
    const small = writeWorld({
      a: {
        meta: `name: A
region: 北
era: 古代
categories: [c]
edit_history:
  - { date: "2026-01-03", role: 寄稿者, editor: 甲, summary: 執筆 }
  - { date: "2026-01-02", editor: 乙, summary: 修正 }`,
        body: '本文',
      },
    }, {
      'messages.yaml': `body_kind.article: 読みもの
article.edit_history.default_role: 更新者
database.fields.type: 分類
database.count: "{total}件中 {shown}件"
media.subtitle: 画像は{count}枚
${['home.intro', 'home.articles.heading', 'home.guide.heading', 'article.infobox.id_label', 'database.fields.body_kind', 'database.fields.era', 'database.fields.attributes', 'database.fields.page_label', 'media.columns.file', 'media.columns.history', 'categories.subtitle', 'categories.id_label', 'categories.report_note', 'category.no_children'].map((k) => `${k}: { tone: hidden }`).join('\n')}`,
      'categories.md': '- C [id: c]\n',
    });
    worlds.push(small);
    fs.mkdirSync(path.join(small, 'media'));
    fs.writeFileSync(path.join(small, 'media/b.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>', 'utf-8');
    html = build(small, "noindexTestMode: false, homepage: { showStatistics: false }, article: { showEmptySections: false, showDataLinks: false }");
    assert.ok(html.includes('公開モード'));
    assert.ok(html.includes('寄稿者: 甲 — 執筆'), 'role of an entry');
    assert.ok(html.includes('更新者: 乙 — 修正'), 'default role');
    assert.ok(html.includes('読みもの'));
    for (const gone of ['Wiki記事（完成品）</option>', '動作サンプルです', '優先表示・正本', 'AI向け案内', 'ID / 種別', '追加情報・設定履歴', 'この項目に言及しているページ', 'このページの構造化JSON', 'CC BY-SA', 'data-slot="license"']) {
      assert.ok(!html.includes(gone), `still shown: ${gone}`);
    }
    const page = (p) => fs.readFileSync(path.join(dir, 'dist', p, 'index.html'), 'utf-8').split('<main')[1];
    const headings = (p) => [...page(p).matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    assert.deepEqual(headings('db'), ['名称', '分類', '地域'], 'hidden columns of /db/');
    assert.equal(page('db').match(/<tr data-search[\s\S]*?<\/tr>/)[0].match(/<td/g).length, 3, 'cells follow the columns');
    assert.ok(page('db').includes('分類：すべて') && page('db').includes('1件中 1件'));
    assert.deepEqual(headings('media'), ['プレビュー', 'タイトル・説明', '作者・投稿者・ライセンス・出典', '使用しているページ'], 'hidden columns of /media/');
    assert.ok(page('media').includes('画像は1枚') && page('media').includes('b.svg') && !page('media').includes('data/media/'));
    assert.ok(page('categories').includes('（所属 1件）') && !/data\/categories\.md|<code>c<\/code>/.test(page('categories')));
    assert.ok(!/カテゴリID|下位カテゴリ/.test(page('categories/c')));
  } finally {
    cleanupDir(dir);
    worlds.forEach(cleanupDir);
  }
});

test('17. Licenses: freely named entries in data/licenses.yaml, the default, undefined names, and no built-in license', () => {
  const dir = createIsolatedCopy();
  const worlds = [];
  try {
    const licenses = `default: まだ決めてない
licenses:
  まだ決めてない:
    text: ここに表示されます。
  記事 その1:
    text: "この記事は {license} で公開。<b>"
    name: CC BY 4.0
    url: https://example.org/by
  リンクだけ: { url: "https://example.org/x" }
  何も出さない:
  危険: { text: "{license}", url: "javascript:alert(1)" }
`;
    const world = writeWorld({
      plain: { meta: 'name: A', body: 'a' },
      article: { meta: 'name: B\nlicense: 記事 その1', body: 'b' },
      link: { meta: 'name: C\nlicense: リンクだけ', body: 'c' },
      silent: { meta: 'name: D\nlicense: 何も出さない', body: 'd' },
      typo: { meta: 'name: E\nlicense: 記事 その2', body: 'e' },
      unsafe: { meta: 'name: F\nlicense: 危険', body: 'f' },
      imported: { meta: 'name: G\nedit_history: [{ kind: import, date: "2026-01-01", editor: x, summary: 引用, source_wiki: W }]', body: 'g' },
    }, { 'licenses.yaml': licenses });
    worlds.push(world);
    const { warnings } = compileWorld(dir, world);
    assert.match(warnings, /"typo" uses undefined license "記事 その2"/);
    assert.match(warnings, /"危険": rejected unsafe url/);
    assert.equal(warnings.split('\n').length, 2);

    const res = runNode(dir, 'node_modules/astro/astro.js', ['build'], { WBK_DATA_DIR: world });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const shown = (page) => {
      const html = fs.readFileSync(path.join(dir, 'dist', page, 'index.html'), 'utf-8');
      return html.match(/<p data-slot="license"[^>]*>([\s\S]*?)<\/p>/)?.[1].trim() ?? null;
    };
    assert.equal(shown('.'), 'ここに表示されます。');
    assert.equal(shown('wiki/plain'), 'ここに表示されます。');
    assert.equal(
      shown('wiki/article'),
      'この記事は <a href="https://example.org/by" rel="license noopener noreferrer">CC BY 4.0</a> で公開。&lt;b&gt;'
    );
    assert.equal(shown('wiki/link'), '<a href="https://example.org/x" rel="license noopener noreferrer">リンクだけ</a>');
    assert.equal(shown('wiki/silent'), null);
    assert.equal(shown('wiki/typo'), null, 'an undefined name must not fall back to the default');
    assert.equal(shown('wiki/unsafe'), '危険');
    assert.match(fs.readFileSync(path.join(dir, 'dist/wiki/imported/index.html'), 'utf-8'), /ライセンス: 未記載/);

    const json = Object.fromEntries(
      JSON.parse(fs.readFileSync(path.join(dir, 'public/entities.json'), 'utf-8')).map((e) => [e.id, e.layers.human_body.license])
    );
    assert.equal(json.plain, 'ここに表示されます。');
    assert.equal(json.article, 'CC BY 4.0');
    assert.equal(json.typo, undefined);
    const llms = fs.readFileSync(path.join(dir, 'public/llms.txt'), 'utf-8');
    assert.ok(llms.includes('> コンテンツライセンス: ここに表示されます。\n') && llms.includes('ライセンスが異なるページがあります'));

    // A default that is not defined is reported, and without the file nothing is assumed
    const badDefault = writeWorld({ a: { meta: 'name: A', body: 'a' } }, { 'licenses.yaml': 'default: ない\nlicenses: { ある: 文 }\n' });
    const none = writeWorld({ a: { meta: 'name: A', body: 'a' } });
    worlds.push(badDefault, none);
    const bad = compileWorld(dir, badDefault);
    assert.match(bad.warnings, /default "ない" is not defined/);
    assert.equal(bad.db.default_license, null);
    const empty = compileWorld(dir, none);
    assert.equal(empty.db.default_license, null);
    assert.equal(empty.warnings, '');

    // Older sites that set the license in site.config.mjs keep showing it
    fs.writeFileSync(path.join(dir, 'old.config.mjs'), "export const siteConfig = { siteName: 'T', contentLicenseName: 'L', contentLicenseUrl: 'https://example.org/l' };\n", 'utf-8');
    const old = runNode(dir, 'scripts/compile-db.mjs', [], { WBK_DATA_DIR: none, WBK_SITE_CONFIG: path.join(dir, 'old.config.mjs') });
    assert.equal(old.status, 0, old.stderr || old.stdout);
    assert.match(fs.readFileSync(path.join(dir, 'public/llms.txt'), 'utf-8'), /コンテンツライセンス: L \(https:\/\/example\.org\/l\)/);
  } finally {
    cleanupDir(dir);
    worlds.forEach(cleanupDir);
  }
});

test('18. Sorting: mixed scripts, sort_key readings, namespaces, sortLocale, DEFAULTSORT import, and the grouped main page', () => {
  const dir = createIsolatedCopy();
  const worlds = [];
  try {
    const expected = ['二番', '十番', 'apple', 'zebra', 'アルファ', 'いろは', '北部', 'ハープ', 'はな', '未読'];
    const meta = {
      a1: 'name: 未読\nregion: 南',
      a2: 'name: はな\nregion: 北',
      a3: 'name: 北部\nsort_key: ぎがん\nregion: 北',
      a4: 'name: zebra\nregion: 東',
      a5: 'name: 十番\nsort_key: 10ばん',
      a6: 'name: いろは\nnamespace: db\nregion: 北',
      a7: 'name: apple\nregion: 南',
      a8: 'name: ハープ\nregion: 北',
      a9: 'name: 二番\nsort_key: 2ばん\nregion: 南',
      b1: 'name: アルファ\nregion: 東',
    };
    const world = writeWorld(
      Object.fromEntries(Object.entries(meta).map(([id, m]) => [id, { meta: `${m}\ncategories: [c]`, body: id === 'a2' ? '' : '[[はな]]' }])),
      {
        'categories.md': '- C [id: c]\n',
        'namespaces.yaml': 'namespaces: [{ id: db, name: 資料 }]\n',
        'vocabularies.yaml': 'region: [南, 北]\n',
      }
    );
    worlds.push(world);
    const { db, warnings } = compileWorld(dir, world);
    const plainNames = (list) => list.map((e) => e.name.replace('資料:', ''));
    assert.deepEqual(plainNames(db.entities), expected);
    assert.deepEqual(plainNames(db.categories[0].entities), expected);
    assert.deepEqual(plainNames(db.entities.find((e) => e.id === 'a2').backlinks), expected.filter((n) => n !== 'はな'));
    assert.equal(warnings.split('\n').length, 2, 'only the two regions that are not in vocabularies.yaml');
    const json = JSON.parse(fs.readFileSync(path.join(dir, 'public/entities.json'), 'utf-8'));
    assert.deepEqual(json.map((e) => e.id), Object.keys(meta), 'files for machines stay in id order');
    assert.equal(json.find((e) => e.id === 'a3').sort_key, 'ぎがん');

    // Main page: search box and groups (listed regions first, then the others, then pages without a region)
    const config = path.join(dir, 'test.config.mjs');
    const env = { WBK_DATA_DIR: world, WBK_SITE_CONFIG: config };
    fs.writeFileSync(config, "export const siteConfig = { siteName: 'T', basePath: '/w', homepage: { showSearch: true, groupBy: 'region' } };\n", 'utf-8');
    for (const [script, args] of [['scripts/compile-db.mjs', []], ['node_modules/astro/astro.js', ['build']]]) {
      const res = runNode(dir, script, args, env);
      assert.equal(res.status, 0, res.stderr || res.stdout);
    }
    const home = fs.readFileSync(path.join(dir, 'dist/index.html'), 'utf-8');
    assert.match(home, /<form class="mp-search"[^>]* action="\/w\/db\/"[^>]*>\s*<input type="search" name="q"/);
    const articles = home.slice(home.indexOf('mp-box-wide'), home.lastIndexOf('mp-box-wide'));
    assert.deepEqual([...articles.matchAll(/<summary>(.*?)<\/summary>/g)].map((m) => m[1]), ['南（3件）', '北（3件）', '東（2件）', 'その他（1件）']);
    const databaseBox = home.slice(home.lastIndexOf('mp-box-wide'));
    assert.match(databaseBox, /<summary>北（1件）<\/summary>/, 'a page without a body is in the database box');
    const table = fs.readFileSync(path.join(dir, 'dist/db/index.html'), 'utf-8');
    assert.ok(table.indexOf('value="南"') < table.indexOf('value="北"') && table.indexOf('value="北"') < table.indexOf('value="東"'));

    // Settings: another language, and values that do not exist
    const compileWith = (text) => {
      fs.writeFileSync(config, `export const siteConfig = { siteName: 'T', ${text} };\n`, 'utf-8');
      const res = runNode(dir, 'scripts/compile-db.mjs', [], env);
      assert.equal(res.status, 0, res.stderr || res.stdout);
      return JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    };
    assert.equal(compileWith("sortLocale: 'sv'").config.sortLocale, 'sv');
    const broken = compileWith("sortLocale: 'not a locale', homepage: { groupBy: 'color' }");
    assert.equal(broken.config.sortLocale, 'ja');
    assert.equal(broken.config.homepage.groupBy, '');
    assert.match(broken.warnings.join('\n'), /unknown sortLocale "not a locale"/);
    assert.match(broken.warnings.join('\n'), /unknown homepage\.groupBy "color"/);

    // XML import keeps DEFAULTSORT
    const page = (id, title, text) => `<page><title>${title}</title><ns>0</ns><id>${id}</id><revision><id>${id}</id><contributor><username>A</username></contributor><text>${text}</text></revision></page>`;
    fs.writeFileSync(
      path.join(dir, 'x.xml'),
      `<mediawiki>${page(1, '北部', '本文 {{DEFAULTSORT:ほくぶ}}')}${page(2, '南部', '{{デフォルトソート: なんぶ }}本文')}${page(3, '東部', '本文')}</mediawiki>`,
      'utf-8'
    );
    const imported = runNode(dir, 'scripts/import-mw-xml.mjs', ['x.xml', '--forked-by', 'x', '--source-wiki', 'W', '--base-url', 'https://example.org/wiki/', '--out-dir', 'out']);
    assert.equal(imported.status, 0, imported.stderr || imported.stdout);
    const keys = fs.readdirSync(path.join(dir, 'out')).sort().map(
      (d) => fs.readFileSync(path.join(dir, 'out', d, 'meta.yaml'), 'utf-8').match(/^sort_key: (.*)$/m)?.[1]
    );
    assert.deepEqual(keys, ['ほくぶ', 'なんぶ', undefined]);
  } finally {
    cleanupDir(dir);
    worlds.forEach(cleanupDir);
  }
});

test('19. Image pages: off by default, clickable images, unique ids for non-ASCII names, and plain-text sources', () => {
  const dir = createIsolatedCopy();
  const world = fs.mkdtempSync(path.join(os.tmpdir(), 'wbk-img-'));
  try {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#c00"/></svg>';
    const put = (rel, content) => {
      fs.mkdirSync(path.dirname(path.join(world, rel)), { recursive: true });
      fs.writeFileSync(path.join(world, rel), content, 'utf-8');
    };
    for (const name of ['北の旗.svg', '南の旗.svg', 'a b.svg', 'a_b.svg']) put(`media/${name}`, svg);
    put('media.yaml', `media:
  - { file: 北の旗.svg, title: 北の国旗, author: 甲, source: 甲さんの投稿（2026年12月） }
  - { file: 南の旗.svg, source: "https://example.org/south" }
  - { file: a_b.svg, source: "javascript:alert(1)" }
`);
    put('entities/north/meta.yaml', 'id: north\nname: 北国\ninfobox_images: [{ file: /media/南の旗.svg, alt: 南 }]\n');
    put('entities/north/body.md', `---
body_kind: article
---
![旗](/media/北の旗.svg "国旗")

<figure class="mw-thumb mw-thumb-wide"><img src="/media/南の旗.svg" alt="南"><figcaption>広い</figcaption></figure>

[![自分のリンク](/media/北の旗.svg)](https://example.org/own)
`);
    const config = path.join(dir, 'test.config.mjs');
    const env = { WBK_DATA_DIR: world, WBK_SITE_CONFIG: config };
    const compile = (pages) => {
      fs.writeFileSync(config, `export const siteConfig = { siteName: 'T', basePath: '/w', pages: ${pages} };\n`, 'utf-8');
      const res = runNode(dir, 'scripts/compile-db.mjs', [], env);
      assert.equal(res.status, 0, res.stderr || res.stdout);
      return JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    };

    const off = compile('{}');
    assert.ok(!off.entities[0].body_html.includes('mw-image-link'), 'images are not linked unless pages.images is on');
    assert.ok(off.media.every((m) => m.page_url === ''));

    const on = compile('{ images: true, media: false }');
    assert.equal(new Set(on.media.map((m) => m.id)).size, 4, 'every image has its own id');
    const north = on.media.find((m) => m.file_rel === '北の旗.svg');
    const south = on.media.find((m) => m.file_rel === '南の旗.svg');
    assert.equal(north.page_slug, '北の旗_svg');
    assert.equal(north.source_text, '甲さんの投稿（2026年12月）');
    assert.equal(south.source, 'https://example.org/south');
    const unsafe = on.media.find((m) => m.file_rel === 'a_b.svg');
    assert.ok(!unsafe.source && !unsafe.source_text);
    assert.match(on.warnings.join('\n'), /rejected unsafe source URL "javascript:alert\(1\)"/);

    const html = on.entities[0].body_html;
    assert.ok(html.includes(`<figure class="mw-thumb"><a class="mw-image-link" href="${north.page_url}"><img `));
    assert.ok(html.includes(`<figure class="mw-thumb mw-thumb-wide"><a class="mw-image-link" href="${south.page_url}"><img `));
    assert.match(html, /<a href="https:\/\/example\.org\/own"[^>]*><img /, 'an image the author linked keeps that link');

    const built = runNode(dir, 'node_modules/astro/astro.js', ['build'], env);
    assert.equal(built.status, 0, built.stderr || built.stdout);
    const page = fs.readFileSync(path.join(dir, 'dist/image/北の旗_svg/index.html'), 'utf-8');
    for (const part of ['北の国旗', '甲さんの投稿（2026年12月）', 'href="/w/wiki/north/"', `src="${north.public_url}"`]) assert.ok(page.includes(part), part);
    const article = fs.readFileSync(path.join(dir, 'dist/wiki/north/index.html'), 'utf-8');
    assert.equal(article.split(`href="${south.page_url}"`).length - 1, 3, 'linked from the Infobox, the body, and the credit list');
  } finally {
    cleanupDir(dir);
    cleanupDir(world);
  }
});

test('20. Aliases: a page name wins over an alias in any order, and shared aliases are reported', () => {
  const dir = createIsolatedCopy();
  let world;
  try {
    world = writeWorld({
      // The alias is loaded first for 甲大陸, and the page of that name is loaded first for 乙大陸
      a_kou_state: { meta: 'name: 甲州\naliases: [甲大陸, 甲]\nlink_mode: explicit_only', body: '州。' },
      z_kou_land: { meta: 'name: 甲大陸\nlink_mode: explicit_only', body: '大陸。' },
      a_otsu_land: { meta: 'name: 乙大陸\nlink_mode: explicit_only', body: '大陸。' },
      z_otsu_state: { meta: 'name: 乙州\naliases: [乙大陸, 乙]\nlink_mode: explicit_only', body: '州。' },
      share_1: { meta: 'name: 丙国\naliases: [丙, 丙]\nlink_mode: explicit_only', body: '国。' },
      share_2: { meta: 'name: 丙人\naliases: [丙]\nlink_mode: explicit_only', body: '人。' },
      // An id still comes before a name and an alias
      a_id_alias: { meta: 'name: 丁国\naliases: [z_id_page]\nlink_mode: explicit_only', body: '国。' },
      z_id_page: { meta: 'name: 戊国\nlink_mode: explicit_only', body: '国。' },
      // Namespaced pages form their own group: the same alias in an article is not a conflict
      'db-1': { meta: 'name: 己国\nnamespace: db\naliases: [己, 甲]', body: '項目。' },
      'db-2': { meta: 'name: 己人\nnamespace: db\naliases: [己]', body: '項目。' },
      // A disabled page is never a target, so it does not share anything
      off: { meta: 'name: 休止\naliases: [乙]\nlink_mode: disabled', body: '休止。' },
      links: { meta: 'name: リンク元', body: '[[甲大陸]] [[甲]] [[乙大陸]] [[乙]] [[丙]] [[丙人]] [[z_id_page]] [[db:己]]' },
    }, { 'namespaces.yaml': 'namespaces:\n  - { id: db, name: 資料, fallback: true }\n' });
    const { get, warnings } = compileWorld(dir, world);
    const targets = [...get('links').body_html.matchAll(/\/wiki\/([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(targets, ['z_kou_land/', 'a_kou_state/', 'a_otsu_land/', 'z_otsu_state/', 'share_1/', 'share_2/', 'z_id_page/', 'db-1/']);

    const shared = warnings.split('\n').filter((w) => w.includes('is shared by'));
    assert.equal(shared.length, 2, shared.join('\n'));
    assert.match(shared[1], /Alias "丙" is shared by "share_1", "share_2"; \[\[丙\]\] links to "share_1"/);
    assert.match(shared[0], /Alias "己" is shared by "db-1", "db-2"; \[\[db:己\]\] links to "db-1"/);
  } finally {
    cleanupDir(dir);
    if (world) cleanupDir(world);
  }
});

test('21. Section links: [[page#heading]] reaches the heading, and llms.txt points at the separated bundle', () => {
  const dir = createIsolatedCopy();
  let world;
  try {
    world = writeWorld({
      land: { meta: 'name: 甲国\nlink_mode: explicit_only', body: '## 概要\n\n文。\n\n### [12] 乙州 & 丙\n\n文。\n\n## 概要\n\n[[#概要|上へ]] [[甲国#概要_2|ここ]] [[甲国]]\n\n## 噂\n\n噂の文。' },
      sharp: { meta: 'name: 丁#1\nlink_mode: explicit_only', body: '文。' },
      'db-1': { meta: 'name: 戊国\nnamespace: db', body: '## 歴史\n\n文。' },
      links: { meta: 'name: リンク元', body: '[[甲国#概要]] [[land#%5B12%5D 乙州 & 丙|州]] [[丁#1]] [[db:戊国#歴史|史]] [[戊国#歴史]] [[無い国#歴史]] [[甲国#]] [[甲国#100%]]' },
    }, {
      'namespaces.yaml': 'namespaces:\n  - { id: db, name: 資料, fallback: true }\n',
      'labels.yaml': 'section:\n  rumor: { match: [噂], text: 噂, export: separate }\n',
    });
    const { get, warnings } = compileWorld(dir, world);
    const hrefs = [...get('links').body_html.matchAll(/href="([^"]+)"/g)].map((m) => decodeURIComponent(m[1]).replace(/^.*\/wiki\//, ''));
    assert.deepEqual(hrefs.filter((h) => !h.includes('/stubs/')), ['land/#概要', 'land/#[12]_乙州_丙', 'sharp/', 'db-1/#歴史', 'db-1/', 'land/', 'land/#100']);
    assert.ok(get('links').body_html.includes('>甲国#概要</a>'), 'without a label, the target is shown as written');
    assert.match(warnings, /unresolved explicit link "\[\[無い国#歴史\]\]"/);

    const land = get('land').body_html;
    for (const id of ['概要', '[12]_乙州_丙', '概要_2']) assert.ok(land.includes(`id="${id}"`), id);
    const own = [...land.matchAll(/<a class="wiki-link" href="([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
    assert.deepEqual(own, ['#概要', '#概要_2'], 'a link to the page itself stays plain text unless it names a section');

    const readLlms = () => fs.readFileSync(path.join(dir, 'public/llms.txt'), 'utf-8');
    assert.match(readLlms(), /main出力に入っていない内容（噂）: \S+\/bundles\/all-separate\.md/);
    fs.rmSync(path.join(world, 'labels.yaml'));
    compileWorld(dir, world);
    assert.ok(!readLlms().includes('all-separate.md'), 'no guide line when nothing is separated');
  } finally {
    cleanupDir(dir);
    if (world) cleanupDir(world);
  }
});

test('22. Old ids, navboxes, smaller images, full-text search, and the empty image list', async () => {
  const dir = createIsolatedCopy();
  const world = fs.mkdtempSync(path.join(os.tmpdir(), 'wbk-new-'));
  try {
    const put = (rel, content) => {
      fs.mkdirSync(path.dirname(path.join(world, rel)), { recursive: true });
      fs.writeFileSync(path.join(world, rel), content);
    };
    const { default: sharp } = await import('sharp');
    const png = (width) => sharp({ create: { width, height: width / 2, channels: 3, background: '#c00' } }).png().toBuffer();
    put('entities/north/meta.yaml', 'id: north\nname: 北国\nformer_ids: [old-north, south, "a/b"]\ninfobox_images: [{ file: /media/旗.png }]\n');
    put('entities/north/body.md', '![地図](/media/地図.png)\n\n![小](/media/旗.png)\n\n皇帝直轄の都市がある。\n');
    put('entities/south/meta.yaml', 'id: south\nname: 南国\nformer_ids: [old-north]\n');
    put('entities/south/body.md', '[[old-north|昔のidで書いたリンク]]\n');
    put('entities/east/meta.yaml', 'id: east\nname: 東国\n');
    put('navboxes.yaml', 'navboxes:\n  - title: 大陸の国\n    groups:\n      - { label: 国家, links: "[[北国]] ・ [[南国|南]] ・ [[西国]]" }\n  - title: 中身がない\n');
    const config = path.join(dir, 'test.config.mjs');
    fs.writeFileSync(config, "export const siteConfig = { siteName: 'T', basePath: '/w', noindexTestMode: false, pages: { images: true }, database: { fullTextSearch: true } };\n");
    const env = { WBK_DATA_DIR: world, WBK_SITE_CONFIG: config };
    const build = () => {
      for (const script of [['scripts/compile-db.mjs'], ['node_modules/astro/astro.js', ['build']]]) {
        const res = runNode(dir, script[0], script[1], env);
        assert.equal(res.status, 0, res.stderr || res.stdout);
      }
    };
    const read = (rel) => fs.readFileSync(path.join(dir, 'dist', rel), 'utf-8');

    build();
    assert.ok(read('media/index.html').includes('画像はまだありません。'), 'the image list works without images');

    const big = await png(3000);
    put('media/地図.png', big);
    put('media/旗.png', await png(100));
    build();
    const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));

    // Old ids
    assert.match(read('wiki/old-north/index.html'), /url=\/w\/wiki\/north\/"/);
    assert.ok(read('wiki/south/index.html').includes('href="/w/wiki/north/">昔のidで書いたリンク</a>'));
    const warnings = db.warnings.join('\n');
    for (const part of ['"south" is the id of a page today', '"a/b" cannot be used', '"old-north" is in both']) assert.ok(warnings.includes(part), part);
    assert.ok(!read('sitemap-0.xml').includes('old-north'));

    // Navboxes appear on the pages they link to, and do not count as mentions
    const [north, south, east] = ['north', 'south', 'east'].map((id) => read(`wiki/${id}/index.html`));
    assert.ok(north.includes('大陸の国') && south.includes('大陸の国') && !east.includes('大陸の国'));
    assert.match(north, /<td[^>]*>北国 ・ <a class="wiki-link" href="\/w\/wiki\/south\/">南<\/a> ・ <(a|span) class="stub-link"/);
    assert.deepEqual(db.entities.find((e) => e.id === 'south').backlinks, []);
    assert.ok(warnings.includes('navboxes[1] needs'));

    // Smaller images on the article, the original on the image page
    const [map] = north.match(/<img [^>]*alt="地図"[^>]*>/);
    const sources = map.match(/srcset="([^"]+)"/)[1].split(', ').map((x) => x.split(' ')[0]);
    assert.ok(sources.length > 1);
    for (const src of sources) assert.ok(fs.statSync(path.join(dir, 'dist', decodeURIComponent(src.replace(/^\/w\//, '')))).size < big.length, src);
    assert.match(north.match(/<img [^>]*alt="小"[^>]*>/)[0], /100px/, 'a small image is not enlarged');
    const original = db.media.find((m) => m.file_rel === '地図.png');
    assert.ok(read(`image/${original.page_slug}/index.html`).includes(`src="${original.public_url}"`));
    assert.ok(fs.readFileSync(path.join(dir, 'dist/media/地図.png')).equals(big), 'the original file is served unchanged');

    assert.deepEqual(fs.readdirSync(path.join(dir, 'dist/_astro')).filter((f) => f.endsWith('.png')), [], 'the original is not published twice');

    // Full-text search
    assert.ok(fs.existsSync(path.join(dir, 'dist/pagefind/pagefind-ui.js')));
    assert.equal(Object.values(JSON.parse(read('pagefind/pagefind-entry.json')).languages).reduce((n, l) => n + l.page_count, 0), 3, 'only articles are indexed');
    assert.ok(read('db/index.html').includes('本文から探す'));
  } finally {
    cleanupDir(dir);
    cleanupDir(world);
  }
});

test('23. Help pages stay out of lists, search and files for LLMs, and links to site paths get the base path', () => {
  const dir = createIsolatedCopy();
  const world = writeWorld({
    guide: { meta: 'name: 使い方\nnamespace: help', body: '[[北国]] [一覧](/db?type=x) [済み](/w/db) [節](/wiki/north#a) [データ](/llms.txt) [外](https://example.org/a) [要検討: 見本]' },
    north: { meta: 'name: 北国', body: '[一覧](/categories/)' },
  }, {
    'namespaces.yaml': 'namespaces: [{ id: help, name: ヘルプ, content: false }]\n',
    'labels.yaml': 'inline:\n  要検討: { tone: warning, list: true }\n',
  });
  try {
    const config = path.join(dir, 'test.config.mjs');
    fs.writeFileSync(config, "export const siteConfig = { siteName: 'T', basePath: '/w', database: { fullTextSearch: true } };\n");
    const env = { WBK_DATA_DIR: world, WBK_SITE_CONFIG: config };
    for (const [script, args] of [['scripts/compile-db.mjs', []], ['node_modules/astro/astro.js', ['build']]]) {
      const res = runNode(dir, script, args, env);
      assert.equal(res.status, 0, res.stderr || res.stdout);
    }
    const read = (rel) => fs.readFileSync(path.join(dir, 'dist', rel), 'utf-8');
    assertTrailingSlashes(dir);
    const guide = read('wiki/guide/index.html');
    assert.ok(guide.includes('ヘルプ:使い方'));
    for (const href of ['/w/db/?type=x', '/w/db/', '/w/wiki/north/#a', '/w/llms.txt', 'https://example.org/a']) assert.ok(guide.includes(`href="${href}"`), href);
    assert.ok(read('wiki/north/index.html').includes('href="/w/categories/">一覧</a>'));

    const home = read('index.html');
    assert.match(home, /<link rel="canonical" href="[^"]*\/w\/">/);
    assert.equal(home.split('ヘルプ:使い方').length - 1, 1, 'one link at the top of the main page');
    assert.ok(home.includes('data-slot="homepage-help"'));
    for (const rel of ['db/index.html', 'categories/index.html', 'entities.json', 'llms.txt', 'bundles/all-main.md']) assert.ok(!read(rel).includes('使い方'), rel);
    assert.equal(Object.values(JSON.parse(read('pagefind/pagefind-entry.json')).languages).reduce((n, l) => n + l.page_count, 0), 1);
    const db = JSON.parse(fs.readFileSync(path.join(dir, 'src/generated/db.json'), 'utf-8'));
    assert.deepEqual([db.entities.find((e) => e.id === 'north').backlinks, db.open_issues], [[], []]);
  } finally {
    cleanupDir(dir);
    cleanupDir(world);
  }
});

test('24. People of an image: the uploader (written, or the folder of a registered person) is separate from the author', () => {
  const dir = createIsolatedCopy();
  const world = writeWorld({ a: { meta: 'name: A', body: '![x](/media/甲/a.svg)' } }, {
    'authors.yaml': 'authors: [{ id: kou, display_name: 甲さん, match_names: [甲] }]\n',
    'media.yaml': 'media:\n  - { file: 甲/b.svg, uploader: 乙 }\n  - { file: 旗/d.svg, author: 丙 }\n  - { file: 甲/旗/e.svg, author: 丁 }\n',
  });
  try {
    for (const rel of ['甲/a.svg', '甲/旗/e.svg', '甲/b.svg', '旗/c.svg', '旗/d.svg', '甲.svg']) {
      fs.mkdirSync(path.dirname(path.join(world, 'media', rel)), { recursive: true });
      fs.writeFileSync(path.join(world, 'media', rel), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    }
    const { db } = compileWorld(dir, world);
    assert.deepEqual(Object.fromEntries(db.media.map((m) => [m.file_rel, [m.uploader_label, m.author_label]])), {
      '甲/a.svg': ['甲さん', ''], '甲/旗/e.svg': ['甲さん', '丁'], '甲/b.svg': ['乙', ''], '旗/c.svg': ['', ''], '旗/d.svg': ['', '丙'], '甲.svg': ['', ''],
    });
  } finally {
    cleanupDir(dir);
    cleanupDir(world);
  }
});

test('25. Footer pages: red until written, red links lead to the writing guide, and data/navigation.yaml changes both', () => {
  const dir = createIsolatedCopy();
  const worlds = [];
  const footer = (entities, files) => {
    const world = writeWorld(entities, files);
    worlds.push(world);
    const { db, warnings } = compileWorld(dir, world);
    return { pages: db.footer_pages.map((p) => [p.title, p.label, p.id, p.href?.replace(db.base_prefix, '') ?? null]), warnings, sidebar: db.navigation.length };
  };
  const site = 'Worldbuilding Wiki Kit';
  const namespaces = 'namespaces: [{ id: help, name: ヘルプ, content: false }, { id: project, content: false }]\n';
  const copyright = { meta: 'name: 著作権\nnamespace: project', body: '本文' };
  const guide = { meta: 'name: 記事の書き方\nnamespace: help', body: '本文' };
  try {
    assert.deepEqual(footer({ copyright, guide }, { 'namespaces.yaml': namespaces }), {
      pages: [
        [`${site}:著作権`, '著作権', 'copyright', '/wiki/copyright/'],
        [`${site}:${site}について`, `${site}について`, null, '/wiki/guide/'],
        [`${site}:免責事項`, '免責事項', null, '/wiki/guide/'],
      ],
      warnings: '',
      sidebar: 3,
    });
    assert.deepEqual(footer({ copyright }, { 'namespaces.yaml': namespaces }).pages.map((p) => p[3]), ['/wiki/copyright/', null, null], 'no guide, no link');
    assert.deepEqual(footer({ guide: { meta: 'name: A', body: '本文' } }, {}).pages, [], 'nothing without the namespace');

    const custom = footer({ copyright, guide: { ...guide, meta: 'name: 手順\nnamespace: help' } }, {
      'namespaces.yaml': namespaces,
      'navigation.yaml': 'footer: { pages: ["project:規約", "無い:X"], red_link: "help:手順" }\n',
    });
    assert.deepEqual([custom.pages, custom.sidebar], [[[`${site}:規約`, '規約', null, '/wiki/guide/']], 3]);
    assert.match(custom.warnings, /^\[WARN\] data\/navigation\.yaml footer\.pages: "無い:X" [^\n]*$/);
    assert.deepEqual(footer({ copyright }, { 'namespaces.yaml': namespaces, 'navigation.yaml': 'footer: { pages: [] }\n' }).pages, []);
  } finally {
    cleanupDir(dir);
    worlds.forEach(cleanupDir);
  }
});

test('26. Page tabs: switch between pages about the same subject, and never show a dead or lonely tab', () => {
  const dir = createIsolatedCopy();
  const world = writeWorld({
    fact: { meta: 'name: 北国の資料\npage_tabs: [{ label: 資料, page: fact }, { label: <記録>, page: old-log }, { page: north }, { label: 無い, page: nowhere }]', body: '本文' },
    log: { meta: 'name: 北国の記録\nformer_ids: [old-log]\npage_tabs: [{ label: 記録, page: log }, { label: 無い, page: nowhere }]', body: '本文' },
    north: { meta: 'name: 北国', body: '本文' },
    south: { meta: 'name: 南国\npage_tabs: north', body: '本文' },
  });
  try {
    const { get, warnings } = compileWorld(dir, world);
    assert.deepEqual(get('fact').page_tabs, [
      { label: '資料', id: 'fact', current: true },
      { label: '<記録>', id: 'log', current: false },
      { label: '北国', id: 'north', current: false },
    ]);
    for (const id of ['log', 'north', 'south']) assert.deepEqual(get(id).page_tabs, [], id);
    assert.deepEqual(get('north').backlinks, [], 'tabs do not count as mentions');
    assert.equal(warnings.match(/page "nowhere" does not exist/g).length, 2);
    assert.ok(warnings.includes('"south": page_tabs must be a list'));

    const res = runNode(dir, 'node_modules/astro/astro.js', ['build'], { WBK_DATA_DIR: world });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const read = (id) => fs.readFileSync(path.join(dir, 'dist/wiki', id, 'index.html'), 'utf-8');
    const [nav] = read('fact').match(/<nav class="mw-page-tabs"[^]*?<\/nav>/);
    assert.match(nav, /<a class="active" aria-current="page">資料<\/a>/);
    assert.match(nav, /<a href="[^"]*\/wiki\/log\/">&lt;記録&gt;<\/a>/);
    for (const id of ['log', 'north', 'south']) assert.ok(!read(id).includes('mw-page-tabs'), id);
    assertTrailingSlashes(dir);
  } finally {
    cleanupDir(dir);
    cleanupDir(world);
  }
});

// Optional: `npm test -- 3 14` runs only the tests with those numbers
const onlyNumbers = new Set(process.argv.slice(2));

let passed = 0;
let failed = 0;
for (const { name, fn } of registeredTests) {
  if (onlyNumbers.size > 0 && !onlyNumbers.has(name.split('.')[0])) continue;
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
