// 선수의 로마자 이름을 한글로 옮긴다. names-auto.ts가 쓴다.
// 고르는 순서:
//   1) 이름 전체 사전 FULL (스포츠 기사에서 굳은 유명 선수 표기, 동유럽·남미·아프리카·동아시아 이름)
//   2) 낱말 사전: 손 사전에 '!'로 적은 낱말 → names.csv(손으로 적은 787명)에서 배운 이름·성 → 손 사전 FIRST·LAST
//   3) 규칙: 국립국어원 외래어 표기법(영어 표기 세칙)을 따르되 기사에서 굳은 버릇(-son 슨, Jr. 주니어 …)을 따른다.
//      글자에 붙은 부호(č, ū, ñ, ö …)나 어미(-ić, -ez, -ov)로 영어가 아닌 이름을 알아보면 그 말의 소리값으로 읽는다.
//      모음으로 끝나는 긴 낱말(Tripucka, Augusto)과 아랍 이름(Abdul)은 글자 소리대로 읽는다.
// 이름과 성은 띄어 쓴다 (마이클 조던). 하이픈으로 이은 성은 붙여 쓴다 (샤이 길저스알렉산더). 중국 이름은 붙여 쓴다 (야오밍).
import { join } from 'node:path';
import { readCsv } from './csv.ts';
import { FIRST, FULL, LAST } from './hangul-dict.ts';

// ---------------------------------------------------------------- 한글 조합
const L = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const V = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const T = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const block = (l: string, v: string, t: string) => String.fromCharCode(0xac00 + (L.indexOf(l) * 21 + V.indexOf(v)) * 28 + T.indexOf(t));

// 소리 하나. c: 자음(반모음 w·y 포함), v: 모음. s: 짧은 모음 (영어에서 뒤의 p·t·k를 받침으로 적는다)
type Ph = { c?: string; v?: string; s?: boolean };

const PLAIN: Record<string, string> = { a: 'ㅏ', ae: 'ㅐ', e: 'ㅔ', i: 'ㅣ', o: 'ㅗ', u: 'ㅜ', eo: 'ㅓ', eu: 'ㅡ', oe: 'ㅚ', ue: 'ㅟ' };
const YV: Record<string, string> = { a: 'ㅑ', ae: 'ㅒ', e: 'ㅖ', i: 'ㅣ', o: 'ㅛ', u: 'ㅠ', eo: 'ㅕ', eu: 'ㅣ', oe: 'ㅚ', ue: 'ㅠ' };
const WV: Record<string, string> = { a: 'ㅘ', ae: 'ㅙ', e: 'ㅞ', i: 'ㅟ', o: 'ㅝ', u: 'ㅜ', eo: 'ㅝ', eu: 'ㅜ', oe: 'ㅞ', ue: 'ㅟ' };
const ONSET: Record<string, string> = {
  p: 'ㅍ', b: 'ㅂ', t: 'ㅌ', d: 'ㄷ', k: 'ㅋ', g: 'ㄱ', f: 'ㅍ', v: 'ㅂ', s: 'ㅅ', z: 'ㅈ', sh: 'ㅅ', zh: 'ㅈ', ch: 'ㅊ', j: 'ㅈ',
  ts: 'ㅊ', dz: 'ㅈ', m: 'ㅁ', n: 'ㄴ', ny: 'ㄴ', l: 'ㄹ', ly: 'ㄹ', r: 'ㄹ', h: 'ㅎ', x: 'ㅎ', th: 'ㅅ', dh: 'ㄷ',
};
const NO_Y = new Set(['ch', 'j', 'zh', 'ts', 'dz']); // 'ㅈ·ㅊ' 뒤에는 이중 모음을 쓰지 않는다 (쟈 → 자)
const Y_MERGE = new Set(['p', 'b', 't', 'd', 'k', 'g', 'f', 'v', 'm', 'n', 'h', 'l', 's', 'th']); // 휴, 뉴, 듀, 퓨 …
const W_MERGE = new Set(['k', 'g', 'h', 'x']); // 쿼, 과, 화 (그 밖의 자음 뒤 w는 '으'를 넣어 따로 적는다: 드와이트)
const LRMN = new Set(['l', 'r', 'm', 'n', 'ly', 'ny']);
const CODA_STOP: Record<string, string> = { p: 'ㅂ', t: 'ㅅ', k: 'ㄱ' };

// 소리 줄 → 한글. en: 영어 규칙(모음 앞이 아닌 r·h는 적지 않고, 짧은 모음 뒤 p·t·k는 받침으로)
function compose(ps: Ph[], en: boolean): string {
  const out: { l: string; v: string; t: string }[] = [];
  const add = (l: string, v: string, t = '') => out.push({ l, v, t });
  const last = () => out[out.length - 1];
  let prev: 'N' | 'V' | 'E' | 'T' = 'N'; // 바로 앞: 없음, 모음, '으'를 넣은 자음, 받침
  let pv: Ph | null = null;
  const vj = (c: string, glide: string, v: string) => {
    if (NO_Y.has(c)) return PLAIN[v];
    if (glide === 'w') return WV[v];
    if (glide === 'y' || c === 'sh' || c === 'ny' || c === 'ly') return YV[v];
    return PLAIN[v];
  };
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.v) { add('ㅇ', PLAIN[p.v]); prev = 'V'; pv = p; continue; }
    const c = p.c!;
    if (c === '|') continue;
    const n1 = ps[i + 1]?.c === '|' ? undefined : ps[i + 1], n2 = ps[i + 2];
    if (c === 'w' || c === 'y') {
      if (n1?.v) { add('ㅇ', vj('', c, n1.v)); pv = n1; i++; } else { add('ㅇ', c === 'y' ? 'ㅣ' : 'ㅜ'); pv = { v: 'i' }; }
      prev = 'V';
      continue;
    }
    const open = out.length > 0 && !last().t && (prev === 'V' || prev === 'E'); // 앞 음절에 받침을 붙일 수 있다
    if (n1?.v) {
      // 모음 앞: 첫소리. 모음 사이의 l은 'ㄹㄹ' (앨런, 블레이크)
      if ((c === 'l' || c === 'ly') && open) last().t = 'ㄹ';
      if (c === 'ng') { if (prev === 'V' && open) last().t = 'ㅇ'; add('ㅇ', PLAIN[n1.v]); } else add(ONSET[c], vj(c, '', n1.v));
      prev = 'V'; pv = n1; i++;
      continue;
    }
    if (n1?.c && (n1.c === 'y' || n1.c === 'w') && n2?.v) {
      if (n1.c === 'y' && Y_MERGE.has(c)) {
        if (c === 'l' && open) last().t = 'ㄹ';
        const cc = c === 'th' || c === 's' ? 'sh' : c; // 매슈
        add(ONSET[cc], vj(cc, 'y', n2.v)); prev = 'V'; pv = n2; i += 2;
        continue;
      }
      if (n1.c === 'w' && W_MERGE.has(c)) { add(ONSET[c], WV[n2.v]); prev = 'V'; pv = n2; i += 2; continue; }
    }
    // 모음 앞이 아니다: 받침 또는 '으'
    const end = !n1;
    const nc = n1?.c ?? '';
    if (c === 'm' || c === 'n' || c === 'ng') {
      const t = c === 'm' ? 'ㅁ' : c === 'n' ? 'ㄴ' : 'ㅇ';
      if (open) last().t = t; else add('ㅇ', 'ㅡ', t);
      prev = 'T';
      continue;
    }
    if (c === 'l') { if (open) last().t = 'ㄹ'; else add('ㅇ', 'ㅡ', 'ㄹ'); prev = 'T'; continue; }
    if (c === 'r') { if (!en) { add('ㄹ', 'ㅡ'); prev = 'E'; } continue; }
    if (c === 'h') { if (!en) { add('ㅎ', 'ㅡ'); prev = 'E'; } continue; }
    if (c === 'p' || c === 't' || c === 'k') {
      if (en && prev === 'V' && open && pv?.s && (end || !LRMN.has(nc))) { last().t = CODA_STOP[c]; prev = 'T'; continue; } // 캣, 스콧
      if (!en && c === 'k' && nc === 's' && prev === 'V' && open) { last().t = 'ㄱ'; prev = 'T'; continue; } // Aleksei 알렉세이, Max 막스
      add(ONSET[c], 'ㅡ'); prev = 'E';
      continue;
    }
    if (c === 'sh') add('ㅅ', end ? 'ㅣ' : 'ㅠ');
    else if (c === 'zh' || c === 'j') add('ㅈ', 'ㅣ');
    else if (c === 'ch') add('ㅊ', 'ㅣ');
    else if (c === 'ny') add('ㄴ', 'ㅣ');
    else if (c === 'ly') { if (open) last().t = 'ㄹ'; add('ㄹ', 'ㅣ'); }
    else add(ONSET[c] ?? 'ㅇ', 'ㅡ');
    prev = 'E';
  }
  return out.map((s) => block(s.l, s.v, s.t)).join('');
}

