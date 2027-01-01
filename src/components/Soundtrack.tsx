import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useDialog } from './shared/dialog';
import { otherMusic } from '@/platform';

const tracks = [
  ['tip-off', 'Tip-Off', 'Boom Bap'],
  ['window-seat', 'Window Seat', 'Jazz Pop'],
  ['fast-break', 'Fast Break', 'Hip-Hop'],
  ['blue-hour', 'Blue Hour', 'Smooth Jazz'],
  ['overtime', 'Overtime', 'Lo-Fi Hip-Hop'],
];
const defaults = { index: 0, music: 35, effects: 45, enabled: true };
const key = 'hoop-gm.audio';
function preferences() {
  try {
    const p = JSON.parse(localStorage.getItem(key) || 'null');
    if (p && Number.isInteger(p.index) && tracks[p.index] && typeof p.enabled === 'boolean' &&
        [p.effects, p.music].every(n => Number.isInteger(n) && n >= 0 && n <= 100)) return p as typeof defaults;
  } catch { /* 저장소 없이도 재생 */ }
  return defaults;
}

type Cue = 'tap' | 'bounce' | 'basket' | 'horn';
const Sound = createContext({ open: () => {}, title: '', cue: (_: Cue) => {} });

export function SoundButton({ place }: { place: 'cover' | 'sidebar' | 'more' | 'match' | 'controls' }) {
  const { open, title } = useContext(Sound);
  return (
    <button type="button" className={place === 'controls' ? 'btn' : place === 'sidebar' ? 'nav-item' : 'sound-' + place}
      aria-label="플레이리스트 및 소리 설정" aria-haspopup="dialog" onClick={open}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M3 10v4m4-9v14m5-17v20m5-15v10m4-8v6" />
      </svg>
      {place === 'cover' ? title || '플레이리스트' : place !== 'match' && <span><b>음악과 효과음</b>{place === 'more' && <small>{title || '플레이리스트'}</small>}</span>}
    </button>
  );
}

export function useMatchSounds(score: number, period: number, finished: boolean) {
  const { cue } = useContext(Sound);
  const previous = useRef({ score, period, finished });
  useEffect(() => {
    const old = previous.current;
    if (period !== old.period || (finished && !old.finished)) cue('horn');
    else if (score > old.score) cue('basket');
    previous.current = { score, period, finished };
  }, [score, period, finished, cue]);
}

