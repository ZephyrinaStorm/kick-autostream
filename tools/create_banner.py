"""Original animated banner generator. Requires Python Pillow and FFmpeg on a design machine only."""
import math, random, subprocess, shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W,H=1280,720
ROOT=Path(__file__).resolve().parents[1]
A=ROOT/'assets'
FPS=24; SECONDS=8
FONT_PATHS=[
 '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
 '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
 '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'
]
def font(i,size): return ImageFont.truetype(FONT_PATHS[i],size)
def xy(points): return [(int(x),int(y)) for x,y in points]
def center(draw, pos, s, f, fill):
    draw.text(pos,s,font=f,fill=fill,anchor='mm')
def roundline(d, points, color, width):
    d.line(xy(points),fill=color,width=width,joint='curve')
    r=width/2
    for x,y in [points[0],points[-1]]: d.ellipse((x-r,y-r,x+r,y+r),fill=color)
def paw(d,x,y,s,color):
    d.ellipse((x-0.3*s,y-0.05*s,x+0.3*s,y+0.43*s),fill=color)
    for dx,dy,rr in [(-.36,-.22,.15),(-.13,-.38,.16),(.13,-.38,.16),(.36,-.22,.15)]:
        d.ellipse((x+(dx-rr)*s,y+(dy-rr)*s,x+(dx+rr)*s,y+(dy+rr)*s),fill=color)

# Smooth two-color night-club atmosphere.
base=Image.new('RGB',(W,H)); px=base.load()
for y in range(H):
    for x in range(W):
        p=math.exp(-((x-290)**2/(410**2)+(y-320)**2/(380**2)))
        q=math.exp(-((x-1120)**2/(520**2)+(y-170)**2/(340**2)))
        r=math.exp(-((x-900)**2/(650**2)+(y-720)**2/(300**2)))
        px[x,y]=(int(7+16*p+29*q+8*r),int(13+28*p+7*q+11*r),int(29+54*p+60*q+33*r))
d=ImageDraw.Draw(base)
random.seed(42)
stars=[(random.randrange(25,W-25), random.randrange(25,H-25),random.choice([1,1,2]),random.random()*math.tau) for _ in range(100)]
for x in range(-60,W,88):
    d.line((x,0,x+350,H),fill=(17,29,48),width=1)
for y in range(140,H,88):d.line((0,y,W,y),fill=(17,29,48),width=1)
# Spacious frame and hero panel
d.rounded_rectangle((38,36,1242,684),radius=28,outline=(57,84,119),width=2)
d.rounded_rectangle((68,66,420,654),radius=28,fill=(12,23,47),outline=(46,78,111),width=2)
# Static decorative sleeve
d.ellipse((99,131,389,421),outline=(32,94,125),width=2)
d.ellipse((118,150,370,402),outline=(37,58,89),width=1)
# original geometric lupine mascot, black/navy coat & teal purple highlights
d.polygon(xy([(151,216),(137,144),(198,191),(239,179),(286,191),(346,142),(334,224),(349,268),(312,337),(244,369),(176,337),(140,268)]),fill=(23,43,71),outline=(83,222,226),width=4)
d.polygon(xy([(153,170),(166,211),(192,205)]),fill=(151,88,202))
d.polygon(xy([(327,169),(291,206),(322,212)]),fill=(151,88,202))
d.polygon(xy([(144,262),(188,280),(212,249),(244,269),(278,248),(304,280),(344,262),(308,330),(244,357),(180,330)]),fill=(190,239,244))
d.polygon(xy([(185,251),(218,259),(208,273),(183,267)]),fill=(102,245,224))
d.polygon(xy([(303,251),(270,259),(280,273),(305,267)]),fill=(102,245,224))
d.polygon(xy([(193,255),(216,262),(207,270),(190,264)]),fill=(7,19,37))
d.polygon(xy([(295,255),(272,262),(281,270),(298,264)]),fill=(7,19,37))
d.rounded_rectangle((230,286,258,306),radius=7,fill=(15,25,49))
roundline(d,[(244,306),(244,317),(229,323)],(54,74,109),3)
roundline(d,[(244,317),(259,323)],(54,74,109),3)
# headphone band and earcups
d.arc((145,155,343,342),start=180,end=360,fill=(104,110,180),width=12)
d.arc((151,162,337,336),start=183,end=357,fill=(120,240,227),width=3)
for x in (132,314):
    d.rounded_rectangle((x,235,x+39,306),radius=13,fill=(19,28,62),outline=(119,105,222),width=4)
    d.rounded_rectangle((x+7,248,x+32,293),radius=8,fill=(73,218,218))
