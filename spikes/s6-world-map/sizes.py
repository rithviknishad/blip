"""Throwaway: the size of one area on three grids. Dry runs only, so no tiles are downloaded."""
import math,subprocess,re,sys,concurrent.futures as f,datetime
day=(datetime.date.today()-datetime.timedelta(days=2)).strftime("%Y%m%d")
places={"Tokyo":(35.68,139.76),"Paris":(48.857,2.35),"London":(51.507,-0.128),"Mexico City":(19.43,-99.13),"New York":(40.73,-73.99),"Iowa farmland":(42.0,-93.5),"Sahara":(23.0,10.0),"Alps valley":(46.62,10.6),"Lapland":(68.4,25.0),"Mid Pacific":(0.5,-150.0)}
def cell(lat,lon,z):
    n=2**z; x=int((lon+180)/360*n); r=math.radians(lat); y=int((1-math.asinh(math.tan(r))/math.pi)/2*n)
    lo=lambda x:x/n*360-180; la=lambda y:math.degrees(math.atan(math.sinh(math.pi*(1-2*y/n))))
    e=1e-4
    return (lo(x)+e,la(y+1)+e,lo(x+1)-e,la(y)-e), 40075*math.cos(r)/n
def run(a):
    name,z,mz=a; b,km=cell(*places[name],z)
    o=subprocess.run(["docker","run","--rm","protomaps/go-pmtiles","extract",f"https://build.protomaps.com/{day}.pmtiles","/tmp/x.pmtiles","--dry-run","--minzoom=7",f"--maxzoom={mz}","--bbox="+",".join(f"{v:.5f}" for v in b)],capture_output=True,text=True); t=o.stdout+o.stderr
    m=re.search(r"archive size of ([\d.]+ \w+)",t); r=re.search(r"fetching (\d+) tiles.* (\d+) requests",t); s=re.search(r"Completed in (\S+)",t)
    return name,z,mz,km,m and m[1],r and r[1],r and r[2],s and s[1][:5], "" if m else t[-200:]
jobs=[(n,z,15) for n in places for z in (8,9,10)]+[(n,9,14) for n in ("Tokyo","Paris","Iowa farmland")]
with f.ThreadPoolExecutor(6) as p:
    for r in p.map(run,jobs): print(f"{r[0]:14} grid z{r[1]} to z{r[2]}  {r[3]:4.0f} km wide  {r[4]}  tiles {r[5]} requests {r[6]} index {r[7]}s {r[8]}",flush=True)
