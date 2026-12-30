import numpy as np, soundfile as sf, sys
from scipy.signal import butter, sosfilt, fftconvolve, resample
R=48000; T=43.0; N=int(R*T); rng=np.random.default_rng(3)
filt=lambda a,kind,hz,o=2: sosfilt(butter(o,np.array(hz)/(R/2) if not np.isscalar(hz) else hz/(R/2),kind,output='sos'),a,axis=0)
music,_=sf.read('score.wav'); music=music[:N]; sfx=np.zeros((N,2))
G=dict(formula=.85,spigolo=.8,blacktop=.8,volata=.75,ironbridge=.8,coupe=.75,skate=3.2)
for k,g in G.items():
    a=np.frombuffer(open(f'sfx-{k}.raw','rb').read(),np.int16).reshape(-1,2)/32768; m=min(len(a),N); print(k,'peak',round(np.abs(a).max(),2)); sfx[:m]+=a[:m]*g
# passes through the air on the cuts
def whoosh(d,peak=.4,lo=250,hi=3800):
    n=int(d*R); u=np.arange(n)/n; x=rng.standard_normal((n,2)); e=np.where(u<peak,(u/peak)**2.4,np.exp(-(u-peak)*7)); return filt(x,'band',[lo,hi])*e[:,None]
for t,g in [(17.32,.3),(18.35,.16),(19.35,.2),(21.9,.14),(22.9,.18),(24.4,.2),(26.4,.14),(27.9,.16),(28.9,.18),(29.9,.14),(31.9,.24),(35.72,.22)]:
    w=whoosh(.55); i=int((t-.12)*R); sfx[i:i+len(w)]+=w*g
# the narrator: a little lower, closer, and in the same hall
V=sys.argv[1] if len(sys.argv)>1 else 'am_onyx'; vo=np.zeros((N,2)); n=int(2.2*R); t=np.arange(n)/R; ir=rng.standard_normal((n,2))*np.exp(-t*3.0)[:,None]; ir=filt(filt(ir,'low',3800),'high',220); ir[:int(.03*R)]=0; ir/=np.sqrt((ir**2).sum(0))
for i,t0 in [(1,3.45),(2,8.15),(3,10.15),(4,14.62),(5,34.15)]:
    a,r=sf.read(f'vo/{V}-{i}.wav'); a=resample(a,int(len(a)*R/r*1.075)); a=filt(a,'high',62); body=filt(a,'band',[75,190])*.55; air=filt(a,'band',[1800,9500])*.85; a=a+body+air; a/=np.abs(a).max(); a=np.tanh(a*1.9)/np.tanh(1.9); a=np.concatenate([a,np.zeros(int(1.6*R))]); a=a*(.72 if i==5 else 1); w=np.column_stack([fftconvolve(a,ir[:,c])[:len(a)] for c in (0,1)]); o=a[:,None]*.95+w*.11; j=int(t0*R); m=min(len(o),N-j); vo[j:j+m]+=o[:m]; print('vo',i,t0,'→',round(t0+len(a)/R-1.6,2))
def duck(key,amt,a=.03,rel=.35):
    e=np.abs(key).max(1); h=480; f=e[:len(e)//h*h].reshape(-1,h).max(1); g=np.zeros(len(f)); c=0
    for i,v in enumerate(np.minimum(1,f*3)): c=v if v>c else c-(c-v)*(h/R/rel); g[i]=c
    return 1-amt*np.interp(np.arange(len(e)),np.arange(len(f))*h,g)
music*=duck(vo,.80,rel=.5)[:,None]; music*=duck(sfx,.22,rel=.15)[:,None]; sfx*=duck(vo,.6)[:,None]
o=music*.92+sfx*.62+vo*.85; o=np.tanh(o*1.02); sf.write('mix.wav',o*.95,R); sf.write('vo.wav',vo,R)
for a in range(0,43): print(a,round(20*np.log10(np.sqrt((o[a*R:(a+1)*R]**2).mean())+1e-9)),end=' ')
