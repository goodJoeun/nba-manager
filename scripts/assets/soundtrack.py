"""Render BASKETBALL MANAGER instrumentals from the score. Python 3 + numpy + lameenc."""
from pathlib import Path
import numpy as np
import lameenc

OUT = Path(__file__).resolve().parents[2] / 'public' / 'music'
OUT.mkdir(parents=True, exist_ok=True)
SR = 32000
tau = np.pi * 2
# tempo, chord voicings (bass first), two-bar hook, kick and comp patterns in sixteenths
songs = [
 ('tip-off',96, [[29,56,60,63,67],[25,53,56,60,63],[32,55,60,63,70],[27,53,58,62,65]],
  [(0,72,3),(3,75,2),(6,77,5),(13,72,2),(18,68,3),(22,67,2),(25,63,4)], [0,3,7,10,14],[0,6,11]),
 ('window-seat',82, [[34,57,62,65,72],[31,58,62,65,69],[36,58,62,63,67],[29,57,63,67,72]],
  [(2,74,4),(7,72,2),(10,69,3),(15,65,3),(20,67,2),(23,70,2),(26,69,4)], [0,6,10],[0,7,14]),
 ('fast-break',108, [[28,55,59,62,66],[31,54,59,62,69],[24,55,59,62,64],[35,57,60,63,66]],
  [(0,76,2),(2,71,1),(5,74,3),(10,71,2),(14,67,3),(19,71,2),(22,74,2),(26,78,2),(29,79,2)], [0,5,8,11,15],[2,5,10,14]),
 ('blue-hour',74, [[26,53,57,60,64],[31,53,59,64,69],[24,52,55,59,62],[33,55,58,61,64]],
  [(0,69,6),(7,72,2),(11,76,4),(18,74,2),(22,71,5),(29,69,2)], [0,7,10],[0,10]),
 ('overtime',91, [[30,57,61,64,68],[26,54,57,61,64],[33,56,61,64,71],[28,54,59,62,68]],
  [(3,73,3),(6,76,2),(9,80,4),(15,78,4),(21,76,3),(25,73,2),(28,69,2)], [0,3,6,10,13],[0,3,8,14])
]

def render(i, song):
    name,bpm,chords,hook,kicks,comp = song
    rng = np.random.default_rng(421+i)
    step = 15/bpm
    bars = 48
    mix = np.zeros((round((bars*16*step+4)*SR),2))
    jazz = i in (1,3)
    def add(at, wave, level, pan=0):
        start = round((at*step + .015)*SR)
        mix[start:start+len(wave)] += wave[:,None]*level*np.sqrt([1-pan,1+pan])
    def note(at,n,d,level,kind,pan=0):
        t = np.arange(round(SR*(d*step+.35)))/SR
        p = tau*440*2**((n-69)/12)*t
        attack = .007
        if kind == 'bass':
            wave = np.sin(p) + .35*np.sin(2*p)*np.exp(-3*t) + .14*np.sin(3*p)
            wave = np.tanh(1.35*wave)*np.exp(-t*(1.4 if jazz else .55))
        elif kind == 'keys':
            wave = (np.sin(p+.45*np.sin(2*p)*np.exp(-6*t))+.24*np.sin(p*1.003)+.13*np.sin(2*p))*np.exp(-1.8*t)
        else:
            attack = [.012,.045,.005,.06,.01][i]
            p += .06*np.sin(5*tau*t)
            wave = (np.sin(p + [.6,.23,1,.15,.45][i]*np.sin(p*(2 if jazz else 1))*np.exp(-4*t)) +
                    .22*np.sin(2*p)+.1*np.sin(3*p))*np.exp(-[2,1,4,.7,2.6][i]*t)
        wave *= np.minimum(1,t/attack)*np.exp(-np.maximum(0,t-d*step)*(42 if kind=='bass' else 15))
        add(at,wave,level,pan)
        if kind == 'lead':
            add(at+3,wave,level*.22,-.65)
            add(at+6,wave,level*.1,.65)
    t = np.arange(int(.45*SR))/SR
    kick = np.tanh(1.7*np.sin(tau*((49+i)*t+3.1*(1-np.exp(-47*t)))))*np.exp(-11*t)
    for b in range(bars):
        a = 16*b
        root,*keys = chords[b%4]
        bridge = 24<=b<32
        full = 4<=b<44 and not 24<=b<26
        for k,x in enumerate(([0,10] if bridge else comp) if b<47 else [0]):
            for j,n in enumerate(keys):
                note(a+x+.045*j,n, (7 if jazz or bridge else 3.6) if not k else 2.4,
                     .103*rng.uniform(.78,1.1),'keys',(j-1.5)*.28)
        if full or 2<=b<4 or b in (44,45):
            for j,x in enumerate(kicks[:-1] if b%2==0 else kicks):
                if x>=14 and b%4==3: continue
                add(a+x,kick,.47 if jazz else .69)
            for x in [4,12]+([14,15] if b%8==7 else []):
                noise = rng.standard_normal(len(t))
                sn = (.5*np.sin(190*tau*t)*np.exp(-28*t)+
                      np.diff(noise,prepend=0)*.17*np.exp(-21*t)+
                      np.convolve(noise,np.ones(6)/6,'same')*np.exp(-16*t))
                add(a+x+.07,sn,(.29 if jazz else .44)*(1 if x<=12 else .5),.08)
            for x in range(0,16,2):
                if bridge and x%4: continue
                swing = (.28 if jazz else .09) if x%4 else 0
                noise = np.diff(rng.standard_normal(len(t)),prepend=0)
                add(a+x+swing,noise*np.exp(-t*(16 if x==14 and b%2 else 63)),rng.uniform(.026,.051),-.35 if x%4 else .32)
                if not jazz and x==14 and b%4==3:
                    for r in [.5,1,1.5]: add(a+x+r,noise*np.exp(-95*t),.025,.44)
            bass = [0,6,10,14] if jazz else kicks
            for j,x in enumerate(bass):
                n = root if j==0 else root+rng.choice([0,0,7,12])
                if x>=13: n=chords[(b+1)%4][0]+(1 if b%2 else -1)
                note(a+x,n,(bass+[16])[j+1]-x-.35,.34,'bass')
        if b//4 in (1,2,4,5,7,8,9,10) and b%2==0:
            for j,(x,n,d) in enumerate(hook):
                if b%4==2 and j>=3:
                    n = chords[(b+x//16)%4][1+(j+b//4)%4]+12
                if bridge: n-=12
                note(a+x+.07,n,d,.128*rng.uniform(.85,1.1),'lead',.12)
        if b%8==7:
            add(a+12,rng.standard_normal(len(t))*(t/.45)**3,.033,-.3)
    # Short stereo room reflections and gentle saturation
    for delay,gain in [(0.047,.088),(.079,.063),(.121,.05),(.192,.04)]:
        s = int(delay*SR)
        mix[s:] += gain*mix[:-s,::-1]
    mix = mix[:round(SR*bars*16*step)]
    mix[-SR*5:] *= np.linspace(1,0,SR*5)[:,None]
    mix = .82*np.tanh(.19*mix/np.sqrt(np.mean(mix**2)))
    enc = lameenc.Encoder()
    enc.set_channels(2)
    enc.set_in_sample_rate(SR)
    enc.set_bit_rate(128)
    enc.set_quality(2)
    (OUT/f'{name}.mp3').write_bytes(enc.encode((mix*32767).astype('<i2').tobytes())+enc.flush())
    print(name,round(len(mix)/SR),np.max(abs(mix)),flush=True)

for i,song in enumerate(songs): render(i,song)
