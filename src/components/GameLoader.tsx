'use client';

// 게임은 localStorage 세이브와 무작위 시드에 의존하므로 서버에서 미리 그리지 않는다.
// 주소에 ?bench가 있으면 게임 대신 성능 재기(Bench)를 연다.
import { Soundtrack } from './Soundtrack';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

const Game = dynamic(() => import('./Game'), { ssr: false });
const Bench = dynamic(() => import('./Bench'), { ssr: false });

export default function GameLoader() {
  const [bench, setBench] = useState<boolean | null>(null);
  useEffect(() => { setBench(new URLSearchParams(window.location.search).has('bench')); }, []);
  if (bench === null) return null;
  return bench ? <Bench /> : <Soundtrack><Game /></Soundtrack>;
}
