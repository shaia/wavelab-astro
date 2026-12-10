/**
 * One-off renumbering of WaveLab's modules for the HUJI 77305 restructure
 * (docs/huji-77305-alignment.md). The old -> new map lives in src/lib/renumber-v2.json.
 * ALREADY APPLIED: kept as the record of how the rewrite was done; --apply refuses to run again.
 *
 *   npx tsx scripts/renumber.ts --dry-run   # report only (renumber-report.txt)
 *   npx tsx scripts/renumber.ts --apply     # git mv + rewrite
 *
 * Every file is rewritten in ONE regex pass with a mapping callback: the map contains cycles
 * (9 -> 10 -> 11 -> 9), so sequential replacements would corrupt it. Only tokens in an id or
 * after a keyword (Module, Chapter, Figure, מודול, פרק, איור, ...) are touched; a bare "12.1"
 * is never rewritten, because it is usually a measurement.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import mapFile from '../src/lib/renumber-v2.json' with { type: 'json' };

const MAP = new Map<number, number>(Object.entries(mapFile.map).map(([k, v]) => [Number(k), v]));
const apply = process.argv.includes('--apply');

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });

// ---------------------------------------------------------------- number helpers
const warnings: string[] = [];
const rewrites: string[] = [];
const flips: string[] = [];
const ruleCounts = new Map<string, number>();
let current = '';
let currentChapter: number | null = null;
const lineOf = (text: string, at: number) => text.slice(0, at).split('\n').length;

function m(n: number, ctx: string): number {
  const v = MAP.get(n);
  if (v === undefined) {
    warnings.push(`${current}: number ${n} has no mapping (${ctx})`);
    return n;
  }
  return v;
}
/**
 * Render like the source token. A zero-padded source ("09") stays padded; prose module numbers
 * ("Module 11", "מודול 11") are always two-digit, so they pad too (padModules). Lesson ids,
 * chapter numbers and paths are never padded ("11.1" -> "9.1").
 */
let padModules = false;
const fmt = (orig: string, n: number) =>
  orig.length === 2 && (orig.startsWith('0') || padModules) ? String(n).padStart(2, '0') : String(n);
const re = (n: string, ctx: string) => fmt(n, m(Number(n), ctx));

function noteRef(oldRef: number, ctx: string) {
  if (currentChapter === null || oldRef === currentChapter) return;
  const c0 = currentChapter;
  const n0 = MAP.get(c0);
  const n1 = MAP.get(oldRef);
  if (n0 === undefined || n1 === undefined) return;
  if (n0 === n1) flips.push(`${current}: SELF   old ${oldRef} -> ${n1} from chapter ${c0} -> ${n0}  «${ctx}»`);
  else if (oldRef < c0 !== n1 < n0)
    flips.push(`${current}: ${n1 < n0 ? 'now-BACK' : 'now-FWD '} old ${oldRef} -> ${n1} from chapter ${c0} -> ${n0}  «${ctx}»`);
}

// ---------------------------------------------------------------- prose lists
const LRI = '⁦';
const PDI = '⁩';
const HEB = 'א-ת';
const NUMTOK = String.raw`(?:${LRI}\s*)?\d{1,2}(?:\.\d+(?:[a-z${HEB}]|[-.]\d+)?)?(?:\s*${PDI})?`;
const SEP = String.raw`(?:\s*[–—]\s*|-(?=${LRI}?\d)|,\s*(?:and\s+|or\s+)?|\s+(?:and|or|&|to)\s+|\s*/\s*|\s*${PDI}?\s*ו[-־]\s*${LRI}?|\s+עד\s+)`;
const LIST = `${NUMTOK}(?:${SEP}${NUMTOK})*`;

