# the score: an orchestra from FluidR3 (MIT licence) by stems, with hits, risers and brass blasts made here. D minor, 120 beats a minute from the drop at 17.5 s
import mido, subprocess, numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve
R=48000; T=43.0; N=int(R*T); rng=np.random.default_rng(7); SF='/usr/share/sounds/sf2/FluidR3_GM.sf2'
def stem(name, prog, notes, ch=0):   # notes: (start, length, [pitches], velocity[, end velocity])
    m=mido.MidiFile(ticks_per_beat=1000); tr=mido.MidiTrack(); m.tracks.append(tr); ev=[(0,0,mido.Message('program_change',channel=ch,program=prog)),(0,0,mido.Message('control_change',channel=ch,control=91,value=60))]   # 500 000 µs a beat: 2000 ticks a second
    for n in notes:
        s,l,ps,v=n[:4]
        for p in ps: ev.append((int(s*2000),1,mido.Message('note_on',channel=ch,note=p,velocity=int(v)))); ev.append((int((s+l)*2000),0,mido.Message('note_off',channel=ch,note=p,velocity=0)))
        if len(n)>4:
            for k in range(13): ev.append((int((s+l*k/12)*2000),0,mido.Message('control_change',channel=ch,control=11,value=int(min(127,n[4][0]+(n[4][1]-n[4][0])*k/12)))))
    ev.sort(key=lambda e:(e[0],e[1])); last=0
    for t,_,msg in ev: tr.append(msg.copy(time=t-last)); last=t
    tr.append(mido.MetaMessage('end_of_track',time=4000)); m.save(f'st/{name}.mid'); subprocess.run(['fluidsynth','-ni','-q','-g','0.7','-r',str(R),'-F',f'st/{name}.wav',SF,f'st/{name}.mid'],check=True,capture_output=True)
    a,_=sf.read(f'st/{name}.wav'); a=a[:N]; out=np.zeros((N,2)); out[:len(a)]=a; return out
import os; os.makedirs('st',exist_ok=True)
filt=lambda a,kind,hz,o=2: sosfilt(butter(o,np.array(hz)/(R/2) if not np.isscalar(hz) else hz/(R/2),kind,output='sos'),a,axis=0)
D=17.5; b=lambda x: D+x*0.5   # beat → seconds
mix=np.zeros((N,2)); wet=np.zeros((N,2))
def put(a,t,g=1.0,w=0.0,pan=0.0):
    a=np.atleast_2d(a.T).T; a=a if a.shape[1]==2 else np.column_stack([a[:,0]*min(1,1-pan),a[:,0]*min(1,1+pan)]); i=int(t*R); n=min(len(a),N-i)
    if n>0: mix[i:i+n]+=a[:n]*g; wet[i:i+n]+=a[:n]*g*w
env=lambda n,a,d: np.minimum(1,np.arange(n)/max(1,a*R))*np.exp(-np.arange(n)/(d*R))
def boom(d=1.6,f0=95,f1=30): n=int(d*2.6*R); t=np.arange(n)/R; f=f1+(f0-f1)*np.exp(-t*9); s=np.sin(2*np.pi*np.cumsum(f)/R)*env(n,.002,d*.55); c=filt(rng.standard_normal(n),'low',900)*env(n,.001,.05)*1.4; return np.tanh((s*1.5+c)*1.3)
def hit(d=.5): n=int(d*3*R); return filt(rng.standard_normal(n),'band',[180,5200])*env(n,.001,d*.3)
def taiko(v=1,p=1): n=int(.9*R); t=np.arange(n)/R; f=62*p+70*p*np.exp(-t*26); return v*(np.sin(2*np.pi*np.cumsum(f)/R)*env(n,.002,.17)+.5*filt(rng.standard_normal(n),'band',[250*p,2400*p])*env(n,.001,.022))
def braam(d=2.6,root=36.71,g=1.0):
    n=int(d*R); t=np.arange(n)/R; out=np.zeros((n,2))
    for k,(m,a) in enumerate([(1,1),(2,.9),(3,.5),(4,.45),(1.5,.4),(6,.2)]):
        for q in range(5):
            f=root*m*2**((q-2)*0.10/12*1.6)*(1-.012*np.exp(-t*5)); ph=np.cumsum(f)/R+rng.random(); s=2*(ph%1)-1; pan=(q-2)*.22; out[:,0]+=a*s*(1-pan); out[:,1]+=a*s*(1+pan)
    e=np.minimum(1,t/.05)*np.exp(-np.maximum(0,t-d*.30)*2.6/d)
    lo=filt(out,'low',320); hi=filt(out,'low',2300); k=np.exp(-t*2.2)[:,None]; o=np.tanh((lo*(1-k*.6)+hi*k*.9)*.45*e[:,None]*1.6); return o*g*np.minimum(1,(n-np.arange(n))/(.2*R))[:,None]
