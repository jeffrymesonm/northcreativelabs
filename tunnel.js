/**
 * tunnel.js
 * Hero en túnel 3D: anillos de pantallas que muestran las portadas de nuestras
 * plantillas. Al hacer scroll la cámara "cae" por el túnel; cada anillo gira
 * según la velocidad del scroll (pares en un sentido, impares en el otro), el
 * cursor desplaza ligeramente la cámara y arrastrar con el ratón gira el túnel.
 *
 * Lee el progreso del hero de window.NCL.hero (lo calcula effects.js). Si
 * WebGL no está disponible, el hero se queda con el fondo estático
 * (.hero-fallback) y el resto de la página funciona igual.
 */
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';

const hero = document.querySelector('.hero');
const canvas = document.getElementById('heroCanvas');

if (hero && canvas) init();

function init() {
    const small = window.matchMedia('(max-width: 767px)').matches;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, powerPreference: 'high-performance' });
    } catch (err) {
        console.warn('WebGL no disponible: se mantiene el fondo estático del hero.', err);
        return;
    }

    const BG = new THREE.Color('#020206');
    renderer.setClearColor(BG, 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 1.75));

    // ── Geometría del túnel ──
    const ATLAS = { cols: 4, rows: 6, tiles: 24 };          // assets/templates/tunnel-atlas*.webp
    const PER_RING = small ? 7 : 9;                          // pantallas por anillo
    const RADIUS = 4.2;
    const SLICE = (Math.PI * 2) / PER_RING;
    const GAP = SLICE * 0.11;
    const SCREEN_W = RADIUS * (SLICE - GAP);                 // ancho de cada pantalla (arco)
    const SCREEN_L = SCREEN_W / 1.6;                         // misma proporción que las portadas (16:10)
    const SPACING = SCREEN_L + 0.28;
    const TRAVEL = small ? 30 : 42;                          // distancia que recorre la cámara en el hero
    const FOG_NEAR = 5;
    const FOG_FAR = 30;
    const RING_COUNT = Math.ceil((TRAVEL + FOG_FAR + 6) / SPACING);
    const SEGMENTS = 10;                                     // segmentos del arco de cada pantalla

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(BG, FOG_NEAR, FOG_FAR);

    const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 80);
    camera.position.set(0, 0, 2.5);

    const uniforms = {
        uMap: { value: null },
        uFog: { value: new THREE.Vector3(BG.r, BG.g, BG.b) },
        uFogNear: { value: FOG_NEAR },
        uFogFar: { value: FOG_FAR },
        uSheen: { value: 0 },
        uAspect: { value: SCREEN_W / SCREEN_L }
    };

    // Shader propio: portada con esquinas redondeadas, brillo de cristal,
    // borde luminoso y niebla por profundidad (más oscuro cuanto más lejos).
    const material = new THREE.ShaderMaterial({
        uniforms,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */`
            attribute vec2 aLocal;
            attribute float aSeed;
            varying vec2 vUv;
            varying vec2 vLocal;
            varying float vSeed;
            varying float vDepth;
            void main() {
                vUv = uv;
                vLocal = aLocal;
                vSeed = aSeed;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                vDepth = -mv.z;
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: /* glsl */`
            uniform sampler2D uMap;
            uniform vec3 uFog;
            uniform float uFogNear;
            uniform float uFogFar;
            uniform float uSheen;
            uniform float uAspect;
            varying vec2 vUv;
            varying vec2 vLocal;
            varying float vSeed;
            varying float vDepth;

            float roundedBox(vec2 p, vec2 b, float r) {
                vec2 q = abs(p) - b + r;
                return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
            }

            void main() {
                vec2 p = (vLocal - 0.5) * vec2(uAspect, 1.0);
                float d = roundedBox(p, vec2(uAspect * 0.5, 0.5), 0.07);
                if (d > 0.0) discard;

                vec3 color = texture2D(uMap, vUv).rgb;
                // Pantallas apagadas: el túnel acompaña, el texto manda
                color = mix(color, vec3(dot(color, vec3(0.299, 0.587, 0.114))), 0.35);
                color *= 0.36 + vSeed * 0.16;

                // Viñeta interna y borde luminoso de la pantalla
                color *= mix(0.55, 1.0, smoothstep(0.0, 0.16, -d));
                color += smoothstep(-0.022, -0.004, d) * 0.22;

                // Reflejo diagonal que se desplaza con el scroll
                float band = fract(vLocal.x * 0.55 + vLocal.y * 0.35 + uSheen + vSeed);
                color += smoothstep(0.0, 0.08, band) * (1.0 - smoothstep(0.08, 0.22, band)) * 0.09;

                float fog = smoothstep(uFogNear, uFogFar, vDepth);
                gl_FragColor = vec4(mix(color, uFog, fog), 1.0);
            }
        `
    });

    // Generador pseudoaleatorio determinista: el túnel siempre se ve igual.
    let seed = 7;
    const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
    };

    /**
     * Construye la geometría de un anillo: PER_RING pantallas curvas con la
     * cara mirando al centro. Cada pantalla toma una portada distinta del atlas.
     * @param {number} ringIndex - Posición del anillo a lo largo del túnel.
     * @returns {THREE.BufferGeometry}
     */
    function buildRing(ringIndex) {
        const vertsPerScreen = (SEGMENTS + 1) * 2;
        const total = PER_RING * vertsPerScreen;
        const position = new Float32Array(total * 3);
        const uv = new Float32Array(total * 2);
        const local = new Float32Array(total * 2);
        const seeds = new Float32Array(total);
        const index = [];
        const pad = 0.004;

        for (let k = 0; k < PER_RING; k++) {
            const tile = (ringIndex * 5 + k * 7 + ringIndex * k) % ATLAS.tiles;
            const col = tile % ATLAS.cols;
            const row = Math.floor(tile / ATLAS.cols);
            const u0 = (col + pad) / ATLAS.cols;
            const u1 = (col + 1 - pad) / ATLAS.cols;
            const vTop = 1 - (row + pad) / ATLAS.rows;
            const vBottom = 1 - (row + 1 - pad) / ATLAS.rows;
            const screenSeed = rand();
            const base = k * vertsPerScreen;

            for (let i = 0; i <= SEGMENTS; i++) {
                const t = i / SEGMENTS;
                const theta = k * SLICE + GAP / 2 + (SLICE - GAP) * t;
                const x = Math.cos(theta) * RADIUS;
                const y = Math.sin(theta) * RADIUS;
                const u = u0 + (u1 - u0) * t;
                // Borde cercano (z+) = parte baja de la portada; borde lejano = parte alta.
                // Así todas las pantallas "apuntan" hacia el fondo del túnel.
                const near = base + i * 2;
                const far = near + 1;

                position.set([x, y, SCREEN_L / 2], near * 3);
                position.set([x, y, -SCREEN_L / 2], far * 3);
                uv.set([u, vBottom], near * 2);
                uv.set([u, vTop], far * 2);
                local.set([t, 0], near * 2);
                local.set([t, 1], far * 2);
                seeds[near] = screenSeed;
                seeds[far] = screenSeed;

                if (i < SEGMENTS) index.push(near, far, near + 2, far, far + 2, near + 2);
            }
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
        geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geometry.setAttribute('aLocal', new THREE.BufferAttribute(local, 2));
        geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
        geometry.setIndex(index);
        return geometry;
    }

    const rings = [];
    for (let r = 0; r < RING_COUNT; r++) {
        const mesh = new THREE.Mesh(buildRing(r), material);
        mesh.position.z = 3 - r * SPACING;
        mesh.userData.base = (r % 2) * SLICE * 0.5;           // aparejo tipo ladrillo
        mesh.userData.dir = r % 2 ? 1 : -1;
        mesh.rotation.z = mesh.userData.base;
        scene.add(mesh);
        rings.push(mesh);
    }

    // Polvo de estrellas al fondo del túnel
    const STAR_COUNT = small ? 500 : 1100;
    const starPositions = new Float32Array(STAR_COUNT * 3);
    for (let i = 0; i < STAR_COUNT; i++) {
        const a = rand() * Math.PI * 2;
        const rr = Math.sqrt(rand()) * (RADIUS - 0.9);
        starPositions.set([Math.cos(a) * rr, Math.sin(a) * rr, -4 - rand() * (TRAVEL + FOG_FAR)], i * 3);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({
        // Tamaño fijo en píxeles: sin atenuación, las cercanas no se vuelven cuadrados grandes
        color: 0xf4f2ee, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.7, depthWrite: false
    }));
    scene.add(stars);

    // ── Interacción ──
    const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
    const drag = { active: false, lastX: 0, twist: 0, inertia: 0 };

    hero.addEventListener('pointermove', (e) => {
        pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
        pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
        if (drag.active) {
            const dx = e.clientX - drag.lastX;
            drag.lastX = e.clientX;
            drag.inertia = dx * 0.0035;
            drag.twist += drag.inertia;
        }
    });
    hero.addEventListener('pointerdown', (e) => {
        // Solo ratón/lápiz: en táctil el gesto vertical es el scroll de la página.
        if (e.pointerType === 'touch' || e.target.closest('a, button')) return;
        drag.active = true;
        drag.lastX = e.clientX;
        hero.classList.add('is-dragging');
    });
    const endDrag = () => {
        drag.active = false;
        hero.classList.remove('is-dragging');
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    // ── Tamaño ──
    function resize() {
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.fov = camera.aspect < 1 ? 82 : 70;
        camera.updateProjectionMatrix();
    }
    window.addEventListener('resize', resize);
    resize();

    // ── Bucle de render (solo mientras el hero está en pantalla) ──
    const idle = { progress: 0, velocity: 0 };
    const heroState = () => (window.NCL && window.NCL.hero) || idle;
    let visible = true;
    let running = false;
    let camZ = camera.position.z;
    let spin = 0;
    let last = performance.now();

    new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) start();
    }).observe(hero);

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) start();
    });

    function start() {
        if (running || !uniforms.uMap.value) return;
        running = true;
        last = performance.now();
        requestAnimationFrame(frame);
    }

    function frame(now) {
        if (!visible || document.hidden) {
            running = false;
            return;
        }
        const dt = Math.min((now - last) / 16.67, 3);
        last = now;

        const state = heroState();
        const progress = state.progress || 0;
        const velocity = state.velocity || 0;

        // La cámara sigue al scroll con suavizado (sensación de caída con peso)
        const targetZ = 2.5 - progress * TRAVEL;
        camZ += (targetZ - camZ) * (reduceMotion ? 1 : Math.min(0.09 * dt, 1));
        pointer.sx += (pointer.x - pointer.sx) * 0.05 * dt;
        pointer.sy += (pointer.y - pointer.sy) * 0.05 * dt;

        camera.position.set(pointer.sx * 0.45, -pointer.sy * 0.32, camZ);
        camera.lookAt(-pointer.sx * 0.9, pointer.sy * 0.6, camZ - 12);

        if (!reduceMotion) {
            spin += (velocity * 0.0016 + 0.0009) * dt;
            if (!drag.active) {
                drag.inertia *= 0.94;
                drag.twist += drag.inertia * dt;
            }
        }
        for (const ring of rings) {
            ring.rotation.z = ring.userData.base + ring.userData.dir * spin + drag.twist;
        }
        stars.rotation.z = -spin * 0.4;
        uniforms.uSheen.value = progress * 2.4 + spin * 0.15;

        renderer.render(scene, camera);
        requestAnimationFrame(frame);
    }

    // ── Atlas de portadas ──
    const loader = new THREE.TextureLoader();
    loader.load(small ? 'assets/templates/tunnel-atlas-sm.webp' : 'assets/templates/tunnel-atlas.webp', (texture) => {
        texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        uniforms.uMap.value = texture;
        hero.classList.add('has-webgl');
        start();
    }, undefined, (err) => {
        console.warn('No se pudo cargar el atlas del túnel; se mantiene el fondo estático.', err);
    });
}