// ---------------------------------------------------------------- 영어 철자 → 소리
const isV = (ch: string | undefined) => !!ch && 'aeiouy'.includes(ch);
const S = (v: string): Ph => ({ v, s: true }); // 짧은 모음
const Lg = (v: string): Ph => ({ v }); // 긴 모음·이중 모음
const C = (c: string): Ph => ({ c });
const B: Ph = { c: '|' }; // 합성어의 경계: 앞 조각의 끝 자음을 낱말 끝처럼 적는다 (Strick|land 스트릭랜드)

type G = { t: 'V' | 'C'; g: string; i: number };

// 글자를 자소 묶음으로 나눈다 (ee, ou, ch, ck, 겹자음 …)
function graphemes(w: string): G[] {
  const VG = ['eigh', 'augh', 'ough', 'igh', 'eau', 'aa', 'ai', 'ay', 'au', 'aw', 'ea', 'ee', 'ei', 'ey', 'eu', 'ew', 'ie', 'oa', 'oe', 'oi', 'oo', 'ou', 'ow', 'oy', 'ue', 'uy'];
  const CG = ['tch', 'tth', 'sch', 'ch', 'sh', 'th', 'ph', 'gh', 'ck', 'qu', 'wh', 'dg'];
  const out: G[] = [];
  let i = 0;
  while (i < w.length) {
    const rest = w.slice(i);
    const ch = w[i];
    let g = '';
    let t: 'V' | 'C' = 'C';
    if (ch === 'y' && i === 0 && isV(w[1])) g = 'y';
    else if (ch === 'y' && i > 0 && isV(w[i + 1]) && /[aeiou]/.test(w.slice(0, i))) g = 'y'; // Kenyon, Royal: 반모음
    else if (isV(ch)) {
      t = 'V';
      g = VG.find((x) => rest.startsWith(x)) ?? ch;
      if (g === 'ie' && /^ie[ln]s?$/.test(rest) && i > 0) g = 'i'; // Daniel, Brien
      if (g === 'ue' && !/^ues?$/.test(rest) && !(/^ue[^aeioul]/.test(rest) && i > 0)) g = 'u'; // Samuel은 나누고, Buechler 뷰클러는 하나로
      if (g === 'oe' && !/^oes?$/.test(rest) && !(/^oe[^aeiouly]/.test(rest) && i > 0)) g = 'o'; // Joel, Noel은 나누고, Stroeder 스트로더는 하나로
      if (g === 'oa' && /^oah?$/.test(rest)) g = 'o'; // Noah
      if (g === 'uy' && w[i - 1] !== 'g') g = 'u';
      if (g === 'ey' && /^eyers?$/.test(rest)) g = 'eye'; // Meyer
      else if ((g === 'ay' || g === 'ey' || g === 'oy' || g === 'ow' || g === 'aw') && isV(w[i + 2]) && !/^[ae]y(e|es|er|ers)$/.test(rest)) g = ch; // Mayo, Royal, Howard: 반모음을 다음 모음에 붙인다
      if (g === 'eye') { out.push({ t, g, i }); i += 2; continue; }
    } else {
      g = CG.find((x) => rest.startsWith(x)) ?? ch;
      if (g === ch && w[i + 1] === ch) g = ch + ch; // 겹자음
    }
    out.push({ t, g, i });
    i += g.length;
  }
  return out;
}

// 합성어 꼬리: [꼬리, 소리, 경계를 둘까, 줄기가 자음으로 끝나야 하나]
const COMPOUND: [string, Ph[], boolean, boolean][] = [
  ['fields', [C('f'), Lg('i'), C('l'), C('dz')], true, false],
  ['field', [C('f'), Lg('i'), C('l'), C('d')], true, false],
  ['head', [C('h'), S('e'), C('d')], true, false],
  ['woods', [C('w'), S('u'), C('dz')], true, false],
  ['wood', [C('w'), S('u'), C('d')], true, false],
  ['worth', [C('w'), Lg('eo'), C('th')], true, false],
  ['ford', [C('f'), Lg('eo'), C('d')], true, false],
  ['land', [C('l'), S('ae'), C('n'), C('d')], true, false],
  ['house', [C('h'), Lg('a'), Lg('u'), C('s')], true, false],
  ['more', [C('m'), Lg('o'), Lg('eo')], true, false],
  ['dale', [C('d'), Lg('e'), Lg('i'), C('l')], true, false],
  ['gate', [C('g'), Lg('e'), Lg('i'), C('t')], true, false],
  ['burn', [C('b'), Lg('eo'), C('n')], true, false],
  ['well', [C('w'), S('e'), C('l')], true, false],
  ['way', [C('w'), Lg('e'), Lg('i')], true, false],
  ['berg', [C('b'), Lg('eo'), C('g')], true, false],
  ['burg', [C('b'), Lg('eo'), C('g')], true, false],
  ['bury', [C('b'), S('e'), C('r'), Lg('i')], true, false],
  ['stone', [C('s'), C('t'), Lg('o'), C('n')], true, false],
  ['brooks', [C('b'), C('r'), S('u'), C('k'), C('s')], true, false],
  ['brook', [C('b'), C('r'), S('u'), C('k')], true, false],
  ['waters', [C('w'), Lg('o'), C('t'), Lg('eo'), C('s')], true, false],
  ['water', [C('w'), Lg('o'), C('t'), Lg('eo')], true, false],
  ['shaw', [C('sh'), Lg('o')], true, false],
  ['ville', [C('v'), S('i'), C('l')], true, false],
  ['strong', [C('s'), C('t'), C('r'), S('o'), C('ng')], true, false],
  ['wright', [C('r'), Lg('a'), Lg('i'), C('t')], true, false],
  ['right', [C('r'), Lg('a'), Lg('i'), C('t')], true, false],
  ['hart', [C('h'), Lg('a'), C('t')], true, false],
  ['smith', [C('s'), C('m'), S('i'), C('th')], true, false],
  ['hill', [C('h'), S('i'), C('l')], true, false],
  ['ley', [C('l'), Lg('i')], true, true],
  ['ton', [C('t'), S('eo'), C('n')], true, true],
  ['son', [C('s'), S('eu'), C('n')], true, true],
  ['sen', [C('s'), S('eu'), C('n')], true, true],
  ['owski', [Lg('o'), C('f'), C('s'), C('k'), Lg('i')], false, false],
  ['ewski', [S('e'), C('f'), C('s'), C('k'), Lg('i')], false, false],
  ['man', [C('m'), S('eo'), C('n')], false, false],
  ['mann', [C('m'), S('eo'), C('n')], false, false],
];

// 낱말 하나 (소문자 a-z) → 소리 줄
function enWord(w: string, extraV = 0, inner = false): Ph[] {
  for (const [suf, ph, bd, cons] of COMPOUND) {
    if (!w.endsWith(suf) || w.length - suf.length < 3) continue;
    const stem = w.slice(0, -suf.length);
    if (!/[aeiouy]/.test(stem)) continue;
    if (cons && /[aeiouwyh]$/.test(stem) && !/[^aeiou](l|r)e$/.test(stem)) continue; // Mason, Dawson은 통째로 (Single|ton은 나눈다)
    if (stem.endsWith(suf[0]) || (suf[0] === 's' && /(s|x|z)$/.test(stem))) continue; // Sutton, Hutson
    if (stem.endsWith('e') && /^(ton|son|sen|ley)$/.test(suf) && !/(l|r)e$/.test(stem)) continue;
    const extra = ph.filter((p) => p.v).length;
    const useB = bd || (/^mann?$/.test(suf) && /ck$/.test(stem)); // Black|man 블랙먼 (Pittman은 피트먼)
    // -land는 줄기가 모음·r·w로 끝나면 '런드' (Garland 갈런드, Rowland 롤런드), 아니면 '랜드' (Strickland, Copeland)
    const tail = suf === 'land' && /([aeiouyrw]|(?<=[^aeiou])le)$/.test(stem) && !/e$/.test(stem) ? [C('l'), S('eo'), C('n'), C('d')] : ph;
    return [...enWord(stem, extraV + extra, true), ...(useB ? [B] : []), ...tail];
  }
  return enPh(w, extraV, inner);
}

