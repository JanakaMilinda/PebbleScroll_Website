const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const ripples = document.querySelector('#ripples');
for (let i = 1; i <= 26; i++) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    line.setAttribute('href', '#curve');
    line.setAttribute('transform', 'translate(0 ' + i * 10 + ')');
    ripples.append(line);
}

function connectPreview(controls, gallery) {
    const buttons = document.querySelectorAll(controls + ' button');
    const panel = document.querySelector(gallery);
    const images = panel.querySelectorAll('img');
    function select(index) {
        if (panel.dataset.view) {
            const view = ['vertical', 'horizontal', 'buttons'][index];
            const previous = panel.dataset.view;
            if (view !== previous) {
                panel.classList.remove('adjusting');
                if (!reduced.matches && previous !== 'buttons' && view !== 'buttons') {
                    void panel.offsetWidth;
                    panel.classList.add('adjusting');
                }
                panel.dataset.view = view;
            }
        }
        buttons.forEach((item, i) => {
            item.setAttribute('aria-pressed', String(index === i));
            images[i].setAttribute('aria-hidden', String(index !== i));
        });
    }
    buttons.forEach((button, index) => button.addEventListener("click", () => select(index)));
    return select;
}
const selectMode = connectPreview('.mode', '.preview .screens');
const mode = document.querySelector('.mode');
const light = mode.lastElementChild;
mode.addEventListener('click', () => { manualMode = true; });
const selectFeature = connectPreview('.options', '.demo');

const guide = document.querySelector('.guide');
const preview = document.querySelector('.preview .screens');
const tour = document.querySelector('.tour');
const steps = [...tour.querySelectorAll('button')];
const vault = document.querySelector('.vault');
const orbit = vault.querySelector('.orbit');
const padlock = vault.querySelector('.padlock');
const pulse = vault.querySelector('.lock-pulse');
const shackle = vault.querySelector('.shackle');
const closedShackle = shackle.getAttribute('d');
const tick = vault.querySelector('.tick');
const stamp = document.querySelector('.offline-stamp');
const ink = document.querySelector('.underline path');
const plans = document.querySelectorAll('.plans article');
const trial = document.querySelector('#trial');
const intro = document.querySelector('.intro');
const clamp = n => Math.max(0, Math.min(n, 1));
const ease = n => clamp(n) ** 2 * (3 - 2 * clamp(n));
const mix = (a, b, t) => a + (b - a) * t;
let frame = 0;
let chapter = -1;
let manualMode = false;
let settleUntil = 0;
let firstContact = false;

function move(x, y, opacity = 1) {
    guide.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    guide.style.opacity = opacity;
}
function clickPulse() {
    guide.classList.remove('pressed');
    void guide.offsetWidth;
    guide.classList.add('pressed');
}
function schedule() {
    if (!frame && !reduced.matches) frame = requestAnimationFrame(paint);
}

const opening = document.querySelector('.opening');
const stage = opening.firstElementChild;
const icon = document.querySelector('.launch-icon');
const scrollPrompt = stage.querySelector('.scroll-prompt');
const spinText = scrollPrompt.querySelector('span');
const landscape = stage.querySelector('.landscape');
let lastOpening = -1;
let lastTime = -1;

const header = intro.closest('header');

