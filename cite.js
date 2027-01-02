/* Cite: builds a Stoa citation from a live web page, then checks it.
   Citation Generator reads the details the page gives about itself.
   SourceCheck looks for each one in the words a reader can see on the page.
   Rules: Stoa Philosophy of Evidence Standards 2026-27 (Part Two, Section I, item 3) and Team Policy rules 2026-27. */
const Cite = (() => {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const squash = s => String(s || '').replace(/\s+/g, ' ').trim();
  const plain = s => squash(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, '-').toLowerCase();
  const long = d => `${MONTHS[d[1] - 1]} ${d[2]}, ${d[0]}`;
  const BLOCKED = /^(just a moment|access denied|attention required|are you (a )?(human|robot)|robot or human|verify(ing)? you are human|security check|page not found|not found|forbidden|4\d\d\b|5\d\d\b|error\b|oops)|\b(page not found|404|not a (ro)?bot|(couldn.?t|could not|can.?t) find (the|that|this) page|captcha|unusual traffic|checking your browser|enable javascript)\b/i;

  /* Take only public web addresses. The address the student pasted is never changed */
  const address = raw => {
    const url = String(raw || '').trim();
    let u;
    if (!url) return {error: 'Paste a web address first.'};
    try { u = new URL(url); } catch { return {error: 'That is not a complete web address. It should start with https://'}; }
    if (!/^https?:$/.test(u.protocol) || /\s/.test(url)) return {error: 'That is not a complete web address. It should start with https://'};
    if (u.username || u.password) return {error: 'That address has a sign-in name in it. Use the public address of the page.'};
    if (!/\.[a-z][a-z0-9-]+\.?$/i.test(u.hostname) || /\.(local|internal|lan|home|test|localhost)$/i.test(u.hostname)) return {error: 'Use the address of a public web page.'};
    return {url, host: u.hostname.replace(/^www\./, '')};
  };

  /* A date in the page's own day, as [year, month, day] */
  const day = s => {
    s = squash(s);
    let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
    if (m) return ok([+m[1], +m[2], +m[3]]);
    m = /\b([A-Z][a-z]{2,8})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/.exec(s);
    if (m) return ok([+m[3], month(m[1]), +m[2]]);
    m = /\b(\d{1,2}) ([A-Z][a-z]{2,8})\.?,? (\d{4})\b/.exec(s);
    if (m) return ok([+m[3], month(m[2]), +m[1]]);
    m = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(s);
    return m ? ok([+m[3], +m[1], +m[2]]) : null;
  };
  const month = w => MONTHS.findIndex(x => x.slice(0, 3).toLowerCase() === w.slice(0, 3).toLowerCase()) + 1;
  const ok = d => d[0] > 1700 && d[1] >= 1 && d[1] <= 12 && d[2] >= 1 && d[2] <= 31 ? d : null;
  const shift = (d, n) => { const t = new Date(Date.UTC(d[0], d[1] - 1, d[2] + n)); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; };
  /* Every usual way to print a date */
  const dateRe = d => {
    const [y, m, n] = d, M = MONTHS[m - 1].toLowerCase(), mm = `(?:${M}|${M.slice(0, 3)}|${M.slice(0, 4)})\\.?`, z = v => `0?${v}`;
    return new RegExp(`(?:\\b${mm} ${z(n)}(?:st|nd|rd|th)?,? ${y}\\b|\\b${z(n)} ${mm},? ${y}\\b|\\b${z(m)}[/.-]${z(n)}[/.-](?:${y}|${String(y).slice(2)})\\b|\\b${y}[-/.]${z(m)}[-/.]${z(n)}\\b)`);
  };

  const NAME = /^(?:(?:Dr|Prof|Sen|Rep|Hon|Rev)\. )?[A-Z\u00c0-\u00de][\w\u00c0-\u024f.'\u2019-]*(?: (?:[A-Z\u00c0-\u00de][\w\u00c0-\u024f.'\u2019-]*|de|del|van|von|der|la|le|bin|al)){1,4}(?:,? (?:Jr|Sr|II|III|IV|Ph\.?D|M\.?D|J\.?D)\.?)?$/;
  const NOT_NAME = /\b(roles?|staff|editor|admin|team|news|press|release|updated?|published|share|comments?|read|more|view|all|posts?|subscribe|home|about|contact|menu|january|february|march|april|june|july|august|september|october|november|december)\b/i;
  const isName = s => NAME.test(s) && !NOT_NAME.test(s);
  /* "A; B", "A & B", "A, B, and C" and "Last, First" */
  const names = s => {
    s = squash(s).replace(/^(?:written )?by:? /i, '');
    if (!s || /^https?:|^@/.test(s)) return [];
    const one = /^([^,;&]+), ([^,;&]+)$/.exec(s);
    if (one && !/\band\b/.test(s) && !/ /.test(one[1].trim()) && !/^(Jr|Sr|II|III|Ph|M\.?D|J\.?D)/.test(one[2])) return [`${one[2]} ${one[1]}`];
    return s.split(/\s*(?:;|&|\||,? and |,(?! ?(?:Jr|Sr|II|III|IV|Ph\.?D|M\.?D|J\.?D)\b))\s*/).map(squash).filter(x => x && !/^https?:/.test(x));
  };
  const join = a => a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')}, and ${a[a.length - 1]}`;
  const uniq = a => a.filter((x, i) => a.findIndex(y => plain(y) === plain(x)) === i);

  /* The words on the page, one line for each block, without code or menus */
  const blocks = (root, skip) => {
    const out = [], walk = n => {
      if (n.nodeType === 3) { out.push(n.data); return; }
      if (n.nodeType !== 1 || skip.test(n.tagName) || n.hasAttribute('hidden') || /display:\s*none/.test(n.getAttribute('style') || '')) return;
      n.childNodes.forEach(walk);
      if (!/^(a|b|i|em|strong|span|sup|sub|abbr|mark|u)$/i.test(n.tagName)) out.push('\0');
    };
    walk(root);
    return out.join('').split('\0').map(squash).filter(Boolean);
  };

  const linked = doc => {
    const out = [], add = o => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) { o.forEach(add); return; } out.push(o); add(o['@graph']); add(o.mainEntity); };
    doc.querySelectorAll('script[type="application/ld+json"]').forEach(s => { try { add(JSON.parse(s.textContent)); } catch {} });
    return out;
  };

  /* Citation Generator */
  const generate = (html, url) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const metas = [...doc.querySelectorAll('meta[content]')].map(m => [(m.getAttribute('name') || m.getAttribute('property') || m.getAttribute('itemprop') || '').toLowerCase(), squash(m.getAttribute('content'))]);
    const all = (...k) => { for (const x of k) { const v = metas.filter(m => m[0] === x && m[1]).map(m => m[1]); if (v.length) return v; } return []; };
    const first = (...k) => all(...k)[0] || '';
    const ld = linked(doc), byId = id => id && ld.find(o => o['@id'] === id);
    const art = ld.find(o => /Article|BlogPosting|Report|NewsArticle/.test([].concat(o['@type']).join())) || {};
    const page = ld.find(o => /WebPage/.test([].concat(o['@type']).join())) || {};
    const rows = blocks(doc.body || doc, /^(script|style|noscript|template|svg|iframe|nav|select|option)$/i), seen = rows.join(' ');
    const low = plain(seen), has = s => !!plain(s) && low.includes(plain(s));

    const site = first('og:site_name', 'application-name') || squash((byId((art.publisher || {})['@id']) || art.publisher || {}).name) || squash((ld.find(o => o['@type'] === 'WebSite') || {}).name);
    const h1s = uniq([...doc.querySelectorAll('h1')].map(h => squash(h.textContent)).filter(Boolean)), tab = squash((doc.querySelector('title') || {}).textContent);
    /* Some pages put their own title, or nothing, where the site's name belongs. The browser tab often has it */
    const real = s => s && !h1s.some(h => plain(h) === plain(s)) ? s : '', inTab = (/^.{9,}?\S\s+(?:[|\u2013\u2014\u00b7\u00bb]|-)\s+([^|\u00b7]{3,60}?)(?:\s+\|.*)?$/.exec(tab) || [])[1] || '';
    const crumb = ld.filter(o => o['@type'] === 'BreadcrumbList').map(o => [].concat(o.itemListElement || [])[0]).map(x => x && /^https?:\/\/[^/]+\/?$/.test(String((x.item || {})['@id'] || x.item)) ? squash(x.name || (x.item || {}).name) : '').find(x => x && !/^home/i.test(x)) || '';
    const named = first('citation_journal_title') || real(site) || real(first('citation_publisher', 'dc.publisher', 'dcterms.publisher', 'publisher')) || real(inTab) || crumb;
    const host = new URL(url).hostname.replace(/^www\./, ''), pub = named || host;

    /* Title. Pages often add the site's name to it */
    const trim = t => { t = squash(t); const m = /^(.*\S)\s+(?:[|\u2013\u2014\u00b7\u00bb]|-)\s+([^|]+)$/.exec(t); return m && m[1].length > 8 && (plain(m[2]) === plain(pub) || plain(pub).includes(plain(m[2])) || plain(m[2]).includes(plain(pub) || '\0') || !has(t) && has(m[1])) ? m[1] : t; };
    const offers = [first('citation_title'), squash(art.headline), first('og:title', 'twitter:title', 'dc.title', 'dcterms.title'), tab].map(t => squash(new DOMParser().parseFromString(t, 'text/html').body.textContent)).filter(Boolean);
    const head = h1s.find(h => h.length > 8 && plain(h) !== plain(pub) && offers.some(o => plain(o).includes(plain(h))));
    const title = head || offers.map(trim).find(has) || (h1s.length === 1 && h1s[0].length > 8 && plain(h1s[0]) !== plain(pub) ? h1s[0] : '') || trim(offers[0] || '');

    /* Words near the title, where a page prints its author and date */
    const at = title ? low.indexOf(plain(title)) : -1, near = at < 0 ? low.slice(0, 2500) : low.slice(Math.max(0, at - 700), at + plain(title).length + 1500);

    /* Authors. An academic list beats the account that posted the page */
    const people = o => [].concat(o || []).map(a => byId(a && a['@id']) || a).flatMap(a => typeof a === 'string' ? names(a) : a && a.name ? names([].concat(a.name)[0]) : []);
    const claimed = [all('citation_author').flatMap(names), names(first('citation_authors')), people(art.author), all('author', 'article:author', 'dc.creator', 'dcterms.creator', 'parsely-author', 'sailthru.author', 'byl').flatMap(names)].map(uniq);
    const lines = uniq([...doc.querySelectorAll('[rel~=author],[itemprop=author],[class*=byline i],[class*=author-name i],[class*=post-author i],[class*=entry-author i]')].filter(n => !n.closest('nav,footer,aside')).map(n => squash(n.textContent)).filter(t => t && t.length < 140).flatMap(t => names(t.split(/ \| | \u2022 | \u00b7 /)[0])).filter(isName));
    /* Plain lines such as "By Jane Doe and John Roe" under the title */
    const top = rows.findIndex(x => title && plain(x).includes(plain(title)));
    rows.slice(Math.max(0, top - 8), Math.max(0, top) + 25).forEach((x, i, z) => { const s = /^(?:written )?by:?$/i.test(x) ? z[i + 1] || '' : /^(?:written )?by:? /i.test(x) ? x : ''; if (s && s.length < 200) lines.push(...names(s.replace(/\s*(?:\||\u2022|\u00b7|,? (?:January|February|March|April|May|June|July|August|September|October|November|December) \d).*$/, '')).filter(n => isName(n) && !lines.some(l => plain(l) === plain(n)))); });
    const by = lines.filter(n => near.includes(plain(n)));
    const isPub = n => plain(n) === plain(pub) || !isName(n) && plain(pub).includes(plain(n));
    const scholar = claimed[0].length ? claimed[0] : claimed[1];
    const list = [scholar, claimed[2], claimed[3]].map(l => l.filter(has)).find(l => l.length && !l.every(isPub)) || [];
    const added = [], authors = [...(scholar.length && list === scholar.filter(has) ? list : list.length >= by.length ? list : by.length ? by : list)];
    /* A co-author printed beside a known author, as in "by A and B", even if the hidden details leave them out */
    const rawNear = at < 0 ? seen.slice(0, 2500) : seen.slice(Math.max(0, at - 700), at + title.length + 1500), N = "[A-Z\u00c0-\u00de][\\w\u00c0-\u024f.'\u2019-]+(?: [A-Z\u00c0-\u00de][\\w\u00c0-\u024f.'\u2019-]*){1,3}";
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (let i = 0; i < authors.length && i < 30 && !scholar.length; i++) {
      const m = new RegExp(`${esc(authors[i])}(?:,? (?:and|&)|,) (${N})`).exec(rawNear), n = m && m[1].replace(/ (?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|Published|Updated|Share|Posted|Last)\b.*$/, '');
      const w = new RegExp(`(${N}),? (?:and|&) ${esc(authors[i])}`).exec(rawNear);
      for (const x of [n, w && w[1].replace(/^By /, '')]) if (x && isName(x) && !/\b(University|Department|Institute|Center|School|College|Association|Director|Professor|Fellow|Economist)\b/.test(x) && !authors.some(a => plain(a).includes(plain(x)) || plain(x).includes(plain(a)))) { authors.push(x); added.push(x); }
    }
    const hidden = uniq(claimed.flat()).filter(n => !has(n) && !isPub(n));
    const org = !authors.length && uniq(claimed.flat()).find(n => isPub(n));

    /* Dates */
    const posted = day(first('citation_publication_date', 'citation_online_date', 'citation_date')) || day(art.datePublished) || day(first('article:published_time', 'datepublished', 'parsely-pub-date', 'dc.date', 'dcterms.date', 'dcterms.issued', 'dc.date.issued', 'date', 'pubdate', 'publish-date', 'sailthru.date')) || day(page.datePublished);
    const edited = day(art.dateModified) || day(first('article:modified_time', 'og:updated_time', 'datemodified', 'last-modified', 'dcterms.modified')) || day(page.dateModified);
    const printed = day(rawNear);

    /* What the page says about each author, as a starting point: the lines right after the name, or a sentence about them */
    const ROLE = /\b(director|editor|writer|journalist|founder|chair|manager|adviser|advisor|professor|fellow|economist|analyst|scientist|researcher|attorney|lawyer|president|reporter|correspondent|specialist|scholar|department of|university|institute|college|farmer|secretary|counsel|ph\.?d)\b/i, about = [];
    const bio = a => { const o = [].concat(art.author || []).map(x => byId(x && x['@id']) || x).find(x => x && plain(x.name) === plain(a)) || {}, s = squash([o.jobTitle, o.description].filter(x => typeof x === 'string').join(', ')).replace(/ \| /g, ', '); return s.length < 220 && ROLE.test(s) ? s : ''; };
    const start = Math.max(0, rows.findIndex(x => plain(x).includes(plain(title))) - 15), zone = rows.slice(start, start + 60);
    for (const a of authors.filter(isName)) {
      const i = zone.findIndex(x => x.length < 140 && plain(x).includes(plain(a)) && authors.some(b => plain(x).endsWith(plain(b)))), got = [];
      const j = zone.findIndex((x, n) => plain(x) === plain(a) && ROLE.test(zone[n + 1] || '')), far = i < 0 && j < 0 ? rows.findIndex((x, n) => plain(x) === plain(a) && ROLE.test(rows[n + 1] || '') && rows[n + 1].length < 110) : -1;
      if (far >= 0 && !authors.some(b => rows[far + 1].includes(b))) got.push(rows[far + 1]);
      let s = i + 1;
      while (i >= 0 && s < zone.length && s < i + 8 && zone[s].length < 60 && (/^(,|and|&)$/.test(zone[s]) || authors.some(b => zone[s].includes(b)))) s++;
      for (let k = s; i >= 0 && k < zone.length && k < s + 3; k++) {
        if (zone[k].length > 110 || day(zone[k]) || !ROLE.test(zone[k]) || authors.some(b => zone[k].includes(b))) break;
        got.push(zone[k]);
      }
      const m = got.length ? null : new RegExp(`${esc(a)},? ((?:is|was|serves as|works as) (?:an? |the |our )?[^.]{12,220})\\.(?= |$)`).exec(seen);
      const say = got.length ? got.join(', ') : m && ROLE.test(m[1]) ? m[1].replace(/^(is|was|serves as|works as) (an? |the |our )?/, '') : bio(a);
      if (say) about.push(authors.length > 1 ? `${a}: ${say}` : say);
    }
    const quals = about.join('; ');
    const canon = (doc.querySelector('link[rel=canonical]') || {getAttribute: () => ''}).getAttribute('href') || '';
    return {gone: /not found|\b404\b|(couldn.?t|could not|can.?t) find|no longer (exists|available)/i.test(`${tab} ${h1s[0] || ''}`) && seen.length < 6000, authors, added, guess: !named, by, hidden, org, quals, title, pub, posted, edited, printed, canon, low, near, chars: seen.length, blocked: BLOCKED.test(tab) || BLOCKED.test(h1s[0] || '') && seen.length < 3000, url};
  };

  /* SourceCheck. Marks: yes (seen on the page), look (the student must look), no (missing) */
  const check = g => {
    const has = s => !!plain(s) && g.low.includes(plain(s)), by = s => g.near.includes(plain(s));
    /* Initials alone are usually the account that posted the page */
    if (g.authors.length && g.authors.every(a => /^[A-Z]{2,6}$/.test(a))) g = {...g, hidden: [], initials: g.authors.join(', '), authors: []};
    const f = {authors: join(g.authors), quals: g.quals, title: g.title, pub: g.pub, date: '', updated: '', page: ''}, r = {};
    if (g.authors.length && g.authors.every(a => plain(g.pub).includes(plain(a)) || /\b(office|service|department|agency|administration|bureau|committee|association|institute|center|council|foundation|coalition|university|union)\b/i.test(a))) r.authors = ['look', 'The page credits the organization itself. Make sure no person is named as the author.'];
    else if (g.authors.length) {
      const far = g.authors.filter(a => !by(a)), more = g.by.filter(n => !g.authors.some(a => plain(a).includes(plain(n)) || plain(n).includes(plain(a))));
      r.authors = g.added.length ? ['look', `The page prints ${g.added.join(', ')} beside another author, but its hidden details leave that name out. It was added. Make sure it is right.`] : more.length ? ['look', `The page also shows ${more.join(', ')} near the title. Is every author listed?`] : far.length ? ['look', `${far.join(', ')}: this name is on the page, but not next to the title. Make sure it is the author.`] : !g.authors.every(isName) ? ['look', 'This does not look like a person\'s full name. It may be the account that posted the page. Look for the real author.'] : ['yes', 'Shown near the title. Check that no co-author is missing.'];
    } else r.authors = ['look', (g.initials ? `The page gives only "${g.initials}", which may be the account that posted it, so it was left out. ` : '') + (g.hidden.length ? `The page's hidden details name "${g.hidden.join(', ')}", but the page itself does not show that name, so it was left out. ` : '') + (g.org ? `The page credits "${g.org}", which is also the publisher. If it is named as the author, type it in. ` : '') + 'Look for a name under the title and at the end of the page.'];
    r.quals = g.quals ? ['look', `Taken from the page. Make sure it describes ${g.authors.length > 1 ? 'every author' : 'the author'}.`] : ['no', 'Not found. Look for an "about the author" note and type in why this author is worth quoting.'];
    r.title = !g.title ? ['no', 'Not found. Copy it from the top of the page.'] : has(g.title) ? ['yes', 'Matches the words on the page.'] : ['look', 'From the page\'s hidden details. Compare it with the headline.'];
    r.pub = g.guess ? ['look', 'The page does not give its name, so this is its web address. Replace it with the name of the website or publisher.'] : /^[A-Z]{2,6}$/.test(g.pub) ? ['look', 'This looks like initials. Write out the full name.'] : has(g.pub) ? ['yes', 'Shown on the page.'] : ['look', 'From the page\'s hidden details. Make sure this is the name of the publication.'];
    const seen = d => dateRe(d).test(g.near), any = d => dateRe(d).test(g.low);
    const p = g.printed, swapped = g.posted && p && p[0] === g.posted[0] && p[1] === g.posted[2] && p[2] === g.posted[1] && p[1] !== p[2];
    if (swapped) { f.date = long(p); r.date = ['look', `The page prints ${long(p)}. Its hidden details have the day and month the other way round.`]; }
    else if (g.posted) {
      const alt = seen(g.posted) ? null : [-1, 1].map(n => shift(g.posted, n)).find(seen);
      const use = alt || g.posted; f.date = long(use);
      r.date = alt ? ['look', `The page prints ${long(alt)}. Its hidden details say ${long(g.posted)}. The printed date is used.`] : seen(use) ? ['yes', 'Printed next to the title.'] : g.printed && long(g.printed) !== long(use) ? ['look', `The page's hidden details give this date, but ${long(g.printed)} is printed near the title. Use the date it was published.`] : ['look', any(use) ? 'On the page, but not next to the title. Make sure it is the date of publication.' : 'From the page\'s hidden details. It is not printed on the page.'];
    } else if (g.printed) { f.date = long(g.printed); r.date = ['look', 'A date printed near the title. Make sure it is the date of publication, not an update or an event.']; }
    else r.date = ['no', 'Not found. Look on the page for the date it was published.'];
    if (g.edited && (!f.date || long(g.edited) !== f.date)) f.updated = long(g.edited);
    r.url = ['yes', 'Exactly as you pasted it.'];
    return {f, r};
  };

  /* The finished citation. The rules want a missing author or date stated, but only once the student has looked and found none */
  const build = (f, url, accessed, none = {}) => {
    const dot = s => { s = squash(s).replace(/[.\s]+$/, ''); return s ? s + '.' : ''; }, t = squash(f.title), a = squash(f.authors);
    return [a ? (/\.$/.test(a) ? a : a + '.') : none.authors ? 'No author provided.' : '[AUTHOR NOT FOUND: check the page]', squash(f.quals) && `(${dot(f.quals)})`, t && `"${/[.?!]$/.test(t) ? t : t + '.'}"`, dot(f.pub), squash(f.date) ? dot(f.date) : !none.date ? '[DATE NOT FOUND: check the page]' : `No publication date available.${squash(f.updated) ? ` Last updated ${dot(f.updated)}` : ''}`, squash(f.page) && `Page ${dot(f.page)}`, url, `Accessed ${dot(accessed)}`].filter(Boolean).join(' ');
  };

  /* Browsers cannot read other websites directly, so Jina Reader opens the page for us */
  const open = async (url, signal) => {
    const r = await fetch('https://r.jina.ai/' + url.replace(/#.*$/, ''), {headers: {'X-Return-Format': 'html'}, credentials: 'omit', referrerPolicy: 'no-referrer', signal});
    if (!r.ok) throw Object.assign(new Error('reader'), {status: r.status});
    return r.text();
  };
  /* Backup for sites that block the reader: Wikipedia's citation service. Nothing from it has been compared with the page */
  const backup = async (url, signal) => {
    const r = await fetch('https://en.wikipedia.org/api/rest_v1/data/citation/mediawiki/' + encodeURIComponent(url.replace(/#.*$/, '')), {credentials: 'omit', referrerPolicy: 'no-referrer', signal});
    if (!r.ok) return null;
    const c = (await r.json())[0] || {}, title = squash(c.title).replace(/^(.{15,}?) \| .*$/, '$1'), host = new URL(url).hostname.replace(/^www\./, '');
    if (!title || BLOCKED.test(title)) return null;
    const d = day(c.date), site = squash(c.publicationTitle || c.institution || c.blogTitle || c.websiteTitle), named = site && !/^[\w-]+(\.[\w-]+)+$/.test(site);
    const list = (Array.isArray(c.author) ? c.author : []).map(a => squash([].concat(a).join(' '))).filter(n => isName(n) && !/\b(fellow|director|senior|studies|professor|research)\b/i.test(n));
    const from = ' This came from a backup service and has not been compared with the page.';
    return {backup: true, f: {authors: join(list), quals: '', title, pub: named ? site : host, date: d ? long(d) : squash(c.date).replace(/^(\d{4})-(\d\d)$/, (x, y, m) => `${MONTHS[m - 1] || ''} ${y}`), updated: '', page: ''}, r: {
      authors: ['look', (list.length ? 'This service often leaves out co-authors. Count the names on the page and compare each one.' : 'No author was found. Look under the title and at the end of the page.') + from], quals: ['no', 'Look for an "about the author" note and type in why this author is worth quoting.'],
      title: ['look', 'Compare it with the headline. Remove the name of the site if it was added.' + from], pub: ['look', (named ? 'Make sure this is the name of the publication.' : 'This is only the web address. Replace it with the name of the website or publisher.') + (named ? from : '')],
      date: c.date ? ['look', 'Make sure this is the complete date of publication, not an update or an event.' + from] : ['no', 'Not found. Look on the page for the date it was published.']}};
  };
  const isPdf = url => /\.pdf(?:[?#]|$)/i.test(url);
  /* Each service gets its own time limit, and stops if the student starts again */
  const within = async (ms, outer, job) => {
    const c = new AbortController(), stop = () => c.abort(), timer = setTimeout(stop, ms);
    if (outer) { if (outer.aborted) stop(); outer.addEventListener('abort', stop); }
    try { return await job(c.signal); } finally { clearTimeout(timer); if (outer) outer.removeEventListener('abort', stop); }
  };
  const run = async (url, outer) => {
    if (isPdf(url)) return {why: 'pdf'};
    let why;
    try {
      const g = generate(await within(30000, outer, s => open(url, s)), url);
      if (!g.blocked && g.chars >= 400) return check(g);
      if (g.gone) return {why: 'gone'};
      why = g.blocked ? 'refused' : 'thin';
    } catch (e) { why = e.name === 'AbortError' ? 'slow' : e.status === 429 ? 'busy' : e.status === 415 ? 'pdf' : e.status ? 'refused' : 'offline'; }
    if (why === 'pdf' || outer && outer.aborted) return {why};
    try { return await within(15000, outer, s => backup(url, s)) || {why}; } catch { return {why}; }
  };
  return {address, generate, check, build, run};
})();
