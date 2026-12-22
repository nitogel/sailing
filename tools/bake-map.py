# Makes map.bin (read by map.js) from public data. Run once in a while, by hand; the game itself needs no build step:
#   python3 -m venv v && v/bin/pip install numpy scipy pillow && v/bin/python tools/bake-map.py CACHE_DIR
# Coast: (c) OpenStreetMap contributors (ODbL). Heights: Terrain Tiles (Mapzen / Tilezen, AWS Open Data). Sea depths: EMODnet Bathymetry.
import glob, gzip, json, math, os, re, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
HERE = os.path.dirname(os.path.abspath(__file__)); os.makedirs(sys.argv[1], exist_ok=True); os.chdir(sys.argv[1])

# ---- download (kept in CACHE_DIR)
UA={'User-Agent':'map-prep/1.0'}
def get(u,f,data=None):
    if os.path.exists(f) and os.path.getsize(f)>1000: return f,'cached'
    try:
        b=urllib.request.urlopen(urllib.request.Request(u,data=data,headers=UA),timeout=50).read(); open(f,'wb').write(b); return f,len(b)
    except Exception as e: return f,repr(e)[:200]
Z=11;n=2**Z
tx=lambda l:int((l+180)/360*n); ty=lambda a:int((1-math.asinh(math.tan(math.radians(a)))/math.pi)/2*n)
jobs=[(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png',f't_{x}_{y}.png') for x in range(tx(15.8),tx(17.3)+1) for y in range(ty(43.75),ty(42.85)+1)]
q='[out:json][timeout:45];way["natural"="coastline"](42.85,15.8,43.75,17.3);out geom;'
jobs.append(('https://overpass-api.de/api/interpreter','coast.json',urllib.parse.urlencode({'data':q}).encode()))
jobs.append(('https://ows.emodnet-bathymetry.eu/wcs?service=WCS&version=2.0.1&request=GetCoverage&coverageId=emodnet__mean&subset=Lat(42.85,43.75)&subset=Long(15.8,17.3)&format=image/tiff','emod.tif2'))
with ThreadPoolExecutor(12) as ex: r = list(ex.map(lambda j: get(*j), jobs))
bad = [x for x in r if isinstance(x[1], str) and x[1] != 'cached']
if bad: sys.exit(f'download failed: {bad}')

# ---- onto the game's grid
LON0, LAT0, X0, Z0 = 16.4415, 43.1715, 441.0, -430.0     # Hvar's Riva = the marina quay
KX, KZ = 111320 * math.cos(math.radians(43.17)) / 10, 111100 / 10    # game metres per degree at 1:10
RES = 8.0; XA, XB, ZA, ZB = -3900, 6196, -5000, 2700   # game extent
W, H = int((XB - XA) / RES), int((ZB - ZA) / RES)
gx = XA + (np.arange(W) + .5) * RES; gz = ZA + (np.arange(H) + .5) * RES
wx = lambda lon: X0 + (lon - LON0) * KX; wz = lambda lat: Z0 - (lat - LAT0) * KZ
lon = LON0 + (gx - X0) / KX; lat = LAT0 - (gz - Z0) / KZ
ways = [[(p['lon'], p['lat']) for p in e['geometry']] for e in json.load(open('coast.json'))['elements'] if e['type'] == 'way']
start = {}; 
for w in ways: start[w[0]] = w
used = set(); rings = []; opens = []
ends = {w[-1] for w in ways}
for w in sorted(ways, key=lambda w: w[0] in ends):   # chains that start nowhere first
    if id(w) in used: continue
    used.add(id(w)); c = list(w)
    while c[-1] != c[0] and c[-1] in start and id(start[c[-1]]) not in used: n = start[c[-1]]; used.add(id(n)); c += n[1:]
    (rings if c[0] == c[-1] else opens).append(c)
SS = 4; im = Image.new('L', (W * SS, H * SS), 0); d = ImageDraw.Draw(im)
P = lambda c: [((wx(a) - XA) / RES * SS, (wz(b) - ZA) / RES * SS) for a, b in c]
for o in opens:
    d.polygon(P(o) + (P([(18.5, o[-1][1]), (18.5, 45), (15, 45), (15, o[0][1])]) if len(o) > 9000 else []), fill=255)
for r in rings: d.polygon(P(r), fill=255)
m = np.asarray(im) > 0
# elevation: terrarium z11
fs = [tuple(map(int, re.findall(r'\d+', f))) for f in glob.glob('t_*.png')]; x0 = min(f[0] for f in fs); y0 = min(f[1] for f in fs)
A = np.zeros(((max(f[1] for f in fs) - y0 + 1) * 256, (max(f[0] for f in fs) - x0 + 1) * 256), np.float32)
for x, y in fs: a = np.asarray(Image.open(f't_{x}_{y}.png').convert('RGB')).astype(np.float32); A[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
n = 2048 * 256; px = (lon + 180) / 360 * n - x0 * 256 - .5; py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n - y0 * 256 - .5
E = nd.map_coordinates(nd.gaussian_filter(A, .7), np.meshgrid(py, px, indexing='ij'), order=1, mode='nearest')
t = np.asarray(Image.open('emod.tif2')).astype(np.float32)
t = np.nan_to_num(t, nan=0); bx = (lon - 15.8) / (1.5 / t.shape[1]) - .5; by = (43.75 - lat) / (.9 / t.shape[0]) - .5
D = nd.map_coordinates(t, np.meshgrid(by, bx, indexing='ij'), order=1, mode='nearest')


# ---- shape it for the game
X, Z = np.meshgrid(gx, gz); sx = XA + (np.arange(W * SS) + .5) * RES / SS; sz = ZA + (np.arange(H * SS) + .5) * RES / SS
SX, SZ = np.meshgrid(sx, sz)
m[(SX > 305) & (SX < 480) & (SZ > -345) & (SZ < -215)] = False      # islets in front of the harbour entrance (the real channel is 30 m wide at this scale)
m[(SX > 235) & (SX < 352) & (SZ > -520) & (SZ < -330)] = False      # sea room west of the marina's mole
# drop specks, close puddles
lab, n = nd.label(m); size = np.bincount(lab.ravel()); m = m & (size[lab] > 60)
lab, n = nd.label(~m); size = np.bincount(lab.ravel()); m = m | (size[lab] < 3000)
d = (nd.distance_transform_edt(m) - nd.distance_transform_edt(~m)) * RES / SS; d = d.reshape(H, SS, W, SS).mean((1, 3))   # signed metres from the coast, + inland
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
land = np.maximum(E, 0) * .22 * ss(0, 45, d) + np.minimum(.4 * np.maximum(d, 0), 3)
deep = nd.gaussian_filter(np.minimum(D, -4), 1.5)
sea = -np.minimum(np.minimum(-deep * .8, 60), .3 * np.maximum(-d, 0) + .0009 * np.maximum(-d, 0) ** 2)
h = np.where(d > 0, land, sea)
o = json.load(open(os.path.join(HERE, 'town-hill.json'))); old = np.full_like(h, -60); old[o['j0']:o['j1'], o['i0']:o['i1']] = np.array(o['out']).reshape(o['j1'] - o['j0'], -1)
box = lambda x0, z0, x1, z1, f: 1 - ss(0, f, np.hypot(np.maximum(np.maximum(x0 - X, X - x1), 0), np.maximum(np.maximum(z0 - Z, Z - z1), 0)))
w = box(350, -525, 625, -325, 75); h = h + (old - h) * w          # the hill the game's town was built on (marina.js, town.js), blended into the real one
w = box(385, -330, 450, -90, 45); h = h + (np.minimum(h, -10) - h) * w    # fairway to the harbour
def channel(pts, half, depth, f):                                   # straits that 1:10 squeezes shut, widened by hand
    global h
    for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
        t = np.clip(((X - x0) * (x1 - x0) + (Z - z0) * (z1 - z0)) / ((x1 - x0) ** 2 + (z1 - z0) ** 2), 0, 1)
        w = 1 - ss(half, half + f, np.hypot(X - x0 - t * (x1 - x0), Z - z0 - t * (z1 - z0))); h = h + (np.minimum(h, depth) - h) * w
channel([(-1500, -4110), (-1230, -4170), (-1050, -4275), (-780, -4370)], 22, -7, 26)     # Trogir
channel([(270, -2170), (485, -2162)], 17, -6.5, 24)                                          # the inlets of Milna, Stari Grad and Maslinica
channel([(1470, -590), (1700, -574)], 17, -6.5, 24)
channel([(-1545, -2885), (-1475, -2890)], 14, -6.5, 22)
edge = np.minimum.reduce([X - XA, XB - X, Z - ZA, ZB - Z]) + 60 * np.sin(X * .011) + 60 * np.sin(Z * .013); h = -60 + (h + 60) * ss(40, 420, edge)    # the world ends in the sea
q = np.round(h / .1).astype(np.int32); p = np.zeros_like(q); p[1:, 1:] = q[1:, :-1] + q[:-1, 1:] - q[:-1, :-1]; p[0, 1:] = q[0, :-1]; p[1:, 0] = q[:-1, 0]
r = q - p; z = np.where(r >= 0, 2 * r, -2 * r - 1).astype(np.uint16); raw = (z & 255).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes()
out = os.path.join(HERE, '..', 'map.bin') if len(sys.argv) < 3 else sys.argv[2]; open(out, 'wb').write(gzip.compress(raw, 9, mtime=0))
print(W, H, 'file KB', os.path.getsize(out) // 1024, 'land km2', (h > 0).sum() * RES * RES / 1e6, 'max', h.max(), 'spawn', h[int((0 - ZA) / RES), int((0 - XA) / RES)])
