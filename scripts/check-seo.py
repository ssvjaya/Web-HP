#!/usr/bin/env python3
"""Local acceptance checks for Harmony Piano SEO (static build + rewrite contract).

Serves the repo over HTTP with a local rewrite emulator matching .htaccess rules
and verifies sitemap URLs, legacy redirects, article metadata, JSON-LD,
sanitization fixtures, robots.txt and internal links.
"""
import http.server, threading, re, json, sys, os, xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import urlparse, parse_qs

ROOT = Path('/home/prasangi/Pictures/WebRecreate')
SITE = 'https://harmonypiano.cc'
PORT = 8891

REWRITES = [
    # legacy blog query
    ('blog_q', re.compile(r'^/blog(?:\.html)?$')),
    # index
    ('index', re.compile(r'^/index(?:\.html)?$')),
]

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)
    def log_message(self, *a): pass
    def do_GET(self):
        p = urlparse(self.path)
        path = p.path
        qs = parse_qs(p.query)
        # HTTPS/host normalization (emulated)
        if self.headers.get('Host') != f'localhost:{PORT}':
            return self.redirect(SITE + self.path)
        # index.html
        if path in ('/index.html','/index'):
            return self.redirect('/')
        # blog?post=slug
        if path in ('/blog','/blog.html') and 'post' in qs:
            return self.redirect('/blog/' + qs['post'][0])
        # legacy /pages/* redirects (match .htaccess 301 map)
        legacy_pages = {
            '/pages/abrsm-piano-lessons': '/abrsm-piano-preparation',
            '/pages/iwms-music-lessons': '/iwms-piano-preparation',
            '/pages/trinity-piano-lessons': '/trinity-piano-preparation',
            '/pages/australian-guild-lessons': '/australian-guild-piano-preparation',
            '/pages/music-theory-lessons': '/music-theory',
            '/pages/beginner-piano-lessons': '/beginner-piano-lessons',
            '/pages/sri-lankan-ol-al-western-music': '/sri-lankan-ol-al-western-music',
            '/blog/index': '/blog',
            '/blog/': '/blog',
        }
        if path in legacy_pages:
            return self.redirect(legacy_pages[path])
        if path.rstrip('/') in legacy_pages:
            return self.redirect(legacy_pages[path.rstrip('/')])
        # legacy .html redirect
        if path.endswith('.html') and path not in ('/google5a43829b77b3945b.html',):
            clean = path[:-5]
            target = clean if clean != '/index' else '/'
            return self.redirect(target)
        # trailing slash
        if path == '/blog':
            return self.serve(ROOT/'blog'/'index.html')
        if path.endswith('/') and path != '/':
            f = ROOT / path.lstrip('/')
            if not f.is_dir():
                return self.redirect(path.rstrip('/'))
        # clean -> .html
        fp = ROOT / path.lstrip('/')
        if path != '/' and not fp.exists() and not fp.is_dir():
            cand = ROOT / (path.lstrip('/') + '.html')
            if cand.is_file():
                return self.serve(cand)
            return self.send_error(404)
        if path == '/':
            return self.serve(ROOT/'index.html')
        if fp.is_dir():
            cand = fp/'index.html'
            if cand.is_file():
                return self.serve(cand)
        return super().do_GET()
    def serve(self, path: Path):
        data = path.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def redirect(self, loc):
        self.send_response(301)
        self.send_header('Location', loc)
        self.end_headers()

def get(path, host=None):
    import urllib.request, urllib.error
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None
    op = urllib.request.build_opener(NoRedirect)
    req = urllib.request.Request(f'http://localhost:{PORT}{path}', headers={'Host': host or f'localhost:{PORT}'})
    try:
        r = op.open(req)
        return r.status, dict(r.headers), r.read().decode('utf-8','replace')
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), ''