// 강세: 대개 첫 음절. 두 음절에 끝 음절이 긴 모음(Malone, Jerome, Kareem, Latrell)이면 끝 음절
function stressOf(gs: G[], realV: number[], silent: Set<number>): number {
  if (realV.length !== 2) return 0;
  const k = realV[1];
  const g = gs[k].g;
  const nc = consAfter(gs, k);
  const rest = gs.slice(k).map((x) => x.g).join('');
  const magic = /^[aeiouy]$/.test(g) && nc.length === 1 && silent.has(k + 2) && nc[0].g !== 'r' && (nc[0].g.length === 1 || /^(th|ch|ph)$/.test(nc[0].g)) && !'xw'.includes(nc[0].g);
  if (magic && !/^(ine|ice|ace|age|ate|ive|ade)$/.test(rest.replace(/s$/, ''))) return 1;
  if (/^(ee|aa)/.test(g) && nc.length > 0) return 1;
  if (/^(ell|elle|ette|ique)s?$/.test(rest)) return 1;
  return 0;
}

// 영어 철자 → 소리 줄
// extraV: 합성어 뒤 조각의 모음 수 (Hamil|ton은 세 음절), inner: 뒤에 조각이 더 붙는다 (Harda|way의 a는 '어')
function enPh(word: string, extraV = 0, inner = false): Ph[] {
  let w = word.toLowerCase();
  w = w.replace(/^wr/, 'r').replace(/^rh/, 'r').replace(/^stephen/, 'steeven').replace(/^kn/, 'n').replace(/^ps/, 's').replace(/mb$/, 'm').replace(/mpf/, 'mf').replace(/gues?$/, (m) => (m.endsWith('s') ? 'gs' : 'g'));
  const gs = graphemes(w);
  const vIdx: number[] = [];
  gs.forEach((g, k) => { if (g.t === 'V') vIdx.push(k); });
  // 끝의 e는 소리 나지 않는다 (앞에 다른 모음이 있을 때). -es도 대개 같다
  const silent = new Set<number>();
  const lastK = gs.length - 1;
  if (vIdx.length > 1) {
    const k = vIdx[vIdx.length - 1];
    const g = gs[k];
    const before = gs[k - 1]?.g ?? '';
    const cl = gs.slice(0, k).reverse();
    const clusterBefore = cl.findIndex((x) => x.t === 'V');
    const consRun = gs.slice(k - clusterBefore, k).map((x) => x.g).join('');
    if (g.g === 'e' && k === lastK && gs[k - 1]?.t === 'C' && !/^(dr|tr|nt)$/.test(consRun)) silent.add(k);
    if (g.g === 'e' && k === lastK - 1 && gs[lastK].g === 's' && gs[k - 1]?.t === 'C' && !/^(s|ss|z|x|ch|sh|dg|tch|c|g|ce)$/.test(before)) silent.add(k);
    if (g.g === 'e' && k === lastK && gs[k - 1]?.t === 'V') silent.add(k);
    if (g.g === 'e' && k === lastK - 1 && gs[lastK].g === 's' && gs[k - 1]?.t === 'V') silent.add(k);
  }
  const realV = vIdx.filter((k) => !silent.has(k));
  const stress = stressOf(gs, realV, silent);
  const out: Ph[] = [];
  for (let k = 0; k < gs.length; k++) {
    const g = gs[k];
    if (silent.has(k)) continue;
    if (g.t === 'C') { out.push(...enCons(gs, k, w, silent)); continue; }
    const pos = realV.indexOf(k);
    out.push(...enVowel(gs, k, w, pos, stress, realV.length + extraV, silent, inner));
  }
  return enPost(out, w);
}

// 다음 모음 묶음까지의 자음 글자들
function consAfter(gs: G[], k: number): G[] {
  const r: G[] = [];
  for (let j = k + 1; j < gs.length && gs[j].t === 'C'; j++) r.push(gs[j]);
  return r;
}

