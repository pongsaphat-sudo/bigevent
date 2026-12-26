// Depth for every page: cards lean towards the mouse, and an inner page's header image drifts behind its copy.
// Mouse only, and nothing at all with reduced motion.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const ignore = (event) => event.pointerType !== 'mouse' || reducedMotion.matches;

document.querySelectorAll('[data-tilt]').forEach((card) => {
    card.addEventListener('pointermove', (event) => {
        if (ignore(event)) return;
        const box = card.getBoundingClientRect();
        card.style.setProperty('--tilt-x', `${(0.5 - (event.clientY - box.top) / box.height) * 7}deg`);
        card.style.setProperty('--tilt-y', `${((event.clientX - box.left) / box.width - 0.5) * 7}deg`);
    });
    card.addEventListener('pointerleave', () => {
        card.style.removeProperty('--tilt-x');
        card.style.removeProperty('--tilt-y');
    });
});

document.querySelectorAll('[data-depth-hero]').forEach((hero) => {
    const image = hero.querySelector('[data-depth]');
    const now = { x: 0, y: 0 };
    const goal = { x: 0, y: 0 };
    let frame = 0;
    let last = 0;

    function tick(time) {
        const blend = 1 - Math.exp(-Math.min(0.05, last ? (time - last) / 1000 : 0.016) * 6);
        last = time;
        now.x += (goal.x - now.x) * blend;
        now.y += (goal.y - now.y) * blend;
        image.style.transform = `translate3d(${(now.x * -26).toFixed(2)}px, ${(now.y * -14).toFixed(2)}px, 0) scale(1.05)`;
        const moving = Math.abs(goal.x - now.x) + Math.abs(goal.y - now.y) > 0.001;
        frame = moving ? requestAnimationFrame(tick) : 0;
        if (!frame) last = 0;
    }

    function aim(x, y) {
        goal.x = x;
        goal.y = y;
        if (!frame) frame = requestAnimationFrame(tick);
    }

    hero.addEventListener('pointermove', (event) => {
        if (!ignore(event)) aim(event.clientX / window.innerWidth - 0.5, event.clientY / window.innerHeight - 0.5);
    }, { passive: true });
    hero.addEventListener('pointerleave', (event) => {
        if (!ignore(event)) aim(0, 0);
    });
});
