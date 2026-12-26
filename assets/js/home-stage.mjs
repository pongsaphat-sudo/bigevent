// Homepage stage: plays the pre-rendered loop and moves its layers for depth.
// Without this file the hero is still complete: poster image, copy and steps.
const hero = document.querySelector('[data-stage-hero]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const smallScreen = window.matchMedia('(max-width: 767px)');

if (hero) startStage();

function startStage() {
    const sticky = hero.querySelector('.stage-hero__sticky');
    const scene = hero.querySelector('[data-stage-scene]');
    const video = hero.querySelector('[data-stage-video]');
    const toggle = hero.querySelector('[data-stage-toggle]');
    const back = hero.querySelector('[data-stage-back]');
    const front = hero.querySelector('[data-stage-front]');
    const copy = hero.querySelector('[data-stage-copy]');
    const steps = [...hero.querySelectorAll('[data-stage-step]')];
    const dim = hero.querySelector('[data-stage-dim]');
    const work = hero.querySelector('[data-stage-work]');
    const workHead = work?.querySelector('.stage-work__head');
    const screens = work ? [...work.querySelectorAll('[data-stage-screen]')] : [];
    const captions = work ? addCaptions() : null;
    const timeline = JSON.parse(hero.dataset.stageTimeline); // home_stage_timeline() in index.php, in screens of scrolling
    let paused = false;
    let visible = true;

    // ---- layers: every value eases toward its target, and the loop stops once it arrives
    const now = { x: 0, y: 0, p: 0 };
    const goal = { x: 0, y: 0, p: 0 };
    let pinned = false;
    let start = 0;
    let travel = 1;
    let frame = 0;
    let last = 0;

    const ramp = (value, from, to) => Math.min(1, Math.max(0, (value - from) / (to - from)));
    const smooth = (value) => value * value * (3 - 2 * value);

    function place(element, opacity, shift) {
        element.style.opacity = opacity.toFixed(3);
        element.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`;
        element.style.visibility = opacity < 0.01 ? 'hidden' : 'visible';
    }

    // The name of the screen in the middle, on the dark front row. Links keep their own names for screen readers.
    function addCaptions() {
        const box = document.createElement('div');
        box.className = 'stage-work__captions';
        box.setAttribute('aria-hidden', 'true');
        for (const screen of screens) {
            const line = document.createElement('span');
            line.textContent = screen.textContent.trim();
            box.append(line);
        }
        work.after(box);
        return box;
    }

    // Five or more screens close into a ring, so both sides of the stage are always filled.
    const count = screens.length;
    const ring = count > 4;
    const edge = ring ? Math.min(2.7, count / 2) : 2.7; // where a screen has faded out completely
    let screenWidth = 0;
    let screenRise = 0;
    let middle = -1;

    // The curve of screens: they rise one after the other, turn past the middle of the stage, then leave upwards.
    function drawWork(at) {
        const { rise, turn, fall } = timeline;
        const up = ramp(at, ...rise);
        const gone = ramp(at, ...fall);
        const shown = Math.min(ramp(up, 0, 0.5), 1 - ramp(gone, 0.2, 0.9)); // the stage dims behind the pictures
        const along = ramp(at, ...turn) * (count - 1);
        const index = Math.min(count - 1, Math.floor(along));
        const position = index + smooth(along - index); // lingers when a screen is in the middle
        screens.forEach((screen, i) => {
            let away = i - position;
            if (ring) away -= Math.round(away / count) * count;
            const side = Math.sign(away);
            const near = Math.min(1, Math.abs(away));
            const far = Math.max(0, Math.abs(away) - 1);
            const enter = smooth(ramp(up, Math.min(3, Math.abs(away)) * 0.12, 0.6 + Math.min(3, Math.abs(away)) * 0.12));
            const leave = smooth(ramp(gone, Math.min(3, Math.abs(away)) * 0.08, 0.75 + Math.min(3, Math.abs(away)) * 0.08));
            const x = side * (near * 0.8 + far * 0.5) * screenWidth - now.x * 30;
            const y = (1 - enter) * screenRise - leave * screenRise * 0.9;
            const z = -(near * 0.3 + far * 0.18) * screenWidth;
            const turned = -side * (near * 40 + Math.min(2, far) * 8);
            screen.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateX(${((1 - enter) * -28 + leave * 18).toFixed(2)}deg) rotateY(${turned.toFixed(2)}deg)`;
            screen.style.opacity = (Math.min(1, enter * 1.6) * (1 - smooth(ramp(leave, 0.25, 0.95))) * (1 - ramp(Math.abs(away), edge - 0.9, edge))).toFixed(3);
            screen.style.zIndex = String(10 - Math.round(Math.abs(away)));
        });
        workHead.style.opacity = Math.min(shown, 1 - ramp(gone, 0, 0.2)).toFixed(3);
        workHead.style.transform = `translate3d(0, ${((1 - smooth(ramp(up, 0, 0.5))) * 30).toFixed(1)}px, 0)`;
        captions.style.opacity = (ramp(up, 0.6, 0.9) * (1 - ramp(gone, 0, 0.35))).toFixed(3);
        dim.style.opacity = (shown * 0.55).toFixed(3);
        work.classList.toggle('is-up', up > 0.5 && gone < 0.5);
        const centre = Math.round(position);
        if (centre !== middle) {
            captions.children[middle]?.classList.remove('is-on');
            captions.children[centre].classList.add('is-on');
            middle = centre;
        }
    }

    function draw() {
        const push = smooth(now.p);
        back.style.transform = `translate3d(${(-now.x * 14).toFixed(2)}px, ${(-now.y * 8).toFixed(2)}px, 0) scale(${(1.04 + push * 0.2).toFixed(4)})`;
        front.style.transform = `translate3d(${(-now.x * 46).toFixed(2)}px, ${(-now.y * 14 + push * 150).toFixed(2)}px, 0) scale(${(1 + push * 0.55).toFixed(4)})`;
        if (!pinned) return;
        const at = now.p * timeline.end;
        const leave = ramp(at, ...timeline.copy);
        place(copy, 1 - leave, leave * -50);
        if (work) drawWork(at);
        steps.forEach((step, index) => {
            const [from, to] = timeline.steps[index];
            const enter = ramp(at, from, from + 0.2);
            const exit = index === steps.length - 1 ? 0 : ramp(at, to - 0.2, to);
            place(step, Math.min(enter, 1 - exit), (1 - smooth(enter)) * 50 - smooth(exit) * 50);
        });
    }

    function tick(time) {
        const blend = 1 - Math.exp(-Math.min(0.05, (time - (last || time)) / 1000 || 0.016) * 7);
        last = time;
        let moving = false;
        for (const key of ['x', 'y', 'p']) {
            const gap = goal[key] - now[key];
            if (Math.abs(gap) > 0.0004) {
                now[key] += gap * blend;
                moving = true;
            } else {
                now[key] = goal[key];
            }
        }
        draw();
        frame = moving && visible ? requestAnimationFrame(tick) : 0;
        if (!frame) last = 0;
    }

    function wake() {
        if (!frame && visible) frame = requestAnimationFrame(tick);
    }

    function onScroll() {
        goal.p = pinned ? Math.min(1, Math.max(0, (window.scrollY - start) / travel)) : 0;
        wake();
    }

    // Layout is read here only, never while animating.
    function measure() {
        const header = parseFloat(getComputedStyle(hero).paddingTop) || 0;
        pinned = !smallScreen.matches && !reducedMotion.matches && window.innerHeight >= 520 && copy.offsetHeight <= window.innerHeight - header;
        hero.classList.toggle('is-pinned', pinned);
        start = hero.getBoundingClientRect().top + window.scrollY;
        travel = Math.max(1, hero.offsetHeight - header - sticky.offsetHeight);
        if (!pinned) [copy, ...steps, dim, workHead, captions, ...screens].forEach((element) => element?.removeAttribute('style'));
        if (pinned && work) {
            screenWidth = screens[0].offsetWidth;
            screenRise = sticky.offsetHeight * 0.95;
        }
        if (smallScreen.matches || reducedMotion.matches) {
            cancelAnimationFrame(frame);
            frame = 0;
            goal.x = goal.y = goal.p = now.x = now.y = now.p = 0;
            back.removeAttribute('style');
            front.removeAttribute('style');
        } else {
            onScroll();
        }
    }

    measure();
    now.p = goal.p; // a reload halfway down starts where it is instead of flying there
    new ResizeObserver(measure).observe(copy);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', () => { if (pinned) onScroll(); }, { passive: true });
    window.addEventListener('pointermove', (event) => {
        if (event.pointerType !== 'mouse' || paused || smallScreen.matches || reducedMotion.matches) return;
        goal.x = event.clientX / window.innerWidth - 0.5;
        goal.y = event.clientY / window.innerHeight - 0.5;
        wake();
    }, { passive: true });

    // Tabbing to a picture scrolls the stage to it, the way a list would.
    work?.addEventListener('focusin', (event) => {
        const index = screens.indexOf(event.target.closest('[data-stage-screen]'));
        if (!pinned || !event.target.matches(':focus-visible')) return;
        const [from, to] = timeline.turn;
        const at = from + (count > 1 ? Math.max(0, index) / (count - 1) : 0) * (to - from);
        window.scrollTo({ top: start + (at / timeline.end) * travel, behavior: 'instant' });
    });

    // ---- video: the poster is its first frame, so starting late or never looks the same
    const wanted = () => !reducedMotion.matches && !navigator.connection?.saveData;

    function play() {
        if (!wanted() || paused || !visible || document.hidden) {
            video.pause();
            return;
        }
        const source = smallScreen.matches ? scene.dataset.videoSmall : scene.dataset.videoWide;
        if (video.getAttribute('src') !== source) {
            scene.classList.remove('is-playing');
            video.src = source;
        }
        video.play().catch(() => {}); // blocked autoplay or a missing file keeps the poster
    }

    function label() {
        toggle.classList.toggle('is-paused', paused);
        toggle.setAttribute('aria-label', paused ? toggle.dataset.labelPlay : toggle.dataset.labelPause);
        toggle.title = toggle.getAttribute('aria-label');
    }

    function onPreference() {
        if (!wanted()) {
            video.pause();
            scene.classList.remove('is-playing');
            toggle.hidden = true;
        }
        measure();
        play();
    }

    label();
    video.addEventListener('playing', () => {
        scene.classList.add('is-playing');
        toggle.hidden = false;
    });
    video.addEventListener('error', () => {
        scene.classList.remove('is-playing');
        toggle.hidden = true;
    });
    toggle.addEventListener('click', () => {
        paused = !paused;
        if (paused) {
            goal.x = goal.y = 0;
            wake();
        }
        label();
        play();
    });
    new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) wake();
        if (document.readyState === 'complete') play();
    }).observe(hero);
    document.addEventListener('visibilitychange', play);
    smallScreen.addEventListener('change', onPreference);
    reducedMotion.addEventListener('change', onPreference);
    if (document.readyState === 'complete') play();
    else window.addEventListener('load', play, { once: true });
}