interface Tok {
  pre: string; // bidi mark / spacing before the digits
  num: string; // the digits
  suf: string; // ".1a" etc.
  post: string; // bidi mark after
}
function parseList(s: string): { toks: Tok[]; seps: string[] } {
  const tokRe = new RegExp(`^(${LRI}\\s*)?(\\d{1,2})((?:\\.\\d+(?:[a-z${HEB}]|[-.]\\d+)?)?)(\\s*${PDI})?`);
  const sepRe = new RegExp(`^${SEP}`);
  const toks: Tok[] = [];
  const seps: string[] = [];
  let rest = s;
  for (;;) {
    const t = tokRe.exec(rest)!;
    toks.push({ pre: t[1] ?? '', num: t[2], suf: t[3] ?? '', post: t[4] ?? '' });
    rest = rest.slice(t[0].length);
    if (!rest) break;
    const sp = sepRe.exec(rest)!;
    seps.push(sp[0]);
    rest = rest.slice(sp[0].length);
  }
  return { toks, seps };
}
const isRange = (sep: string) => /^\s*[–—-]\s*$/.test(sep);

function rewriteList(list: string, hebrew: boolean, ctx: string, noRanges = false): string {
  const { toks, seps } = parseList(list);
  toks.forEach((t) => noteRef(Number(t.num), ctx));
  const hasRange = !noRanges && seps.some(isRange) && toks.every((t) => !t.suf);
  if (!hasRange) {
    let out = '';
    toks.forEach((t, i) => {
      out += t.pre + re(t.num, ctx) + t.suf + t.post + (seps[i] ?? '');
    });
    return out;
  }
  // expand every a–b range, map, sort
  const olds: number[] = [];
  toks.forEach((t, i) => {
    const n = Number(t.num);
    if (i > 0 && isRange(seps[i - 1])) {
      const a = Number(toks[i - 1].num);
      for (let k = a + 1; k <= n; k++) olds.push(k);
    } else olds.push(n);
  });
  const news = [...new Set(olds.map((n) => m(n, ctx)))].sort((a, b) => a - b);
  const width = toks[0].num;
  const wrap = (n: number) => (toks[0].pre ? `${LRI}${fmt(width, n)}${PDI}` : fmt(width, n));
  const contiguous = news.every((n, i) => i === 0 || n === news[i - 1] + 1);
  if (contiguous && news.length > 1) {
    const dash = seps.find(isRange)!.trim() || '–';
    const out = toks[0].pre
      ? `${LRI}${fmt(width, news[0])}${dash}${fmt(width, news.at(-1)!)}${PDI}`
      : `${fmt(width, news[0])}${dash}${fmt(width, news.at(-1)!)}`;
    return out;
  }
  const items = news.map(wrap);
  const joined =
    items.length === 1
      ? items[0]
      : hebrew
        ? `${items.slice(0, -1).join(', ')} ו-${items.at(-1)}`
        : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  warnings.push(`${current}: RANGE no longer contiguous: «${ctx}» -> «${joined}»`);
  return joined;
}

// ---------------------------------------------------------------- the single-pass rule set
const EN_KW = String.raw`\b(?:Modules?|modules?|Mod\.|Chapters?|chapters?|Ch\.)\s+`;
const EN_DOT_KW = String.raw`\b(?:Lessons?|lessons?|Figures?|figures?|Examples?|examples?)\s+`;
const HE_KW = String.raw`(?<![${HEB}])[ובלהמשכ]{0,3}(?:מודול(?:ים)?|פרק(?:ים)?)\s*`;
const HE_DOT_KW = String.raw`(?<![${HEB}])[ובלהמשכ]{0,3}(?:שיעור(?:ים)?|איור(?:ים)?|דוגמ(?:ה|אות))\s+`;
const DOTTED = String.raw`(?:${LRI}\s*)?\d{1,2}\.1(?:[a-z${HEB}](?![a-z${HEB}])|[-.]\d+)?(?!\d|\.\d)(?:\s*${PDI})?`;
const DOTLIST = `${DOTTED}(?:${SEP}${DOTTED})*`;