function enVowel(gs: G[], k: number, w: string, pos: number, stress: number, nV: number, silent: Set<number>, inner = false): Ph[] {
  const st = pos === stress;
  const g = gs[k].g;
  const prevG = gs[k - 1]?.g ?? '';
  const nc = consAfter(gs, k);
  const ncs = nc.map((x) => x.g).join('');
  const ai = k + nc.length + 1;
  const nextSilentE = ai < gs.length && silent.has(ai);
  const after = ai < gs.length && !nextSilentE ? gs[ai] : undefined; // 자음 뒤의 (소리 나는) 모음 묶음
  const tail = w.slice(gs[k].i); // 이 모음부터 낱말 끝까지
  const atEnd = k === gs.length - 1;
  const single = (x: G | undefined) => !!x && (x.g.length === 1 || /^(th|ch|ph)$/.test(x.g)) && !'xw'.includes(x.g);
  const magic = nc.length === 1 && nextSilentE && single(nc[0]) && nc[0].g !== 'r' && /^[aeiouy]$/.test(g);
  // 한 자음 (+ r·l) 뒤에 모음: 열린 음절
  const open = !!after && nc.length === 1 && single(nc[0]);
  const openCl = open || (!!after && nc.length === 2 && single(nc[0]) && /^(r|l)$/.test(nc[1].g) && !/^(r|l|n|m)$/.test(nc[0].g)); // Latrell
  const r1 = nc[0]?.g === 'r' || nc[0]?.g === 'rr';
  const rAfter = r1 && (nc.length > 1 || !after); // r + 자음·끝: r은 적지 않는다
  const rVowel = r1 && !rAfter; // r + 모음
  const afterW = prevG === 'w' || prevG === 'qu' || prevG === 'wh';
  const firstSyl = pos === 0;

  if (!st) {
    if (g === 'a' && /^(c|g)$/.test(ncs) && nextSilentE) return [S('i')]; // Wallace, Savage
    if (g === 'ea' && /^th/.test(ncs) && after?.g === 'e') return [S('e')]; // Meriweather
    if (g === 'e' && r1 && nc.length === 1 && after && !firstSyl) return [S('eo')]; // Everett, Frederick
    if (magic) {
      if (g === 'a') return [Lg('e'), Lg('i')];
      if (g === 'e') return [Lg('i')];
      if (g === 'i' || g === 'y') return [Lg('a'), Lg('i')];
      if (g === 'o') return [Lg('o')];
      if (g === 'u') return [Lg('yu')];
    }
    // 첫 음절인데 강세가 없다 (Malone, Jerome, Kareem): 글자 소리대로
    if (firstSyl && (openCl || !nc.length || (r1 && nc.length === 1 && nc[0].g === 'r'))) {
      if (g === 'a') return [Lg('a')];
      if (g === 'e') return [S('e')];
      if (g === 'i') return [S('i')];
      if (g === 'y') return [Lg('a'), Lg('i')];
      if (g === 'o') return [Lg('o')];
      if (g === 'u') return [Lg('yu')];
      if (g === 'eu') return [Lg('yu')];
    }
    if (firstSyl && g === 'o' && nc[0]?.g === 'w') return [Lg('o')]; // Dowell
    if (firstSyl && g === 'a' && rAfter) return [Lg('a')]; // Darnell
    if (atEnd && inner && /^(a|o)$/.test(g)) return [S('eo')]; // Harda|way 하더웨이, Callo|way 캘러웨이
    if (atEnd) {
      if (g === 'a' || g === 'aa') return [Lg('a')];
      if (g === 'o' || g === 'ow' || g === 'oe') return [Lg('o')];
      if (g === 'y' || g === 'ey' || g === 'ie' || g === 'ee' || g === 'i' || g === 'ea') return [Lg('i')];
      if (g === 'e') return [Lg('e')];
      if (g === 'u' || g === 'ou') return [Lg('u')];
      if (g === 'ue' || g === 'ew') return [Lg('yu')];
      if (g === 'ay' || g === 'ai') return [Lg('e'), Lg('i')];
      if (g === 'oy') return [Lg('o'), Lg('i')];
    }
    if (/^(ee|ea|ie|ey)$/.test(g) && r1) return [Lg('i'), Lg('eo')]; // Laimbeer
    if (g === 'i' && r1 && after?.g === 'e' && !consAfter(gs, ai).length) return [Lg('i'), Lg('eo')]; // Xavier
    if (g === 'i' && !nc.length && after?.g === 'e' && /^er/.test(w.slice(after.i))) return [Lg('i')]; // Dozier의 i, 뒤의 er이 '어'
    if (rAfter && /^[aeiouy]$/.test(g)) return [Lg('eo')]; // -er, -ard, -or
    if (g === 'e') {
      if (gs[k - 1]?.g === 'i' && nc.length) return [S('eo')]; // Daniels 대니얼스
      if (nc[0]?.g === 'll') return [S('e')]; // -ell
      if (/^tt?$/.test(ncs) && !after) return prevG === 'rr' ? [S('eo')] : [S('e')]; // 베넷, 개럿
      if (ncs === 'l' && !after) return isV(w[gs[k].i - 1]) ? [S('e')] : [S('eo')]; // Joel / Nigel
      if (/^ns?$/.test(ncs) && !after) {
        if (prevG === 'v') return [S('eu')]; // Steven 스티븐
        if (/^(p|pp)$/.test(prevG)) return [S('e')]; // Pippen 피펜
        if (/^(ch|tch)$/.test(prevG)) return [S('i')]; // Kitchen 키친
        return [S('eo')]; // Allen, Warren, Owen, Juden
      }
      if (ncs === 'nc' && /^r/.test(prevG) && nextSilentE) return [S('eo')]; // Clarence
      if (ncs === 'dg' && nextSilentE) return [S('i')]; // Catledge
      if (/^sts?$/.test(ncs) && !after) return [S('i')]; // Forrest, Ernest
      if (/^(s|z)$/.test(ncs) && !after && /^(dg|g|ch|sh|tch)$/.test(prevG)) return [S('i')]; // Hodges
      return [S('e')];
    }
    if (g === 'i' || g === 'y') return nc.length ? [S('i')] : [Lg('i')];
    if (g === 'a') {
      if (ncs === 'c' && nextSilentE) return [S('i')]; // Wallace
      if (ncs === 'g' && nextSilentE) return [S('i')]; // Savage
      if (ncs === 'h' && !after) return [Lg('a')];
      if (!nc.length) return [Lg('a')]; // -ia-
      return [S('eo')];
    }
    if (g === 'o') {
      if (/^l(d|t|ph|f)/.test(ncs)) return [Lg('o')]; // Reynolds, Randolph
      if (!nc.length) return [Lg('o')]; // Antonio
      if (open && after) return [Lg('o')];
      if (/^s$/.test(ncs) && !after) return [Lg('o')]; // -os
      return [S('eo')];
    }
    if (g === 'u') {
      if (!nc.length && after) return [Lg('u')];
      if (open && /^(j|l|r|ch)$/.test(prevG)) return [Lg('u')];
      return [S('eo')];
    }
    if (g === 'ey' || g === 'ee' || g === 'ea' || g === 'ie') return [Lg('i')];
    if (g === 'eye') return [Lg('a'), Lg('i')];
    if (g === 'ai' || g === 'ay') return nc.length && !after && !nextSilentE ? [S('eo')] : [Lg('e'), Lg('i')]; // Tremaine
    if (g === 'oo') return [Lg('u')];
    if (g === 'ough') return [Lg('o')]; // Kimbrough
    if (g === 'ou') return [S('eo')];
    if (g === 'ow' || g === 'oe' || g === 'oa') return [Lg('o')];
    if (g === 'aw' || g === 'au') return [Lg('o')];
    if (g === 'ew' || g === 'ue' || g === 'eu') return [Lg('yu')];
    if (g === 'oi' || g === 'oy') return [Lg('o'), Lg('i')];
    return [S('eo')];
  }

  // 강세 있는 모음
  switch (g) {
    case 'a': {
      if (k === 0 && /^ale[xk]/.test(w)) return [S('a')]; // Alex, Alexis 알렉시스
      if (afterW && r1) return [Lg('o')]; // Ward, Warren, Warrick
      if (afterW && /^(ll|l)/.test(ncs) && (ncs !== 'l' || !after)) return [Lg('o')]; // Wallace, Walsh, Walton
      if (afterW && /^sh/.test(ncs)) return [S('eo')]; // Washington
      if (afterW && !magic) return [S('a')]; // Watson
      if (rAfter) return [Lg('a')]; // Carter, Mark
      if (rVowel) return [S('ae')]; // Harris, Larry
      if (k > 0 && (/^(ll)$/.test(ncs) && !after || /^l(t|d|k|c|s)/.test(ncs) || ncs === 'lk' || /^ll$/.test(ncs) && !after)) return [Lg('o')]; // Hall, Walter, Bald
      if (/^lm/.test(ncs)) return [Lg('a')]; // Palmer
      if (magic) return [Lg('e'), Lg('i')]; // Wade, Blake
      if (open && nV <= 2 && k > 0 && !(nc[0].g === 'g' && /^[iy]/.test(after!.g))) return [Lg('e'), Lg('i')]; // Jason, Davis, Jamie (Magic은 아님)
      if (atEnd) return [Lg('a')];
      if (!nc.length && after) return [Lg('e'), Lg('i')];
      return [S('ae')];
    }
    case 'e': {
      if (rAfter) return [Lg('eo')]; // Herb, Perkins
      if (magic) return [Lg('i')]; // Pete, Steve
      if (atEnd) return [Lg('i')];
      if (!nc.length && after) return [Lg('i')]; // Leon
      if (open && /^(t|v)$/.test(nc[0].g) && after?.g === 'e' && /^e(r|n|rs|ns|rsen|rson)$/.test(w.slice(after.i))) return [Lg('i')]; // Peter, Steven, Lever
      return [S('e')];
    }
    case 'i': {
      if (rAfter) return [Lg('eo')]; // Bird, Kirk
      if (magic) return [Lg('a'), Lg('i')]; // Mike
      if (!nc.length && after) return k === 0 ? [Lg('i')] : [Lg('a'), Lg('i')]; // Ian / Brian, Lionel
      if (/^ld/.test(ncs)) return [Lg('a'), Lg('i')]; // Childs, Wilder
      if (ncs === 'nd' && !after) return [Lg('a'), Lg('i')];
      if (open && nc[0].g === 'l' && /^(ey|y)$/.test(after?.g ?? '')) return [Lg('a'), Lg('i')]; // Riley, Wiley
      if (open && nc[0].g === 'n' && /^(er|or)s?$/.test(w.slice(after!.i))) return [Lg('a'), Lg('i')]; // Miner, Minor
      if (open && nV <= 2 && k > 0 && nc[0].g.length === 1 && !/^(v|r|x|w)$/.test(nc[0].g) && /^[aeiou](l|n|s|ns)$/.test(w.slice(after!.i))) return [Lg('a'), Lg('i')]; // Nigel, Simon, Titus (Minott, Minard는 아님)
      if (/^que$/.test(w.slice(gs[k + 1]?.i ?? 0)) || /^que/.test(w.slice(gs[k].i + 1))) return [Lg('i')]; // Dominique
      if (atEnd) return [Lg('i')];
      return [S('i')];
    }
    case 'y': {
      if (rAfter) return [Lg('eo')];
      if (magic) return [Lg('a'), Lg('i')]; // Kyle
      if (atEnd && nV === 1) return [Lg('a'), Lg('i')]; // Ty, Sly
      if (atEnd) return [Lg('i')];
      if (!nc.length && after) return [Lg('a'), Lg('i')]; // Bryant, Ryan
      if (open) return [Lg('a'), Lg('i')]; // Tyler, Byron
      return [S('i')];
    }
    case 'o': {
      if (rAfter) return [Lg('o')]; // Gordon, Ford
      if (magic) return [Lg('o')];
      if (/^l(d|t)/.test(ncs) || /^lm/.test(ncs)) return [Lg('o')];
      if (atEnd || (!nc.length && after)) return [Lg('o')];
      if (nc[0]?.g === 'w') return /^oward/.test(tail) ? [Lg('a')] : [Lg('o')]; // Howard 하워드 / Dowell 도웰, Bowie 보위
      if (afterW && /^l/.test(ncs)) return [S('u')]; // Wolf
      return [S('o')];
    }
    case 'u': {
      if (rAfter) return [Lg('eo')]; // Turner
      if (rVowel) return nc[0].g === 'rr' ? [S('eo')] : [Lg('yu')]; // Curry / Durant
      if (/^(b|p|f)$/.test(prevG) && /^(ll|sh|tch)$/.test(nc[0]?.g ?? '')) return [S('u')]; // Bullard, Bush, Butch
      if (magic || open || (!nc.length && after) || atEnd) return [Lg('yu')]; // Duke, Hubert, Duane, Lucas
      return [S('eo')]; // Duncan, Russell
    }
    case 'ai': case 'ay': case 'ei': case 'ey': case 'eigh': {
      if (g === 'ei' && /^n/.test(ncs)) return [Lg('a'), Lg('i')]; // Klein, Stein
      if (g === 'ei' && /^(th|d|ds|l|ls|ll|lls|r|rs)?$/.test(w.slice(gs[k].i + 2))) return [Lg('i')]; // Keith, Reid, Neil
      if (g === 'ei') return [Lg('a'), Lg('i')]; // Dreiling, Geiger, Eisley (독일계)
      if (g === 'ey' && (atEnd || ncs === 's' && !after) && !/^(r|h)$/.test(prevG)) return [Lg('i')]; // McKey, Keys
      if (g === 'ai' && r1) return [Lg('e'), Lg('eo')]; // Blair
      return [Lg('e'), Lg('i')]; // Bailey, Gray
    }
    case 'eye': return [Lg('a'), Lg('i')]; // Meyer
    case 'au': case 'aw': case 'augh': return [Lg('o')]; // Paul, Shaw
    case 'aa': return [Lg('a')];
    case 'ea': {
      if (rAfter && /^r(s|ce|son)?$/.test(w.slice(nc[0].i)) ) return [Lg('i'), Lg('eo')]; // Pearson 피어슨, Fears
      if (rAfter) return [Lg('eo')]; // Earl, Pearl
      if (r1) return [Lg('i'), Lg('eo')];
      if (/^th/.test(ncs) && after?.g === 'e') return [S('e')]; // Weather
      if (/^ks?$/.test(ncs) && !after) return [S('i')]; // Leaks
      return [Lg('i')]; // Dean, Neal
    }
    case 'ee': {
      if (r1) return [Lg('i'), Lg('eo')];
      if (/^ks?$/.test(ncs) && !after) return [S('i')]; // Cheeks 칙스, Meeks 믹스
      return [Lg('i')];
    }
    case 'ie': return r1 ? [Lg('i'), Lg('eo')] : [Lg('i')]; // Pierce, Fields
    case 'eu': case 'ew': return /^(l|r|ch|j|s|w|y|sh)$/.test(prevG) ? [Lg('u')] : [Lg('yu')];
    case 'oo': {
      if (r1) return [Lg('u'), Lg('eo')]; // Moore
      if (/^(k|d|t)s?$/.test(ncs) && !after) return [S('u')]; // Brook, Wood
      return [Lg('u')];
    }
    case 'ou': {
      if (/^g/.test(ncs) || /^ng/.test(ncs)) return [S('eo')]; // Doug, Young
      if (atEnd || (!nc.length && after)) return [Lg('u')]; // Lou, Louis
      if (r1) return [Lg('o')];
      return [Lg('a'), Lg('u')]; // Shouse
    }
    case 'ough': return [Lg('o')];
    case 'ow': return atEnd ? [Lg('o')] : [Lg('a'), Lg('u')]; // Barlow / Brown
    case 'oa': case 'oe': return [Lg('o')];
    case 'oi': case 'oy': return [Lg('o'), Lg('i')];
    case 'ue': return /^(l|r|j)$/.test(prevG) ? [Lg('u')] : [Lg('yu')]; // Blue / Perdue
    case 'uy': case 'igh': return [Lg('a'), Lg('i')];
    case 'eau': return [Lg('o')];
  }
  return [S('eo')];
}

