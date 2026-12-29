"""Makes the table that says which platform made a title (res/raw/makers.txt of the app).
Facts come from Wikipedia's categories of original titles and from Wikidata, both open. Nothing about users is involved.
It runs by itself on GitHub (.github/workflows/labels.yml). A result that looks incomplete is refused and the old table stays.
Usage: python make-labels.py <folder of makers.txt and labels.json> [cache folder]"""
import sys, os, re, json, hashlib, time, collections, urllib.request, urllib.parse, urllib.error, concurrent.futures as F
sys.stdout.reconfigure(encoding='utf8')
OUT = sys.argv[1]; HERE = os.path.dirname(os.path.abspath(__file__)); CACHE = sys.argv[2] if len(sys.argv) > 2 else None
H = {'User-Agent': 'tv-label-table/1.0'}
# In this order: when two platforms claim a title equally, the first one keeps it.
MAKERS = ['netflix', 'hbo', 'hulu', 'disneyplus', 'prime', 'apple', 'paramount', 'peacock', 'disney', 'max']
CATS = {
    'netflix': ['Netflix original films', 'Netflix original programming'],
    'hbo': ['HBO original programming', 'HBO Films films'],
    'max': ['HBO Max original programming', 'HBO Max original films', 'HBO Max films'],
    'disneyplus': ['Disney+ original films', 'Disney+ original programming'],
    'prime': ['Amazon Prime Video original programming', 'Amazon Prime Video original films'],
    'apple': ['Apple TV (streaming service) original films', 'Apple TV (streaming service) original programming', 'Apple TV+ original films', 'Apple TV+ original programming', 'Apple Original Films films'],
    'hulu': ['Hulu original programming', 'Hulu original films'],
    'paramount': ['Paramount+ original programming', 'Paramount+ original films'],
    'peacock': ['Peacock (streaming service) original programming', 'Peacock (streaming service) original films'],
    'disney': ['Walt Disney Pictures films', 'Walt Disney Pictures animated films', 'Walt Disney Pictures short films', 'Walt Disney Animation Studios films', 'Pixar animated films', 'Pixar short films',
               'DisneyToon Studios animated films', 'Marvel Studios films', 'Disney Channel original programming', 'Disney Channel original films', 'Disney Channel Original Movie films', 'Disney Jr. original programming',
               'Disney XD original programming', 'Disney XD original films'],
}
# Original broadcaster in Wikidata.
NETS = {'Q907311': 'netflix', 'Q23633': 'hbo', 'Q65359104': 'max', 'Q54958752': 'disneyplus', 'Q4740856': 'prime', 'Q62446736': 'apple',
        'Q1630304': 'hulu', 'Q27903045': 'paramount', 'Q67765302': 'peacock'}

# Titles whose platform is certain, though the sources name another broadcaster too or do not know them.
KNOWN = {t: m for m, l in json.load(open(os.path.join(HERE, 'known.json'), encoding='utf8')).items() for t in l}

def load(url, data=None, t=55):
    for n in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=H), timeout=t) as r: o = json.loads(r.read())
            if 'error' not in o: return o
        except urllib.error.HTTPError as e: wait = int(e.headers.get('Retry-After') or 0) + 2 if e.code == 429 else 3
        except Exception: wait = 3
        else: wait = 3
        time.sleep(wait + 4 * n)
    raise SystemExit('no answer from ' + url[:90])

def petscan(cats, space):
    """What is directly in these categories: articles (space 0) or further categories (14). PetScan is Wikimedia's own tool for this."""
    time.sleep(1.5)
    return load('https://petscan.wmcloud.org/?' + urllib.parse.urlencode({'language': 'en', 'project': 'wikipedia', 'categories': '\n'.join(cats), 'combination': 'union',
        'depth': 0, 'ns[%d]' % space: 1, 'format': 'json', 'output_compatability': 'quick-intersection', 'wikidata_item': 'with' if space == 0 else 'no', 'doit': 1, 'interface_language': 'en'}), t=90)['pages']

def titles(maker):
    """Follows only categories that are themselves about original titles, not those about one show and its actors."""
    cats, new = [], CATS[maker]
    for _ in range(1 if maker == 'disney' else 3): # Disney's categories lead on to films of others that it only sold.
        cats += new
        under = {p['page_title'].replace('_', ' ') for p in petscan(new, 14)} if new else set()
        new = sorted(c for c in under if c not in cats and re.search(r'original|films$|documentar|animated|anime|-language', c) and not re.search(r'(?i)upcoming|episode|\bby\b.*(director|writer)|lists? of|image|character|soundtrack|template|poster|title card|cover|UTV|MX Player|TVING|Touchstone|Hollywood Pictures', c)
                     and not (maker == 'hulu' and 'Disney' in c))
    print(maker, len(cats), 'categories, such as', cats[len(CATS[maker]):], flush=True)
    return {p['q']: p['page_title'] for p in petscan(cats, 0) if p.get('q')}
def sparql(s): time.sleep(.6); return [{k: v['value'].rsplit('/', 1)[-1] for k, v in b.items()} for b in load('https://query.wikidata.org/sparql', urllib.parse.urlencode({'query': s, 'format': 'json'}).encode())['results']['bindings']]

def kept(name, make):
    f = CACHE and os.path.join(CACHE, name + '.json')
    if f and os.path.exists(f): return json.load(open(f, encoding='utf8'))
    v = make()
    if f: json.dump(v, open(f, 'w', encoding='utf8'))
    return v

def wikipedia():
    out = {}
    for m in MAKERS: out[m] = kept('wikipedia-' + m, lambda: titles(m)); print('wikipedia', m, len(out[m]), flush=True)
    return out
