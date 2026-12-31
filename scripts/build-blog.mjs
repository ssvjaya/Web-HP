import fs from 'fs/promises';
import path from 'path';

const ROOT = path.resolve('/home/prasangi/Pictures/WebRecreate');
const SITE = 'https://harmonypiano.cc';
const PROJECT = 'dacapo-blog';
const COLLECTION = 'blogs';

function esc(s='') {
  return String(s)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}
function stripHtml(html='') {
  return String(html).replace(/<script[\s\S]*?<\/script>/gi,' ')
    .replace(/<style[\s\S]*?<\/style>/gi,' ')
    .replace(/<[^>]+>/g,' ')
    .replace(/&nbsp;/g,' ')
    .replace(/&amp;/g,'&')
    .replace(/&quot;/g,'"')
    .replace(/&#39;/g,"'")
    .replace(/&lt;/g,'<')
    .replace(/&gt;/g,'>')
    .replace(/\s+/g,' ').trim();
}
function sanitizeHtml(html='') {
  // Conservative sanitizer for static output. Removes scripts/forms/iframes/handlers/javascript: URLs.
  let out = String(html);
  out = out.replace(/<script[\s\S]*?<\/script>/gi,'');
  out = out.replace(/<\/?title[^>]*>[\s\S]*?<\/title>/gi,'');
  out = out.replace(/<meta[^>]*>/gi,'');
  out = out.replace(/<style[\s\S]*?<\/style>/gi,'');
  out = out.replace(/<\/?(iframe|object|embed|form|meta|link|base|noscript)[^>]*>/gi,'');
  out = out.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,'');
  out = out.replace(/\s(href|src|action)\s*=\s*("javascript:[^"]*"|'javascript:[^']*'|javascript:[^\s>]*)/gi,'');
  out = out.replace(/\s(href|src|action)\s*=\s*("data:text\/html[^"]*"|'data:text\/html[^']*')/gi,'');
  // remove inline style attributes that can do crazy things? keep for now as content uses them
  return out.trim();
}
function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric', timeZone:'UTC'});
}
function normalizeSlug(slug='') {
  return String(slug).toLowerCase().replace(/[^a-z0-9-]/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'');
}
function getField(fields, key) {
  const v = fields?.[key];
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('doubleValue' in v) return v.doubleValue;
  return undefined;
}
async function fetchPublishedPosts() {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents:runQuery`;
  const body = {
    structuredQuery: {
      from: [{collectionId: COLLECTION}],
      where: { fieldFilter: { field: {fieldPath:'published'}, op:'EQUAL', value:{booleanValue:true} } },
      orderBy: [{field:{fieldPath:'createdAt'}, direction:'DESCENDING'}]
    }
  };
  const res = await fetch(url, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)});
  if (!res.ok) throw new Error(`Firestore query failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  const posts = [];
  for (const item of data) {
    const doc = item.document;
    if (!doc) continue;
    const f = doc.fields || {};
    const slug = normalizeSlug(getField(f,'slug') || '');
    if (!slug) continue;
    posts.push({
      id: doc.name.split('/').pop(),
      title: getField(f,'title') || 'Untitled',
      slug,
      category: getField(f,'category') || 'Journal',
      image: getField(f,'image') || '',
      metaDescription: getField(f,'metaDescription') || '',
      content: getField(f,'content') || '',
      createdAt: getField(f,'createdAt') || '',
      updatedAt: getField(f,'updatedAt') || getField(f,'createdAt') || '',
      authorEmail: getField(f,'authorEmail') || '',
      published: !!getField(f,'published'),
    });
  }
  return posts;
}

function articleHtml(post) {
  const url = `${SITE}/blog/${post.slug}`;
  const title = post.title || 'Article';
  const desc = (post.metaDescription || stripHtml(post.content).slice(0, 160)).trim();
  const safeDesc = desc.replace(/\s+/g,' ').slice(0, 170);
  const image = post.image || `${SITE}/assets/hero_piano.png`;
  const safeContent = sanitizeHtml(post.content);
  const dateStr = formatDate(post.createdAt);
  const isoDate = post.createdAt ? new Date(post.createdAt).toISOString() : '';
  const isoMod = post.updatedAt ? new Date(post.updatedAt).toISOString() : isoDate;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BlogPosting',
        '@id': `${url}#article`,
        mainEntityOfPage: { '@type': 'WebPage', '@id': url },
        headline: title,
        description: safeDesc,
        image: image ? [image] : undefined,
        datePublished: isoDate || undefined,
        dateModified: isoMod || undefined,
        author: { '@type': 'Organization', name: 'Harmony Piano' , '@id': `${SITE}/#organization`},
        publisher: { '@id': `${SITE}/#organization` },
        isPartOf: { '@id': `${SITE}/#website` },
        inLanguage: 'en'
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE}/blog` },
          { '@type': 'ListItem', position: 3, name: title, item: url }
        ]
      }
    ]
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <script async src="https://www.googletagmanager.com/gtm.js?id=GTM-WGVKJ96F"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
  </script>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)} | Harmony Piano</title>
  <meta name="description" content="${esc(safeDesc)}" />
  <link rel="canonical" href="${esc(url)}" />
  <meta name="robots" content="index, follow, max-image-preview:large" />
  <meta property="og:site_name" content="Harmony Piano" />
  <meta property="og:locale" content="en_US" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${esc(title)} | Harmony Piano" />
  <meta property="og:description" content="${esc(safeDesc)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:image" content="${esc(image)}" />
  <meta property="og:image:alt" content="${esc(title)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)} | Harmony Piano" />
  <meta name="twitter:description" content="${esc(safeDesc)}" />
  <meta name="twitter:image" content="${esc(image)}" />
  <meta name="twitter:image:alt" content="${esc(title)}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="../styles.css" />
  <link rel="icon" type="image/png" sizes="32x32" href="../assets/favicon/favicon-32x32.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="../assets/favicon/apple-icon-180x180.png" />
  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g,'\\u003c')}</script>
</head>
<body>
  <header class="site-header inner-page scrolled" id="site-header">
    <div class="header-inner">
      <a class="brand" href="/"><span class="brand-name">Harmony Piano</span><span class="brand-tag">Classical Piano Education</span></a>
      <button class="nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="main-nav"><span></span><span></span><span></span></button>
      <nav class="main-nav" id="main-nav" aria-label="Primary navigation">
        <ul class="nav-links">
          <li><a href="/">Home</a></li>
          <li><a href="/about">About</a></li>
          <li><a href="/lessons">Lessons</a></li>
          <li><a href="/exam-preparation">Exam Preparation</a></li>
          <li><a href="/blog" class="active" aria-current="page">Blog</a></li>
          <li><a href="/contact">Contact</a></li>
          <li><a href="/contact#enquire" class="nav-cta">Enquire Now</a></li>
        </ul>
      </nav>
    </div>
  </header>
  <main>
    <section class="page-hero">
      <div class="page-hero-bg" aria-hidden="true">
        <img src="${esc(image)}" alt="" width="1800" height="900" fetchpriority="high" decoding="async">
        <div class="page-hero-overlay"></div>
      </div>
      <div class="container">
        <div class="page-hero-inner">
          <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><a href="/blog">Blog</a><span aria-hidden="true">/</span><span>${esc(title)}</span></nav>
          <p class="eyebrow">${esc(post.category || 'Journal')}</p>
          <h1>${esc(title)}</h1>
          <p>${esc(safeDesc)}</p>
        </div>
      </div>
    </section>

    <section class="content-section white">
      <div class="container">
        <article class="blog-article">
          <div class="blog-article-header">
            <div class="blog-article-meta">
              <span class="cat">${esc(post.category || 'Journal')}</span>
              ${dateStr ? `<span>${esc(dateStr)}</span>` : ''}
            </div>
          </div>
          ${image ? `<img class="blog-article-image" src="${esc(image)}" alt="${esc(title)}" loading="eager" decoding="async">` : ''}
          <div class="blog-article-content">${safeContent}</div>
          <div class="blog-back" style="margin-top:2rem;display:flex;gap:12px;flex-wrap:wrap;">
            <a class="btn btn-outline-dark" href="/blog">Back to all articles</a>
            <a class="btn btn-gold" href="/contact#enquire">Enquire About Lessons</a>
          </div>
        </article>
      </div>
    </section>
  </main>

  <footer class="site-footer"><div class="container"><div class="footer-grid"><div class="footer-brand"><span class="brand-name">Harmony Piano</span><span class="brand-tag">Classical Piano Education</span><p class="footer-about">Personalised Western classical piano education in Sri Lanka and online worldwide.</p><p class="footer-teacher"><strong>Led by Pubudu Prasangi Jayalath</strong><br>Piano Teacher &amp; Music Educator</p></div><div class="footer-col"><h4>Navigation</h4><ul><li><a href="/">Home</a></li><li><a href="/about">About</a></li><li><a href="/lessons">Lessons</a></li><li><a href="/exam-preparation">Exam Preparation</a></li><li><a href="/blog">Blog</a></li><li><a href="/contact">Contact</a></li><li><a href="/faq">FAQ</a></li></ul></div><div class="footer-col"><h4>Lessons</h4><ul><li><a href="/piano-lessons-for-children">Piano Lessons for Children</a></li><li><a href="/beginner-piano-lessons">Beginner Piano Lessons</a></li><li><a href="/online-piano-lessons">Online Piano Lessons</a></li><li><a href="/piano-classes-kegalle">Piano Classes in Kegalle</a></li><li><a href="/sri-lankan-ol-al-western-music">O/L &amp; A/L Western Music</a></li><li><a href="/abrsm-piano-preparation">ABRSM Preparation</a></li><li><a href="/trinity-piano-preparation">Trinity Preparation</a></li><li><a href="/iwms-piano-preparation">IWMS Preparation</a></li><li><a href="/australian-guild-piano-preparation">Australian Guild Preparation</a></li><li><a href="/music-theory">Music Theory</a></li><li><a href="/lesson-rates">Exam Lesson Rates</a></li></ul></div><div class="footer-col"><h4>Contact</h4><div class="footer-contact-item"><a href="mailto:jayaprasa3@gmail.com">jayaprasa3@gmail.com</a></div><div class="footer-contact-item"><a href="tel:+94724196832">+94 72 419 6832</a></div>
          <div class="footer-contact-item"><a href="tel:+94768493449">+94 76 849 3449</a></div><div class="footer-contact-item"><a href="https://wa.me/94724196832" target="_blank" rel="noopener noreferrer">WhatsApp: +94 72 419 6832</a></div></div></div><div class="footer-bottom"><p>&copy; <span data-year>2026</span> Harmony Piano. All rights reserved.</p><div class="footer-legal"><a href="/privacy">Privacy Policy</a> <a href="/terms">Terms &amp; Conditions</a> <a href="/cookies">Cookie Policy</a></div></div></div></footer>
  <script src="../script.js"></script>
</body>
</html>`;
}

