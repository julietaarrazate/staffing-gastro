// «Oído · La Vasca» (prueba realista): una secuencia de fotos con profundidad (2,5D) y gráficas propias.
// Cada toma es una foto convertida en relieve con su mapa de profundidad; la cámara se mueve adentro y las tomas se unen
// con barridos y destellos. Las pantallas de Oído se dibujan por código y se montan sobre los celulares de las fotos.
import * as THREE from 'three';
import { lerp, sat, smooth, smoother, easeOut, easeIn, deriva } from './util.js';

const cargar = url => new Promise((ok, mal) => new THREE.TextureLoader().load(url, ok, undefined, mal));
const imagen = url => new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// homografía que lleva el cuadrilátero q (4 puntos) al cuadrado unidad: para leer la pantalla dibujada sobre la foto
function homografia(q) {
  const dst = [[0, 0], [1, 0], [1, 1], [0, 1]], A = [], b = [];
  for (let i = 0; i < 4; i++) { const [x, y] = q[i], [u, v] = dst[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
  for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]]; for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; } }
  const h = b.map((x, i) => x / A[i][i]);
  return new THREE.Matrix3().set(h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1);
}

// ---------- las pantallas y las gráficas de Oído (lienzos que se redibujan cada cuadro) ----------
const AZUL = '#0e2a4d', CELESTE = '#5fb3dd', CREMA = '#f6efe0', NARANJA = '#f39a1e';
function redondeado(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function texto(g, s, x, y, tam, { peso = 700, color = AZUL, alin = 'left', italica = false } = {}) { g.save(); g.font = `${peso} ${tam}px "Inter", Arial, sans-serif`; g.fillStyle = color; g.textAlign = alin; g.textBaseline = 'alphabetic'; if (italica) { g.translate(x, y); g.transform(1, 0, -0.18, 1, 0, 0); g.fillText(s, 0, 0); } else g.fillText(s, x, y); g.restore(); }
function icono(g, tipo, x, y, s, color = AZUL) {
  g.save(); g.translate(x, y); g.scale(s / 100, s / 100); g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 9; g.lineCap = g.lineJoin = 'round';
  if (tipo === 'gorro') { g.beginPath(); g.arc(30, 40, 22, Math.PI, 0); g.arc(50, 30, 24, Math.PI, 0); g.arc(70, 40, 22, Math.PI, 0); g.lineTo(80, 60); g.lineTo(20, 60); g.closePath(); g.stroke(); g.strokeRect(24, 62, 52, 26); }
  else if (tipo === 'pin') { g.beginPath(); g.arc(50, 38, 26, Math.PI * 0.85, Math.PI * 2.15); g.lineTo(50, 92); g.closePath(); g.stroke(); g.beginPath(); g.arc(50, 38, 9, 0, Math.PI * 2); g.stroke(); }
  else if (tipo === 'cal') { g.strokeRect(14, 22, 72, 66); g.beginPath(); g.moveTo(14, 42); g.lineTo(86, 42); g.moveTo(32, 12); g.lineTo(32, 30); g.moveTo(68, 12); g.lineTo(68, 30); g.stroke(); for (const [a, b] of [[30, 58], [50, 58], [70, 58], [30, 74], [50, 74]]) g.fillRect(a - 5, b - 5, 10, 10); }
  else if (tipo === 'local') { g.beginPath(); g.moveTo(12, 40); g.lineTo(22, 14); g.lineTo(78, 14); g.lineTo(88, 40); g.closePath(); g.fill(); g.fillRect(20, 46, 60, 40); g.fillStyle = NARANJA; g.fillRect(40, 60, 20, 26); }
  g.restore();
}
function boton(g, s, x, y, w, h, apretado) { const k = 1 - apretado * 0.05; g.save(); g.translate(x + w / 2, y + h / 2); g.scale(k, k); g.shadowColor = 'rgba(243,154,30,.45)'; g.shadowBlur = 30 * (1 - apretado); redondeado(g, -w / 2, -h / 2, w, h, h / 2); const f = g.createLinearGradient(0, -h / 2, 0, h / 2); f.addColorStop(0, '#f8ae3c'); f.addColorStop(1, '#ec8a12'); g.fillStyle = f; g.fill(); g.shadowBlur = 0; texto(g, s, 0, h * 0.17, h * 0.42, { alin: 'center', color: AZUL, peso: 800 }); g.restore(); }
function fila(g, ic, s, x, y, tam, aparece) { g.save(); g.globalAlpha = aparece; g.translate((1 - aparece) * 40, 0); icono(g, ic, x, y - tam * 0.95, tam * 1.15); texto(g, s, x + tam * 1.55, y, tam, { peso: 600 }); g.restore(); }

function crearPantallas(marca, caras) {
  const L = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return { c, g: c.getContext('2d'), t }; };
  const pub = L(1080, 2160), tarjeta = L(900, 1000), tomado = L(1080, 2160), mapa = L(1920, 1080), pregunta = L(1920, 1080), logo = L(1920, 1080);
  const fondoApp = g => { const f = g.createLinearGradient(0, 0, 0, 2160); f.addColorStop(0, '#eaf3fb'); f.addColorStop(1, '#d6e8f6'); g.fillStyle = f; g.fillRect(0, 0, 1080, 2160); };
  const cielo = (g, t) => { const f = g.createLinearGradient(0, 0, 0, 1080); f.addColorStop(0, '#8cc6ec'); f.addColorStop(1, '#d9eefb'); g.fillStyle = f; g.fillRect(0, 0, 1920, 1080); g.save(); g.filter = 'blur(28px)'; g.fillStyle = 'rgba(255,255,255,.85)'; for (const [x, y, r] of [[300, 920, 160], [480, 960, 200], [700, 1010, 150], [1500, 880, 170], [1700, 940, 220], [1250, 1030, 160], [180, 160, 90], [1750, 180, 110]]) { g.beginPath(); g.arc(x + t * 12, y, r, 0, Math.PI * 2); g.fill(); } g.restore(); };
  return {
    pub, tarjeta, tomado, mapa, pregunta, logo,
    // «Publicar turno» (pantalla del encargado): aparecen los datos y el dedo aprieta el botón
    dibujarPub(u) {
      const g = pub.g; fondoApp(g);
      const lw = 620, lh = lw * marca.filete.height / marca.filete.width; g.drawImage(marca.filete, (1080 - lw) / 2, 90, lw, lh);
      texto(g, 'Publicar turno', 540, 560, 104, { alin: 'center', peso: 800 });
      const filas = [['gorro', 'Cocinero/a'], ['cal', 'Hoy, 20 a 04'], ['pin', 'Palermo']];
      filas.forEach(([ic, s], i) => { const a = sat((u - 0.05 - i * 0.12) / 0.15); g.save(); g.globalAlpha = a; redondeado(g, 90, 650 + i * 230, 900, 190, 40); g.fillStyle = 'rgba(255,255,255,.92)'; g.fill(); g.restore(); fila(g, ic, s, 140, 775 + i * 230, 74, a); });
      const ap = smooth(0.62, 0.7, u) * (1 - smooth(0.74, 0.82, u)); boton(g, 'Publicar turno', 140, 1400, 800, 170, ap);
      const ok = smooth(0.8, 0.9, u); if (ok > 0) { g.save(); g.globalAlpha = ok; texto(g, '✓ Turno publicado', 540, 1700, 64, { alin: 'center', color: '#2a8a5b', peso: 700 }); g.restore(); }
      pub.t.needsUpdate = true;
    },
    // la tarjeta que le llega a la cocinera
    dibujarTarjeta(u) {
      const g = tarjeta.g; g.clearRect(0, 0, 900, 1000); g.save(); g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = 40; redondeado(g, 40, 40, 820, 920, 60); g.fillStyle = 'rgba(250,248,242,.97)'; g.fill(); g.restore();
      const lw = 330, lh = lw * marca.plano.height / marca.plano.width; g.drawImage(marca.plano, (900 - lw) / 2, 95, lw, lh);
      redondeado(g, 100, 260, 700, 110, 55); g.fillStyle = '#f9c870'; g.fill(); texto(g, 'Turno disponible', 450, 333, 58, { alin: 'center', peso: 800 });
      [['gorro', 'Cocinero/a'], ['pin', 'Palermo · La Vasca'], ['cal', 'Hoy, 20 a 04']].forEach(([ic, s], i) => fila(g, ic, s, 110, 480 + i * 120, 54, sat((u - 0.1 - i * 0.1) / 0.2)));
      boton(g, 'Postularme', 110, 790, 680, 130, smooth(0.78, 0.86, u) * (1 - smooth(0.9, 0.97, u)));
      tarjeta.t.needsUpdate = true;
    },
    // «¡Turno tomado!»
    dibujarTomado(u) {
      const g = tomado.g; fondoApp(g); const c = easeOut(sat(u / 0.35), 3), cx = 540, cy = 760;
      g.save(); g.translate(cx, cy); g.scale(c, c); g.beginPath(); g.arc(0, 0, 190, 0, Math.PI * 2); g.fillStyle = '#2f7fae'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 46; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(-85, 5); g.lineTo(-20, 70); g.lineTo(95, -60); g.stroke(); g.restore();
      const r = smooth(0.15, 0.45, u); g.strokeStyle = NARANJA; g.lineWidth = 26; g.lineCap = 'round'; for (const a of [-2.6, -2.25, -1.95, -1.2, -0.9, -0.55]) { const d0 = 250 + r * 30, d1 = d0 + 90 * r; g.beginPath(); g.moveTo(cx + Math.cos(a) * d0, cy + Math.sin(a) * d0); g.lineTo(cx + Math.cos(a) * d1, cy + Math.sin(a) * d1); g.stroke(); }
      g.save(); g.globalAlpha = sat((u - 0.25) / 0.2); texto(g, '¡Turno tomado!', 540, 1180, 120, { alin: 'center', peso: 800 }); g.restore();
      g.save(); g.globalAlpha = sat((u - 0.4) / 0.2); texto(g, 'Nos vemos en La Vasca', 540, 1330, 70, { alin: 'center', peso: 500 }); g.restore();
      tomado.t.needsUpdate = true;
    },
    // «Talento cerca tuyo»: el mapa del barrio, las ondas desde La Vasca y la gente que está cerca
    dibujarMapa(u, t) {
      const g = mapa.g; g.fillStyle = '#0d2747'; g.fillRect(0, 0, 1920, 1080);
      g.save(); g.translate(960, 540); g.rotate(-0.38); g.scale(1 + u * 0.12, 1 + u * 0.12);
      g.strokeStyle = 'rgba(95,179,221,.16)'; for (let i = -14; i <= 14; i++) { g.lineWidth = i % 4 ? 2 : 7; g.beginPath(); g.moveTo(i * 105, -1400); g.lineTo(i * 105, 1400); g.stroke(); g.beginPath(); g.moveTo(-1400, i * 95); g.lineTo(1400, i * 95); g.stroke(); }
      g.lineWidth = 16; g.strokeStyle = 'rgba(95,179,221,.22)'; g.beginPath(); g.moveTo(-1400, -900); g.lineTo(1400, 700); g.stroke(); // una avenida en diagonal
      g.restore();
      const cx = 960, cy = 600;
      for (let k = 0; k < 4; k++) { const f = ((t * 0.55 + k * 0.25) % 1); g.beginPath(); g.arc(cx, cy, 90 + f * 520, 0, Math.PI * 2); g.strokeStyle = `rgba(243,154,30,${0.55 * (1 - f)})`; g.lineWidth = 4; g.stroke(); }
      for (const r of [230, 380]) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.strokeStyle = 'rgba(243,154,30,.35)'; g.lineWidth = 3; g.stroke(); }
      const gente = [[-430, -210, '800 m', 0, 0.25], [520, -250, '1,2 km', 1, 0.4], [-480, 300, '600 m', 2, 0.55]];
      for (const [dx, dy, d, i, t0] of gente) {
        const a = easeOut(sat((u - t0) / 0.15), 2), x = cx + dx, y = cy + dy, elegida = i === 2, brillo = elegida ? smooth(0.72, 0.85, u) : 0;
        if (a <= 0) continue;
        g.save(); g.globalAlpha = a; g.strokeStyle = 'rgba(243,154,30,.55)'; g.lineWidth = 3; g.setLineDash([10, 12]); g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke(); g.setLineDash([]);
        if (brillo > 0) { g.shadowColor = NARANJA; g.shadowBlur = 60 * brillo; g.beginPath(); g.arc(x, y, 112, 0, Math.PI * 2); g.strokeStyle = NARANJA; g.lineWidth = 14; g.stroke(); g.shadowBlur = 0; }
        g.beginPath(); g.arc(x, y, 98 * a, 0, Math.PI * 2); g.save(); g.clip(); const im = caras[i]; g.drawImage(im.img, im.x, im.y, im.w, im.w, x - 98, y - 98, 196, 196); g.restore();
        g.beginPath(); g.arc(x, y, 98 * a, 0, Math.PI * 2); g.strokeStyle = '#fff'; g.lineWidth = 9; g.stroke();
        redondeado(g, x + 70, y + 40, 210, 86, 43); g.fillStyle = '#fff'; g.fill(); texto(g, d, x + 175, y + 100, 52, { alin: 'center', peso: 800 });
        g.restore();
      }
      g.save(); g.shadowColor = NARANJA; g.shadowBlur = 50; g.beginPath(); g.arc(cx, cy, 110, 0, Math.PI * 2); g.fillStyle = NARANJA; g.fill(); g.shadowBlur = 0; g.lineWidth = 12; g.strokeStyle = '#fff'; g.stroke(); g.restore(); icono(g, 'local', cx - 62, cy - 62, 124, '#fff');
      const p = easeOut(sat(u / 0.2), 2); g.save(); g.globalAlpha = p; g.translate(0, (1 - p) * -30); redondeado(g, 620, 70, 680, 120, 60); g.fillStyle = '#fff'; g.fill(); texto(g, 'Talento cerca tuyo', 960, 150, 64, { alin: 'center', peso: 700 }); g.restore();
      mapa.t.needsUpdate = true;
    },
    // «¿Te falta alguien? Oído lo resuelve.»
    dibujarPregunta(u, t) {
      const g = pregunta.g; cielo(g, t);
      const a = easeOut(sat(u / 0.3), 3); g.save(); g.globalAlpha = a; g.translate(0, (1 - a) * 40); texto(g, '¿Te falta alguien?', 960, 470, 170, { alin: 'center', peso: 800, italica: true }); g.restore();
      const b = easeOut(sat((u - 0.28) / 0.25), 3); if (b > 0) { g.save(); g.translate(960, 680); g.scale(0.8 + 0.2 * b, 0.8 + 0.2 * b); g.globalAlpha = b; redondeado(g, -470, -95, 940, 190, 95); const f = g.createLinearGradient(0, -95, 0, 95); f.addColorStop(0, '#f8ae3c'); f.addColorStop(1, '#ec8a12'); g.fillStyle = f; g.fill(); texto(g, 'Oído lo resuelve.', 0, 38, 108, { alin: 'center', peso: 800, italica: true, color: '#111' }); g.restore(); }
      const r = smooth(0.35, 0.55, u); g.strokeStyle = NARANJA; g.lineWidth = 16; g.lineCap = 'round'; for (const [x0, y0, x1, y1] of [[1700, 230, 1720, 170], [1745, 270, 1800, 220], [1765, 330, 1840, 315]]) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(lerp(x0, x1, r), lerp(y0, y1, r)); g.stroke(); }
      pregunta.t.needsUpdate = true;
    },
    // el logo original y la bajada
    dibujarLogo(u, t) {
      const g = logo.g; cielo(g, t);
      const a = easeOut(sat(u / 0.18), 3), lw = 760, lh = lw * marca.filete.height / marca.filete.width;
      g.save(); g.globalAlpha = a; g.translate(560, 540); g.scale(0.92 + 0.08 * a, 0.92 + 0.08 * a); g.drawImage(marca.filete, -lw / 2, -lh / 2, lw, lh); g.restore();
      const b = sat((u - 0.3) / 0.25); g.save(); g.globalAlpha = b; g.fillStyle = AZUL; g.fillRect(1010, 330, 6, 420 * b); g.restore();
      [['Turnos', 500, true], ['gastronómicos', 500, false], ['eventuales,', 500, false], ['cerca tuyo.', 800, false]].forEach(([s, p, it], i) => { const c = easeOut(sat((u - 0.38 - i * 0.07) / 0.2), 3); g.save(); g.globalAlpha = c; g.translate((1 - c) * 30, 0); texto(g, s, 1080, 420 + i * 105, 92, { peso: p, italica: it }); g.restore(); });
      logo.t.needsUpdate = true;
    },
  };
}

