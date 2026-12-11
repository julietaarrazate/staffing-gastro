// Fotos con profundidad (2,5D): cada imagen se vuelve una superficie con relieve según su mapa de profundidad
// y la cámara se mueve adentro, con paralaje real, desenfoque, polvo en la luz y partes que se mueven (bandera, toldo).
import * as THREE from 'three';
import { lerp, smooth, smoother, deriva } from './util.js';

const cargar = url => new Promise((ok, mal) => new THREE.TextureLoader().load(url, ok, undefined, mal));

export async function crearFoto(motor, toma) {
  const escena = new THREE.Scene(); escena.background = new THREE.Color(0x000000);
  const camara = new THREE.PerspectiveCamera(34, motor.W / motor.H, 0.05, 50);
  const [col, prof] = await Promise.all([cargar(toma.color), cargar(toma.prof)]);
  col.colorSpace = THREE.SRGBColorSpace; col.anisotropy = 8; prof.colorSpace = THREE.NoColorSpace;
  const asp = col.image.width / col.image.height, H = 1, W = asp;
  const geo = new THREE.PlaneGeometry(W, H, 480, Math.round(480 / asp));
  const u = { tCol: { value: col }, tProf: { value: prof }, uRelieve: { value: toma.relieve ?? 0.45 }, uT: { value: 0 }, uBandera: { value: new THREE.Vector4(...(toma.bandera || [0, 0, 0, 0])) }, uToldo: { value: new THREE.Vector4(...(toma.toldo || [0, 0, 0, 0])) }, uHojas: { value: new THREE.Vector4(...(toma.hojas || [0, 0, 0, 0])) } };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, glslVersion: THREE.GLSL3,
    vertexShader: `uniform sampler2D tProf; uniform float uRelieve, uT; uniform vec4 uBandera, uToldo; out vec2 vUv; out float vD;
      float caja(vec2 p, vec4 b){ return step(b.x, p.x) * step(p.x, b.z) * step(b.y, p.y) * step(p.y, b.w); }
      void main(){ vUv = uv; float d = texture(tProf, uv).r; vD = d;
        vec3 p = position; p.z += (d - 0.5) * uRelieve; // relieve: lo cercano avanza
        // la bandera flamea: onda que corre hacia la punta
        float fb = caja(uv, uBandera); if (fb > 0.0) { float s = (uv.x - uBandera.x) / max(1e-3, uBandera.z - uBandera.x); p.z += sin(uv.x * 60.0 - uT * 7.0) * 0.012 * s; p.y += sin(uv.x * 45.0 - uT * 6.0 + uv.y * 20.0) * 0.006 * s; }
        // el toldo respira con el viento
        float ft = caja(uv, uToldo); if (ft > 0.0) p.z += sin(uv.x * 30.0 + uT * 2.3) * 0.004 * (1.0 - (uv.y - uToldo.y) / max(1e-3, uToldo.w - uToldo.y));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform sampler2D tCol; uniform float uT; uniform vec4 uHojas; in vec2 vUv; in float vD; out vec4 o;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float ruido(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){ vec3 c = texture(tCol, vUv).rgb;
        // sombra de hojas que pasa (sol filtrado por los árboles)
        if (vUv.x > uHojas.x && vUv.x < uHojas.z && vUv.y > uHojas.y && vUv.y < uHojas.w) { float n = ruido(vUv * vec2(9.0, 7.0) + vec2(uT * 0.25, uT * 0.1)) * ruido(vUv * vec2(23.0, 17.0) - uT * 0.18); c *= 0.9 + 0.22 * n; }
        o = vec4(c, 1.0); } // la textura ya llega en lineal (sRGB decodificado al leerla)`,
  });
  const foto = new THREE.Mesh(geo, mat); escena.add(foto);
  // polvo en el sol
  const n = 700, pos = new Float32Array(n * 3), sem = new Float32Array(n); for (let i = 0; i < n; i++) { pos.set([(Math.random() - .5) * W, (Math.random() - .5) * H, 0.1 + Math.random() * 0.7], i * 3); sem[i] = Math.random() * 100; }
  const gp = new THREE.BufferGeometry(); gp.setAttribute('position', new THREE.BufferAttribute(pos, 3)); gp.setAttribute('aS', new THREE.BufferAttribute(sem, 1));
  const polvo = new THREE.Points(gp, new THREE.ShaderMaterial({ uniforms: { uT: u.uT, uPx: { value: motor.H } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, glslVersion: THREE.GLSL3,
    vertexShader: `uniform float uT, uPx; in float aS; out float vA; void main(){ vec3 p = position; p.x += sin(uT * 0.3 + aS) * 0.03 + uT * 0.006; p.y += sin(uT * 0.21 + aS * 1.7) * 0.02 - uT * 0.004; vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = (1.0 + fract(aS) * 2.2) * uPx / 1080.0 / max(0.4, -mv.z) * 1.6; vA = 0.35 + 0.65 * fract(aS * 7.3); }`,
    fragmentShader: `in float vA; out vec4 o; void main(){ float r = length(gl_PointCoord - 0.5); o = vec4(vec3(1.0, 0.92, 0.75) * 0.5 * vA * smoothstep(0.5, 0.0, r), 1.0); }` }));
  escena.add(polvo);
  const c = toma.cam, V = a => new THREE.Vector3(...a);
  const est = { foco: 2, apertura: 0 };
  return {
    escena, camara, DURACION: toma.dur,
    poner(t) {
      u.uT.value = t; const k = smoother(0, toma.dur, t);
      const p = V(c.desde).lerp(V(c.hasta), k), m = V(c.mira).lerp(V(c.mira2 || c.mira), k);
      p.x += deriva(t * 0.5, 3) * 0.004; p.y += deriva(t * 0.6, 5) * 0.003; // cámara en mano, muy suave
      camara.position.copy(p); camara.lookAt(m); camara.fov = lerp(c.fov || 34, c.fov2 || c.fov || 34, k); camara.updateProjectionMatrix(); camara.updateMatrixWorld();
      est.foco = p.distanceTo(V(c.foco || c.mira)); est.apertura = c.apertura ?? 2.5;
    },
    revelado(t) { return { exposicion: 1.0, bloom: 0.18, umbral: 1.6, radio: 0.8, contraste: 0.96, saturacion: 0.98, vineta: 0.16, grano: 0.028, ca: 0.006, halacion: 0.22, lift: [0.012, 0.012, 0.016], gain: [1.02, 1.0, 0.98], ...(toma.revelado || {}), foco: est.foco, apertura: est.apertura, negro: Math.max(1 - smooth(0, 0.35, t), smooth(toma.dur - 0.3, toma.dur, t)) }; },
    obturador() { return 1 / 48; }, subcuadros() { return 4; }, letras() { return []; },
  };
}