function paintOpening(distance) {
    const progress = distance ? clamp(scrollY / distance) : 1;
    if (progress === 1 && lastOpening === 1) return false;
    lastOpening = progress;
    const exit = ease(progress / .32);
    scrollPrompt.style.transform = `translateY(calc(-50% - ${exit * 80}svh))`;
    scrollPrompt.classList.toggle('offstage', exit === 1);

    const settle = ease(progress / .42);
    // Keep waves in the first viewport even when the mobile preview sits below it.
    const waveOffset = innerHeight * .43 - header.offsetTop - landscape.offsetTop;
    const waveScale = innerHeight * .57 / landscape.offsetHeight;
    landscape.style.transform = settle === 1 ? '' :
        `translateY(${waveOffset * (1 - settle)}px) scaleY(${mix(waveScale, 1, settle)})`;
    const reveal = ease((progress - .18) / .24);
    stage.style.setProperty('--reveal', reveal);
    stage.style.setProperty('--opening-visibility', reveal ? 'visible' : 'hidden');

    const time = (progress - .42) * 3500 / .58;
    if (progress === 1) {
        preview.parentElement.classList.remove('launching');
        preview.style.transform = '';
        preview.style.opacity = '';
        mode.style.opacity = '';
        if (!manualMode && lastTime >= 0) selectMode(1);
        lastTime = 3500;
        return false;
    }
    preview.parentElement.classList.add('launching');
    const area = preview.parentElement.getBoundingClientRect();
    const button = light.getBoundingClientRect();
    const cx = area.left + area.width / 2;
    const cy = area.top + area.height * .43;
    const press = Math.sin(clamp((time - 650) / 260) * Math.PI);
    const expand = ease((time - 800) / 730);
    const bounce = Math.sin(clamp((time - 1530) / 330) * Math.PI);
    icon.style.transform = 'scale(' + (1 - press * .13 + expand * .25) + ')';
    icon.style.opacity = 1 - ease((time - 800) / 220);
    preview.style.opacity = ease((time - 820) / 220);
    preview.style.transform = 'scale(' + (.18 + .82 * expand + .022 * bounce) + ')';
    mode.style.opacity = ease((time - 1250) / 400);
    const travel = ease((time - 1730) / 900);
    const rest = ease((time - 2880) / 600);
    if (progress < .42) {
        // Use layout offsets so the pointer doesn't follow the prompt offscreen.
        const startX = scrollPrompt.offsetLeft + spinText.offsetLeft + spinText.offsetWidth / 2;
        const startY = scrollPrompt.offsetTop - scrollPrompt.offsetHeight / 2
            + spinText.offsetTop + spinText.offsetHeight + 12;
        move(mix(startX, cx + 26, settle),
             mix(startY, cy + 18, settle) + Math.sin(settle * Math.PI) * 48);
    } else {
        move(mix(cx + 26, button.left + button.width / 2, travel)
                + Math.sin(travel * Math.PI) * 78 + rest * 64,
             mix(cy + 18, button.top + button.height / 2, travel) + rest * 12);
    }
    if (time >= 650 && lastTime < 650) clickPulse();
    if (!manualMode && (time >= 2630) !== (lastTime >= 2630)) {
        selectMode(time >= 2630 ? 1 : 0);
        if (time >= 2630) clickPulse();
    }
    lastTime = time;
    return true;
}

// Pause continuous effects outside the visible page.
if ('IntersectionObserver' in window) {
    const visibility = new IntersectionObserver(entries => {
        for (const entry of entries) entry.target.classList.toggle('offstage', !entry.isIntersecting);
    }, { rootMargin: '80px' });
    for (const element of [landscape, stamp, trial]) visibility.observe(element);
}

const inkLength = ink.getTotalLength();
let lastLockProgress = -1;
function animateLock(progress) {
    if (progress === lastLockProgress) return;
    lastLockProgress = progress;

    // Swing into alignment, drop into the housing, then settle after impact.
    const swing = ease((progress - .08) / .39);
    const drop = ease((progress - .54) / .08);
    const impact = ease((progress - .59) / .05) - ease((progress - .64) / .14);
    const ripple = ease((progress - .62) / .38);
    const check = ease((progress - .67) / .26);
    orbit.style.transform = 'rotate(' + ease(progress) * 165 + 'deg)';
    // Project a half-turn about the left post, keeping the stroke full width edge-on.
    const radius = -26 * Math.cos(Math.PI * swing);
    const center = 134 + radius;
    const tip = center + radius;
    const control = radius * .552285;
    shackle.setAttribute('d', `M134 178V124
        C134 109.64 ${center - control} 98 ${center} 98
        S${tip} 109.64 ${tip} 124V152`);
    shackle.style.transform = 'translateY(' + (-25 * (1 - drop)) + 'px)';
    padlock.style.transform = 'translateY(' + impact * 5 + 'px) scale(' + (.86 + .14 * swing - .045 * impact) + ')';
    pulse.style.opacity = .85 * ease((progress - .62) / .06) * (1 - ripple);
    pulse.style.transform = 'scale(' + (1 + ripple * 1.13) + ')';
    tick.style.opacity = Math.min(1, check * 8);
    tick.style.strokeDashoffset = 1 - check;
}

let lastDraw = -1;
let point;