export async function crearVasca(motor, guion) {
  const escena = new THREE.Scene(); escena.background = new THREE.Color(0);
  const camara = new THREE.PerspectiveCamera(34, motor.W / motor.H, 0.05, 200);
  const marca = { filete: await imagen('/marca/oido-filete.svg'), plano: await imagen('/marca/oido-plano.svg') };
  const fotosCaras = {}; for (const c of guion.caras) if (!fotosCaras[c.img]) fotosCaras[c.img] = await imagen(c.img);
  const pant = crearPantallas(marca, guion.caras.map(c => ({ img: fotosCaras[c.img], x: c.x, y: c.y, w: c.w })));
  const T = { pub: pant.pub, tarjeta: pant.tarjeta, tomado: pant.tomado };
  const nada = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); nada.needsUpdate = true;
  const uT = { value: 0 };
  const tomas = [];
  for (const [i, tm] of guion.tomas.entries()) {
    const X = i * 12, grupo = new THREE.Group(); grupo.position.x = X; escena.add(grupo);
    if (tm.grafica) { // una gráfica plana: lienzo que se redibuja
      // la gráfica pasa por el revelado de cine: se le aplica la curva inversa para que los colores de la marca salgan exactos
      const L = pant[tm.grafica], m = new THREE.Mesh(new THREE.PlaneGeometry(16 / 9, 1), new THREE.ShaderMaterial({ uniforms: { tMapa: { value: L.t }, uExp: { value: 1.0 } }, glslVersion: THREE.GLSL3,
        vertexShader: `out vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform sampler2D tMapa; uniform float uExp; in vec2 vUv; out vec4 o;
          const mat3 I = mat3(vec3(.59719,.07600,.02840), vec3(.35458,.90834,.13383), vec3(.04823,.01566,.83777));
          const mat3 O = mat3(vec3(1.60475,-.10208,-.00327), vec3(-.53108,1.10813,-.07276), vec3(-.07367,-.00605,1.07602));
          float rrtInv(float y){ y = clamp(y, 0.0, 0.995); float A = .983729 * y - 1.0, B = .4329510 * y - .0245786, C = .238081 * y + .000090537; return (-B - sqrt(max(0.0, B * B - 4.0 * A * C))) / (2.0 * A); }
          void main(){ vec3 t = texture(tMapa, vUv).rgb; vec3 v = max(inverse(O) * t, 0.0); v = vec3(rrtInv(v.r), rrtInv(v.g), rrtInv(v.b)); o = vec4(max(inverse(I) * v, 0.0) * 0.6 / uExp, 1.0); }` })); grupo.add(m);
      tomas.push({ ...tm, X, grupo, m }); continue;
    }
    const [col, prof] = await Promise.all([cargar(tm.color), cargar(tm.prof)]); col.colorSpace = THREE.SRGBColorSpace; col.anisotropy = 8; prof.colorSpace = THREE.NoColorSpace;
    const asp = col.image.width / col.image.height;
    const u = { tCol: { value: col }, tProf: { value: prof }, uRelieve: { value: tm.relieve ?? 0.45 }, uT, tUI: { value: nada }, uH: { value: new THREE.Matrix3() }, uUI: { value: 0 }, uBrilloUI: { value: tm.ui?.brillo ?? 1.6 },
      uBandera: { value: new THREE.Vector4(...(tm.bandera || [0, 0, 0, 0])) }, uHojas: { value: new THREE.Vector4(...(tm.hojas || [0, 0, 0, 0])) }, uVapor: { value: new THREE.Vector4(...(tm.vapor || [0, 0, 0, 0])) }, uVapor2: { value: new THREE.Vector4(...(tm.vapor2 || [0, 0, 0, 0])) } };
    if (tm.ui) { u.tUI.value = T[tm.ui.tipo].t; u.uH.value = homografia(tm.ui.quad.map(([x, y]) => [x / col.image.width, 1 - y / col.image.height])); u.uUI.value = 1; }
    const mat = new THREE.ShaderMaterial({
      uniforms: u, glslVersion: THREE.GLSL3,
      vertexShader: `uniform sampler2D tProf; uniform float uRelieve, uT; uniform vec4 uBandera; out vec2 vUv;
        void main(){ vUv = uv; float d = texture(tProf, uv).r; vec3 p = position; p.z += (d - 0.5) * uRelieve;
          if (uv.x > uBandera.x && uv.x < uBandera.z && uv.y > uBandera.y && uv.y < uBandera.w) { float s = (uv.x - uBandera.x) / (uBandera.z - uBandera.x); p.z += sin(uv.x * 60.0 - uT * 7.0) * 0.012 * s; p.y += sin(uv.x * 45.0 - uT * 6.0 + uv.y * 20.0) * 0.006 * s; }
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform sampler2D tCol, tUI; uniform mat3 uH; uniform float uUI, uT, uBrilloUI; uniform vec4 uHojas, uVapor, uVapor2; in vec2 vUv; out vec4 o;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float ruido(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * ruido(p); p *= 2.03; a *= 0.5; } return s; }
        float vapor(vec4 b){ if (b.z <= 0.0) return 0.0; vec2 q = (vUv - b.xy) / b.zw; if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 0.0;
          float f = fbm(vec2(q.x * 3.0 + sin(q.y * 4.0 + uT) * 0.3, q.y * 2.2 - uT * 0.55)); return smoothstep(0.45, 0.85, f) * sin(3.1416 * q.x) * smoothstep(0.0, 0.25, q.y) * (1.0 - q.y); }
        void main(){ vec3 c = texture(tCol, vUv).rgb;
          if (uHojas.z > 0.0 && vUv.x > uHojas.x && vUv.x < uHojas.z && vUv.y > uHojas.y && vUv.y < uHojas.w) { float n = ruido(vUv * vec2(9.0, 7.0) + vec2(uT * 0.25, uT * 0.1)) * ruido(vUv * vec2(23.0, 17.0) - uT * 0.18); c *= 0.9 + 0.22 * n; }
          c += vec3(0.85, 0.82, 0.78) * (vapor(uVapor) + vapor(uVapor2)) * 0.5;
          if (uUI > 0.0) { vec3 q = uH * vec3(vUv, 1.0); vec2 s = q.xy / q.z; if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0) { vec4 ui = texture(tUI, vec2(s.x, s.y)); c = mix(c, ui.rgb * uBrilloUI, ui.a); } }
          o = vec4(c, 1.0); }`,
    });
    const geo = new THREE.PlaneGeometry(asp, 1, 400, Math.round(400 / asp)); const m = new THREE.Mesh(geo, mat); grupo.add(m);
    tomas.push({ ...tm, X, grupo, m, u, asp });
  }
  // polvo en el sol (se lleva a la toma que lo pida)
  const n = 600, pos = new Float32Array(n * 3), sem = new Float32Array(n); for (let i = 0; i < n; i++) { pos.set([(Math.random() - .5) * 1.8, (Math.random() - .5) * 1.0, 0.1 + Math.random() * 0.8], i * 3); sem[i] = Math.random() * 100; }
  const gp = new THREE.BufferGeometry(); gp.setAttribute('position', new THREE.BufferAttribute(pos, 3)); gp.setAttribute('aS', new THREE.BufferAttribute(sem, 1));
  const polvo = new THREE.Points(gp, new THREE.ShaderMaterial({ uniforms: { uT, uPx: { value: motor.H } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, glslVersion: THREE.GLSL3,
    vertexShader: `uniform float uT, uPx; in float aS; out float vA; void main(){ vec3 p = position; p.x += sin(uT * 0.3 + aS) * 0.03 + uT * 0.006; p.y += sin(uT * 0.21 + aS * 1.7) * 0.02; vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = (1.0 + fract(aS) * 2.2) * uPx / 1080.0 / max(0.4, -mv.z) * 1.6; vA = 0.35 + 0.65 * fract(aS * 7.3); }`,
    fragmentShader: `in float vA; out vec4 o; void main(){ float r = length(gl_PointCoord - 0.5); o = vec4(vec3(1.0, 0.92, 0.75) * 0.45 * vA * smoothstep(0.5, 0.0, r), 1.0); }` }));
  escena.add(polvo);
  // el destello de luz de las transiciones (un velo cálido pegado a la cámara)
  const velo = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.ShaderMaterial({ uniforms: { uA: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, glslVersion: THREE.GLSL3,
    vertexShader: `out vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uA; in vec2 vUv; out vec4 o; void main(){ float d = length(vUv - vec2(0.62, 0.55)); vec3 c = mix(vec3(1.0, 0.75, 0.4), vec3(1.0, 0.95, 0.85), smoothstep(0.5, 0.0, d)); o = vec4(c * uA * (0.6 + 0.8 * smoothstep(0.7, 0.0, d)), 1.0); }` }));
  velo.position.z = -0.3; velo.renderOrder = 10; camara.add(velo); escena.add(camara);

  const est = { foco: 1.2, apertura: 1.5 }, BAR = 0.17;
  const tomaEn = t => { let k = 0; while (k < tomas.length - 1 && t >= tomas[k + 1].t0) k++; return k; };
  const DURACION = guion.dur;
  return {
    escena, camara, DURACION,
    poner(t) {
      uT.value = t;
      const k = tomaEn(t), tm = tomas[k], dur = tm.t1 - tm.t0, l = t - tm.t0, s = smoother(0, dur, l), c = tm.cam || {};
      const P = V3(...(c.desde || [0, 0, 1.3])).lerp(V3(...(c.hasta || [0, 0, 1.15])), s), M = V3(...(c.mira || [0, 0, 0])).lerp(V3(...(c.mira2 || c.mira || [0, 0, 0])), s);
      const mano = c.mano ?? 1; P.x += deriva(t * 0.6, k * 3 + 1) * 0.005 * mano; P.y += deriva(t * 0.7, k * 3 + 2) * 0.004 * mano;
      // barridos: el final de una toma se va de golpe hacia un lado y la siguiente llega desde el otro
      const sale = tm.salida === 'barrido' ? easeIn(sat((l - (dur - BAR)) / BAR), 2.2) : 0, entra = tomas[k - 1]?.salida === 'barrido' ? 1 - easeOut(sat(l / BAR), 2.2) : 0;
      M.x += sale * 1.6 - entra * 1.6; M.y += (sale - entra) * 0.05;
      // empuje hacia la pantalla al pasar del celular al mapa
      if (tm.salida === 'zoom') { const z = easeIn(sat((l - (dur - 0.35)) / 0.35), 2.5); P.lerp(V3(...(c.zoomA || [0, 0, 0.3])), z); }
      camara.position.set(tm.X + P.x, P.y, P.z); camara.lookAt(tm.X + M.x, M.y, M.z); camara.rotateZ(deriva(t * 0.5, k) * 0.004 * mano + (sale - entra) * 0.05);
      camara.fov = lerp(c.fov || 34, c.fov2 || c.fov || 34, s); camara.updateProjectionMatrix(); camara.updateMatrixWorld();
      // pantallas: avance de cada una dentro de su toma
      if (tm.grafica === 'mapa') pant.dibujarMapa(sat(l / dur), t); else if (tm.grafica === 'pregunta') pant.dibujarPregunta(sat(l / dur), t); else if (tm.grafica === 'logo') pant.dibujarLogo(sat(l / dur), t);
      if (tm.ui?.tipo === 'pub') pant.dibujarPub(sat(l / dur)); if (tm.ui?.tipo === 'tarjeta') pant.dibujarTarjeta(sat(l / dur)); if (tm.ui?.tipo === 'tomado') pant.dibujarTomado(sat(l / dur));
      polvo.visible = !!tm.polvo; polvo.position.set(tm.X, 0, 0);
      // destello en los cortes con luz
      let a = 0; for (const tt of tomas) if (tt.salida === 'destello' || tt.salida === 'zoom') { const d = t - tt.t1; a = Math.max(a, d < 0 ? Math.exp(d * 11) * 0.3 : Math.exp(-d * 26) * 0.5); }
      for (const tt of tomas) if (tt.salida === 'barrido') { const d = Math.abs(t - tt.t1); a = Math.max(a, Math.exp(-d * 14) * 0.35); }
      velo.material.uniforms.uA.value = a;
      est.foco = camara.position.distanceTo(V3(tm.X + (c.foco?.[0] ?? M.x), c.foco?.[1] ?? M.y, c.foco?.[2] ?? 0.05)); est.apertura = tm.grafica ? 0 : (c.apertura ?? 1.4);
    },
    revelado(t) {
      const tm = tomas[tomaEn(t)];
      return { exposicion: tm.grafica ? 1.0 : (tm.exposicion ?? 1.2), bloom: 0.2, umbral: 1.5, radio: 0.8, contraste: 0.98, saturacion: 1.0, vineta: tm.grafica ? 0.08 : 0.18, grano: 0.028, ca: 0.006, halacion: 0.22, lift: [0.01, 0.01, 0.014], gain: [1.02, 1.0, 0.98],
        foco: est.foco, apertura: est.apertura, negro: Math.max(1 - smooth(0, 0.4, t), smooth(DURACION - 0.5, DURACION, t)) };
    },
    obturador(t) { const tm = tomas[tomaEn(t)], l = t - tm.t0, d = tm.t1 - tm.t0; return (tm.salida === 'barrido' && l > d - BAR) || (tomas[tomaEn(t) - 1]?.salida === 'barrido' && l < BAR) ? 1 / 24 : 1 / 48; },
    subcuadros(t) { const tm = tomas[tomaEn(t)], l = t - tm.t0, d = tm.t1 - tm.t0; return (l > d - BAR - 0.02) || l < BAR + 0.02 ? 8 : 3; },
    letras() { return []; },
  };
}