const RULES: Array<[string, string]> = [
  ['objqw', String.raw`\b(?:OBJ|Q|W)-(?<objN>\d{1,2})\.(?=\d)`],
  ['bagrut', String.raw`\bQ-(?<bagN>\d{1,2})-bagrut\b`],
  ['figex', String.raw`\b(?:fig|ex|pred)-(?<figN>\d{1,2})-(?=\d)`],
  ['attr', String.raw`(?:LessonLink id=|\bn=|\blesson: ?|^id: |^\s+id: )["'](?<attrN>\d{1,2})\.(?=\d)`],
  ['prereq', String.raw`^prerequisites: \[(?<preList>[^\]\n]*)\]`],
  ['chapterField', String.raw`^chapter: (?<chapN>\d{1,2})$`],
  ['courseN', String.raw`^\s{4}n: (?<courseN>\d{1,2}),$`],
  ['chPath', String.raw`(?<![\w-])ch(?<chN>\d{1,2})(?![\d])(?=[/.'"\x60\s)?#]|$)`],
  ['dashPath', String.raw`(?<=/|lesson-)(?<dashN>\d{1,2})-1(?=[-/.])`],
  ['enKw', `(?<enKw>${EN_KW})(?<enList>${LIST})(?!\\d|\\.\\d)`],
  ['enDot', `(?<enDotKw>${EN_DOT_KW})(?<enDotList>${DOTLIST})`],
  ['heKw', `(?<heKw>${HE_KW})(?<heList>${LIST})(?!\\d|\\.\\d)`],
  ['heDot', `(?<heDotKw>${HE_DOT_KW})(?<heDotList>${DOTLIST})`],
];
const BIG = new RegExp(RULES.map(([, r]) => `(?:${r})`).join('|'), 'gmu');

