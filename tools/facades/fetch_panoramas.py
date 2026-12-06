import json, subprocess, time
from conf import wpath
def get(url):
    for k in range(5):
        r = subprocess.run(['curl', '-sL', '-m', '120', url], capture_output=True)
        try: return json.loads(r.stdout)
        except Exception: time.sleep(3 + 3 * k)
    return {}
d = get("https://api.panoramax.xyz/api/collections?bbox=4.819,45.744,4.851,45.772&limit=1000")
cs = [c for c in d['collections'] if (c.get('providers') or [{}])[0].get('name') in ('grand lyon', 'grand-lyon')]
print(len(cs), 'collections', flush=True)
out = {}
for c in cs:
    url = f"https://api.panoramax.xyz/api/collections/{c['id']}/items?limit=1000&bbox=4.819,45.744,4.851,45.772"
    n = 0
    while url:
        j = get(url)
        for f in j.get('features', []):
            p = f['properties']
            if p.get('pers:interior_orientation', {}).get('field_of_view') != 360: continue
            x, y = f['geometry']['coordinates']
            if not (4.819 < x < 4.851 and 45.744 < y < 45.772): continue
            out[f['id']] = dict(id=f['id'], coll=c['id'], lon=x, lat=y, t=p.get('datetime'), lic=p.get('license') or c.get('license'), prov=(c.get('providers') or [{}])[0].get('name'),
                az=p.get('view:azimuth'), yaw=p.get('pers:yaw'), pitch=p.get('pers:pitch'), roll=p.get('pers:roll'), size=p.get('pers:interior_orientation', {}).get('sensor_array_dimensions'),
                acc=p.get('quality:horizontal_accuracy'), hd=f['assets']['hd']['href'], rank=p.get('geovisio:rank_in_collection'), alt=None)
            n += 1
        nxt = [l['href'] for l in j.get('links', []) if l.get('rel') == 'next']
        url = nxt[0] if nxt and j.get('features') else None
    print(c['id'][:8], (c.get('extent', {}).get('temporal', {}).get('interval') or [[None]])[0][0][:10], n, len(out), flush=True)
json.dump(list(out.values()), open(wpath('meta_gl.json'), 'w'))