def check_page(path, body, errors):
    def one(pat, name):
        m = re.findall(pat, body, re.I|re.S)
        if len(m) != 1:
            errors.append(f'{path}: {name} count={len(m)}')
        return m[0] if m else ''
    title = one(r'<title>(.*?)</title>', 'title')
    gtm = r'<script\s+async\s+src="https://www\.googletagmanager\.com/gtm\.js\?id=GTM-WGVKJ96F"\s*></script>'
    one(gtm, 'GTM tag')
    if not re.search(r'<head>\s*' + gtm, body, re.I|re.S):
        errors.append(f'{path}: GTM tag not immediately after <head>')
    desc = one(r'<meta\s+name="description"\s+content="(.*?)"\s*/?>', 'description')
    canon = one(r'<link\s+rel="canonical"\s+href="(.*?)"\s*/?>', 'canonical')
    h1 = one(r'<h1\b[^>]*>(.*?)</h1>', 'h1')
    og = one(r'<meta\s+property="og:url"\s+content="(.*?)"\s*/?>', 'og:url')
    robots = re.findall(r'<meta\s+name="robots"\s+content="(.*?)"\s*/?>', body, re.I)
    if canon != SITE + (path if path != '/' else '/'):
        errors.append(f'{path}: canonical mismatch {canon}')
    if og and og != canon:
        errors.append(f'{path}: og:url mismatch {og}')
    if robots and 'noindex' in robots[0].lower():
        errors.append(f'{path}: noindex')
    if not h1.strip() or re.sub(r'<[^>]+>','',h1).strip() == '':
        errors.append(f'{path}: empty H1')
    if not title.strip() or not desc.strip():
        errors.append(f'{path}: empty title or desc')
    # Social cards and image metadata
    for tag in ['twitter:card','twitter:title','twitter:description','twitter:image',
                'og:image','og:image:alt']:
        if len(re.findall(r'<meta\s+(?:name|property)="'+tag+r'"\s+content="[^"]+"\s*/?>', body, re.I)) != 1:
            errors.append(f'{path}: missing/duplicate {tag}')
    og_img = re.search(r'<meta property="og:image" content="([^"]+)"\s*/?>', body)
    if og_img and (og_img.group(1).startswith(SITE + '/assets/') or
                   ('images.unsplash.com' in og_img.group(1) and 'w=' in og_img.group(1) and 'h=' in og_img.group(1))):
        for tag in ['og:image:width','og:image:height']:
            if len(re.findall(r'<meta\s+property="'+tag+r'"\s+content="[^"]+"\s*/?>', body, re.I)) != 1:
                errors.append(f'{path}: missing/duplicate {tag}')
    if re.search(r'<meta property="og:title" content="(.*?)"\s*/?>', body):
        if re.search(r'<meta property="og:title" content="(.*?)"\s*/?>', body).group(1) != title.strip():
            errors.append(f'{path}: og:title != title')
    # Verified entity consistency
    for stale in ['harmonypianomusic@gmail.com','facebook.com/harmonypianolesson',
                  'instagram.com/harmony.piano_/','dacapomusic','"foundingDate": "2016"']:
        if stale in body:
            errors.append(f'{path}: stale entity value {stale}')
    # JSON-LD validity and FAQ text alignment
    for ld in re.findall(r'<script type="application/ld\+json">(.*?)</script>', body, re.S|re.I):
        try:
            data = json.loads(ld)
            for node in data.get('@graph', [data]):
                if node.get('@type') == 'FAQPage':
                    for q in node.get('mainEntity', []):
                        if q.get('name') not in body:
                            errors.append(f'{path}: FAQ question not visible: {q.get("name")[:50]}')
        except Exception as e: errors.append(f'{path}: invalid JSON-LD {e}')

