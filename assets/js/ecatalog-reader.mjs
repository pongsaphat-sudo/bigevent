// E-Catalog reader. A book leaves the shelf (or the homepage card) and opens on the same page; closing puts it back.
// One window and one canvas serve every book on the page. The cover flies up at once, while the PDF is fetched
// and its pages are painted behind it. Books without a PDF show the outside reader in the same window.

const PDFJS = '/assets/vendor/pdfjs/';
const SMALL_FILE = 8 * 1024 * 1024;
const FAR = 6; // pages kept in memory on each side
const KEPT = 3; // books kept open in the background

const dialog = document.querySelector('[data-book-reader]');
if (dialog) {
  const { Book } = await import(dialog.dataset.engine);
  startReader(dialog, Book);
}

// The drawn cover of a book without a picture, copied to a canvas as it stands on the shelf.
function copyCover(face, width) {
  const w = face.offsetWidth, h = face.offsetHeight, scale = width / w;
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { alpha: false });
  canvas.width = width; canvas.height = Math.round(h * scale);
  pen.scale(scale, scale);
  const fill = (gradient, ...stops) => { stops.forEach(([at, color]) => gradient.addColorStop(at, color)); pen.fillStyle = gradient; pen.fillRect(0, 0, w, h); };
  const angle = 152 * Math.PI / 180, sin = Math.sin(angle), cos = Math.cos(angle), reach = (Math.abs(w * sin) + Math.abs(h * cos)) / 2;
  fill(pen.createLinearGradient(w / 2 - sin * reach, h / 2 + cos * reach, w / 2 + sin * reach, h / 2 - cos * reach), [0, '#321b21'], [0.55, '#121a30'], [1, '#050816']);
  for (const [x, y, end, color] of [[0.18, 0.82, 0.34, '225,91,79,.32'], [0.92, 0.08, 0.31, '245,158,11,.5']]) {
    const far = Math.hypot(Math.max(x, 1 - x) * w, Math.max(y, 1 - y) * h);
    fill(pen.createRadialGradient(x * w, y * h, 0, x * w, y * h, far * end), [0, `rgba(${color})`], [1, `rgba(${color.replace(/[^,]+$/, '0')})`]);
  }
  pen.strokeStyle = 'rgba(245,194,77,.23)'; pen.lineWidth = 1;
  for (const [x, y, size] of [[0.96, -0.16 * h / w + 0.52, 1.04], [0.92, 1.13 * h / w - 0.39, 0.78]]) { pen.beginPath(); pen.arc(x * w, y * w, size * w / 2, 0, 7); pen.stroke(); }
  for (const element of face.querySelectorAll('*')) {
    let x = 0, y = 0;
    for (let at = element; at && at !== face; at = at.offsetParent) { x += at.offsetLeft; y += at.offsetTop; }
    const style = getComputedStyle(element), size = parseFloat(style.fontSize), wide = element.offsetWidth, tall = element.offsetHeight;
    if (style.backgroundColor !== 'rgba(0, 0, 0, 0)') { pen.fillStyle = style.backgroundColor; pen.beginPath(); pen.roundRect(x, y, wide, tall, style.borderRadius === '50%' ? wide / 2 : 0); pen.fill(); }
    if (element.children.length || !element.textContent.trim()) continue;
    // Thai has no spaces to wrap at, so the lines are read from the page.
    const text = element.firstChild, range = document.createRange(), lines = [];
    let top = null;
    for (const { index, segment } of new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(text.data)) {
      range.setStart(text, index); range.setEnd(text, index + segment.length);
      const box = range.getClientRects()[0];
      if (!box) continue;
      if (top === null || box.top > top + box.height * 0.6) { lines.push(''); top = box.top; }
      lines[lines.length - 1] += segment;
    }
    pen.fillStyle = style.color; pen.font = `${style.fontWeight} ${size}px ${style.fontFamily}`; pen.textBaseline = 'middle';
    if ('letterSpacing' in pen) pen.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    const middle = style.display.includes('grid') ? (wide - pen.measureText(lines[0]).width) / 2 : 0;
    lines.forEach((line, i) => pen.fillText(line.trim(), x + middle, y + tall * (i + 0.5) / lines.length));
  }
  return canvas;
}