function enCons(gs: G[], k: number, w: string, silent: Set<number>): Ph[] {
  const g = gs[k].g;
  const prev = gs[k - 1];
  const next = gs[k + 1];
  const nv = next?.t === 'V' ? next.g : '';
  const front = /^[eiy]/.test(nv);
  const start = k === 0;
  const finalE = next && silent.has(k + 1);
  switch (g) {
    case 'b': return [C('b')];
    case 'bb': return k === gs.length - 1 ? [C('p')] : [C('b')]; // Webb 웹
    case 'c': case 'cc': return front ? (g === 'cc' ? [C('k'), C('s')] : [C('s')]) : [C('k')];
    case 'ck': return [C('k')];
    case 'ch': {
      if (/^(r|l)/.test(w.slice(gs[k].i + 2))) return [C('k')]; // Chris
      if (/^mich(ae|ea)l/.test(w)) return [C('k')]; // Michael
      return [C('ch')];
    }
    case 'tch': return [C('ch')];
    case 'sch': return [C('sh')];
    case 'd': case 'dd': return next?.g === 's' && k === gs.length - 2 ? [] : [C('d')]; // -ds는 enPost에서 '즈'
    case 'dg': return front || finalE ? [C('j')] : [C('d'), C('g')]; // Hodge / Edgar
    case 'f': case 'ff': return [C('f')];
    case 'ph': return /^phens?$/.test(w.slice(gs[k].i)) ? [C('v')] : [C('f')]; // Stephen 스티븐
    case 'g': case 'gg': {
      if (g === 'g' && front && !start && prev?.g === 'n') return finalE || /^e?s$/.test(w.slice(gs[k].i + 1)) ? [C('j')] : [C('g')]; // Ainge / Ingels
      if (g === 'g' && front && !start && !/^(ey|y)$/.test(nv) && !/^(er|ers)$/.test(w.slice(gs[k].i + 1)) || (g === 'g' && front && prev?.t === 'V' && /^ers?$/.test(w.slice(gs[k].i + 1)) && /o|a/.test(prev.g))) return [C('j')]; // Rogers, Page
      if (g === 'g' && start && /^(eo|en|ene|e[^re]|er[aeiou])/.test(w.slice(1)) && !/^ei/.test(w.slice(1))) return [C('j')]; // George, Gene, Gerald
      return [C('g')];
    }
    case 'gh': return start ? [C('g')] : [];
    case 'h': {
      if (!start && !nv) return [];
      if (/ham$/.test(w) && !start && k === gs.length - 3) return []; // Durham, Bingham
      return [C('h')];
    }
    case 'j': return [C('j')];
    case 'k': case 'kk': return [C('k')];
    case 'l': case 'll': {
      if (prev?.g === 'o' && next?.g === 'm') return []; // Holmes
      if (prev?.g === 'a' && next?.g === 'k') return []; // Walker
      if (prev?.g === 'a' && next?.g === 'm') return []; // Palmer
      return [C('l')];
    }
    case 'm': case 'mm': return [C('m')];
    case 'n': case 'nn': {
      const nx = next?.g ?? '';
      const nn = gs[k + 2]?.g ?? '';
      if (g === 'n' && (nx === 'k' || nx === 'ck' || nx === 'x' || nx === 'qu' || (nx === 'c' && !/^[eiy]/.test(nn))) && !(nx === 'c' && nn === 'r')) return [C('ng')]; // Frank, Duncan (Moncrief는 아님)
      return [C('n')];
    }
    case 'p': case 'pp': return [C('p')];
    case 'qu': return /^que?s?$/.test(w.slice(gs[k].i)) ? [C('k')] : [C('k'), C('w')];
    case 'r': case 'rr': return [C('r')];
    case 's': case 'ss': {
      if (g === 's' && finalE && prev?.t === 'V' && /^(o|i|u)$/.test(prev.g)) return [C('z')]; // Rose, Wise, Buse
      if (g === 's' && /^es$/.test(w.slice(gs[k].i + 1)) && prev?.t === 'V') return [C('z')]; // Moses
      if (g === 's' && /^(m|n)$/.test(prev?.g ?? '') && /^(ey|ie|y)$/.test(w.slice(gs[k].i + 1))) return [C('z')]; // Ramsey 램지
      return [C('s')];
    }
    case 'sh': return [C('sh')];
    case 't': case 'tt': {
      if (g === 't' && /^i(a|o)/.test(w.slice(gs[k].i + 1)) && prev?.g === 's') return [C('ch')]; // Christian
      if (g === 't' && /^i(on|an)/.test(w.slice(gs[k].i + 1)) && k > 0) return [C('sh')];
      if (next?.g === 's' && k === gs.length - 2) return []; // -ts는 enPost에서 '츠'
      if (next?.g === 'z' || next?.g === 'zz') return [C('ts')];
      return [C('t')];
    }
    case 'th': case 'tth': {
      if (/^thom/.test(w.slice(gs[k].i))) return [C('t')];
      if (/^ers?$/.test(w.slice(gs[k].i + 2)) && prev?.t === 'V' && g === 'th') return [C('dh')]; // Weather, Strothers
      return [C('th')];
    }
    case 'v': return [C('v')];
    case 'w': return [C('w')];
    case 'wh': return [C('h'), C('w')];
    case 'x': return start ? [C('z')] : [C('k'), C('s')];
    case 'y': return [C('y')];
    case 'z': case 'zz': return prev?.g === 't' ? [] : [C('z')];
  }
  if (g.length === 2 && g[0] === g[1]) return enCons([{ t: 'C', g: g[0], i: gs[k].i }], 0, w, new Set());
  return [];
}

// 소리 줄을 고친다: 유, ng+g, 끝의 -ts·-ds, -son 슨
function enPost(ps: Ph[], w: string): Ph[] {
  const out: Ph[] = [];
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.v === 'yu') {
      const pc = out[out.length - 1]?.c;
      if (pc && /^(j|ch|sh|r|zh|y|l)$/.test(pc)) out.push(Lg('u'));
      else out.push(C('y'), Lg('u'));
      continue;
    }
    if (p.c === 'n' && ps[i + 1]?.c === 'g') { out.push(C('ng')); if (ps[i + 2]?.v || ps[i + 2]?.c === 'r' || ps[i + 2]?.c === 'l') out.push(C('g')); i++; continue; }
    out.push(p);
  }
  if (/ts$|tz$/.test(w) && out[out.length - 1]?.c === 's') out[out.length - 1] = C('ts'); // Roberts 로버츠
  else if (/ds$/.test(w) && out[out.length - 1]?.c === 's') out[out.length - 1] = C('dz'); // Edwards 에드워즈
  else if (/tes$/.test(w) && out[out.length - 2]?.c === 't' && out[out.length - 1]?.c === 's') out.splice(out.length - 2, 2, C('ts')); // Bates 베이츠
  const n = out.length;
  if (n >= 3 && out[n - 1].c === 'n' && out[n - 2].s && /^(eo|e|o)$/.test(out[n - 2].v ?? '') && /^(s|z)$/.test(out[n - 3].c ?? '')) out[n - 2] = S('eu'); // Jason 제이슨
  return out;
}

