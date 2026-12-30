/* Harmony Piano — Blog (Firestore) + Admin
   Preserves existing Firebase project/config and blog collection behavior.
*/
(function () {
  const publicView = document.getElementById('public-view');
  const adminView = document.getElementById('admin-view');
  const blogListEl = document.getElementById('blog-list');
  const blogDetailEl = document.getElementById('blog-detail');
  const blogDetailContent = document.getElementById('blog-detail-content');
  const paginationEl = document.getElementById('pagination-controls');
  const pageInfo = document.getElementById('page-info');
  const prevBtn = document.getElementById('prev-page-btn');
  const nextBtn = document.getElementById('next-page-btn');

  // If not on blog page, do nothing.
  if (!publicView && !adminView && !blogListEl) return;

  const firebaseConfig = {
    apiKey: "AIzaSyAWgtflhJecurN9sRK_N0cvFANx6gZWZwI",
    authDomain: "dacapo-blog.firebaseapp.com",
    projectId: "dacapo-blog",
    storageBucket: "dacapo-blog.firebasestorage.app",
    messagingSenderId: "156111581945",
    appId: "1:156111581945:web:37f2b3c33bb2fdd4b5a828",
    measurementId: "G-X4LDNBLRXS"
  };

  if (typeof firebase === 'undefined') {
    if (blogListEl) blogListEl.innerHTML = '<div class="blog-empty"><p>Blog content could not be loaded at this time.</p></div>';
    return;
  }
  if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
  const db = firebase.firestore();
  const auth = firebase.auth();

  const BLOGS_COLLECTION = 'blogs';
  const POSTS_PER_PAGE = 6;
  let allBlogs = [];
  let currentPage = 1;
  window.currentPage = 1;
  let totalPages = 1;
  let isLoading = false;
  let currentUser = null;
  let currentEditId = null;
  let joditEditor = null;
  let authToken = 0;

  function getDateFromTimestamp(timestamp) {
    if (!timestamp) return new Date();
    if (timestamp instanceof Date) return timestamp;
    if (typeof timestamp.toDate === 'function') return timestamp.toDate();
    if (typeof timestamp.seconds === 'number') return new Date(timestamp.seconds * 1000);
    const parsed = new Date(timestamp);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }
  function escapeHtml(str) {
    if (str == null) return '';
    const div = document.createElement('div');
    div.textContent = String(str);
    return div.innerHTML;
  }
  function sanitizeUrl(url) {
    if (!url) return '';
    try {
      const parsed = new URL(String(url).trim(), window.location.origin);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
      return '';
    } catch (_) { return ''; }
  }
  function sanitizeRichHtml(html) {
    if (!html) return '';
    if (typeof window.DOMPurify !== 'undefined') {
      return window.DOMPurify.sanitize(String(html), { USE_PROFILES: { html: true }, ADD_ATTR: ['target', 'rel'] });
    }
    const t = document.createElement('template');
    t.innerHTML = String(html);
    const blocked = new Set(['SCRIPT','IFRAME','OBJECT','EMBED','FORM','META','LINK','STYLE','BASE']);
    const walk = (node) => {
      [...node.childNodes].forEach(child => {
        if (child.nodeType !== Node.ELEMENT_NODE) return;
        const tag = child.tagName.toUpperCase();
        if (blocked.has(tag)) { child.remove(); return; }
        [...child.attributes].forEach(attr => {
          const n = attr.name.toLowerCase(); const v = attr.value.trim().toLowerCase();
          if (n.startsWith('on') || v.startsWith('javascript:') || v.startsWith('data:text/html')) child.removeAttribute(attr.name);
        });
        if (tag === 'A') {
          const safe = sanitizeUrl(child.getAttribute('href'));
          if (safe) { child.setAttribute('href', safe); child.setAttribute('rel','noopener noreferrer'); } else child.removeAttribute('href');
        }
        if (tag === 'IMG') {
          const src = child.getAttribute('src') || '';
          const safe = sanitizeUrl(src) || (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(src.trim()) ? src.trim() : '');
          if (safe) child.setAttribute('src', safe); else { child.remove(); return; }
        }
        walk(child);
      });
    };
    walk(t.content);
    return t.innerHTML;
  }
  function stripHtml(html) {
    if (!html) return '';
    const tmp = document.createElement('div');
    tmp.innerHTML = sanitizeRichHtml(html);
    return (tmp.textContent || tmp.innerText || '').trim();
  }
  function formatDate(d) {
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function normalizeSlug(slug) {
    return String(slug || '').toLowerCase().replace(/[^a-z0-9-]/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'');
  }
  function generateSlug(title) {
    return String(title || '').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  }

  async function isAdmin(email) {
    if (!email) return false;
    try { const doc = await db.collection('admins').doc(email).get(); return doc.exists; }
    catch (e) { console.error(e); return false; }
  }
  // ---------- Firestore ----------
  async function getBlogs(publishedOnly = false) {
    try {
      let query = db.collection(BLOGS_COLLECTION).orderBy('createdAt', 'desc');
      if (publishedOnly) query = query.where('published', '==', true);
      const snapshot = await query.get();
      const blogs = [];
      snapshot.forEach(doc => {
        const data = doc.data();
        blogs.push({ id: doc.id, ...data, createdAt: getDateFromTimestamp(data.createdAt), updatedAt: getDateFromTimestamp(data.updatedAt) });
      });
      return blogs;
    } catch (e) { console.error('Error getting blogs:', e); return []; }
  }
  async function getBlogById(id) {
    try {
      const doc = await db.collection(BLOGS_COLLECTION).doc(id).get();
      if (!doc.exists) return null;
      const data = doc.data();
      return { id: doc.id, ...data, createdAt: getDateFromTimestamp(data.createdAt), updatedAt: getDateFromTimestamp(data.updatedAt) };
    } catch (e) { console.error(e); return null; }
  }
  async function getBlogBySlug(slug) {
    try {
      const snapshot = await db.collection(BLOGS_COLLECTION).where('slug','==',slug).where('published','==',true).limit(1).get();
      if (snapshot.empty) return null;
      const doc = snapshot.docs[0];
      const data = doc.data();
      return { id: doc.id, ...data, createdAt: getDateFromTimestamp(data.createdAt) };
    } catch (e) { console.error(e); return null; }
  }
  async function isSlugTaken(slug, excludeId = null) {
    const snapshot = await db.collection(BLOGS_COLLECTION).where('slug','==',slug).limit(5).get();
    return snapshot.docs.some(doc => doc.id !== excludeId);
  }
  async function saveBlog(blogData) {
    if (!currentUser) throw new Error('You must be logged in');
    if (await isSlugTaken(blogData.slug, blogData.id || null)) throw new Error('A blog post with this slug already exists.');
    const payload = {
      title: blogData.title, slug: blogData.slug, category: blogData.category, image: blogData.image,
      metaDescription: blogData.metaDescription, tags: blogData.tags, content: blogData.content,
      published: blogData.published, authorEmail: currentUser.email,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    if (blogData.id) await db.collection(BLOGS_COLLECTION).doc(blogData.id).update(payload);
    else { payload.createdAt = firebase.firestore.FieldValue.serverTimestamp(); payload.authorUid = currentUser.uid; await db.collection(BLOGS_COLLECTION).add(payload); }
    return true;
  }
  async function deleteBlogPost(id) {
    if (!currentUser) throw new Error('You must be logged in');
    await db.collection(BLOGS_COLLECTION).doc(id).delete();
    return true;
  }
  // ---------- Public rendering ----------
  function getPageItems(blogs, page) {
    if (totalPages <= 1) return blogs;
    const start = (page - 1) * POSTS_PER_PAGE;
    return blogs.slice(start, start + POSTS_PER_PAGE);
  }
  function updatePaginationControls() {
    if (!paginationEl) return;
    if (!allBlogs.length || totalPages <= 1) { paginationEl.style.display = 'none'; return; }
    paginationEl.style.display = 'flex';
    if (prevBtn) prevBtn.disabled = currentPage <= 1;
    if (nextBtn) nextBtn.disabled = currentPage >= totalPages;
    if (pageInfo) pageInfo.textContent = `Page ${currentPage} of ${totalPages}`;
  }
  function blogCardHtml(blog) {
    const dateStr = formatDate(blog.createdAt instanceof Date ? blog.createdAt : new Date());
    const safeImg = sanitizeUrl(blog.image);
    const excerpt = stripHtml(blog.content || '').substring(0, 145);
    const category = blog.category || 'Journal';
    const slug = normalizeSlug(blog.slug || '');
    const href = `/blog/${encodeURIComponent(slug)}`;
    return `
      <article class="blog-card">
        <a class="blog-card-media ${safeImg ? '' : 'placeholder'}" href="${href}" aria-label="Read ${escapeHtml(blog.title || 'article')}">
          ${safeImg ? `<img src="${escapeHtml(safeImg)}" alt="${escapeHtml(blog.title || 'Blog article image')}" loading="lazy" decoding="async" onerror="this.style.display='none'">` : `<span>HP</span>`}
        </a>
        <div class="blog-card-body">
          <div class="blog-meta">
            <span class="cat">${escapeHtml(category)}</span>
            <span>${dateStr}</span>
          </div>
          <h3><a href="${href}">${escapeHtml(blog.title || 'Untitled')}</a></h3>
          <p>${escapeHtml(excerpt)}${excerpt.length >= 145 ? '…' : ''}</p>
          <a class="blog-read" href="${href}">Read article <span aria-hidden="true">→</span></a>
        </div>
      </article>`;
  }

  function renderBlogPage(shouldScroll) {
    if (!blogListEl) return;
    const pageItems = getPageItems(allBlogs, currentPage);
    if (!pageItems.length) {
      blogListEl.innerHTML = '<div class="blog-empty"><p>No articles have been published yet. Please check back soon.</p></div>';
      updatePaginationControls();
      return;
    }
    blogListEl.innerHTML = pageItems.map(blogCardHtml).join('');
    updatePaginationControls();
    if (shouldScroll) {
      const top = document.querySelector('.page-hero') || blogListEl;
      top.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function staticSlugs() {
    return new Set([...blogListEl.querySelectorAll('.blog-card h3 a')].map(a => {
      try { return normalizeSlug(new URL(a.getAttribute('href') || '', window.location.href).pathname.split('/').pop() || ''); }
      catch (_) { return ''; }
    }).filter(Boolean));
  }

  async function loadPublicBlogs() {
    // Static article cards are rendered in blog.html for SEO and instant first paint.
    // Hydrate from Firestore so newly published articles appear in the preview
    // immediately, even before the static files are regenerated.
    if (!blogListEl) return;
    const rendered = staticSlugs();
    try {
      const blogs = await getBlogs(true);
      const liveSlugs = new Set(blogs.map(b => normalizeSlug(b.slug || '')).filter(Boolean));
      const inSync = liveSlugs.size === rendered.size && [...liveSlugs].every(s => rendered.has(s));
      if (inSync) {
        if (paginationEl) paginationEl.style.display = 'none';
        return;
      }
      if (!blogs.length) return;
      allBlogs = blogs;
      totalPages = 1;
      currentPage = 1;
      window.currentPage = 1;
      renderBlogPage(false);
    } catch (e) {
      console.error('Error hydrating blog preview:', e);
      // Keep static cards visible as a fallback when Firestore is unavailable.
      if (!blogListEl.querySelector('.blog-card')) {
        blogListEl.innerHTML = '<div class="blog-empty"><p>Articles could not be loaded at this time. Please try again later.</p></div>';
      }
    }
  }

  function showBlogDetail(blog) {
    if (!blogDetailEl || !blogListEl) return;
    const title = blog.title || 'Untitled';
    const dateStr = formatDate(blog.createdAt instanceof Date ? blog.createdAt : new Date());
    const image = sanitizeUrl(blog.image);
    const content = sanitizeRichHtml(blog.content || '');
    blogDetailEl.innerHTML = `
      <article class="blog-article">
        <div class="blog-article-header">
          <div class="blog-article-meta"><span class="cat">${escapeHtml(blog.category || 'Journal')}</span><span>${escapeHtml(dateStr)}</span></div>
        </div>
        ${image ? `<img class="blog-article-image" src="${escapeHtml(image)}" alt="${escapeHtml(title)}" loading="eager" decoding="async">` : ''}
        <div class="blog-article-content">${content}</div>
        <div class="blog-back" style="margin-top:2rem;display:flex;gap:12px;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline-dark" onclick="closeBlogDetail()">Back to all articles</button>
          <a class="btn btn-gold" href="/contact#enquire">Enquire About Lessons</a>
        </div>
      </article>`;
    blogListEl.style.display = 'none';
    blogDetailEl.style.display = '';
    document.title = `${title} | Harmony Piano`;
    const metaDesc = document.querySelector('meta[name="description"]');
    const desc = (blog.metaDescription || stripHtml(blog.content || '').slice(0, 160)).replace(/\s+/g, ' ').trim();
    if (metaDesc && desc) metaDesc.setAttribute('content', desc);
    const canon = document.querySelector('link[rel="canonical"]');
    if (canon) canon.setAttribute('href', `https://harmonypiano.cc/blog/${encodeURIComponent(normalizeSlug(blog.slug || ''))}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function viewBlogDetail(slug) {
    const clean = normalizeSlug(slug);
    if (!clean) { showListView(); return; }
    const url = `/blog/${encodeURIComponent(clean)}`;
    // Prefer the canonical static article URL when it exists.
    try {
      const res = await fetch(url, { method: 'HEAD' });
      if (res.ok) { window.location.replace(url); return; }
    } catch (_) { /* fall through to live article */ }
    const blog = await getBlogBySlug(clean);
    if (blog) showBlogDetail(blog);
    else window.location.replace(url);
  }

  function showListView() {
    if (blogDetailEl) blogDetailEl.style.display = 'none';
    if (blogListEl) blogListEl.style.display = '';
    document.title = 'Piano Tips, Theory & Exam Guides | Harmony Piano';
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', 'Explore practical piano learning tips, music theory explanations and exam preparation guides from Harmony Piano Music Academy.');
    const canon = document.querySelector('link[rel="canonical"]');
    if (canon) canon.setAttribute('href', 'https://harmonypiano.cc/blog');
    loadPublicBlogs();
  }

  // expose for inline handlers / compatibility
  window.viewBlogDetail = viewBlogDetail;
  window.closeBlogDetail = showListView;
  window.loadPage = async function(page) {
    if (isLoading) return;
    if (page < 1 || (totalPages && page > totalPages)) return;
    isLoading = true;
    currentPage = page;
    window.currentPage = currentPage;
    if (!allBlogs.length) allBlogs = await getBlogs(true);
    totalPages = Math.max(1, Math.ceil(allBlogs.length / POSTS_PER_PAGE));
    renderBlogPage(true);
    isLoading = false;
  };
  // ---------- Admin ----------
  function showAdminNotice(message, isError) {
    const el = document.getElementById('form-error');
    if (el) { el.textContent = message; el.style.display = 'block'; el.className = 'form-status ' + (isError ? 'error' : 'success'); }
  }
  function updateCharCount(textarea) {
    if (!textarea) return;
    const count = textarea.value.length;
    const el = document.getElementById('meta-char-count');
    if (el) {
      el.textContent = `${count} / 320 characters`;
      el.style.color = count > 300 ? '#8a3a32' : (count > 250 ? '#8a6a2a' : '#777');
    }
  }
  function initJoditEditor(content) {
    destroyEditor();
    const editorElement = document.getElementById('editor');
    if (!editorElement || typeof Jodit === 'undefined') return;
    editorElement.value = '';
    joditEditor = Jodit.make(editorElement, {
      height: 420, minHeight: 320, toolbarSticky: false, showCharsCounter: true, showWordsCounter: true,
      askBeforePasteHTML: false, askBeforePasteFromWord: false, defaultActionOnPaste: 'insert_clear_html',
      uploader: { insertImageAsBase64URI: true },
      buttons: ['source','|','bold','italic','underline','strikethrough','|','ul','ol','|','outdent','indent','|','fontsize','paragraph','|','image','table','link','|','align','undo','redo','|','hr','eraser','fullsize']
    });
    if (content) joditEditor.value = content;
  }
  function destroyEditor() {
    if (joditEditor) {
      try { joditEditor.destruct(); } catch (e) { console.warn(e); }
      joditEditor = null;
      const el = document.getElementById('editor');
      if (el) el.value = '';
    }
  }

  async function loadAdminBlogs() {
    const tbody = document.getElementById('admin-blogs-tbody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="5" style="padding:18px;color:#666;">Loading posts…</td></tr>';
    try {
      const blogs = await getBlogs(false);
      if (!blogs.length) { tbody.innerHTML = '<tr><td colspan="5" style="padding:18px;color:#666;">No blog posts yet.</td></tr>'; return; }
      tbody.innerHTML = blogs.map(blog => {
        const dateStr = blog.createdAt instanceof Date ? blog.createdAt.toLocaleDateString('en-GB') : '';
        const safeId = escapeHtml(blog.id);
        return `<tr>
          <td style="padding:14px 10px;border-bottom:1px solid #eee;"><strong style="color:#222;">${escapeHtml(blog.title || '')}</strong><div style="color:#777;font-size:0.8rem;margin-top:4px;">/${escapeHtml(blog.slug || '')}</div></td>
          <td style="padding:14px 10px;border-bottom:1px solid #eee;color:#666;">${escapeHtml(blog.category || 'General')}</td>
          <td style="padding:14px 10px;border-bottom:1px solid #eee;">${blog.published ? '<span class="status-pill published">Published</span>' : '<span class="status-pill">Draft</span>'}</td>
          <td style="padding:14px 10px;border-bottom:1px solid #eee;color:#666;">${dateStr}</td>
          <td style="padding:14px 10px;border-bottom:1px solid #eee;">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn-small" onclick="editBlog('${safeId}')">Edit</button>
              <button class="btn-small" onclick="previewBlog('${safeId}')">Preview</button>
              <button class="btn-small danger" onclick="deleteBlog('${safeId}')">Delete</button>
            </div>
          </td>
        </tr>`;
      }).join('');
    } catch (e) {
      console.error(e);
      tbody.innerHTML = '<tr><td colspan="5" style="padding:18px;color:#8a3a32;">Error loading posts.</td></tr>';
    }
  }

  window.showCreatePostForm = function() {
    currentEditId = null;
    setVal('form-title','Create New Post');
    ['post-title','post-slug','post-image','post-meta-description','post-tags'].forEach(id => setInput(id,''));
    setInput('post-category','General');
    const pub = document.getElementById('post-published'); if (pub) pub.checked = true;
    hide('form-error'); updateCharCount(document.getElementById('post-meta-description'));
    show('post-form'); hide('admin-blog-list');
    initJoditEditor('');
  };
  window.showBlogList = function() { hide('post-form'); show('admin-blog-list'); destroyEditor(); loadAdminBlogs(); };

  window.editBlog = async function(id) {
    try {
      const blog = await getBlogById(id);
      if (!blog) return;
      currentEditId = id;
      setVal('form-title','Edit Post');
      setInput('post-title', blog.title || '');
      setInput('post-slug', blog.slug || '');
      setInput('post-category', blog.category || 'General');
      setInput('post-image', blog.image || '');
      setInput('post-meta-description', blog.metaDescription || '');
      setInput('post-tags', (blog.tags || []).join(', '));
      const pub = document.getElementById('post-published'); if (pub) pub.checked = Boolean(blog.published);
      hide('form-error'); updateCharCount(document.getElementById('post-meta-description'));
      hide('admin-blog-list'); show('post-form');
      initJoditEditor(blog.content || '');
    } catch (e) { console.error(e); showAdminNotice('Error loading post for editing.', true); }
  };

  window.previewBlog = async function(id) {
    try {
      const blog = await getBlogById(id);
      if (!blog) return;
      const w = window.open('', '_blank', 'noopener,noreferrer');
      if (!w) return;
      const safeImg = sanitizeUrl(blog.image);
      const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(blog.title||'Preview')}</title>
      <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500&family=Inter:wght@400;500&display=swap" rel="stylesheet">
      <style>body{font-family:Inter,sans-serif;max-width:860px;margin:0 auto;padding:40px 24px;color:#333;line-height:1.9}h1{font-family:'Cormorant Garamond',serif;font-size:3rem;color:#1f1f1f;line-height:1.1}img{max-width:100%;height:auto} .meta{color:#777;font-size:.85rem;text-transform:uppercase;letter-spacing:.08em;margin-bottom:20px}</style></head>
      <body>${safeImg?`<img src="${escapeHtml(safeImg)}" alt="">`:''}<p class="meta">${escapeHtml(blog.category||'Journal')}</p><h1>${escapeHtml(blog.title||'')}</h1><div>${sanitizeRichHtml(blog.content||'')}</div></body></html>`;
      w.document.open(); w.document.write(html); w.document.close();
    } catch (e) { console.error(e); }
  };

  window.saveBlogPost = async function() {
    const saveBtn = document.getElementById('save-btn');
    const title = (document.getElementById('post-title')?.value || '').trim();
    let slug = normalizeSlug((document.getElementById('post-slug')?.value || '').trim());
    const category = document.getElementById('post-category')?.value || 'General';
    const image = (document.getElementById('post-image')?.value || '').trim();
    const metaDescription = (document.getElementById('post-meta-description')?.value || '').trim();
    const tagsRaw = document.getElementById('post-tags')?.value || '';
    const tags = tagsRaw.split(',').map(t => t.trim()).filter(Boolean);
    const content = joditEditor ? (joditEditor.value || '') : (document.getElementById('editor')?.value || '');
    const published = Boolean(document.getElementById('post-published')?.checked);

    if (!title || !slug) { showAdminNotice('Please enter a title and slug.', true); return; }
    if (!slug) slug = generateSlug(title);
    if (image && !sanitizeUrl(image)) { showAdminNotice('Featured image must be a valid http(s) URL.', true); return; }

    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving…'; }
    hide('form-error');
    try {
      await saveBlog({ id: currentEditId, title, slug, category, image, metaDescription, tags, content, published });
      destroyEditor();
      window.showBlogList();
      allBlogs = [];
      loadPublicBlogs();
    } catch (error) {
      showAdminNotice(error.message || 'Error saving blog post. Please try again.', true);
      console.error(error);
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save Post'; }
    }
  };

  window.deleteBlog = async function(id) {
    if (!confirm('Delete this post? This cannot be undone.')) return;
    try {
      await deleteBlogPost(id);
      loadAdminBlogs();
      allBlogs = [];
      loadPublicBlogs();
    } catch (e) { console.error(e); showAdminNotice('Error deleting post.', true); }
  };
  function setVal(id, v){ const el=document.getElementById(id); if(el) el.textContent=v; }
  function setInput(id, v){ const el=document.getElementById(id); if(el) el.value=v; }
  function show(id){ const el=document.getElementById(id); if(el) el.style.display=''; el && el.classList.remove('hidden'); }
  function hide(id){ const el=document.getElementById(id); if(el) { el.style.display='none'; el.classList.add('hidden'); } }

  window.handleAdminLogout = async function() { await auth.signOut(); showPublicBlog(); };
  window.handleGoogleLogin = async function() {
    const provider = new firebase.auth.GoogleAuthProvider();
    try { await auth.signInWithPopup(provider); }
    catch (e) { const el=document.getElementById('login-error'); if(el){ el.textContent = e.message || 'Login failed.'; el.style.display='block'; } }
  };
  window.handleEmailLogin = async function() {
    const email = document.getElementById('admin-email')?.value || '';
    const password = document.getElementById('admin-password')?.value || '';
    const errorDiv = document.getElementById('login-error');
    const btn = document.getElementById('login-btn');
    if (!email || !password) { if(errorDiv){ errorDiv.textContent='Please enter email and password.'; errorDiv.style.display='block'; } return; }
    if (btn) { btn.disabled=true; btn.textContent='Signing in…'; }
    try { await auth.signInWithEmailAndPassword(email, password); }
    catch (e) { if(errorDiv){ errorDiv.textContent = getErrorMessage(e); errorDiv.style.display='block'; } }
    finally { if(btn){ btn.disabled=false; btn.textContent='Login'; } }
  };

  function getErrorMessage(error) {
    const map = {
      'auth/email-already-in-use': 'Email already registered.',
      'auth/invalid-email': 'Invalid email address.',
      'auth/weak-password': 'Password must be at least 6 characters.',
      'auth/wrong-password': 'Incorrect password.',
      'auth/invalid-credential': 'Invalid email or password.',
      'auth/popup-closed-by-user': 'Sign-in popup was closed.'
    };
    return map[error.code] || error.message || 'Authentication error.';
  }

  function showPublicBlog() {
    if (publicView) publicView.style.display = 'block';
    if (adminView) adminView.style.display = 'none';
    const login = document.getElementById('admin-login'); if (login) login.style.display = 'none';
    const dash = document.getElementById('admin-dashboard'); if (dash) dash.style.display = 'none';
  }
  function showAdminLogin() {
    if (publicView) publicView.style.display = 'none';
    if (adminView) adminView.style.display = 'block';
    const login = document.getElementById('admin-login'); if (login) login.style.display = 'block';
    const dash = document.getElementById('admin-dashboard'); if (dash) dash.style.display = 'none';
  }
  function showAdminDashboard(user) {
    if (publicView) publicView.style.display = 'none';
    if (adminView) adminView.style.display = 'block';
    const login = document.getElementById('admin-login'); if (login) login.style.display = 'none';
    const dash = document.getElementById('admin-dashboard'); if (dash) dash.style.display = 'block';
    const emailEl = document.getElementById('user-email-display');
    if (emailEl) emailEl.textContent = user.email || '';
    window.showBlogList();
  }

  window.showAdminLogin = showAdminLogin;
  window.showPublicBlog = function(){ history.pushState({},'', 'blog.html'); showPublicBlog(); showListView(); };

  auth.onAuthStateChanged(async (user) => {
    const token = ++authToken;
    if (!user) {
      currentUser = null; destroyEditor();
      // If admin dashboard is visible, go back to public
      const dash = document.getElementById('admin-dashboard');
      if (dash && dash.style.display !== 'none') { showPublicBlog(); showListView(); }
      return;
    }
    currentUser = user;
    const allowed = await isAdmin(user.email);
    if (token !== authToken) return;
    if (allowed) { showAdminDashboard(user); }
    else { await auth.signOut(); showPublicBlog(); showListView(); const err=document.getElementById('login-error'); if(err){ err.textContent='Access denied.'; err.style.display='block'; } }
  });

  // Auto slug
  document.addEventListener('input', function(e){
    if (e.target && e.target.id === 'post-title') {
      const slugInput = document.getElementById('post-slug');
      if (slugInput && !currentEditId) slugInput.value = generateSlug(e.target.value);
    }
    if (e.target && e.target.id === 'post-meta-description') updateCharCount(e.target);
  });

  // Routing / init
  async function init() {
    const params = new URLSearchParams(window.location.search);
    const postSlug = params.get('post');
    const isAdminRoute = window.location.hash === '#admin' || params.get('admin') === '1';

    // Wire admin trigger in footer if present
    const adminLink = document.getElementById('admin-link');
    if (adminLink) adminLink.addEventListener('click', (e) => { e.preventDefault(); showAdminLogin(); });

    // If logged in admin and admin route requested
    const user = auth.currentUser;
    if (user) {
      const allowed = await isAdmin(user.email);
      if (allowed && isAdminRoute) { showAdminDashboard(user); return; }
    }

    showPublicBlog();
    if (postSlug) {
      // load list in background for back nav
      allBlogs = await getBlogs(true);
      totalPages = Math.max(1, Math.ceil(allBlogs.length / POSTS_PER_PAGE));
      await viewBlogDetail(postSlug);
    } else {
      await loadPublicBlogs();
    }

    if (isAdminRoute) showAdminLogin();
  }

  window.addEventListener('popstate', function() {
    const params = new URLSearchParams(window.location.search);
    const postSlug = params.get('post');
    if (postSlug) viewBlogDetail(postSlug);
    else { showListView(); }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
