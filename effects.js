/**
 * effects.js
 * Efectos visuales de la home (sin dependencias):
 *  - Progreso del hero (lo consume tunnel.js) y textos que aparecen sobre el scroll.
 *  - Iconos de servicios hechos de partículas que se dispersan con el cursor.
 *  - Carrusel curvo de plantillas ligado al scroll.
 *  - Escaparate de templates (escritorio + móvil) que rota solo.
 * Todo respeta prefers-reduced-motion y se pausa fuera de pantalla.
 */
(function () {
    'use strict';

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const NCL = window.NCL = window.NCL || {};

    const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
    const smoothstep = (a, b, v) => {
        const t = clamp((v - a) / (b - a), 0, 1);
        return t * t * (3 - 2 * t);
    };

    /**
     * Progreso (0–1) de una sección "pegajosa": 0 cuando su borde superior toca
     * el borde superior de la ventana, 1 cuando su borde inferior toca el inferior.
     * @param {HTMLElement} el
     * @returns {number}
     */
    function stickyProgress(el) {
        const rect = el.getBoundingClientRect();
        const total = el.offsetHeight - window.innerHeight;
        return total > 0 ? clamp(-rect.top / total, 0, 1) : 0;
    }

    /* ============================================================
       HERO: intro + capítulos 01–03 sobre el recorrido del túnel
       ============================================================ */
    const hero = document.querySelector('.hero');
    NCL.hero = { progress: 0, velocity: 0 };

    const heroIntro = hero ? hero.querySelector('[data-hero-intro]') : null;
    const chapters = hero
        ? Array.from(hero.querySelectorAll('[data-chapter]')).map(el => {
            const [from, to] = el.getAttribute('data-chapter').split(',').map(Number);
            return { el, from, to };
        })
        : [];

    let lastScrollY = window.scrollY;

    function updateHero() {
        if (!hero) return;
        const p = stickyProgress(hero);
        NCL.hero.progress = p;
        hero.style.setProperty('--p', p.toFixed(4));

        if (heroIntro) {
            const shown = 1 - smoothstep(0.02, 0.11, p);
            heroIntro.style.opacity = shown.toFixed(3);
            heroIntro.style.transform = 'translate3d(0,' + (-(1 - shown) * 60).toFixed(1) + 'px,0) scale(' + (1 - (1 - shown) * 0.05).toFixed(4) + ')';
            heroIntro.style.visibility = shown < 0.01 ? 'hidden' : '';
        }

        chapters.forEach(({ el, from, to }) => {
            const fadeIn = smoothstep(from, from + 0.05, p);
            const fadeOut = to >= 1 ? 0 : smoothstep(to - 0.05, to, p);
            const shown = fadeIn * (1 - fadeOut);
            el.style.opacity = shown.toFixed(3);
            el.style.setProperty('--shift', ((1 - fadeIn) * 28 - fadeOut * 28).toFixed(1) + 'px');
            el.style.visibility = shown < 0.01 ? 'hidden' : 'visible';
            el.classList.toggle('is-on', shown > 0.5);
        });
    }

    /* ============================================================
       CARRUSEL CURVO DE PLANTILLAS
       ============================================================ */
    const work = document.querySelector('[data-reel]');
    const reel = work ? {
        cards: Array.from(work.querySelectorAll('.reel-card')),
        metas: Array.from(work.querySelectorAll('.work-meta')),
        stops: Array.from(work.querySelectorAll('[data-reel-go]')),
        bar: work.querySelector('.work-progress span'),
        current: 0,
        target: 0,
        active: -1
    } : null;

    function setActive(index) {
        if (!reel || index === reel.active) return;
        reel.active = index;
        reel.metas.forEach((m, i) => {
            m.classList.toggle('is-active', i === index);
            m.setAttribute('aria-hidden', i === index ? 'false' : 'true');
            m.querySelectorAll('a').forEach(a => { a.tabIndex = i === index ? 0 : -1; });
        });
        reel.stops.forEach((s, i) => s.classList.toggle('is-active', i === index));
        reel.cards.forEach((c, i) => c.classList.toggle('is-active', i === index));
    }

    /** Devuelve true mientras el carrusel sigue moviéndose hacia su objetivo. */
    function updateReel() {
        if (!reel || !reel.cards.length) return false;
        const n = reel.cards.length;
        const p = stickyProgress(work);
        reel.target = p * (n - 1);
        const diff = reel.target - reel.current;
        reel.current = reduceMotion || Math.abs(diff) < 0.001 ? reel.target : reel.current + diff * 0.12;

        reel.cards.forEach((card, i) => {
            const d = i - reel.current;
            const far = Math.abs(d);
            card.style.setProperty('--d', d.toFixed(4));
            card.style.opacity = clamp(1.15 - far * 0.42, 0, 1).toFixed(3);
            card.style.zIndex = String(100 - Math.round(far * 10));
            card.style.visibility = far > 2.6 ? 'hidden' : '';
        });
        setActive(Math.round(reel.current));
        if (reel.bar) reel.bar.style.transform = 'scaleX(' + (n > 1 ? reel.current / (n - 1) : 1).toFixed(4) + ')';
        return Math.abs(reel.target - reel.current) > 0.001;
    }

    if (reel) {
        // Saltar a una plantilla desde la regla lateral
        reel.stops.forEach((stop) => {
            stop.addEventListener('click', () => {
                const i = Number(stop.getAttribute('data-reel-go'));
                const n = reel.cards.length;
                const top = work.getBoundingClientRect().top + window.scrollY;
                const span = work.offsetHeight - window.innerHeight;
                window.scrollTo({ top: top + (n > 1 ? i / (n - 1) : 0) * span + 2, behavior: reduceMotion ? 'auto' : 'smooth' });
            });
        });
    }

    /* ============================================================
       BUCLE ÚNICO DE SCROLL (hero + carrusel)
       ============================================================ */
    let ticking = false;
    let settleFrames = 0;

    function tick() {
        const y = window.scrollY;
        const delta = y - lastScrollY;
        lastScrollY = y;
        NCL.hero.velocity += (clamp(delta, -120, 120) - NCL.hero.velocity) * 0.25;

        updateHero();
        const reelMoving = updateReel();

        // Seguir animando mientras quede inercia (velocidad o carrusel en movimiento)
        if (reelMoving || Math.abs(NCL.hero.velocity) > 0.05) {
            settleFrames = 0;
            requestAnimationFrame(tick);
        } else if (settleFrames++ < 2) {
            requestAnimationFrame(tick);
        } else {
            NCL.hero.velocity = 0;
            ticking = false;
        }
    }

    function requestTick() {
        if (ticking) return;
        ticking = true;
        settleFrames = 0;
        requestAnimationFrame(tick);
    }

    window.addEventListener('scroll', requestTick, { passive: true });
    window.addEventListener('resize', requestTick);
    updateHero();
    updateReel();

    /* ============================================================
       ICONOS DE PARTÍCULAS (bento de servicios)
       ============================================================ */

    /**
     * Convierte el SVG de Lucide de un contenedor en una nube de puntos que se
     * ensambla al entrar en pantalla y se dispersa alrededor del cursor.
     * @param {HTMLElement} host - .particle-icon que contiene el <svg> de Lucide.
     */
    function createParticleIcon(host) {
        const svg = host.querySelector('svg');
        if (!svg) return;

        const canvas = document.createElement('canvas');
        canvas.setAttribute('aria-hidden', 'true');
        host.appendChild(canvas);
        const ctx = canvas.getContext('2d');
        const card = host.closest('.bento-card') || host;

        const icon = { size: 0, dots: [], color: '#f4f2ee', running: false, visible: false, assembled: false };
        const mouse = { x: -9999, y: -9999, inside: false };
        let width = 0;
        let height = 0;
        let dpr = 1;

        function readColor() {
            icon.color = getComputedStyle(card).getPropertyValue('--fg').trim() || '#f4f2ee';
        }

        /** Rasteriza el icono y toma muestras de los píxeles opacos como destinos. */
        function sample() {
            const rect = host.getBoundingClientRect();
            width = Math.max(1, Math.round(rect.width));
            height = Math.max(1, Math.round(rect.height));
            dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = width * dpr;
            canvas.height = height * dpr;
            canvas.style.width = width + 'px';
            canvas.style.height = height + 'px';
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            icon.size = Math.round(Math.min(height * 0.72, width * 0.6, 210));
            const clone = svg.cloneNode(true);
            clone.setAttribute('width', icon.size);
            clone.setAttribute('height', icon.size);
            clone.setAttribute('stroke', '#000');
            clone.setAttribute('stroke-width', '1.15');
            clone.removeAttribute('class');
            const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone));

            const img = new Image();
            img.onload = () => {
                const off = document.createElement('canvas');
                off.width = icon.size;
                off.height = icon.size;
                const octx = off.getContext('2d', { willReadFrequently: true });
                octx.drawImage(img, 0, 0, icon.size, icon.size);
                const data = octx.getImageData(0, 0, icon.size, icon.size).data;

                const step = icon.size > 150 ? 2.4 : 2;
                const ox = (width - icon.size) / 2;
                const oy = (height - icon.size) / 2;
                const previous = icon.dots;
                const dots = [];
                for (let y = 0; y < icon.size; y += step) {
                    for (let x = 0; x < icon.size; x += step) {
                        const alpha = data[(Math.floor(y) * icon.size + Math.floor(x)) * 4 + 3];
                        if (alpha < 140) continue;
                        const jx = (Math.random() - 0.5) * 0.8;
                        const jy = (Math.random() - 0.5) * 0.8;
                        const reused = previous[dots.length];
                        dots.push({
                            tx: ox + x + jx,
                            ty: oy + y + jy,
                            x: reused ? reused.x : width / 2 + (Math.random() - 0.5) * width * 1.1,
                            y: reused ? reused.y : height / 2 + (Math.random() - 0.5) * height * 1.1,
                            vx: 0,
                            vy: 0,
                            r: 0.9 + Math.random() * 1.1,
                            a: 0.5 + Math.random() * 0.5
                        });
                    }
                }
                icon.dots = dots;
                host.classList.add('is-ready');
                if (reduceMotion) {
                    dots.forEach(d => { d.x = d.tx; d.y = d.ty; });
                    draw();
                } else {
                    run();
                }
            };
            img.src = url;
        }

        function draw() {
            ctx.clearRect(0, 0, width, height);
            ctx.fillStyle = icon.color;
            for (const d of icon.dots) {
                ctx.globalAlpha = d.a;
                ctx.fillRect(d.x - d.r / 2, d.y - d.r / 2, d.r, d.r);
            }
            ctx.globalAlpha = 1;
        }

        function step() {
            if (!icon.visible || document.hidden) {
                icon.running = false;
                return;
            }
            let energy = 0;
            const radius = 46;
            for (const d of icon.dots) {
                // Muelle hacia su posición dentro del icono
                const pull = icon.assembled ? 0.06 : 0.035;
                d.vx += (d.tx - d.x) * pull;
                d.vy += (d.ty - d.y) * pull;
                // Repulsión del cursor
                if (mouse.inside) {
                    const dx = d.x - mouse.x;
                    const dy = d.y - mouse.y;
                    const dist2 = dx * dx + dy * dy;
                    if (dist2 < radius * radius) {
                        const dist = Math.sqrt(dist2) || 1;
                        const force = (1 - dist / radius) * 2.6;
                        d.vx += (dx / dist) * force;
                        d.vy += (dy / dist) * force;
                    }
                }
                d.vx *= 0.8;
                d.vy *= 0.8;
                d.x += d.vx;
                d.y += d.vy;
                energy += Math.abs(d.vx) + Math.abs(d.vy);
            }
            draw();
            if (energy / Math.max(icon.dots.length, 1) < 0.004 && !mouse.inside) {
                icon.assembled = true;
                icon.running = false;
                return;
            }
            requestAnimationFrame(step);
        }

        function run() {
            if (icon.running || reduceMotion || !icon.dots.length) return;
            icon.running = true;
            requestAnimationFrame(step);
        }

        card.addEventListener('pointermove', (e) => {
            const rect = canvas.getBoundingClientRect();
            mouse.x = e.clientX - rect.left;
            mouse.y = e.clientY - rect.top;
            mouse.inside = true;
            run();
        });
        card.addEventListener('pointerleave', () => {
            mouse.inside = false;
            mouse.x = mouse.y = -9999;
            run();
        });

        new IntersectionObserver(([entry]) => {
            icon.visible = entry.isIntersecting;
            if (icon.visible) {
                if (!icon.dots.length) sample();
                else run();
            }
        }, { rootMargin: '120px 0px' }).observe(host);

        let resizeTimer = null;
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => {
                if (icon.dots.length) sample();
            }, 200);
        });

        // Al cambiar de tema, repintar con el nuevo color de texto
        new MutationObserver(() => {
            readColor();
            if (icon.dots.length) draw();
        }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

        readColor();
    }

    function initParticles() {
        document.querySelectorAll('[data-particles]').forEach(createParticleIcon);
    }

    /* ============================================================
       ESCAPARATE DE TEMPLATES (escritorio + móvil, rota solo)
       ============================================================ */
    function initStage() {
        const stage = document.querySelector('[data-stage]');
        if (!stage) return;
        const desktops = Array.from(stage.querySelectorAll('.stage-desktop img'));
        const phones = Array.from(stage.querySelectorAll('.stage-phone img'));
        const label = stage.querySelector('[data-stage-label]');
        if (desktops.length < 2) return;

        let index = 0;
        let timer = null;
        let visible = false;
        let hovered = false;

        function show(i) {
            index = (i + desktops.length) % desktops.length;
            desktops.forEach((img, k) => img.classList.toggle('is-active', k === index));
            phones.forEach((img, k) => img.classList.toggle('is-active', k === index));
            if (label) label.textContent = desktops[index].getAttribute('data-name') || '';
            // Precargar la siguiente pareja para que el cambio no parpadee
            const next = (index + 1) % desktops.length;
            [desktops[next], phones[next]].forEach(img => { if (img) img.loading = 'eager'; });
        }

        function schedule() {
            clearInterval(timer);
            timer = null;
            if (reduceMotion || !visible || hovered || document.hidden) return;
            timer = setInterval(() => show(index + 1), 3600);
        }

        stage.addEventListener('pointerenter', () => { hovered = true; schedule(); });
        stage.addEventListener('pointerleave', () => { hovered = false; schedule(); });
        document.addEventListener('visibilitychange', schedule);
        new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            schedule();
        }, { threshold: 0.2 }).observe(stage);

        show(0);
    }

    function init() {
        initParticles();
        initStage();
        requestTick();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
