// PS 字体 → Figma 字体匹配（纯函数，apply 时传入 figma.listAvailableFontsAsync 的结果）。
import type { Rules } from './rules.ts';

export type FigmaFont = { family: string; style: string };
export type WantedFont = { family: string; style: string; postScriptName: string };
export type FontMatch = { font: FigmaFont; exact: boolean; how: string };

const norm = (s: string) => s.toLowerCase().replace(/[\s_\-]/g, '');

const WEIGHTS: [RegExp, number][] = [
  [/hairline|thin/i, 100],
  [/extra\s*light|ultra\s*light/i, 200],
  [/light/i, 300],
  [/semi\s*bold|demi\s*bold/i, 600],
  [/extra\s*bold|ultra\s*bold|heavy/i, 800],
  [/black/i, 900],
  [/bold/i, 700],
  [/medium/i, 500],
];

export function styleWeight(style: string): number {
  for (const [re, w] of WEIGHTS) if (re.test(style)) return w;
  return 400;
}
const isItalic = (s: string) => /italic|oblique/i.test(s);

function normStyle(s: string) {
  const n = norm(s);
  return n === 'normal' || n === 'roman' || n === 'book' || n === 'plain' ? 'regular' : n;
}

function closestStyle(fonts: FigmaFont[], style: string): FigmaFont | null {
  if (fonts.length === 0) return null;
  const w = styleWeight(style);
  const it = isItalic(style);
  let best: FigmaFont | null = null;
  let bestScore = Infinity;
  for (const f of fonts) {
    const score = Math.abs(styleWeight(f.style) - w) + (isItalic(f.style) === it ? 0 : 1000);
    if (score < bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

export function matchFont(want: WantedFont, available: FigmaFont[], rules: Rules): FontMatch {
  const mapped = rules.text.fontMap[want.postScriptName];
  if (mapped) {
    const ok = available.some((f) => f.family === mapped.family && f.style === mapped.style);
    if (ok) return { font: mapped, exact: true, how: '规则 fontMap' };
  }
  const exact = available.find((f) => f.family === want.family && f.style === want.style);
  if (exact) return { font: exact, exact: true, how: '字体族+样式' };

  const famN = norm(want.family);
  const styleN = normStyle(want.style);
  const fuzzy = available.find((f) => norm(f.family) === famN && normStyle(f.style) === styleN);
  if (fuzzy) return { font: fuzzy, exact: true, how: '忽略大小写空格' };

  // 用 PostScript 名推断：SourceHanSansCN-Bold → 族 sourcehansanscn、样式 bold
  if (want.postScriptName) {
    const [psFam, psStyle = 'Regular'] = want.postScriptName.split('-');
    const pf = norm(psFam);
    const ps = normStyle(psStyle);
    const byPs = available.find((f) => norm(f.family) === pf && normStyle(f.style) === ps);
    if (byPs) return { font: byPs, exact: true, how: 'PostScript 名' };
    const famByPs = available.filter((f) => norm(f.family) === pf);
    const c = closestStyle(famByPs, psStyle);
    if (c) return { font: c, exact: false, how: '同族最接近的字重' };
  }

  const sameFamily = available.filter((f) => norm(f.family) === famN);
  const c = closestStyle(sameFamily, want.style);
  if (c) return { font: c, exact: false, how: '同族最接近的字重' };

  const fb = rules.text.fallbackFont;
  const fbFamily = available.filter((f) => f.family === fb.family);
  const fbc = closestStyle(fbFamily, want.style);
  if (fbc) return { font: fbc, exact: false, how: '回退字体' };
  return { font: fb, exact: false, how: '回退字体' };
}