def riser(d,lo=300,hi=9000):
    n=int(d*R); u=np.arange(n)/n; x=rng.standard_normal((n,2)); o=np.zeros((n,2)); K=20
    for k in range(K):
        c=lo*(hi/lo)**(k/(K-1)); w=np.exp(-((u*(K-1)-k)/1.3)**2); o+=filt(x,'band',[c*.8,min(c*1.3,R*.45)])*w[:,None]
    f=70*2**(u*2.6); tone=np.sin(2*np.pi*np.cumsum(f)/R)*.35; return (o*1.1+tone[:,None])*(u**2.2)[:,None]
rev=lambda a: a[::-1].copy()

# ---- before the drop ----
drone=stem('drone',48,[(0.3,9.6,[26,38],62,(30,96)),(10,6,[26,38,45],58,(40,110))]); cel=stem('celli',44,[(2.5,7.2,[38,45],56,(20,84)),(10,3.5,[38,41],60,(40,84)),(13.5,2.45,[38,41,50,51],78,(60,127))]); choir=stem('choir',52,[(2.5,2.4,[50,57],58,(20,80)),(5,1.5,[50,58],62,(40,84)),(6.5,1.5,[48,57],64,(44,88)),(8,1.7,[50,57,62],70,(50,104)),(13.5,2.5,[50,53,57],74,(30,120))])
piano=stem('piano',0,[(2.5,2.4,[26,38],92),(5,1.4,[22,34],92),(6.5,1.4,[24,36],92),(8,1.5,[26,38,50],98),(5.0+.75,.7,[77],44),(6.5+.75,.7,[76],44),(8.75,.7,[74],48),(10,1.6,[26],70),(11.75,1.6,[25],74)])
n=int(16*R); t=np.arange(n)/R; bed=sum(np.sin(2*np.pi*f*t+q)*a*(1+.25*np.sin(2*np.pi*.11*t*(q+1))) for f,a,q in [(36.71,1,0),(36.95,.8,1),(55.1,.35,2),(73.5,.3,3),(110.3,.08,4)]); bed=np.tanh(bed*.8)*np.minimum(1,t/1.6)*(.55+.45*t/16)*np.minimum(1,(16-t)/.05); put(bed+filt(rng.standard_normal(n),'band',[90,260])*.35*np.minimum(1,t/2),0,.20,.25)
put(drone,0,.85,.25); put(cel,0,.8,.35); put(choir,0,.8,.55); put(piano,0,.95,.75)
for t,g in [(2.5,.75),(5,.6),(6.5,.62),(8,.75),(10,.5),(11.75,.5),(13.5,.62)]: put(boom(2.0,80,27),t,g,.5)
for k in range(23):   # a clock, from the dark to the drop
    t=10.0+k*.25
    if t<15.9: n=int(.07*R); put(filt(rng.standard_normal(n),'band',[2600,7000] if k%2 else [1700,5200])*env(n,.0005,.009),t,(.20 if k%2 else .34)*(0.6+.5*k/23),.35,pan=.3 if k%2 else -.3)
put(riser(2.5),13.5,.36,.25); put(riser(1.0,500,11000),16.5,.26,.2); put(rev(boom(.9,60,40)),15.2,.18,.1)
# ---- the drop: four chords, eight bars ----
bars=[(38,[50,53,57]),(34,[50,53,58]),(31,[50,55,58]),(33,[49,52,57]),(38,[50,53,57]),(34,[50,53,58]),(31,[50,55,58]),(33,[49,52,57])]; low=[];stac=[];br=[];hi=[];ch=[];tim=[];horn=[]
for i,(r,c) in enumerate(bars):
    B=i*4; last=i==7
    for e in range(8 if not last else 6):
        t=b(B+e*.5); up=[0,0,12,0,7,0,12,10][e]; stac.append((t,.16,[r+up,r+12+up],100 if e%2==0 else 82)); stac.append((t+.125,.10,[r+12],66))
    if last: br+= [(b(B),.9,[r,r+12]+c,118)]
    else: br+=[(b(B),.7,[r,r+12]+c,118),(b(B+1.5),.28,[r+12]+c,104),(b(B+3),.42,[r,r+12]+c,112)]
    ch.append((b(B),1.95 if not last else 1.4,[p+12 for p in c],92,(80,120))); tim+=[(b(B),.5,[r+12 if r<36 else r],118),(b(B+3.5),.25,[r+12 if r<36 else r],90)]