export function Soundtrack({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState(preferences);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);
  // 다른 앱의 음악이 나오고 있으면 배경음악을 저절로 틀지 않는다 (틀면 그 음악이 멈춘다). 감독이 '재생'이나 곡을 누르면 튼다
  const [quiet, setQuiet] = useState(false);
  const yielding = useRef(false);
  const giveWay = (on: boolean) => { yielding.current = on; setQuiet(on); };
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, () => setOpen(false), { open });
  const player = useRef<HTMLAudioElement>(null);
  const context = useRef<AudioContext | null>(null);
  const unlocked = useRef(false);
  const latest = useRef(prefs);
  latest.current = prefs;
  const lastBasket = useRef(-Infinity);

  function cue(kind: Cue) {
    const c = context.current;
    const volume = latest.current.effects / 100;
    if (!c || !volume || document.hidden) return;
    const now = c.currentTime;
    function tone(start: number, end: number, duration: number, strength: number, delay = 0) {
      const t = now + delay;
      const osc = c!.createOscillator(), amp = c!.createGain();
      osc.type = kind === 'horn' ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(start, t);
      osc.frequency.exponentialRampToValueAtTime(end, t + duration);
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(strength * volume, t + .004);
      amp.gain.exponentialRampToValueAtTime(.0001, t + duration);
      osc.connect(amp).connect(c!.destination);
      osc.start(t);
      osc.stop(t + duration);
    }
    if (kind === 'tap') tone(710, 340, .065, .14);
    if (kind === 'bounce') {
      tone(205, 70, .24, .54);
      tone(520, 320, .048, .2);
      tone(195, 75, .16, .31, .18);
    }
    if (kind === 'horn') {
      tone(165, 164, .58, .135);
      tone(220, 219, .58, .1);
    }
    if (kind === 'basket' && now - lastBasket.current > .65) {
      lastBasket.current = now;
      const buffer = c.createBuffer(1, Math.round(c.sampleRate * .22), c.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() - .5) * Math.sin(Math.PI * i / data.length) ** 3 * volume * .38;
      const net = c.createBufferSource(), filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 3400;
      net.buffer = buffer;
      net.connect(filter).connect(c.destination);
      net.start();
      tone(410, 240, .09, .12);
    }
  }

  function sync() {
    const a = player.current;
    if (!a) return;
    const p = latest.current;
    a.volume = p.music / 100;
    if (!p.enabled || !p.music || document.hidden || !unlocked.current || yielding.current) return a.pause();
    if (!a.paused) return;
    void a.play().catch(e => {
      if (e.name === 'NotAllowedError') unlocked.current = false;
      else if (e.name !== 'AbortError') setError(true);
    });
  }
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(prefs)); } catch { /* 기기 저장소가 꺼져 있음 */ }
    sync();
  }, [prefs]);

  useEffect(() => {
    // 게임의 소리가 나기 전에(켤 때, 다른 앱에서 돌아올 때) 물어야 다른 앱의 음악인지 가릴 수 있다
    let heard = otherMusic().then(giveWay);
    function activate(e: Event) {
      if (document.hidden) return;
      if (!context.current && window.AudioContext) context.current = new AudioContext();
      if (context.current?.state === 'suspended') void context.current.resume();
      if (!unlocked.current) {
        unlocked.current = true;
        void heard.then(sync);
      }
      const button = e.target instanceof Element && e.target.closest('button:not(:disabled)');
      if (e.type === 'click' && button && !button.closest('.sound-panel')) {
        cue(button.matches('.primary, .cover-item.main, .logo-btn, .continue') ? 'bounce' : 'tap');
      }
    }
    function visibility() {
      if (document.hidden) { sync(); void context.current?.suspend(); return; }
      heard = otherMusic().then(giveWay);
      void heard.then(() => {
        if (document.hidden) return;
        sync();
        if (unlocked.current) void context.current?.resume();
      });
    }
    document.addEventListener('click', activate, true);
    document.addEventListener('keydown', activate, true);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('click', activate, true);
      document.removeEventListener('keydown', activate, true);
      document.removeEventListener('visibilitychange', visibility);
      void context.current?.close();
      context.current = null;
    };
  }, []);

  function select(index: number) {
    setError(false);
    giveWay(false);
    if (index === prefs.index && error) player.current?.load();
    setPrefs({ ...prefs, index, enabled: true, music: prefs.music || defaults.music });
  }
  const next = () => select((prefs.index + 1) % tracks.length);
  return (
    <Sound.Provider value={{ open: () => setOpen(true), title: playing ? tracks[prefs.index][1] : '', cue }}>
      {children}
      <audio ref={player} preload="none" src={'/music/' + tracks[prefs.index][0] + '.mp3'}
        onPlaying={() => { setPlaying(true); setError(false); }} onPause={() => setPlaying(false)} onEnded={next}
        onError={() => { setError(true); setPlaying(false); }} />
      {open && <div className="modal-backdrop sound-layer" onClick={() => setOpen(false)}>
        <div ref={box} className="modal sound-panel" role="dialog" aria-modal="true" aria-label="음악과 효과음" onClick={e => e.stopPropagation()}>
          <header><h2>플레이리스트</h2><button className="btn small" onClick={() => setOpen(false)}>닫기</button></header>
          <div>{tracks.map(([, title, style], i) => (
            <button className="sound-track" key={title} aria-current={i === prefs.index} onClick={() => select(i)}>
              <span>{i === prefs.index && playing ? '▶' : '0' + (i + 1)}</span><b>{title}</b><small>{style}</small>
            </button>
          ))}</div>
          {quiet && !playing && <span role="status">다른 앱에서 음악이 나오고 있어 배경음악을 틀지 않았습니다. 재생을 누르면 그 음악이 멈추고 게임 음악이 나옵니다.</span>}
          {error && <span role="alert">음악을 재생하지 못했습니다. 곡을 다시 선택해 주세요.</span>}
          <div className="sound-controls">
            <button className="btn" onClick={() => select((prefs.index + tracks.length - 1) % tracks.length)}>이전 곡</button>
            <button className="btn primary" onClick={() => playing ? setPrefs({ ...prefs, enabled: false }) : select(prefs.index)}>{playing ? '일시정지' : '재생'}</button>
            <button className="btn" onClick={next}>다음 곡</button>
          </div>
          {(['music', 'effects'] as const).map(k => (
            <label key={k}>{k === 'music' ? '배경음악' : '효과음'}
              <input type="range" min="0" max="100" value={prefs[k]} onChange={e => setPrefs({ ...prefs, [k]: e.target.valueAsNumber })}
                onPointerUp={() => k === 'effects' && cue('bounce')} onKeyUp={() => k === 'effects' && cue('tap')} />
              <span>{prefs[k]}%</span>
            </label>
          ))}
        </div>
      </div>}
    </Sound.Provider>
  );
}
