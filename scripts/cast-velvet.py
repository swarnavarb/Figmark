"""Renders the velvet, its roll and the gold fringe of Discover's cast curtain
(app/src/styles/FollowSuggestions.css). Needs numpy and Pillow:

    python3 scripts/cast-velvet.py app/src/assets
"""
import numpy as np, sys
from PIL import Image
out=sys.argv[1]; rng=np.random.default_rng(11); T=2*np.pi
def noise(h,w,cx,cy,n=5,sy=False):
    """Smooth noise, periodic in x (and in y when sy)."""
    y,x=np.mgrid[0:h,0:w]; y=y/h; x=x/w; f=np.zeros((h,w))
    for _ in range(n*4):
        kx=rng.integers(-cx,cx+1); ky=rng.integers(-cy,cy+1) if sy else rng.uniform(-cy,cy)
        f+=np.cos(T*(kx*x+ky*y)+rng.uniform(0,T))
    return f/np.sqrt(n*2)
def lit(H,scale):
    gx=(np.roll(H,-1,1)-np.roll(H,1,1))/2*scale; gy=np.gradient(H,axis=0)*scale
    nz=1/np.sqrt(1+gx**2+gy**2); nx=-gx*nz; ny=-gy*nz
    diff=np.clip(-0.42*nx-0.30*ny+0.86*nz,0,1)
    rim=(1-nz)**1.6                      # velvet: the nap catches light side-on
    return diff,rim*np.clip(0.55-0.75*nx,0,1.3)
def ink(v,sheen):
    stops=np.array([0,.25,.5,.75,1]); c=np.array([[20,2,8],[66,5,22],[122,12,38],[168,24,54],[205,52,80]])
    v=np.clip(v,0,1); a=np.stack([np.interp(v,stops,c[:,i]) for i in range(3)],-1)
    return a+np.clip(sheen,0,1)[...,None]*np.array([120,58,74])
def save(a,name,q=72):
    Image.fromarray(np.clip(a,0,255).astype('uint8')).save(f'{out}/{name}',quality=q,method=6)
# The hanging cloth: folds of uneven width and depth that drift as they fall.
h,w=760,1040; y,x=np.mgrid[0:h,0:w]; u=x/w; v=y/h
warp=0.020*np.sin(T*u*2+1)+0.014*np.sin(T*u*3+2.2)+0.007*np.sin(T*u*7+.4)
drift=(0.012*np.sin(T*u*2+2.4*v+.6)+0.006*np.sin(T*u*5-3*v))*(.3+v)
p=T*(u+warp+drift)
amp=1+.35*np.sin(T*u*3+.7+v)+.2*np.sin(T*u*5+2)
fold=np.sin(14*p); H=amp*(np.sign(fold)*np.abs(fold)**.8)+.34*np.sin(28*p+1.1+1.5*v)*(.5+v*.6)+.16*np.sin(43*p+2*v)
H+=.10*noise(h,w,16,3)
nap=rng.normal(0,1,(h,w)); nap=(nap+np.roll(nap,1,0)+np.roll(nap,2,0))/3
d,r=lit(H*13,1); cav=(H-H.min())/(H.max()-H.min())
tone=.08+.68*d*(.25+.75*cav**1.1)+.10*cav+.025*noise(h,w,6,3)+.022*nap
save(ink(tone,.75*r*cav),'velvet-drape.webp',66)
# The roll: the same velvet wound tight, creased across the winding. Tiles both ways.
h,w=96,1040; y,x=np.mgrid[0:h,0:w]; u=x/w; v=y/h
p=T*(u+warp[:1]+.004*np.sin(T*(v+3*u)))
H=.8*np.sin(14*p)+.35*np.sin(28*p+1)+.16*np.sin(43*p+2)+.13*noise(h,w,22,1,8,True)
gy=(np.roll(H,-1,0)-np.roll(H,1,0))/2
d,r=lit(H*11,1); cav=(H-H.min())/(H.max()-H.min())
save(ink(.12+.62*d*(.35+.65*cav)+.018*rng.normal(0,1,(h,w)),.5*r*cav),'velvet-roll.webp',70)
# Bullion fringe: a woven braid, and twisted cords of uneven length under it.
h,w=40,480; a=np.zeros((h,w,4)); n=60; W=w/n
for i in range(n):
    L=h-3-rng.uniform(0,6); lean=rng.uniform(-1.2,1.2); g=rng.uniform(.82,1.08)
    for yy in range(8,h):
        cx=(i+.5)*W+lean*(yy-8)/h; 
        for xx in range(int(cx-W),int(cx+W)+1):
            t=(xx+.5-cx)/(W*.47)
            if abs(t)>1 or yy>L: continue
            tw=.5+.5*np.sin(T*(yy/5+t*.45)); s=(1-t*t)**.5*(.45+.55*tw)*g*(1-.35*(yy-8)/h)
            s*=.55+.45*min(1,(yy-8)/8)
            a[yy,xx%w]=[60+190*s,34+150*s,8+78*s,255]
yy,xx=np.mgrid[0:10,0:w]; b=(1-((yy-4.5)/5.2)**2).clip(0)**.5*(.55+.45*np.sin(T*(xx/8+np.abs(yy-4.5)/7)))
a[:10]=np.stack([70+185*b,42+150*b,10+90*b,np.full_like(b,255)],-1)
Image.fromarray(a.clip(0,255).astype('uint8')).save(f'{out}/bullion-fringe.webp',quality=80,method=6)