function rewrite(text: string): string {
  return text.replace(BIG, (...args) => {
    const match = args[0] as string;
    const offset = args.at(-3) as number;
    const g = args.at(-1) as Record<string, string | undefined>;
    const ctx = match.length > 60 ? match.slice(0, 60) + '…' : match;
    let out = match;
    let rule = '';
    const swapFirstNumber = (n: string) => {
      const i = match.lastIndexOf(n);
      return match.slice(0, i) + re(n, ctx) + match.slice(i + n.length);
    };
    if (g.objN !== undefined) ((rule = 'objqw'), (out = match.replace(/-(\d{1,2})\.$/, (_, n) => `-${re(n, ctx)}.`)));
    else if (g.bagN !== undefined) ((rule = 'bagrut'), (out = `Q-${re(g.bagN, ctx)}-bagrut`));
    else if (g.figN !== undefined) ((rule = 'figex'), (out = match.replace(/-(\d{1,2})-$/, (_, n) => `-${re(n, ctx)}-`)));
    else if (g.attrN !== undefined) {
      rule = 'attr';
      out = match.replace(/(\d{1,2})\.$/, (_, n) => `${re(n, ctx)}.`);
      if (/LessonLink/.test(match)) noteRef(Number(g.attrN), ctx);
    } else if (g.preList !== undefined) {
      rule = 'prereq';
      out = match.replace(/(['"])(\d{1,2})\.1\1/g, (_, q, n) => {
        noteRef(Number(n), ctx);
        return `${q}${re(n, ctx)}.1${q}`;
      });
    } else if (g.chapN !== undefined) ((rule = 'chapterField'), (out = `chapter: ${re(g.chapN, ctx)}`));
    else if (g.courseN !== undefined) ((rule = 'courseN'), (out = swapFirstNumber(g.courseN)));
    else if (g.chN !== undefined) ((rule = 'chPath'), (out = `ch${re(g.chN, ctx)}`));
    else if (g.dashN !== undefined) ((rule = 'dashPath'), (out = `${re(g.dashN, ctx)}-1`));
    else if (g.enList !== undefined) {
      rule = 'enKw';
      padModules = /mod/i.test(g.enKw!);
      out = g.enKw! + rewriteList(g.enList, false, ctx);
      padModules = false;
    } else if (g.enDotList !== undefined) ((rule = 'enDot'), (out = g.enDotKw! + rewriteList(g.enDotList, false, ctx, true)));
    else if (g.heList !== undefined) {
      rule = 'heKw';
      padModules = /מודול/.test(g.heKw!);
      out = g.heKw! + rewriteList(g.heList, true, ctx);
      padModules = false;
    }
    else if (g.heDotList !== undefined) ((rule = 'heDot'), (out = g.heDotKw! + rewriteList(g.heDotList, true, ctx, true)));
    ruleCounts.set(rule, (ruleCounts.get(rule) ?? 0) + 1);
    if (out !== match) rewrites.push(`${current}:${lineOf(text, offset)} [${rule}] ${match.replace(/\n/g, '⏎')}  ->  ${out.replace(/\n/g, '⏎')}`);
    return out;
  });
}

// ---------------------------------------------------------------- which files, and where they move
const EXCLUDE = [/^docs\/wavelab-errata\.md$/, /^docs\//, /^README\.md$/, /^tests\/e2e\/pages\.spec\.ts$/, /renumber/];
const files = git('ls-files', 'src', 'tests', 'scripts')
  .split('\n')
  .filter((f) => /\.(ts|tsx|astro|mdx|ya?ml|mjs)$/.test(f) && !EXCLUDE.some((x) => x.test(f)));

function chapterOfPath(f: string): number | null {
  const a = /\/ch(\d+)(?:\/|\.mdx$)/.exec(f) ?? /\/(\d+)-1[.-]/.exec(f) ?? /lesson-(\d+)-1\.spec/.exec(f);
  return a ? Number(a[1]) : null;
}
function newPath(f: string): string {
  if (!/^src\/content\/|^tests\/e2e\/lesson-/.test(f)) return f;
  return f
    .replace(/\/ch(\d+)(?=\/|\.mdx$)/, (_, n) => `/ch${m(Number(n), f)}`)
    .replace(/\/(\d+)-1(?=[.-])/, (_, n) => `/${m(Number(n), f)}-1`)
    .replace(/lesson-(\d+)-1\.spec/, (_, n) => `lesson-${m(Number(n), f)}-1.spec`);
}

const plan: Array<{ from: string; to: string; text: string }> = [];
for (const f of files) {
  current = f;
  currentChapter = chapterOfPath(f);
  const src = readFileSync(f, 'utf8');
  const out = rewrite(src);
  const to = newPath(f);
  if (out !== src || to !== f) plan.push({ from: f, to, text: out });
}

// collisions: two sources must never land on one path
const targets = new Map<string, string>();
for (const p of plan) {
  if (targets.has(p.to)) throw new Error(`collision: ${p.from} and ${targets.get(p.to)} -> ${p.to}`);
  targets.set(p.to, p.from);
}

const report = [
  `rule counts: ${[...ruleCounts].map(([k, v]) => `${k}=${v}`).join(' ')}`,
  `files changed: ${plan.length}, moved: ${plan.filter((p) => p.from !== p.to).length}`,
  '',
  '== WARNINGS',
  ...warnings,
  '',
  '== REFERENCES WHOSE DIRECTION CHANGED (or became self-references)',
  ...flips,
  '',
  '== MOVES',
  ...plan.filter((p) => p.from !== p.to).map((p) => `${p.from} -> ${p.to}`),
  '',
  '== REWRITES',
  ...rewrites,
].join('\n');
writeFileSync('renumber-report.txt', report);
console.log(report.split('\n').slice(0, 3).join('\n'));
console.log(`warnings: ${warnings.length}, direction changes: ${flips.length}, rewrites: ${rewrites.length} (see renumber-report.txt)`);

if (apply) {
  // the map is not idempotent: running it twice would renumber already-renumbered ids
  if (existsSync('src/content/lessons/en/ch31')) throw new Error('already applied (lesson 31 exists): this rewrite runs once');
  if (git('status', '--porcelain', '--untracked-files=no', '--', 'src', 'tests').trim()) throw new Error('src/ or tests/ has uncommitted changes');
  const moves = plan.filter((p) => p.from !== p.to);
  const tmp = (p: { to: string }) => `${dirname(p.to)}/__rn__${p.to.split('/').pop()}`;
  for (const p of moves) {
    mkdirSync(dirname(p.to), { recursive: true });
    git('mv', p.from, tmp(p));
  }
  for (const p of moves) git('mv', tmp(p), p.to);
  for (const p of plan) {
    if (!existsSync(p.to)) throw new Error(`missing after move: ${p.to}`);
    writeFileSync(p.to, p.text);
  }
  console.log(`applied: ${moves.length} moves, ${plan.length} files written`);
}