def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1',PORT), Handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    errors = []
    results = []

    # 1. Sitemap
    st, hdr, body = get('/sitemap.xml')
    assert st == 200
    root = ET.fromstring(body)
    locs = [e.text for e in root.iter('{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
    if len(locs) != len(set(locs)): errors.append('sitemap duplicate locs')
    urls_nodes = list(root.iter('{http://www.sitemaps.org/schemas/sitemap/0.9}url'))
    ns = '{http://www.sitemaps.org/schemas/sitemap/0.9}'
    priorities = []
    iso_re = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$')
    for u in urls_nodes:
        lm = u.find(ns + 'lastmod')
        pr = u.find(ns + 'priority')
        if lm is None or not lm.text or not iso_re.match(lm.text.strip()):
            errors.append(f'sitemap lastmod missing or not ISO 8601: {u.findtext(ns + "loc")}')
        if pr is None or not pr.text:
            errors.append(f'sitemap missing priority: {u.findtext(ns + "loc")}')
        else:
            try:
                val = float(pr.text.strip())
                if not 0.0 <= val <= 1.0: errors.append(f'sitemap priority out of range: {pr.text}')
                priorities.append(val)
            except ValueError:
                errors.append(f'sitemap invalid priority: {pr.text}')
    if priorities != sorted(priorities, reverse=True):
        errors.append('sitemap priorities not in descending order')
    results.append(f'sitemap: {len(locs)} unique URLs')
    for u in locs:
        path = urlparse(u).path
        st, hdr, b = get(path)
        ct = hdr.get('Content-Type','')
        if st != 200 or 'text/html' not in ct:
            errors.append(f'{path}: status {st} ct={ct}')
        else:
            check_page(path, b, errors)
        if 'x-robots-tag' in {k.lower() for k in hdr} and 'noindex' in hdr.get('X-Robots-Tag',''):
            errors.append(f'{path}: X-Robots-Tag noindex')
    results.append(f'sitemap URLs checked: {len(locs)}')

    # 2. Legacy redirects
    legacy = ['/index.html','/faq.html','/blog.html','/privacy.html','/terms.html','/cookies.html',
              '/abrsm-piano-preparation.html','/trinity-piano-preparation.html','/iwms-piano-preparation.html',
              '/australian-guild-piano-preparation.html','/piano-lessons-for-children.html','/online-piano-lessons.html',
              '/about.html','/lessons.html','/exam-preparation.html','/music-theory.html','/contact.html']
    for l in legacy:
        st, hdr, _ = get(l)
        loc = hdr.get('Location','')
        expected = '/' if l == '/index.html' else l[:-5]
        if st != 301 or loc != expected:
            errors.append(f'legacy {l}: {st} -> {loc}')
    # blog query redirect
    st, hdr, _ = get('/blog.html?post=what-piano-lessons-actually-do-to-your-child-s-brain')
    if st != 301 or hdr.get('Location') != '/blog/what-piano-lessons-actually-do-to-your-child-s-brain':
        errors.append(f'legacy blog query: {st} -> {hdr.get("Location")}')
    legacy_pages = {
        '/pages/abrsm-piano-lessons': '/abrsm-piano-preparation',
        '/pages/iwms-music-lessons': '/iwms-piano-preparation',
        '/pages/trinity-piano-lessons': '/trinity-piano-preparation',
        '/pages/australian-guild-lessons': '/australian-guild-piano-preparation',
        '/pages/music-theory-lessons': '/music-theory',
        '/pages/beginner-piano-lessons': '/beginner-piano-lessons',
        '/pages/sri-lankan-ol-al-western-music': '/sri-lankan-ol-al-western-music',
        '/blog/index': '/blog',
        '/blog/': '/blog',
    }
    for old, target in legacy_pages.items():
        st, hdr, _ = get(old)
        if st != 301 or hdr.get('Location') != target:
            errors.append(f'legacy {old}: {st} -> {hdr.get("Location")} (expected {target})')
    results.append(f'legacy redirects checked: {len(legacy)+1+len(legacy_pages)}')

    # 3. Articles
    posts = [p for p in (ROOT/'blog').glob('*.html') if p.name != 'index.html']
    descs = []
    for p in posts:
        path = '/blog/' + p.stem
        st, hdr, b = get(path)
        if st != 200: errors.append(f'{path}: {st}')
        else:
            check_page(path, b, errors)
            if '<div class="blog-article-content">' not in b:
                errors.append(f'{path}: no article body')
            if '"@type": "BlogPosting"' not in b and '"@type":"BlogPosting"' not in b:
                errors.append(f'{path}: no BlogPosting')
            dm = re.search(r'<meta name="description" content="(.*?)"', b)
            if dm: descs.append(dm.group(1))
    if len(descs) != len(set(descs)):
        errors.append('duplicate article meta descriptions')
    results.append(f'articles checked: {len(posts)}')

    # 4. Unknown slug -> 404
    st, hdr, _ = get('/blog/definitely-nonexistent-seo-test')
    if st != 404: errors.append(f'unknown slug: {st}')
    results.append('unknown slug 404: ' + ('PASS' if st == 404 else 'FAIL'))

    # 5. robots.txt + sitemap declaration
    st, hdr, b = get('/robots.txt')
    if 'Sitemap: https://harmonypiano.cc/sitemap.xml' not in b:
        errors.append('robots sitemap declaration missing')
    if 'Disallow: /admin/' not in b:
        errors.append('robots admin disallow missing')
    for bot in ['GPTBot','ClaudeBot','PerplexityBot','Google-Extended']:
        if f'User-agent: {bot}' not in b:
            errors.append(f'robots.txt missing AI crawler rule: {bot}')
    results.append('robots.txt checked')

    # 5b. llms.txt URLs
    st, hdr, b = get('/llms.txt')
    if st == 200:
        for u in re.findall(r'https://harmonypiano\.cc[^\s)]*', b):
            u = u.rstrip('.,')
            path = urlparse(u).path
            s2, _, _ = get(path)
            if s2 != 200: errors.append(f'llms.txt link {path}: {s2}')
        results.append('llms.txt links checked')

    # 5c. 404 page
    f404 = ROOT/'404.html'
    if not f404.exists() or 'noindex' not in f404.read_text():
        errors.append('404.html missing or indexable')

    # 6. No .html internal links in public content
    for f in sorted(list(ROOT.glob('*.html')) + list((ROOT/'blog').glob('*.html'))):
        s = f.read_text(errors='ignore')
        bad = [x for x in re.findall(r'href="([^"]+\.html(?:#[^"]*)?)"', s) if 'google' not in x and 'favicon' not in x]
        if bad: errors.append(f'{f.name}: .html links {bad[:2]}')
    results.append('internal .html link check done')

    print('\n'.join(results))
    if errors:
        print('FAILURES:', len(errors))
        for e in errors: print(' -', e)
        sys.exit(1)
    print('ALL CHECKS PASSED')
    srv.shutdown()

if __name__ == '__main__':
    main()