// ---------------------------------------------------------------- 영어가 아닌 이름 (소리값대로)
// la: 말을 알 수 없지만 영어 같지 않은 이름 (Tripucka, Iavaroni, Augusto). 글자 소리대로 읽고 j·c·g는 영어처럼
type Lang = 'sh' | 'lt' | 'lv' | 'cs' | 'pl' | 'ru' | 'es' | 'pt' | 'it' | 'fr' | 'de' | 'tr' | 'gr' | 'af' | 'fi' | 'la';

// 글자 부호와 어미로 말을 짐작한다. 영어로 보면 null
export function guessLang(tok: string): Lang | null {
  const t = tok.normalize('NFC');
  if (/[ėūųį]/i.test(t) || /(auskas|aitis|ūnas|evičius|čius|onis)$/i.test(t)) return 'lt';
  if (/[āēīņļģķ]/i.test(t)) return 'lv';
  if (/[ěřů]/i.test(t)) return 'cs';
  if (/[ıİşğ]/.test(t)) return 'tr';
  if (/[ș]/.test(t)) return 'sh';
  if (/[čćšžđ]/i.test(t)) return 'sh';
  if (/[ãõ]|ção$/i.test(t)) return 'pt';
  if (/[ñ]/i.test(t)) return 'es';
  if (/[ëïôœ]|ée$/i.test(t)) return 'fr';
  if (/[äöüß]/i.test(t)) return 'de';
  if (/[áíóúé]/i.test(t)) return 'es';
  if (/[àèìòù]/i.test(t)) return 'it';
  if (/(vić|vic|ović|ovic|evic|ić|ovich|evich)$/i.test(t) && t.length > 4) return 'sh';
  if (/[^e]ez$/i.test(t) && t.length > 4) return 'es'; // Gonzalez, Rodriguez
  if (/(ov|ev|enko|chuk|yuk)$/i.test(t) && t.length > 4) return 'ru'; // Volkov, Medvedenko
  return null;
}

// 모음과 자음을 글자 그대로의 소리값으로 읽는다 (외래어 표기법의 각 언어 세칙을 줄여 옮김)
function xxPh(word: string, lang: Lang): Ph[] {
  const w = word.normalize('NFC').toLowerCase();
  const out: Ph[] = [];
  const vow = (ch: string) => /[aeiouyáéíóúàèìòùâêîôûäëïöüāēīūėįųõãåæøœıy]/.test(ch);
  const VMAP: Record<string, string> = {
    a: 'a', á: 'a', à: 'a', â: 'a', ā: 'a', ã: 'a', ä: 'ae', å: 'o', æ: 'ae',
    e: 'e', é: 'e', è: 'e', ê: 'e', ë: 'e', ē: 'e', ė: 'e', ę: 'e',
    i: 'i', í: 'i', ì: 'i', î: 'i', ï: 'i', ī: 'i', į: 'i', ı: 'eu', y: 'i',
    o: 'o', ó: 'o', ò: 'o', ô: 'o', õ: 'o', ö: 'oe', ø: 'oe', œ: 'oe',
    u: 'u', ú: 'u', ù: 'u', û: 'u', ū: 'u', ų: 'u', ü: 'ue',
  };
  let i = 0;
  const at = (k: number) => w[i + k] ?? '';
  while (i < w.length) {
    const ch = w[i];
    const nx = at(1);
    const rest = w.slice(i);
    // 모음
    if (vow(ch) && !(ch === 'y' && vow(nx) && (i === 0 || vow(w[i - 1])))) {
      if (lang === 'fr' && rest.startsWith('ou')) { out.push(Lg('u')); i += 2; continue; }
      if ((lang === 'fr') && (rest.startsWith('eau') )) { out.push(Lg('o')); i += 3; continue; }
      if (lang === 'fr' && rest.startsWith('au')) { out.push(Lg('o')); i += 2; continue; }
      if (lang === 'fr' && rest.startsWith('ai')) { out.push(Lg('e')); i += 2; continue; }
      if (lang === 'fr' && rest.startsWith('oi')) { out.push(Lg('u'), Lg('a')); i += 2; continue; }
      if (lang === 'fr' && /^e$|^es$/.test(rest) && i > 0) { i += rest.length === 2 ? 1 : 1; continue; }
      if ((lang === 'gr' || lang === 'la' || lang === 'ru') && rest.startsWith('ou')) { out.push(Lg('u')); i += 2; continue; }
      if (lang === 'la' && ch === nx) { i++; continue; } // Alaa 알라
      if (lang === 'de' && rest.startsWith('ei')) { out.push(Lg('a'), Lg('i')); i += 2; continue; }
      if (lang === 'de' && rest.startsWith('ie')) { out.push(Lg('i')); i += 2; continue; }
      if (lang === 'de' && rest.startsWith('eu')) { out.push(Lg('o'), Lg('i')); i += 2; continue; }
      if (lang === 'pt' && /^(ão|ã)$/.test(rest.slice(0, 2)) ) { out.push(Lg('a'), C('ng')); i += rest.startsWith('ão') ? 2 : 1; continue; }
      if (lang === 'pt' && i === w.length - 1 && ch === 'o') { out.push(Lg('u')); i++; continue; }
      if (lang === 'pt' && i === w.length - 1 && ch === 'e') { out.push(Lg('i')); i++; continue; }
      if (lang === 'de' && ch === 'e' && rest === 'er') { out.push(Lg('eo')); i += 2; continue; }
      out.push(Lg(VMAP[ch] ?? 'eo'));
      i++;
      continue;
    }
    // 자음
    if (lang === 'fr' && i === w.length - 1 && /[tdxs]/.test(ch) && i > 0) { i++; continue; } // 프랑스어 끝 자음은 읽지 않는다
    const two = rest.slice(0, 2);
    const nextV = vow(nx);
    let ph: string[] | null = null;
    let len = 1;
    if (two === nx + nx && false) len = 2;
    if (ch === nx && ch !== 'n' && !(lang === 'es' && ch === 'l') && !(lang === 'es' && ch === 'r')) { i++; continue; } // 겹자음은 하나로
    switch (ch) {
      case 'b': ph = ['b']; break;
      case 'c':
        if (lang === 'sh' || lang === 'lt' || lang === 'lv' || lang === 'cs' || lang === 'pl') {
          if (nx === 'h' && lang === 'sh' && rest === 'ch') { ph = ['ch']; len = 2; } // Stipanovich 스티파노비치
          else if (nx === 'h') { ph = ['x']; len = 2; } else if (nx === 'z' && lang === 'pl') { ph = ['ch']; len = 2; }
          else if (lang === 'sh' && rest === 'c' && w[i - 1] === 'i') ph = ['ch']; // 부호를 뺀 -vic는 -vić로 읽는다
          else ph = ['ts'];
        } else if (lang === 'tr') ph = ['j'];
        else if (lang === 'it') {
          if (nx === 'h') { ph = ['k']; len = 2; } else if (/[ei]/.test(nx)) { ph = ['ch']; if (at(1) === 'i' && vow(at(2))) len = 2; } else ph = ['k'];
        } else if (lang === 'es' || lang === 'pt' || lang === 'fr' || lang === 'la') {
          if (nx === 'h') { ph = [lang === 'es' || lang === 'la' ? 'ch' : 'sh']; len = 2; } else if (nx === 'k') { ph = ['k']; len = 2; } else ph = /[eiéí]/.test(nx) ? ['s'] : ['k'];
        } else if (lang === 'de') { if (nx === 'h') { ph = ['x']; len = 2; } else if (nx === 'k') { ph = ['k']; len = 2; } else ph = ['ts']; }
        else ph = nx === 'h' ? (len = 2, ['ch']) : ['k'];
        break;
      case 'č': case 'ć': case 'ç': ph = ch === 'ç' && lang !== 'tr' ? ['s'] : ['ch']; break;
      case 'd':
        if (nx === 'ž' || (nx === 'j' && lang === 'sh')) { ph = ['j']; len = 2; } else if (nx === 'z' && lang === 'pl') { ph = ['dz']; len = 2; } else ph = ['d'];
        if (lang === 'pt' && /^(i|e$)/.test(nx + (at(2) === '' ? '$' : ''))) ph = ['j'];
        break;
      case 'đ': ph = ['j']; break;
      case 'f': ph = ['f']; break;
      case 'g':
        if (lang === 'it' && nx === 'h') { ph = ['g']; len = 2; }
        else if (lang === 'it' && /[ei]/.test(nx)) { ph = ['j']; if (nx === 'i' && vow(at(2))) len = 2; }
        else if (lang === 'it' && nx === 'n') { ph = ['ny']; len = 2; }
        else if (lang === 'es' && /[eiéí]/.test(nx)) ph = ['x'];
        else if ((lang === 'pt' || lang === 'fr') && /[eiéí]/.test(nx)) ph = ['zh'];
        else if ((lang === 'es' || lang === 'pt' || lang === 'fr') && nx === 'u' && /[eiéí]/.test(at(2))) { ph = ['g']; len = 2; }
        else if (lang === 'gr' && /[iy]/.test(nx) && vow(at(2))) { ph = ['y']; len = 2; }
        else if (lang === 'fr' && nx === 'n') { ph = ['ny']; len = 2; }
        else ph = ['g'];
        break;
      case 'ğ': ph = []; break;
      case 'h':
        if (lang === 'es' || lang === 'fr' || lang === 'pt' || lang === 'it') ph = [];
        else if (lang === 'la' && !nextV) ph = []; // Mahmoud 마무드
        else ph = ['h'];
        break;
      case 'j':
        if (lang === 'es') ph = ['x'];
        else if (lang === 'pt' || lang === 'fr' || lang === 'tr') ph = ['zh'];
        else if (lang === 'af' || lang === 'la') ph = ['j'];
        else ph = ['y'];
        break;
      case 'k': ph = ['k']; if (nx === 'h' && lang !== 'gr') { ph = ['x']; len = 2; } break;
      case 'l':
        if (lang === 'es' && nx === 'l') { ph = ['y']; len = 2; }
        else if ((lang === 'sh' || lang === 'pt') && (nx === 'j' || nx === 'h') && (lang === 'sh' ? nx === 'j' : nx === 'h')) { ph = ['ly']; len = 2; }
        else ph = ['l'];
        break;
      case 'ļ': ph = ['ly']; break;
      case 'm': ph = ['m']; break;
      case 'n':
        if (nx === 'n') { ph = ['n']; len = 2; }
        else if ((lang === 'sh' && nx === 'j') || (lang === 'pt' && nx === 'h')) { ph = ['ny']; len = 2; }
        else if (/[kg]/.test(nx) && /^(es|pt|it|de|la)$/.test(lang)) ph = ['ng'];
        else if (lang === 'fr' && !nextV && nx !== 'n') ph = ['ng'];
        else ph = ['n'];
        break;
      case 'ñ': case 'ņ': ph = ['ny']; break;
      case 'p': ph = ['p']; if (nx === 'h') { ph = ['f']; len = 2; } break;
      case 'q': ph = ['k']; if (nx === 'u') len = 2; break;
      case 'r': // 끝의 r: la는 읽지 않는다 (Jabbar 자바)
        ph = ['r']; if (nx === 'r') len = 2; if (lang === 'la' && i === w.length - 1) ph = [];
        break;
      case 'ř': ph = ['r', 'zh']; break;
      case 's':
        if (nx === 'h' && lang !== 'gr') { ph = ['sh']; len = 2; }
        else if (lang === 'de' && /^sch/.test(rest)) { ph = ['sh']; len = 3; }
        else if (lang === 'de' && /^s[tp]/.test(rest) && i === 0) ph = ['sh'];
        else if (lang === 'pl' && nx === 'z') { ph = ['sh']; len = 2; }
        else if (lang === 'pt' && i > 0 && vow(w[i - 1]) && nextV) ph = ['z'];
        else if (lang === 'it' && nx === 'c' && /[ei]/.test(at(2))) { ph = ['sh']; len = 2; }
        else ph = ['s'];
        if (lang === 'sh' && ph[0] === 's' && nx === 's') len = 2;
        break;
      case 'š': case 'ș': case 'ş': ph = ['sh']; break;
      case 't':
        if (nx === 'h' && lang !== 'de') { ph = lang === 'gr' ? ['t'] : ['t']; len = 2; }
        else if (lang === 'pt' && /^(i|e$)/.test(nx + (at(2) === '' ? '$' : ''))) ph = ['ch'];
        else if ((lang === 'de') && nx === 'z') { ph = ['ts']; len = 2; }
        else ph = ['t'];
        break;
      case 'ț': ph = ['ts']; break;
      case 'v': ph = /^(ru|sh|cs|pl|lt|lv)$/.test(lang) && i === w.length - 1 ? ['f'] : ['v']; break; // Volkov 볼코프
      case 'w': ph = lang === 'pl' || lang === 'de' ? ['v'] : ['w']; break;
      case 'x': ph = lang === 'es' && i === 0 ? ['s'] : lang === 'pt' ? ['sh'] : ['k', 's']; break;
      case 'y': ph = ['y']; break;
      case 'z':
        if (lang === 'es') ph = ['s'];
        else if (lang === 'it') ph = nx === 'z' ? (len = 2, ['ts']) : ['dz'];
        else if (lang === 'de') ph = ['ts'];
        else ph = ['z'];
        break;
      case 'ž': ph = ['zh']; break;
      case 'ß': ph = ['s']; break;
      case "'": ph = []; break;
      default: ph = [];
    }
    for (const c of ph) out.push(C(c));
    i += len;
  }
  // 슬라브·발트 말의 j(반모음)가 자음 뒤·끝에 오면 '이'
  return out;
}

