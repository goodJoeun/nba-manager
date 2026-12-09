// 데이터 스크립트가 함께 쓰는 CSV 읽기·쓰기. 따옴표로 감싼 칸(쉼표·줄바꿈이 든 칸)을 처리한다.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

export type Row = Record<string, string>;

export function parseCsv(text: string): Row[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export const readCsv = (path: string): Row[] => (existsSync(path) ? parseCsv(readFileSync(path, 'utf8').replace(/^﻿/, '')) : []);

const quote = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function writeCsv(path: string, columns: string[], rows: Record<string, unknown>[]) {
  const lines = [columns.join(','), ...rows.map((r) => columns.map((c) => quote(r[c])).join(','))];
  writeFileSync(path, lines.join('\n') + '\n');
}

// 'NA'·빈칸은 null
export const num = (v: string | undefined): number | null => (v == null || v === '' || v === 'NA' ? null : Number(v));