def broadcasters():
    out = []
    for q, maker in NETS.items():
        got = sparql('SELECT ?t (COUNT(DISTINCT ?o) AS ?c) WHERE { ?i wdt:P449 wd:%s; wdt:P345 ?t; wdt:P449 ?o } GROUP BY ?t' % q); print('broadcaster', maker, len(got))
        out += [[r['t'], maker, int(r['c'])] for r in got]
    return out

def distributors():
    """Films with the platform as their only distributor. For Netflix this can only be trusted for newer films: older ones name it when it merely showed them."""
    out = []
    for q, maker, since in (('Q907311', 'netflix', 2022), ('Q4740856', 'prime', 2018), ('Q62446736', 'apple', 0), ('Q23633', 'hbo', 0)):
        when = '?i wdt:P577 ?d.' if since else ''
        got = sparql('SELECT ?t WHERE { ?i wdt:P750 wd:%s; wdt:P345 ?t; wdt:P750 ?o. %s } GROUP BY ?t HAVING(COUNT(DISTINCT ?o) = 1%s)' % (q, when, ' && MIN(YEAR(?d)) >= %d' % since if since else ''))
        print('distributor', maker, len(got)); out += [[r['t'], maker] for r in got]
    # Lucasfilm has belonged to Disney since the end of 2012.
    got = sparql('SELECT ?t WHERE { ?i wdt:P272 wd:Q242446; wdt:P345 ?t; wdt:P577 ?d } GROUP BY ?t HAVING(MIN(YEAR(?d)) >= 2013)')
    print('lucasfilm', len(got)); out += [[r['t'], 'disney'] for r in got]
    return out

if __name__ == '__main__':
    with F.ThreadPoolExecutor(2) as ex:
        a, b = ex.submit(kept, 'wikipedia', wikipedia), ex.submit(kept, 'broadcasters', broadcasters)
        cats, nets = a.result(), b.result()
    def numbers():
        ids = sorted({q for c in cats.values() for q in c}); out = {}
        for i in range(0, len(ids), 600):
            for r in sparql('SELECT ?i ?t WHERE { VALUES ?i {%s} ?i wdt:P345 ?t }' % ' '.join('wd:' + q for q in ids[i:i + 600])): out.setdefault(r['i'], []).append(r['t'])
        return out
    imdb = kept('numbers', numbers); sold = kept('distributors', distributors)
    rank = {m: i for i, m in enumerate(MAKERS)}; best = {}; clash = collections.Counter()
    def claim(t, maker, sure):
        if not (t.startswith('tt') and t[2:].isdigit()): return
        n = int(t[2:]); k = (sure, rank[maker]); old = best.get(n)
        if old and MAKERS[old[1]] != maker and old[0] == sure: clash[tuple(sorted((MAKERS[old[1]], maker)))] += 1
        if not old or k < old: best[n] = k
    for m, c in cats.items():
        print('wikipedia', m, len(c), 'with a number', sum(q in imdb for q in c))
        for q in c:
            for t in imdb.get(q, []): claim(t, m, 0)
    # Several broadcasters usually mean that the platform only showed it in some countries.
    for t, m, count in nets:
        if count == 1 or m == 'hbo': claim(t, m, 1)
    for t, m in KNOWN.items(): claim(t, m, 1)
    for t, m in sold: claim(t, m, 2)
    print('claimed twice', clash.most_common(12))
    by = collections.defaultdict(list)
    for n, (_, r) in best.items(): by[MAKERS[r]].append(n)
    digits = '0123456789abcdefghijklmnopqrstuvwxyz'
    def b36(n):
        s = ''
        while True:
            n, r = divmod(n, 36); s = digits[r] + s
            if not n: return s
    rows = []
    for m in MAKERS:
        last, row = 0, []
        for n in sorted(by[m]): row.append(b36(n - last)); last = n
        rows.append(m + ' ' + ' '.join(row))
    count = {m: len(by[m]) for m in MAKERS}; print(count, 'total', len(best))

    file, note = os.path.join(OUT, 'makers.txt'), os.path.join(OUT, 'labels.json')
    old = open(file, encoding='ascii').read().split('\n') if os.path.exists(file) else ['v 0']
    before = {l.split()[0]: len(l.split()) - 1 for l in old[1:] if l.strip()}
    # A source that was renamed or answered only in part shows as a platform that suddenly shrinks.
    wrong = [f'{m}: {before[m]} -> {count.get(m, 0)}' for m in before if count.get(m, 0) < before[m] * 0.9]
    sample = {'tt4574334': 'netflix', 'tt7366338': 'hbo', 'tt8111088': 'disneyplus', 'tt1190634': 'prime', 'tt11280740': 'apple', 'tt14452776': 'hulu', 'tt0110357': 'disney'}
    wrong += [f'{t} should be {m}' for t, m in sample.items() if (k := best.get(int(t[2:]))) is None or MAKERS[k[1]] != m]
    wrong += [f'{t} should have none' for t in ('tt0903747', 'tt0108778', 'tt0499549') if int(t[2:]) in best]
    if wrong or len(best) < 9000: raise SystemExit('REFUSED, the old table stays: ' + '; '.join(wrong or ['too few titles']))
    if rows == [l for l in old[1:] if l.strip()]: raise SystemExit(print('nothing new'))
    # The edition grows with the date, also when it is made twice on one day.
    v = max(int(time.strftime('%Y%m%d', time.gmtime())) * 10, int(old[0].split()[1]) + 1)
    data = ('\n'.join([f'v {v}'] + rows) + '\n').encode('ascii')
    with open(file, 'wb') as f: f.write(data)
    with open(note, 'wb') as f: f.write(json.dumps({'v': v, 'sha': hashlib.sha256(data).hexdigest()}).encode())
    print('edition', v, 'bytes', len(data))