function blogIndexHtml(posts) {
  const cards = posts.map(post => {
    const url = `/blog/${post.slug}`;
    const title = esc(post.title || 'Untitled');
    const category = esc(post.category || 'Journal');
    const dateStr = esc(formatDate(post.createdAt));
    const desc = esc(stripHtml(post.content).slice(0, 150));
    const image = post.image ? esc(post.image) : '';
    const imgHtml = image
      ? `<a class="blog-card-media" href="${url}"><img src="${image}" alt="${title}" loading="lazy" decoding="async"></a>`
      : `<a class="blog-card-media placeholder" href="${url}" aria-label="Read ${title}"><span>HP</span></a>`;
    return `<article class="blog-card">${imgHtml}<div class="blog-card-body"><div class="blog-meta"><span class="cat">${category}</span><span>${dateStr}</span></div><h3><a href="${url}">${title}</a></h3><p>${desc}${desc.length >= 150 ? '…' : ''}</p><a class="blog-read" href="${url}">Read article <span aria-hidden="true">→</span></a></div></article>`;
  }).join('\n');

  const itemList = {
    '@context':'https://schema.org',
    '@graph':[
      {
        '@type':'Blog',
        '@id': `${SITE}/blog#blog`,
        url: `${SITE}/blog`,
        name: 'Harmony Piano Journal',
        publisher: {'@id': `${SITE}/#organization`},
        blogPost: posts.map(p => ({'@type':'BlogPosting', headline:p.title, url:`${SITE}/blog/${p.slug}`, datePublished: p.createdAt || undefined}))
      },
      {
        '@type':'BreadcrumbList',
        '@id': `${SITE}/blog#breadcrumb`,
        itemListElement:[
          {'@type':'ListItem',position:1,name:'Home',item:`${SITE}/`},
          {'@type':'ListItem',position:2,name:'Blog',item:`${SITE}/blog`}
        ]
      }
    ]
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <script async src="https://www.googletagmanager.com/gtm.js?id=GTM-WGVKJ96F"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
  </script>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Piano Tips, Theory &amp; Exam Guides | Harmony Piano</title>
  <meta name="description" content="Explore practical piano learning tips, music theory explanations and exam preparation guides from Harmony Piano Music Academy." />
  <link rel="canonical" href="https://harmonypiano.cc/blog" />
  <meta name="robots" content="index, follow, max-image-preview:large" />
  <meta property="og:site_name" content="Harmony Piano" />
  <meta property="og:locale" content="en_US" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="Piano Tips, Theory &amp; Exam Guides | Harmony Piano" />
  <meta property="og:description" content="Explore practical piano learning tips, music theory explanations and exam preparation guides from Harmony Piano Music Academy." />
  <meta property="og:url" content="https://harmonypiano.cc/blog" />
  <meta property="og:image" content="https://images.unsplash.com/photo-1509021436665-8f07dbf5bf1d?auto=format&fit=crop&w=1600&h=900&q=80" />
  <meta property="og:image:width" content="1600" />
  <meta property="og:image:height" content="900" />
  <meta property="og:image:alt" content="Piano and Western music education at Harmony Piano" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="Piano Tips, Theory &amp; Exam Guides | Harmony Piano" />
  <meta name="twitter:description" content="Explore practical piano learning tips, music theory explanations and exam preparation guides from Harmony Piano Music Academy." />
  <meta name="twitter:image" content="https://images.unsplash.com/photo-1509021436665-8f07dbf5bf1d?auto=format&fit=crop&w=1600&h=900&q=80" />
  <meta name="twitter:image:alt" content="Piano and Western music education at Harmony Piano" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="styles.css" />
  <link rel="icon" type="image/png" sizes="32x32" href="assets/favicon/favicon-32x32.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="assets/favicon/apple-icon-180x180.png" />
  <script type="application/ld+json">${JSON.stringify(itemList).replace(/</g,'\\u003c')}</script>
</head>
<body>
  <header class="site-header inner-page scrolled" id="site-header">
    <div class="header-inner">
      <a class="brand" href="index.html"><span class="brand-name">Harmony Piano</span><span class="brand-tag">Classical Piano Education</span></a>
      <button class="nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="main-nav"><span></span><span></span><span></span></button>
      <nav class="main-nav" id="main-nav" aria-label="Primary navigation">
        <ul class="nav-links">
          <li><a href="index.html">Home</a></li>
          <li><a href="about.html">About</a></li>
          <li><a href="lessons.html">Lessons</a></li>
          <li><a href="exam-preparation.html">Exam Preparation</a></li>
          <li><a href="blog.html" class="active" aria-current="page">Blog</a></li>
          <li><a href="contact.html">Contact</a></li>
          <li><a href="contact.html#enquire" class="nav-cta">Enquire Now</a></li>
        </ul>
      </nav>
    </div>
  </header>
  <main>
    <section class="page-hero">
      <div class="page-hero-bg" aria-hidden="true">
        <img src="https://images.unsplash.com/photo-1509021436665-8f07dbf5bf1d?auto=format&fit=crop&w=1800&h=900&q=78" alt="" width="1800" height="900" fetchpriority="high" decoding="async">
        <div class="page-hero-overlay"></div>
      </div>
      <div class="container">
        <div class="page-hero-inner">
          <nav class="breadcrumb" aria-label="Breadcrumb"><a href="index.html">Home</a><span aria-hidden="true">/</span><span>Blog</span></nav>
          <p class="eyebrow">The Journal</p>
          <h1>Piano learning and music theory blog.</h1>
          <p>Practical guidance for piano students, parents and musicians preparing for graded exams.</p>
        </div>
      </div>
    </section>

    <section class="content-section white">
      <div class="container">
        <div class="blog-grid">${cards || '<div class="blog-empty"><p>No articles have been published yet. Please check back soon.</p></div>'}</div>
      </div>
    </section>
  </main>

  <footer class="site-footer"><div class="container"><div class="footer-grid"><div class="footer-brand"><span class="brand-name">Harmony Piano</span><span class="brand-tag">Classical Piano Education</span><p class="footer-about">Personalised Western classical piano education in Sri Lanka and online worldwide.</p><p class="footer-teacher"><strong>Led by Pubudu Prasangi Jayalath</strong><br>Piano Teacher &amp; Music Educator</p></div><div class="footer-col"><h4>Navigation</h4><ul><li><a href="/">Home</a></li><li><a href="/about">About</a></li><li><a href="/lessons">Lessons</a></li><li><a href="/exam-preparation">Exam Preparation</a></li><li><a href="/blog">Blog</a></li><li><a href="/contact">Contact</a></li><li><a href="/faq">FAQ</a></li></ul></div><div class="footer-col"><h4>Lessons</h4><ul><li><a href="/piano-lessons-for-children">Piano Lessons for Children</a></li><li><a href="/beginner-piano-lessons">Beginner Piano Lessons</a></li><li><a href="/online-piano-lessons">Online Piano Lessons</a></li><li><a href="/piano-classes-kegalle">Piano Classes in Kegalle</a></li><li><a href="/sri-lankan-ol-al-western-music">O/L &amp; A/L Western Music</a></li><li><a href="/abrsm-piano-preparation">ABRSM Preparation</a></li><li><a href="/trinity-piano-preparation">Trinity Preparation</a></li><li><a href="/iwms-piano-preparation">IWMS Preparation</a></li><li><a href="/australian-guild-piano-preparation">Australian Guild Preparation</a></li><li><a href="/music-theory">Music Theory</a></li><li><a href="/lesson-rates">Exam Lesson Rates</a></li></ul></div><div class="footer-col"><h4>Contact</h4><div class="footer-contact-item"><a href="mailto:jayaprasa3@gmail.com">jayaprasa3@gmail.com</a></div><div class="footer-contact-item"><a href="tel:+94724196832">+94 72 419 6832</a></div>
          <div class="footer-contact-item"><a href="tel:+94768493449">+94 76 849 3449</a></div><div class="footer-contact-item"><a href="https://wa.me/94724196832" target="_blank" rel="noopener noreferrer">WhatsApp: +94 72 419 6832</a></div></div></div><div class="footer-bottom"><p>&copy; <span data-year>2026</span> Harmony Piano. All rights reserved.</p><div class="footer-legal"><a href="/privacy">Privacy Policy</a> <a href="/terms">Terms &amp; Conditions</a> <a href="/cookies">Cookie Policy</a></div></div></div></footer>
  <script src="script.js"></script>
</body>
</html>`;
}

async function main() {
  const posts = await fetchPublishedPosts();
  posts.sort((a,b)=> new Date(b.createdAt) - new Date(a.createdAt));
  const seen = new Set();
  for (const p of posts) {
    if (seen.has(p.slug)) throw new Error(`Duplicate slug: ${p.slug}`);
    seen.add(p.slug);
  }

  // Ensure blog dir
  await fs.mkdir(path.join(ROOT,'blog'), {recursive:true});

  // Remove stale generated html files (only .html files we generate)
  const existing = await fs.readdir(path.join(ROOT,'blog'));
  for (const name of existing) {
    if (name.endsWith('.html')) {
      const slug = name.slice(0,-5);
      if (!seen.has(slug)) {
        await fs.unlink(path.join(ROOT,'blog',name));
        console.log('removed stale', name);
      }
    }
  }

  // Ensure unique descriptions (avoid duplicate editor metaDescription)
  const usedDescs = new Set();
  for (const post of posts) {
    let desc = (post.metaDescription || stripHtml(post.content).slice(0, 160)).replace(/\s+/g,' ').trim().slice(0, 170);
    if (usedDescs.has(desc)) {
      const plain = stripHtml(post.content).replace(new RegExp('^\\s*' + post.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i'), '');
      desc = `${post.title}: ${plain.slice(0, 115).trim()}`.slice(0, 170);
      post.metaDescription = desc;
    }
    usedDescs.add(desc);
  }

  // Write article pages
  for (const post of posts) {
    const out = articleHtml(post);
    await fs.writeFile(path.join(ROOT,'blog', `${post.slug}.html`), out, 'utf8');
    console.log('wrote blog/' + post.slug + '.html');
  }

  // Update blog.html public list with static cards (keep admin intact)
  let blogHtml = await fs.readFile(path.join(ROOT,'blog.html'), 'utf8');
  const cards = posts.map(post => {
    const url = `/blog/${post.slug}`;
    const title = esc(post.title || 'Untitled');
    const category = esc(post.category || 'Journal');
    const dateStr = esc(formatDate(post.createdAt));
    const desc = esc(stripHtml(post.content).slice(0, 150));
    const image = post.image ? esc(post.image) : '';
    const imgHtml = image
      ? `<a class="blog-card-media" href="${url}"><img src="${image}" alt="${title}" loading="lazy" decoding="async"></a>`
      : `<a class="blog-card-media placeholder" href="${url}" aria-label="Read ${title}"><span>HP</span></a>`;
    return `<article class="blog-card">${imgHtml}<div class="blog-card-body"><div class="blog-meta"><span class="cat">${category}</span><span>${dateStr}</span></div><h3><a href="${url}">${title}</a></h3><p>${desc}${desc.length >= 150 ? '…' : ''}</p><a class="blog-read" href="${url}">Read article <span aria-hidden="true">→</span></a></div></article>`;
  }).join('\n');

  const start = '<div id="blog-list" class="blog-grid">';
  const end = '</div>\n\n          <div class="pagination-container"';
  const sIdx = blogHtml.indexOf(start);
  const eIdx = blogHtml.indexOf(end);
  if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
    blogHtml = blogHtml.slice(0, sIdx) + `<div id="blog-list" class="blog-grid">\n${cards}\n          ` + blogHtml.slice(eIdx);
  } else {
    console.warn('Could not inject static cards into blog.html; leaving as-is');
  }

  // Make blog.html canonical point to /blog (clean) and keep it indexable
  blogHtml = blogHtml.replace(/<link rel="canonical" href="[^"]*" \/>/, '<link rel="canonical" href="https://harmonypiano.cc/blog" />');
  blogHtml = blogHtml.replace(/<meta property="og:url" content="[^"]*" \/>/, '<meta property="og:url" content="https://harmonypiano.cc/blog" />');
  blogHtml = blogHtml.replace(/<meta name="description" content="[^"]*" \/>/, '<meta name="description" content="Explore practical piano learning tips, music theory explanations and exam preparation guides from Harmony Piano Music Academy." />');
  // Ensure no JS-only loading text remains as primary content
  blogHtml = blogHtml.replace('<div class="blog-empty"><p>Loading articles…</p></div>', cards ? '' : '<div class="blog-empty"><p>No articles have been published yet. Please check back soon.</p></div>');

  // Add Blog/ItemList schema for index
  const schema = {
    '@context':'https://schema.org',
    '@graph':[
      {'@type':'Blog','@id':`${SITE}/blog#blog`,'url':`${SITE}/blog`,'name':'Harmony Piano Journal','publisher':{'@id':`${SITE}/#organization`}},
      {'@type':'BreadcrumbList','@id':`${SITE}/blog#breadcrumb`,'itemListElement':[{'@type':'ListItem','position':1,'name':'Home','item':`${SITE}/`},{'@type':'ListItem','position':2,'name':'Blog','item':`${SITE}/blog`}]}
    ]
  };
  if (!blogHtml.includes('application/ld+json')) {
    blogHtml = blogHtml.replace('</head>', `  <script type="application/ld+json">${JSON.stringify(schema).replace(/</g,'\\u003c')}</script>\n</head>`);
  }

  blogHtml = blogHtml.replace('<h1>Journal administration.</h1>', '<h2>Journal administration.</h2>');
  await fs.writeFile(path.join(ROOT,'blog.html'), blogHtml, 'utf8');
  // /blog is served from /blog/index.html (directory index), so asset paths must be root-relative.
  const blogIndexHtmlOut = blogHtml
    .replace(/href="styles\.css"/g, 'href="/styles.css"')
    .replace(/href="assets\/favicon\//g, 'href="/assets/favicon/')
    .replace(/src="script\.js"/g, 'src="/script.js"');
  await fs.writeFile(path.join(ROOT,'blog','index.html'), blogIndexHtmlOut, 'utf8');
  console.log('updated blog.html and blog/index.html with static cards');

  // Generate sitemap
  const staticRoutes = [
    '/',
    '/about',
    '/lessons',
    '/piano-lessons-for-children',
    '/beginner-piano-lessons',
    '/online-piano-lessons',
    '/piano-classes-kegalle',
    '/sri-lankan-ol-al-western-music',
    '/exam-preparation',
    '/lesson-rates',
    '/abrsm-piano-preparation',
    '/trinity-piano-preparation',
    '/iwms-piano-preparation',
    '/australian-guild-piano-preparation',
    '/music-theory',
    '/faq',
    '/blog',
    '/contact',
    '/privacy',
    '/terms',
    '/cookies',
  ];
  // Cloudflare Browser Run sitemap best practices:
  // full <loc>, ISO 8601 <lastmod>, and <priority> (0.0-1.0) in descending order.
  const priorities = {
    '/': '1.0',
    '/exam-preparation': '0.9',
    '/lessons': '0.9',
    '/lesson-rates': '0.9',
    '/piano-classes-kegalle': '0.9',
    '/contact': '0.9',
    '/about': '0.8',
    '/beginner-piano-lessons': '0.8',
    '/piano-lessons-for-children': '0.8',
    '/online-piano-lessons': '0.8',
    '/sri-lankan-ol-al-western-music': '0.8',
    '/abrsm-piano-preparation': '0.8',
    '/trinity-piano-preparation': '0.8',
    '/iwms-piano-preparation': '0.8',
    '/australian-guild-piano-preparation': '0.8',
    '/blog': '0.8',
    '/music-theory': '0.7',
    '/faq': '0.7',
    '/privacy': '0.3',
    '/terms': '0.3',
    '/cookies': '0.3',
  };
  const isoIso = (value) => {
    let day = /^\d{4}-\d{2}-\d{2}/.test(value || '') ? value.slice(0, 10) : '';
    if (!day) {
      const d = new Date(value || Date.now());
      day = Number.isNaN(d.getTime()) ? today : d.toISOString().slice(0, 10);
    }
    return `${day}T00:00:00+00:00`;
  };
  const today = new Date().toISOString().slice(0, 10);
  const entries = [];
  let order = 0;
  for (const route of staticRoutes) {
    entries.push({
      loc: `${SITE}${route === '/' ? '/' : route}`,
      lastmod: isoIso(today),
      priority: priorities[route] || '0.7',
      order: order++,
    });
  }
  for (const post of posts) {
    entries.push({
      loc: `${SITE}/blog/${post.slug}`,
      lastmod: isoIso(post.updatedAt || post.createdAt || today),
      priority: '0.6',
      order: order++,
    });
  }
  entries.sort((a, b) => Number(b.priority) - Number(a.priority) || a.order - b.order);
  const urls = entries.map(e =>
    `  <url>\n    <loc>${e.loc}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n    <priority>${e.priority}</priority>\n  </url>`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  await fs.writeFile(path.join(ROOT,'sitemap.xml'), xml, 'utf8');
  console.log('wrote sitemap.xml with', staticRoutes.length + posts.length, 'urls');

  // Save manifest
  await fs.writeFile(path.join(ROOT,'blog','posts-manifest.json'), JSON.stringify(posts.map(p=>({slug:p.slug,title:p.title,createdAt:p.createdAt,updatedAt:p.updatedAt})), null, 2));
  console.log('done');
}

main().catch(err => { console.error(err); process.exit(1); });