line=[(0,1.5,74),(1.5,.5,72),(2,2,70),(4,1.5,74),(5.5,.5,77),(6,2,74),(8,1.5,79),(9.5,.5,77),(10,2,74),(12,2,73),(14,2,76),(16,1.5,81),(17.5,.5,79),(18,2,77),(20,1.5,82),(21.5,.5,81),(22,2,77),(24,1.5,79),(25.5,.5,81),(26,2,82),(28,3,85)]
horn=[(b(t),l*.5*.98,[p-12,p-24],96 if t<16 else 112) for t,l,p in line]; hi=[(b(t),l*.5*.98,[p,p+12] if t>=16 else [p],88 if t<16 else 108) for t,l,p in line]
for nm,pr,nt,g,w in [('stac',48,stac,.95,.12),('bass',43,[(t,l,[p[0]-0],v) for t,l,p,v in stac if len(p)==2],.9,.05),('brass',61,br,.95,.3),('tuba',58,[(t,l,[p[0]],v) for t,l,p,v in br],1.0,.15),('horns',60,horn,.8,.35),('violins',48,hi,.62,.35),('choir2',52,ch,.75,.45),('timp',47,tim,1.1,.3)]: put(stem(nm,pr,nt),0,g,w)
for i in range(8):
    B=i*4
    for beat,v,p in [(0,1,1),(.75,.5,1.3),(1.5,.8,1.05),(2,.62,1.3),(2.75,.5,1.4),(3,.9,1),(3.5,.6,1.25),(3.75,.55,1.4)]:
        if B+beat<30: put(taiko(v,p),b(B+beat),.62,.22,pan=(p-1.15)*.9)
    if B<30: put(boom(.8,110,34),b(B),.62,.2)
for t,g in [(17.5,.62),(21,.5),(24.5,.62),(28,.45),(31,.5)]: put(braam(1.9),t,g,.35)
for t in [20.5,24.0]: put(boom(1.1,120,30),t,.85,.4); put(hit(.5),t,.4,.4)
put(riser(1.4,600,12000),31.1,.22,.2)
music=mix.copy(); mwet=wet.copy(); cut=int(33.0*R); fade=np.ones(N); fade[cut:]=0; fade[cut-int(.012*R):cut]=np.linspace(1,0,int(.012*R)); mix*=fade[:,None]; wet*=fade[:,None]
# ---- the crash, the held breath, the title ----
put(boom(2.6,140,24),32.72,1.0,.7); put(hit(1.6),32.72,.55,.6)
n=int(2.4*R); t=np.arange(n)/R; put(np.sin(2*np.pi*3900*t)*np.exp(-t*1.5)*.05,32.95,1,.3)
for t0 in [33.55,33.80,34.45,34.70,35.3,35.52]: put(boom(.34,58,38),t0,.42 if t0 in (33.55,34.45,35.3) else .3,.12)
put(filt(rng.standard_normal((int(2.7*R),2)),'band',[180,900])*np.hanning(int(2.7*R))[:,None],33.05,.05,.2)
cy=stem('revcym',119,[(34.9,1.1,[60],100)]); put(cy,0,.6,.3); put(rev(hit(.9))[-int(.95*R):],35.05,.20,.2)
put(braam(4.2),36,1.0,.55); put(boom(3.4,120,25),36,1.0,.6); put(hit(1.2),36,.34,.7)
end=[(36,3.4,[38,50,57,62],118,(127,70))]; put(stem('endb',61,[(36,2.6,[26,38,45,50],122,(127,40))]),0,1.0,.5); put(stem('endc',52,[(36,3.4,[50,57,62,65],108,(120,50)),(39.5,3.3,[50,57],60,(70,20))]),0,.8,.6); put(stem('ends',48,end+[(39.5,3.2,[26,38],70,(80,20))]),0,.7,.4); put(stem('endt',47,[(36,2,[38],127)]),0,1.1,.4)
put(piano*0+stem('endp',0,[(39.5,3,[26,38,50],96),(40.5,2,[77],46),(41.0,2,[74],44)]),0,.9,.8); put(boom(2,80,27),39.5,.6,.5)
# ---- the hall ----
n=int(3.6*R); t=np.arange(n)/R; ir=rng.standard_normal((n,2))*np.exp(-t*1.75)[:,None]; ir=filt(filt(ir,'low',4600),'high',120); ir[:int(.022*R)]=0; ir/=np.sqrt((ir**2).sum(0)); hall=np.column_stack([fftconvolve(wet[:,c],ir[:,c])[:N] for c in (0,1)])
keep=np.ones(N); keep[int(33.0*R):int(36*R)]=np.linspace(.55,.1,int(3*R)); keep[int(16.02*R):int(16.5*R)]=.35
o=mix+hall*.85*keep[:,None]; o=filt(o,'high',24); o/=np.percentile(np.abs(o),99.9); o=np.tanh(o*1.05); o[-int(.5*R):]*=np.linspace(1,0,int(.5*R))[:,None]; sf.write('score.wav',o*.8,R); print('peak',np.abs(o).max())
for a in range(0,43,2): print(a, round(20*np.log10(np.sqrt((o[a*R:(a+2)*R]**2).mean())+1e-9),1), end=' | ')