// Use the target's current bounds so the pointer follows each expanding row.
function paint(now) {
    frame = 0;
    if (reduced.matches) return;
    const openingDistance = opening.offsetHeight - stage.offsetHeight;
    if (paintOpening(openingDistance)) return;
    const h = innerHeight;
    const story = tour.getBoundingClientRect();
    const lock = vault.getBoundingClientRect();
    const badge = stamp.getBoundingClientRect();
    const line = ink.ownerSVGElement.getBoundingClientRect();
    const end = trial.getBoundingClientRect();
    const button = light.getBoundingClientRect();
    const pinned = getComputedStyle(tour.firstElementChild).position === 'sticky';
    const bounds = steps.map(button => button.getBoundingClientRect());
    const rows = bounds.map(r => {
        return [r.right - 13, r.top + (innerWidth > 900 ? 37 : 26)];
    });
    const tourTop = tour.offsetTop;
    const firstTop = bounds[0].top;
    const draw = clamp((h * .76 - line.top) / (h * .32));
    if (draw !== lastDraw) {
        point = ink.getPointAtLength(inkLength * draw);
        lastDraw = draw;
    }
    const progress = pinned ? -story.top / (story.height - tour.firstElementChild.offsetHeight)
        : (h * .82 - firstTop) / (h * .62);
    const phase = clamp(progress) * 3;
    const index = Math.min(2, Math.floor(phase));
    const arrived = pinned ? story.top <= 4 : progress >= 0;
    if (arrived && !firstContact && index === 0) clickPulse();
    firstContact = arrived;
    tour.classList.toggle('waiting', !arrived && !tour.classList.contains('manual'));
    if (index !== chapter) {
        selectFeature(index);
        if (chapter >= 0 && story.top < h && story.bottom > 0) clickPulse();
        chapter = index;
        settleUntil = now + 480;
    }
    if (pinned && story.bottom > 0 && story.top < h) steps.forEach((step, i) => step.style.setProperty('--fill', clamp(phase - i)));
    const active = steps.findIndex(button => button.getAttribute('aria-pressed') === 'true');
    const target = rows[active];
    const next = rows[Math.min(2, active + 1)];
    const travel = active === index && index < 2 ? ease((phase - index - .64) / .36) : 0;
    const distance = pinned ? tourTop : tourTop + firstTop - story.top - h * .82;
    const approach = ease((scrollY - openingDistance) / Math.max(1, distance - openingDistance));
    let x = mix(button.left + button.width / 2 + 64, target[0], approach);
    let y = mix(button.top + button.height / 2 + 12, target[1], approach);
    y += Math.sin(approach * Math.PI) * h * .32;
    y = Math.max(20, y);
    x += Math.sin(travel * Math.PI) * 22;
    y = mix(y, next[1], travel);
    const secure = clamp((h * .92 - lock.top - lock.height / 2) / (h * .48));
    animateLock(secure);
    const depart = ease((h - story.bottom) / (h * .68));
    x = mix(x, lock.left + lock.width * .57, depart);
    y = mix(y, lock.top + lock.height * .6, depart);
    // Pause beside the offline badge before tracing the pricing underline.
    const explain = ease((h - badge.top) / (h * .46));
    x = mix(x, badge.right - 16, explain);
    y = mix(y, badge.bottom - 10, explain);
    ink.style.strokeDashoffset = 1 - draw;
    const reach = ease((h - line.top) / (h * .24));
    x = mix(x, line.left + line.width * point.x / 170, reach);
    y = mix(y, line.top + line.height * point.y / 24, reach);
    const finish = ease((h - end.top) / Math.min(300, h * .35));
    trial.style.setProperty('--glow', finish);
    for (const [i, card] of plans.entries()) {
        const reveal = ease((h - line.top - 60 - i * 55) / 250);
        card.style.transform = 'translateY(' + (1 - reveal) * 36 + 'px)';
    }
    move(x, y, 1 - ease((h * .42 - line.top) / (h * .22)));
    if (now < settleUntil) schedule();
}

function configureMotion() {
    document.documentElement.classList.toggle('motion', !reduced.matches);
    if (reduced.matches) {
        paintOpening(0);
        shackle.setAttribute('d', closedShackle);
        lastLockProgress = -1;
        [orbit, padlock, pulse, shackle, tick, ink, trial, ...plans].forEach(el => el.removeAttribute('style'));
    } else schedule();
}
steps.forEach(step => step.addEventListener('click', () => {
    tour.classList.add('manual');
    settleUntil = performance.now() + 480;
    schedule();
}));
configureMotion();
if (!reduced.matches) paintOpening(opening.offsetHeight - stage.offsetHeight);
reduced.addEventListener('change', configureMotion);
window.addEventListener('scroll', schedule, { passive: true });
window.addEventListener('resize', schedule);
window.addEventListener('pageshow', schedule);

// Keep the glow local to each card and leave touch scrolling untouched.
for (const card of plans) {
    let pending = false;
    let x, y;
    card.addEventListener('pointermove', event => {
        if (reduced.matches || event.pointerType === 'touch') return;
        x = event.clientX;
        y = event.clientY;
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
            pending = false;
            const bounds = card.getBoundingClientRect();
            card.style.setProperty('--x', (x - bounds.left) + 'px');
            card.style.setProperty('--y', (y - bounds.top) + 'px');
        });
    });
}
