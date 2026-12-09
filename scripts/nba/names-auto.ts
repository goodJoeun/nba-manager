// 손으로 적은 한글 이름(names.csv)이 없는 선수의 이름을 hangul.ts로 옮겨 적는다.
//
// 사용법: node scripts/nba/names-auto.ts
//
// players.csv에서 names.csv에 없는 선수를 골라 data-src/names-auto.csv(id,en,kr)에 쓴다.
// names.csv는 사람이 고친 표기라 이 스크립트는 건드리지 않는다. 여기서 낸 표기를 고치려면
// names.csv에 그 선수를 옮겨 적거나 hangul-dict.ts에 항목을 더한다.
//
// 끝에 스스로 시험한 결과를 찍는다. names.csv의 짝(영어, 한글)을 하나씩 빼고 나머지로 낱말 사전을 배운 뒤
// 뺀 이름을 옮겨 맞는지 본다(하나 빼기 검증). 이름 전체 사전 FULL은 정답을 외운 셈이라 끈다.
//   배운 사전만      names.csv에서 배운 낱말 + 규칙
//   손 사전 더함     위에 hangul-dict.ts의 낱말 사전(FIRST, LAST)을 더한다
//   규칙만           사전 없이 규칙만
import { join } from 'node:path';
import { readCsv, writeCsv } from './csv.ts';
import { emptyLexicon, learn, transliterate, type Lexicon, type Source } from './hangul.ts';

const DIR = join(import.meta.dirname, '../../data-src');
const players = readCsv(join(DIR, 'players.csv'));
const hand = readCsv(join(DIR, 'names.csv'));
const handIds = new Set(hand.map((r) => r.id));

// 한글, 띄어쓰기, '2세'·'3세' 같은 숫자만 남아야 한다
const clean = (kr: string) => /^[가-힣 ]+$/.test(kr.replace(/[0-9]+세/g, '세')) && !/^ | $|  /.test(kr);

// ---------------------------------------------------------------- 옮겨 적기
// players.csv의 kr에는 extract.ts가 이 스크립트의 결과를 이미 적어 두므로(손 표기가 없는 선수), kr이 아니라 names.csv에 있는지로 고른다
const todo = players.filter((p) => !handIds.has(p.id));
const counts: Record<Source, number> = { full: 0, dict: 0, rule: 0 };
const bad: string[] = [];
const rows = todo.map((p) => {
  const { kr, source } = transliterate(p.en, { id: p.id });
  counts[source]++;
  if (!clean(kr)) bad.push(`${p.id} ${p.en} → ${kr}`);
  return { id: p.id, en: p.en, kr };
});
writeCsv(join(DIR, 'names-auto.csv'), ['id', 'en', 'kr'], rows);

console.log(`names-auto.csv: ${rows.length}명`);
console.log(`  이름 전체 사전 ${counts.full}, 낱말 사전만 ${counts.dict}, 규칙을 쓴 것 ${counts.rule}`);
if (bad.length) {
  console.error(`한글이 아닌 글자가 남은 이름 ${bad.length}개:\n  ${bad.join('\n  ')}`);
  process.exitCode = 1;
}

// ---------------------------------------------------------------- 하나 빼기 검증
const en = new Map(players.map((p) => [p.id, p.en]));
const pairs = hand.filter((r) => r.kr && en.has(r.id)).map((r) => ({ en: en.get(r.id)!, kr: r.kr }));

function holdOut(label: string, lexOf: (i: number) => Lexicon, useManual: boolean) {
  let full = 0, tokOk = 0, tokN = 0;
  pairs.forEach((p, i) => {
    const got = transliterate(p.en, { lex: lexOf(i), useFull: false, useManual }).kr;
    if (got === p.kr) full++;
    const a = got.split(' '), b = p.kr.split(' ');
    tokN += b.length;
    if (a.length === b.length) tokOk += b.filter((t, k) => a[k] === t).length;
  });
  const pct = (n: number, d: number) => `${((n / d) * 100).toFixed(1)}%`;
  console.log(`  ${label.padEnd(8)} 이름 전체 ${pct(full, pairs.length)} (${full}/${pairs.length}), 낱말 ${pct(tokOk, tokN)}`);
}

console.log(`하나 빼기 검증 (names.csv ${pairs.length}쌍):`);
const loo = (i: number) => learn(pairs.filter((_, j) => j !== i));
holdOut('배운 사전만', loo, false);
holdOut('손 사전 더함', loo, true);
const empty = emptyLexicon();
holdOut('규칙만', () => empty, false);