// ---------------------------------------------------------------- 이름 조각
const LETTER: Record<string, string> = {
  A: '에이', B: '비', C: '시', D: '디', E: '이', F: '에프', G: '지', H: '에이치', I: '아이', J: '제이', K: '케이', L: '엘', M: '엠',
  N: '엔', O: '오', P: '피', Q: '큐', R: '알', S: '에스', T: '티', U: '유', V: '브이', W: '더블유', X: '엑스', Y: '와이', Z: '지',
};
const SUFFIX: Record<string, string> = { 'jr.': '주니어', jr: '주니어', 'sr.': '시니어', sr: '시니어', ii: '2세', iii: '3세', iv: '4세', v: '5세' };
// 낙타 등 꼴 이름의 앞 조각 (DeMarcus, LaMelo, McHale, VanVleet)
const PREFIX: Record<string, string> = {
  mc: '맥', mac: '매', de: '디', da: '다', di: '디', du: '듀', la: '라', le: '르', lo: '로', ja: '자', je: '제', jo: '조', ka: '카',
  ke: '키', ma: '마', mar: '마', ra: '라', ty: '타이', van: '밴', von: '폰', st: '세인트', o: '오', d: '디', n: '은', sir: '서',
};

export type Lexicon = { first: Map<string, string>; last: Map<string, string>; any: Map<string, string> };
type Role = 'first' | 'last' | 'mid';

const key = (s: string) => s.normalize('NFC').toLowerCase();
const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');

// 모음(a·i·o)으로 끝나고 모음 글자가 셋 이상인 낱말은 영어 이름이 아닌 경우가 많다 (Tripucka, Augusto, Rusconi).
// 이 짐작은 그 낱말에만 쓰고, 이름의 다른 조각으로 넘기지 않는다
function latinish(a: string): boolean {
  if (!/[aio]$/.test(a) || /y|oo|ee|sk[iy]$/.test(a)) return false;
  return (a.match(/[aeiou]+/g) ?? []).length >= 2 && (a.match(/[aeiou]/g) ?? []).length >= 3; // Mario, Antonio
}

// 아랍 이름 (Abdul, Abdelnaby, Mustaf): 글자 소리대로 읽는다
function arabic(a: string): boolean {
  return /^(abd[aeiou]|mahm|moham|muham|mustaf)/.test(a);
}

// 이름 조각 하나를 규칙으로 옮긴다 (사전을 보지 않는다)
export function ruleToken(tok: string, lang: Lang | null = guessLang(tok)): string {
  const t = tok.replace(/[.]/g, '');
  if (!t) return '';
  const a = strip(t).toLowerCase().replace(/[^a-z]/g, '');
  if (/^abd/.test(a) && arabic(a)) return '압' + compose(xxPh(a.slice(2), 'la'), false); // Abdul 압둘
  if (lang && lang !== 'fi') return compose(xxPh(t, lang), false);
  if (latinish(a) || arabic(a)) return compose(xxPh(a, 'la'), false);
  if (/(eaux?|oit|ault)$/.test(a)) return compose(xxPh(a, 'fr'), false); // Thibeaux 티보, Benoit 베누아 (이 낱말만)
  return compose(enWord(a), true);
}