function startReader(dialog, Book) {
  const find = (name) => dialog.querySelector(`[data-book-${name}]`);
  const shell = find('shell'), canvas = find('canvas'), counter = find('counter'), slider = find('slider');
  const previous = find('prev'), next = find('next'), zoomIn = find('zoom-in'), zoomOut = find('zoom-out');
  const status = find('status'), failure = find('failure'), progress = find('progress'), frame = find('frame');
  const sheet = find('pages'), sheetButton = find('pages-toggle'), fullscreen = find('fullscreen');
  const share = find('share'), shareLabel = find('share-label');
  const books = JSON.parse(find('list').textContent), waitingText = counter.textContent, pageTitle = document.title;
  const english = dialog.dataset.lang === 'en';
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phone = window.matchMedia('(max-width: 767px)');   // one button there: back to the whole page
  const viewport = document.querySelector('meta[name="viewport"]'), freeZoom = viewport?.content;

  const shelf = new Map(); // books opened so far, latest last
  let current = null, book = null, painting = false, touched = false, welcomed = false;
  let waiting = [], thumbs = null, closing = 0;

  const windowSize = () => (dialog.open ? [shell.clientWidth, shell.clientHeight] : [window.innerWidth, window.innerHeight]);
  const originOf = (id) => document.querySelector(`[data-book-origin="${id}"]`);
  const faceOf = (origin) => origin?.querySelector('.shelf-book__cover, .ecatalog-book__cover');

  /* ---- book ---- */

  // Put a book on the canvas: its cover now, its pages as soon as they are there.
  function select(id) {
    if (current?.id === id) return current;
    const session = shelf.get(id) ?? { id, entry: books[id], origin: originOf(id), pdf: null, loading: null, page: 1 };
    shelf.delete(id); shelf.set(id, session);
    for (const [key, old] of shelf) {
      if (shelf.size <= KEPT) break;
      shelf.delete(key);
      void Promise.resolve(old.task?.destroy()).catch(() => {}).then(() => old.worker?.terminate());
    }
    current = session;
    thumbs?.disconnect(); thumbs = null; sheet.replaceChildren(); closeSheet();
    book ??= new Book(canvas, {
      still,
      onTurn: () => { controls(); void paint(); },
      onZoom: () => { controls(); void paint(); },
      onTouch: () => { touched = true; closeSheet(); },
      onSettle: () => { const ready = waiting; waiting = []; ready.forEach((run) => run()); void paint(); },
    });
    const face = faceOf(session.origin), picture = face?.querySelector('img');
    book.reset(picture?.naturalWidth ? picture.naturalHeight / picture.naturalWidth : face?.offsetWidth ? face.offsetHeight / face.offsetWidth : 1.414);
    book.resize(...windowSize());
    drawCover();
    const { title, download, embed } = session.entry;
    find('title').textContent = title;
    dialog.setAttribute('aria-label', english ? `Reading ${title}` : `กำลังอ่าน ${title}`);
    canvas.setAttribute('aria-label', title);
    find('download').hidden = !download; if (download) find('download').href = download;
    find('outside').hidden = !embed; if (embed) find('outside').href = embed;
    sheetButton.hidden = Boolean(embed);
    dialog.classList.toggle('is-embed', Boolean(embed));
    dialog.classList.remove('is-loaded', 'is-waiting');
    failure.hidden = true; counter.textContent = waitingText; progress.style.removeProperty('--loaded');
    previous.disabled = next.disabled = true;
    if (session.pdf) adopt();
    return session;
  }

  // The cover is already on the page, so the reader opens with it and swaps in the sharp page 1 later.
  function drawCover() {
    const session = current, face = faceOf(session.origin), picture = face?.querySelector('img'), drawn = face?.querySelector('.ecatalog-book__generated-cover');
    if (picture) {
      const use = () => { if (session === current && !book.sharpness(1)) book.setPage(1, picture, picture.naturalWidth, true); };
      if (picture.complete && picture.naturalWidth) use(); else { picture.loading = 'eager'; picture.addEventListener('load', use, { once: true }); }
    } else if (drawn?.offsetWidth) {
      const copy = copyCover(drawn, 1000);
      book.setPage(1, copy, copy.width, true);
    }
  }

  function adopt() {
    const { pdf, size } = current;
    book.describe(pdf.numPages, size.height / size.width);
    if (book.max < 1) book.leaves[0].peek = 0;
    slider.max = String(book.max + 1);
    dialog.classList.add('is-loaded');
    failure.hidden = true;
    controls();
    void paint();
  }

  /* ---- file ---- */

  async function download(session) {
    const { pdf: url, bytes } = session.entry, response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`PDF ${response.status}`);
    const data = new Uint8Array(bytes), reader = response.body.getReader();
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > data.length) throw new Error('PDF size changed');
      data.set(value, at); at += value.length;
      if (session === current) progress.style.setProperty('--loaded', String(at / bytes));
    }
    return at === bytes ? data : data.slice(0, at);
  }

  function load(session) {
    const { pdf: url, bytes } = session.entry;
    if (!url) return null;
    session.loading ??= (async () => {
      // Library, worker and file are fetched side by side instead of one after another.
      const worker = new Worker(`${PDFJS}pdf.worker.min.mjs`, { type: 'module' });
      session.worker = worker;
      const broken = new Promise((_, reject) => { worker.onerror = () => reject(new Error('PDF worker did not start')); });
      try {
        const small = bytes > 0 && bytes < SMALL_FILE;
        const [pdfjs, data] = await Promise.race([Promise.all([import(`${PDFJS}pdf.min.mjs`), small ? download(session) : null]), broken]);
        const source = data ? { data } : { url, rangeChunkSize: 65536, disableAutoFetch: true, disableStream: true };
        session.task = pdfjs.getDocument({
          ...source,
          worker: pdfjs.PDFWorker.fromPort({ port: worker }),
          cMapUrl: `${PDFJS}cmaps/`, cMapPacked: true, standardFontDataUrl: `${PDFJS}standard_fonts/`,
        });
        const file = await Promise.race([session.task.promise, broken]);
        session.size = (await file.getPage(1)).getViewport({ scale: 1 });
        session.pdf = file;
        if (session === current) adopt();
      } catch (error) {
        worker.terminate();
        session.loading = null;
        if (shelf.get(session.id) !== session) return; // put away while it was still loading
        if (session === current) { failure.hidden = false; status.textContent = ''; }
        console.error('E-Catalog could not be loaded', error);
      }
    })();
    return session.loading;
  }

  /* ---- painting pages ---- */

  const settled = () => (book.busy ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve());

  function wanted() {
    if (!current.pdf) return null;
    const here = book.pagesAt(book.position), ahead = book.pagesAt(book.position + 1), behind = book.pagesAt(book.position - 1);
    const near = [...new Set([...here, ...ahead, ...behind, ...book.pagesAt(book.position + 2), ...book.pagesAt(book.position - 2)])];
    const zoom = book.zoom > 1.05 ? Math.min(book.zoom, 3) : 1, most = window.innerWidth < 700 ? 2000 : 2800;
    // Pages with nothing on them come first; sharpening the cover can wait.
    near.sort((a, b) => Number(book.pages.has(a)) - Number(book.pages.has(b)));
    for (const number of near) {
      const width = Math.min(most, book.pixelWidth(here.includes(number) ? zoom : 1));
      if (book.sharpness(number) < width * 0.93) return { number, width, blank: !book.pages.has(number) && here.includes(number) };
    }
    return null;
  }

  async function picture({ pdf }, number, width, urgent) {
    const page = await pdf.getPage(number), natural = page.getViewport({ scale: 1 });
    const height = Math.round(width * book.ratio), scale = Math.min(width / natural.width, height / natural.height);
    const sheetCanvas = document.createElement('canvas');
    sheetCanvas.width = width; sheetCanvas.height = height;
    const viewport = page.getViewport({ scale, offsetX: (width - natural.width * scale) / 2, offsetY: (height - natural.height * scale) / 2 });
    const task = page.render({ canvasContext: sheetCanvas.getContext('2d', { alpha: false }), viewport });
    // Painting happens in slices; hold them back while a page is turning.
    task.onContinue = (go) => { if (book.busy && !urgent()) waiting.push(go); else go(); };
    await task.promise;
    page.cleanup();
    return sheetCanvas;
  }

  async function paint() {
    if (painting || !current?.pdf) return;
    painting = true;
    let session = current;
    try {
      for (let job = wanted(); job; job = wanted()) {
        session = current;
        const { number, width } = job;
        const urgent = () => !book.pages.has(number) && book.pagesAt(book.position).includes(number);
        dialog.classList.toggle('is-waiting', job.blank);
        const drawn = await picture(session, number, width, urgent);
        if (session === current && !urgent()) await settled();
        if (session !== current) continue;
        book.setPage(number, drawn, width);
        if (!book.flat) drawn.width = 0;
        const here = book.pagesAt(book.position);
        book.keepOnly(Array.from({ length: FAR * 2 + here.length }, (_, i) => here[0] - FAR + i));
        welcome();
      }
    } catch (error) {
      if (session === current) console.error('E-Catalog page could not be drawn', error);
    } finally {
      painting = false;
      dialog.classList.remove('is-waiting');
    }
    if (session !== current) void paint();
  }

  // Off the shelf, the book opens by itself: at the first spread, or where the reader left off.
  // On a phone, which shows one page at a time, a corner lifts instead.
  function welcome() {
    if (welcomed || touched || !dialog.open || !current.pdf || book.landing || book.position !== 0 || book.max < 1) return;
    const place = book.positionOf(current.page), first = Math.max(1, place), corner = book.single && !place;
    if (book.flight.x < (corner ? 0.97 : 0.72) || !book.pagesAt(1).every((number) => book.pages.has(number))) return;
    welcomed = true;
    if (corner || (still && !place)) book.hint(); else book.go(first);
  }

  /* ---- controls ---- */

  function controls() {
    if (!current?.pdf || book.landing) return;
    const pages = book.pagesAt(book.position), text = `${pages.join('–')} / ${book.count}`;
    counter.textContent = text;
    if (dialog.open && (welcomed || touched)) current.page = pages[0];
    canvas.setAttribute('aria-label', english ? `Pages ${pages.join(' and ')} of ${book.count}` : `หน้า ${pages.join(' และ ')} จาก ${book.count} หน้า`);
    status.textContent = canvas.getAttribute('aria-label');
    previous.disabled = book.position <= 0;
    next.disabled = book.position >= book.max;
    slider.max = String(book.max + 1); slider.value = String(book.position + 1);
    slider.setAttribute('aria-valuetext', text);
    slider.style.setProperty('--at', String(book.max ? book.position / book.max : 0));
    dialog.classList.toggle('is-zoomed', book.zoom > 1.001);
    zoomOut.disabled = book.zoom <= 1.001; zoomIn.disabled = book.zoom >= 3.99;
    sheet.querySelectorAll('button').forEach((button) => button.toggleAttribute('aria-current', pages.includes(Number(button.dataset.page))));
  }

  const act = (run) => () => { touched = true; run(); };
  previous.addEventListener('click', act(() => book.previous()));
  next.addEventListener('click', act(() => book.next()));
  zoomIn.addEventListener('click', act(() => book.zoomAt(book.zoom * 1.5)));
  zoomOut.addEventListener('click', act(() => book.zoomAt(phone.matches || book.zoom / 1.5 < 1.1 ? 1 : book.zoom / 1.5)));
  slider.addEventListener('input', act(() => book.go(Number(slider.value) - 1)));
  failure.querySelector('button').addEventListener('click', () => { failure.hidden = true; void load(current); });

  dialog.addEventListener('keydown', (event) => {
    if (event.target === slider || !current?.pdf) return;
    const moves = { ArrowRight: () => book.next(), ArrowLeft: () => book.previous(), PageDown: () => book.next(), PageUp: () => book.previous(), Home: () => book.go(0), End: () => book.go(book.max) };
    if (!moves[event.key] || sheet.contains(event.target)) return;
    event.preventDefault(); touched = true; moves[event.key]();
  });

  /* ---- all pages ---- */

  function closeSheet() { if (!sheet.hidden) { sheet.hidden = true; sheetButton.setAttribute('aria-expanded', 'false'); } }

  function buildThumbs() {
    if (thumbs || !current.pdf) return;
    const queue = [], session = current;
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      for (let button = queue.shift(); button && session === current; button = queue.shift()) {
        try {
          await settled();
          button.prepend(await picture(session, Number(button.dataset.page), 220, () => false));
        } catch (error) { if (session === current) console.error('E-Catalog thumbnail could not be drawn', error); }
      }
      running = false;
    };
    thumbs = new IntersectionObserver((entries) => entries.forEach(({ isIntersecting, target }) => {
      if (!isIntersecting) return;
      thumbs?.unobserve(target); queue.push(target); void run();
    }), { root: sheet, rootMargin: '300px' });
    for (let number = 1; number <= book.count; number += 1) {
      const button = document.createElement('button'), label = document.createElement('span');
      button.type = 'button'; button.dataset.page = String(number);
      button.style.setProperty('--ratio', String(1 / book.ratio));
      button.setAttribute('aria-label', `${english ? 'Go to page' : 'ไปหน้า'} ${number}`);
      label.textContent = String(number);
      button.append(label);
      button.addEventListener('click', act(() => { closeSheet(); book.go(book.positionOf(number)); }));
      sheet.append(button);
      thumbs.observe(button);
    }
    controls();
  }

  sheetButton.addEventListener('click', () => {
    if (!current.pdf) return;
    touched = true;
    sheet.hidden = !sheet.hidden;
    sheetButton.setAttribute('aria-expanded', String(!sheet.hidden));
    if (!sheet.hidden) { buildThumbs(); sheet.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }
  });

  /* ---- opening and closing ---- */

  // Where the book stands on the page right now, and how it is turned.
  function place() {
    const { origin } = current, slot = origin?.querySelector('[data-book-slot]') ?? faceOf(origin), box = slot?.getBoundingClientRect();
    if (!box?.width || box.bottom < 0 || box.top > window.innerHeight || box.right < 0 || box.left > window.innerWidth) return null;
    const { left, top, width, height } = box, body = origin.querySelector('.shelf-book');
    if (!body) return { left, top, width, height, tilt: -0.19, pitch: 0.027 };
    const pose = (element) => { const m = new DOMMatrix(getComputedStyle(element).transform); return { angle: Math.atan2(-m.m13, m.m11), lift: m.m42 }; };
    const { angle, lift } = pose(body);
    return { left, top: top + lift, width, height, tilt: angle, ajar: -pose(faceOf(origin)).angle };
  }

  const isRead = () => location.hash === '#read' || location.hash === '#ecatalog-reader';
  const pathOf = (id) => new URL(books[id].url, location.href).pathname;
  const askedFor = () => (isRead() ? Object.keys(books).find((id) => pathOf(id) === location.pathname) : undefined);

  function open(id) {
    if (dialog.classList.contains('is-closing')) shut();
    if (dialog.open) return;
    const session = select(id), { origin, entry } = session, box = place();
    touched = welcomed = false;
    const bar = window.innerWidth - document.documentElement.clientWidth;
    dialog.showModal();
    if (viewport) viewport.content = `${freeZoom}, maximum-scale=1`;   // undoes a zoomed page; the book has its own zoom
    document.documentElement.classList.add('book-is-open', 'book-is-up');
    document.documentElement.style.paddingRight = bar ? `${bar}px` : '';   // the page behind stays where it is
    if (location.pathname !== pathOf(id) || !isRead()) history.pushState({ book: id, from: location.href }, '', `${pathOf(id)}#read`);
    document.title = entry.title;
    book.resize(...windowSize());
    book.flyFrom(box ?? { left: window.innerWidth * 0.4, top: window.innerHeight * 0.4, width: window.innerWidth * 0.2, height: window.innerHeight * 0.45 });
    if (box) origin.classList.add('is-away');
    controls();
    if (entry.embed) openOutside(entry); else void load(session);
    const start = () => { if (dialog.open && !welcomed && !touched && session === current) { welcome(); window.setTimeout(start, 40); } };
    start();
  }

  // The outside reader comes up over the cover once it has loaded and the cover has arrived.
  function openOutside(entry) {
    const page = document.createElement('iframe');
    page.src = entry.embed; page.title = entry.title; page.allow = 'fullscreen';
    const ready = () => {
      if (!page.isConnected) return;
      if (book.busy && book.flight.x !== 1) { waiting.push(ready); return; }
      dialog.classList.add('is-loaded');
    };
    page.addEventListener('load', ready);
    frame.replaceChildren(page);
  }

  function close() {
    if (!dialog.open || dialog.classList.contains('is-closing')) return;
    // Turning pages in the outside reader adds steps to the history, so going back would not lead here.
    if (history.state?.book && !current.entry.embed) { history.back(); return; }
    history.replaceState(null, '', history.state?.from ?? location.pathname + location.search);
    finish();
  }

  function finish() {
    if (!dialog.open || dialog.classList.contains('is-closing')) return;
    closeSheet();
    if (document.fullscreenElement) void document.exitFullscreen();
    const box = still ? null : place();
    frame.replaceChildren();
    dialog.classList.add('is-closing');
    document.documentElement.classList.remove('book-is-up');
    dialog.classList.toggle('is-fading', !box);
    if (!box) { closing = window.setTimeout(shut, still ? 0 : 240); return; }
    if (!book.pages.has(1)) drawCover();
    current.origin.classList.add('is-away');
    book.flyTo(box, shut);
    closing = window.setTimeout(shut, 1500);   // a hidden tab draws no frames
  }

  function shut() {
    window.clearTimeout(closing);
    if (!dialog.open) return;
    current.origin?.classList.remove('is-away');
    dialog.close();
    if (viewport) viewport.content = freeZoom;
    dialog.classList.remove('is-closing', 'is-fading');
    if (current.entry.embed) dialog.classList.remove('is-loaded');
    document.documentElement.classList.remove('book-is-open', 'book-is-up');
    document.documentElement.style.paddingRight = '';
    document.title = pageTitle;
    book.rest();
  }

  find('close').addEventListener('click', close);
  dialog.addEventListener('gesturestart', (event) => event.preventDefault());   // Safari's own page zoom
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); if (!sheet.hidden) { closeSheet(); return; } close(); });
  const ownPath = location.pathname;
  window.addEventListener('popstate', () => {
    const id = askedFor();
    if (id) open(id);
    else if (location.pathname !== ownPath) location.reload();   // reloaded with a book open: the shelf it came from is another page
    else finish();
  });

  share.addEventListener('click', async () => {
    const url = new URL(`${books[current.id].url}#read`, location.href).href, label = shareLabel.textContent;
    if (share.classList.contains('is-done')) return;
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: current.entry.title, url }); return; }
      await navigator.clipboard.writeText(url);
      share.classList.add('is-done'); shareLabel.textContent = status.textContent = shareLabel.dataset.done;
      window.setTimeout(() => { share.classList.remove('is-done'); shareLabel.textContent = label; }, 1800);
    } catch (error) { if (error.name !== 'AbortError') window.prompt(label, url); }
  });

  if (document.fullscreenEnabled) {
    fullscreen.addEventListener('click', () => { if (document.fullscreenElement) void document.exitFullscreen(); else void shell.requestFullscreen(); });
  } else fullscreen.hidden = true;

  new ResizeObserver(() => {
    if (!book || !dialog.open || book.landing) return;
    const [width, height] = windowSize();
    if (width === book.viewWidth && height === book.viewHeight) return;
    book.resize(width, height); controls(); void paint();
  }).observe(shell);

  /* ---- books on the page ---- */

  // Data saver and very slow lines fetch a book only when it is pressed.
  const thrifty = navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType ?? '');
  const warm = (id) => { if (!thrifty && !dialog.open) void load(select(id)); };

  document.querySelectorAll('[data-book-open]').forEach((link) => {
    const id = link.dataset.bookOpen;
    let pause = 0;
    if (!books[id]) return;
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      open(id);
    });
    // Reaching for a book fetches it, so that it is ready when pressed.
    link.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') pause = window.setTimeout(() => warm(id), 120); });
    link.addEventListener('pointerleave', () => window.clearTimeout(pause));
    link.addEventListener('pointerdown', (event) => { if (event.button === 0) warm(id); });
    link.addEventListener('focus', () => { if (link.matches(':focus-visible')) warm(id); });
  });

  if (history.state?.book) history.replaceState(null, '');   // after a reload there is no shelf behind this book to go back to
  const asked = askedFor();
  if (asked) open(asked);
  // The first book is fetched quietly once it is in view and the page itself is done.
  const first = [...document.querySelectorAll('[data-book-origin]')].find((origin) => books[origin.dataset.bookOrigin]?.pdf);
  if (first && !asked) {
    const idle = window.requestIdleCallback ?? ((run) => window.setTimeout(run, 300));
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      seen.disconnect();
      idle(() => { if (!current) warm(first.dataset.bookOrigin); });
    }, { rootMargin: '200px' });
    const watch = () => seen.observe(first);
    if (document.readyState === 'complete') watch(); else window.addEventListener('load', watch, { once: true });
  }
}