# panel text
center(d,(244,463),"FURRY RADIO",font(0,21),(179,228,236))
center(d,(244,493),"ALWAYS IN THE ZONE",font(2,12),(126,156,184))
d.line((99,529,389,529),fill=(49,74,104),width=1)
paw(d,244,585,47,(76,190,200))
# hero typography
d.rounded_rectangle((466,90,647,126),radius=18,fill=(30,61,65),outline=(44,141,133),width=1)
d.ellipse((479,101,493,115),fill=(96,250,192))
d.text((502,99),"24/7 RADIO",font=font(0,16),fill=(177,254,224))
d.text((464,157),"FurZona",font=font(0,104),fill=(234,249,252),stroke_width=1,stroke_fill=(234,249,252))
d.text((469,285),"THE CLUB NEVER SLEEPS.",font=font(0,29),fill=(92,232,224))
d.text((469,342),"Nonstop furry radio • Community & vibes",font=font(1,21),fill=(183,202,225))
d.line((469,391,1195,391),fill=(62,91,132),width=2)
d.text((469,557),"STATION",font=font(2,14),fill=(129,176,206))
d.text((469,585),"furzona.club",font=font(0,27),fill=(224,245,250))
d.text((1195,605),"FAN RELAY  /  NOT OFFICIAL",font=font(2,12),fill=(132,157,184),anchor='ra')

def frame(i):
    t=math.tau*i/(FPS*SECONDS)
    img=base.copy(); d=ImageDraw.Draw(img)
    # orbit and star pulses, restricted outside panel and labels
    for x,y,r,a in stars:
        if x<430 or (455<x<1210 and 80<y<640): continue
        br=int(80+60*(.5+.5*math.sin(t+a)))
        d.ellipse((x-r,y-r,x+r,y+r),fill=(br//2,br, min(255,br+55)))
    # animated headphone/orb halo rings
    for j in range(3):
        angle=(t*2+j*math.tau/3)
        x=244+145*math.cos(angle); y=276+145*math.sin(angle)
        d.ellipse((x-5,y-5,x+5,y+5),fill=(106,248,221))
    # simulated visualizer, decorative, not song analysis
    x0=470; bottom=516; barw=13; gap=8
    for j in range(34):
        e=abs(math.sin(2*t + j*.47)*math.cos(t - j*.19))
        height=int(12+92*e)
        mix=j/33
        color=(int(71+96*mix),int(232-90*mix),int(222+23*mix))
        x=x0+j*(barw+gap)
        d.rounded_rectangle((x,bottom-height,x+barw,bottom),radius=4,fill=color)
    return img
A.mkdir(exist_ok=True)
out=A/'banner.mp4'
ffmpeg=shutil.which('ffmpeg')
cmd=[ffmpeg,'-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','pipe:0','-an','-c:v','libx264','-preset','fast','-pix_fmt','yuv420p','-profile:v','main','-level:v','3.1','-bf','0','-g',str(FPS*2),'-keyint_min',str(FPS*2),'-sc_threshold','0','-b:v','1200k','-minrate','1200k','-maxrate','1200k','-bufsize','2400k','-x264-params','nal-hrd=cbr:force-cfr=1','-movflags','+faststart',str(out)]
p=subprocess.Popen(cmd,stdin=subprocess.PIPE)
for i in range(FPS*SECONDS): p.stdin.write(frame(i).tobytes())
p.stdin.close()
if p.wait(): raise RuntimeError('FFmpeg encoding failed')
frame(0).save(A/'banner.png')
subprocess.run([ffmpeg,'-hide_banner','-loglevel','error','-y','-i',str(out),'-vf','fps=12,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a','-loop','0',str(A/'banner.gif')],check=True)
print('Banner video and GIF generated')