function initials(tok: string): string | null {
  // J.R. / A.C. / OG / RJ / KZ / TJ (마침표로 끊었거나 모두 대문자인 두세 글자)
  if (/^([A-Z]\.){1,3}$/.test(tok) || /^([A-Z]\.\s?)+$/.test(tok)) return tok.replace(/[^A-Z]/g, '').split('').map((c) => LETTER[c]).join('');
  if (/^[A-Z]{2,3}$/.test(tok) && !/^[AEIOU]/.test(tok.slice(1))) return tok.split('').map((c) => LETTER[c]).join('');
  if (/^[A-Z]{2}$/.test(tok)) return tok.split('').map((c) => LETTER[c]).join('');
  return null;
}

// 낱말 사전: 손 사전의 '!' 항목 → names.csv에서 배운 것 → 손 사전. 부호를 뗀 꼴(Lopez)로 찾는 것은 손 사전만
function lookup(tok: string, role: Role, lex: Lexicon, useManual: boolean): string | null {
  const k = key(tok);
  const ks = key(strip(tok));
  const m1 = role === 'last' ? LAST : FIRST;
  const m2 = role === 'last' ? FIRST : LAST;
  if (useManual) {
    const strong = m1.get('!' + k) ?? m2.get('!' + k);
    if (strong) return strong;
  }
  const own = role === 'first' ? lex.first : role === 'last' ? lex.last : null;
  const hit = own?.get(k) ?? lex.any.get(k);
  if (hit) return hit;
  if (!useManual) return null;
  return m1.get(k) ?? m1.get(ks) ?? m2.get(k) ?? m2.get(ks) ?? null;
}

function token(tok: string, role: Role, lex: Lexicon, useManual: boolean, lang: Lang | null): string {
  const ini = initials(tok);
  if (ini) return ini;
  const hit = lookup(tok, role, lex, useManual);
  if (hit) return hit;
  // 하이픈: 조각마다 옮겨 붙인다
  if (tok.includes('-')) {
    const parts = tok.split('-').filter(Boolean);
    const ar = parts.some((p) => arabic(strip(p).toLowerCase())) ? 'la' : null; // Abdul-Rauf 압둘라우프
    return parts.map((p) => token(p, role === 'first' ? 'first' : 'last', lex, useManual, guessLang(p) ?? ar ?? lang)).join('');
  }
  // 아포스트로피: O'Neal, De'Aaron, N'Diaye, 끝에 붙은 것(Dontae')은 버린다
  const t = tok.replace(/[’']$/, '').replace(/’/g, "'");
  if (t !== tok) return token(t, role, lex, useManual, lang);
  const ap = t.match(/^([^']+)'(.+)$/);
  if (ap) {
    const [, a, b] = ap;
    const head = PREFIX[a.toLowerCase()] ?? token(a, role, lex, useManual, lang);
    const tail = token(b[0].toUpperCase() + b.slice(1), role, lex, useManual, lang);
    return head + tail;
  }
  // 낙타 등: McHale, DeMarcus, LaMelo, VanVleet
  const cm = t.match(/^(Mc|Mac|De|Da|Di|Du|La|Le|Lo|Ja|Je|Jo|Ka|Ke|Ma|Mar|Ra|Ty|Van|Von|St)([A-Z].+)$/);
  if (cm) {
    const [, a, b] = cm;
    const tail = lookup(b, role, lex, useManual) ?? ruleToken(b, lang);
    let head = PREFIX[a.toLowerCase()];
    if (a === 'Mc' && /^[AEIOU]/.test(b)) head = '맥';
    return head + tail;
  }
  return ruleToken(t, lang);
}

// ---------------------------------------------------------------- 사전 배우기
const kparts = (kr: string) => kr.trim().split(/\s+/);

// 이름을 조각으로 나눈다: 머리글자(J. J.)는 하나로, Jr. 같은 꼬리는 떼어 낸다
export function splitName(en: string): { toks: string[]; suffix: string | null } {
  let s = en.normalize('NFC').trim().replace(/\s+/g, ' ');
  let suffix: string | null = null;
  const m = s.match(/,?\s+(Jr\.?|Sr\.?|II|III|IV|V)$/);
  if (m) { suffix = m[1]; s = s.slice(0, m.index).trim(); }
  const raw = s.split(' ');
  const toks: string[] = [];
  for (const r of raw) {
    const prev = toks[toks.length - 1];
    if (prev && /^([A-Z]\.)+$/.test(prev) && /^([A-Z]\.)+$/.test(r)) toks[toks.length - 1] = prev + r;
    else toks.push(r);
  }
  return { toks, suffix };
}

const suffixKr = (s: string) => SUFFIX[s.toLowerCase()] ?? '';

export function emptyLexicon(): Lexicon {
  return { first: new Map(), last: new Map(), any: new Map() };
}

// (영어, 한글) 짝에서 이름·성 낱말을 배운다. 같은 낱말이 여러 번이면 많이 쓴 쪽
export function learn(pairs: { en: string; kr: string }[]): Lexicon {
  const counts = { first: new Map<string, Map<string, number>>(), last: new Map<string, Map<string, number>>(), any: new Map<string, Map<string, number>>() };
  const bump = (m: Map<string, Map<string, number>>, k: string, v: string) => {
    const c = m.get(k) ?? m.set(k, new Map()).get(k)!;
    c.set(v, (c.get(v) ?? 0) + 1);
  };
  for (const { en, kr } of pairs) {
    const { toks, suffix } = splitName(en);
    let ks = kparts(kr);
    if (suffix && ks.length && ks[ks.length - 1] === suffixKr(suffix)) ks = ks.slice(0, -1);
    if (ks.length !== toks.length) continue;
    toks.forEach((t, i) => {
      if (initials(t)) return;
      if (/[A-Za-z]/.test(ks[i])) return; // 'B.'처럼 로마자를 그대로 둔 것은 배우지 않는다
      const role: Role = i === 0 ? 'first' : i === toks.length - 1 ? 'last' : 'mid';
      if (role !== 'mid') bump(counts[role], key(t), ks[i]);
      bump(counts.any, key(t), ks[i]);
    });
  }
  const pick = (m: Map<string, Map<string, number>>) => new Map([...m].map(([k, c]) => [k, [...c].sort((a, b) => b[1] - a[1])[0][0]]));
  return { first: pick(counts.first), last: pick(counts.last), any: pick(counts.any) };
}

// ---------------------------------------------------------------- 이름 전체
export type Source = 'full' | 'dict' | 'rule';
export type Options = { lex?: Lexicon; useFull?: boolean; useManual?: boolean; id?: string };

let defaultLex: Lexicon | null = null;
// names.csv(손으로 적은 이름)와 players.csv의 영어 이름을 맞대어 기본 사전을 만든다
export function loadLexicon(): Lexicon {
  if (defaultLex) return defaultLex;
  const dir = join(import.meta.dirname, '../../data-src');
  const en = new Map(readCsv(join(dir, 'players.csv')).map((r) => [r.id, r.en]));
  const pairs = readCsv(join(dir, 'names.csv')).filter((r) => en.has(r.id) && r.kr).map((r) => ({ en: en.get(r.id)!, kr: r.kr }));
  defaultLex = learn(pairs);
  return defaultLex;
}

// 이름 하나를 옮기고, 어디서 왔는지(full: 이름 전체 사전, dict: 낱말 사전만, rule: 규칙을 한 번이라도 썼다)를 함께 돌려준다
export function transliterate(en: string, opt: Options = {}): { kr: string; source: Source } {
  const lex = opt.lex ?? loadLexicon();
  const useFull = opt.useFull ?? true;
  const useManual = opt.useManual ?? true;
  const name = en.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (useFull) {
    const hit = (opt.id && FULL.get(opt.id)) ?? FULL.get(name) ?? FULL.get(strip(name));
    if (hit) return { kr: hit, source: 'full' };
  }
  const { toks, suffix } = splitName(name);
  // 한 조각이라도 영어가 아닌 말로 보이면, 사전에 없는 다른 조각도 그 말로 읽는다
  const langs = toks.map((t) => guessLang(t));
  const nameLang = langs.find((l) => l) ?? null;
  let rule = false;
  const parts = toks.map((t, i) => {
    const role: Role = toks.length === 1 ? 'last' : i === 0 ? 'first' : i === toks.length - 1 ? 'last' : 'mid';
    const hit = initials(t) ?? lookup(t, role, lex, useManual);
    if (hit) return hit;
    rule = true;
    return token(t, role, lex, useManual, langs[i] ?? nameLang);
  });
  if (suffix) parts.push(suffixKr(suffix));
  return { kr: parts.join(' '), source: rule ? 'rule' : 'dict' };
}

export function toHangul(en: string, id?: string): string {
  return transliterate(en, { id }).kr;
}
