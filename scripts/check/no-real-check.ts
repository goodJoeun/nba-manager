// 사용법: node scripts/check/no-real-check.ts
// 앱에 싣는 것(빌드 결과 out/, 기본 세계 worlds/, 게임 코드 src/)에 실제 선수의 이름과 실제 구단 별칭이 없는지 본다 (RELEASE_PLAN.md 4.4절).
// 실제 팩(data-real/)이 있는 곳에서만 돈다. 출시 빌드마다 돌린다 (Codemagic은 빌드에 묶어 두었다: codemagic.yaml).
// - 선수: 실제 팩의 모든 선수(1984 로스터 + 드래프트 풀)의 영문 전체 이름과 한글 전체 이름. 이름과 성을 따로는 찾지 않는다 (흔한 이름은 생성 이름에도 있다)
// - 구단: 실제 구단의 별칭 (영문·한글)
// src/의 주석에 남은 실제 이름은 빌드에 들어가지 않으므로 경고로만 세고, out/과 worlds/에서 나오면 실패다
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { realPack } from '../../data-real/pack.ts';

const pack = realPack();
const people = [...pack.rosters, ...Object.values(pack.draftClasses ?? {}).flatMap((c) => c.prospects)];
// 너무 짧거나 흔한 낱말이 되는 이름은 뺀다 (네 글자 미만의 영문 전체 이름은 없다)
const names = new Set<string>();
for (const p of people) {
  if (p.name.en && p.name.en.includes(' ') && p.name.en.length >= 7) names.add(p.name.en);
  if (p.name.kr && p.name.kr.includes(' ') && p.name.kr.length >= 4) names.add(p.name.kr);
}
const nicks = new Set<string>();
for (const f of pack.franchises) {
  for (const n of [f.name, ...(f.moves ?? []).map((m) => m.name).filter(Boolean)]) {
    if (!n) continue;
    // 영문 별칭은 낱말 경계로 찾고 대문자로 시작할 때만 센다 (Heat, Magic, Jazz처럼 흔한 낱말이 있다)
    nicks.add(n.en); if (n.kr.length >= 2) nicks.add(n.kr);
  }
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 이름의 앞뒤가 다른 글자로 이어지면 세지 않는다 ('케빈 베이커' 안의 '빈 베이커', '데이비드 리드' 안의 '데이비드 리')
const nameRe = new RegExp(`(?<![A-Za-z가-힣])(${[...names].sort((a, b) => b.length - a.length).map(esc).join('|')})(?![A-Za-z가-힣])`, 'g');
const nickRe = new RegExp(`(?<![A-Za-z])(${[...nicks].filter((n) => /^[A-Z0-9]/.test(n)).map(esc).join('|')})(?![A-Za-z])`, 'g');
const nickKr = [...nicks].filter((n) => /[가-힣]/.test(n));
const nickKrRe = new RegExp(`(?<![가-힣])(${nickKr.map(esc).join('|')})(?![가-힣])`, 'g'); // '피닉스'의 '닉스'는 세지 않는다

// 별칭과 철자만 같은 말: 배경 음악의 갈래 (Soundtrack.tsx). 이 말 그대로일 때만 세지 않는다
const GENRES = /(?<![A-Za-z])(Jazz Pop|Smooth Jazz)(?![A-Za-z])/g;

const TEXT = new Set(['.ts', '.tsx', '.js', '.cjs', '.mjs', '.json', '.html', '.txt', '.css', '.md']);
function* walk(dir: string): Generator<string> {
  if (!existsSync(dir)) return;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (TEXT.has(extname(n))) yield p;
  }
}

type Hit = { file: string; text: string; line: number; comment: boolean };
function scan(dir: string, opts: { kr: boolean }): Hit[] {
  const hits: Hit[] = [];
  for (const file of walk(dir)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((raw, i) => {
      const line = raw.replace(GENRES, (m) => ' '.repeat(m.length));
      // 주석: 줄이 주석으로 시작하거나, 찾은 곳이 줄 안의 '// ' 뒤다 (문자열 안의 //는 드물어 그냥 둔다)
      const cut = /^\s*(\/\/|\*|\/\*)/.test(line) ? 0 : line.indexOf('// ');
      const add = (text: string, at: number) => hits.push({ file, text, line: i + 1, comment: cut >= 0 && at >= cut });
      for (const m of line.matchAll(nameRe)) add(m[0], m.index!);
      for (const m of line.matchAll(nickRe)) add(m[0], m.index!);
      if (opts.kr && nickKr.length) for (const m of line.matchAll(nickKrRe)) add(m[0], m.index!);
    });
  }
  return hits;
}

let fails = 0;
const report = (label: string, hits: Hit[], strict: boolean) => {
  const bad = strict ? hits : hits.filter((h) => !h.comment);
  const warn = strict ? [] : hits.filter((h) => h.comment);
  console.log(`${bad.length ? '실패' : '통과'}  ${label}: 실제 이름·별칭 ${bad.length}건${warn.length ? ` (주석 ${warn.length}건은 빌드에 들지 않아 경고)` : ''}`);
  for (const h of bad.slice(0, 15)) console.log(`      ${h.file}:${h.line}  ${h.text}`);
  if (bad.length > 15) console.log(`      … 그 밖에 ${bad.length - 15}건`);
  if (bad.length) fails++;
};

console.log(`실제 팩: 선수 이름 ${names.size}개 · 구단 별칭 ${nicks.size}개\n`);
report('worlds/ (기본 세계)', scan('worlds', { kr: true }), true);
if (existsSync('out')) report('out/ (빌드 결과)', scan('out', { kr: true }), true);
else console.log('건너뜀  out/ 없음 (npm run build:app 뒤에 다시 돌린다)');
// src/는 한글 별칭(예: '썬더', '히트')이 흔한 낱말과 겹쳐 영문만 본다
report('src/ (게임 코드, 주석 밖)', scan('src', { kr: false }), false);
console.log(fails ? `\n${fails}곳 실패` : '\n모두 통과');
process.exit(fails ? 1 : 0);
