/**
 * Un papel de verdad, en WebGL: una malla que se arruga y se pliega hasta quedar hecha un bollo. Lo que tiene impreso es
 * un lienzo 2D (`hojaDeComanda.ts`). No usa imágenes ni una biblioteca: el relieve se calcula acá, una sola vez y de a
 * tramos, para no trabar la página mientras entra el título.
 */

/** Hasta acá de arrugada (`Pose`), lo impreso se lee entero. */
export const LISA = 0.65;

const VERTICES = `#version 300 es
precision highp float;
layout(location=0) in vec2 uv;
uniform float W, F, alto, giro;
uniform vec2 lugar, escala, espejo;
uniform vec4 plano[24];
uniform sampler2D bajo;
out vec2 vUv;
out vec3 vP;
void main() {
  vUv = uv;
  vec2 r = .5 + (uv - .5) * espejo;
  vec3 g = texture(bajo, r).xyz * 2. - 1., q = texture(bajo, r * 2.3 + .37).xyz * 2. - 1.;
  g.xy *= espejo;
  vec3 p = vec3(uv.x - .5, (.5 - uv.y) * alto, 0.);
  // Los quiebres corren la tinta y se la comen: mientras hay algo para leer, sólo en la orilla. El resto, al arrugarla.
  vec2 b = min(uv, 1. - uv);
  float bollo = smoothstep(${LISA}, 1., W);
  p.xy += max(W * (1. - smoothstep(0., .05, min(b.x, b.y))), bollo) * vec2(-g.x, g.y) * .05;
  p.xy *= 1. - .05 * bollo;
  p.z += W * g.z * .07 + F * g.z * .16;
  // Pliegues: cada plano dobla hacia adentro lo que le queda del otro lado. Con todos, el papel entra en una bola.
  for (int i = 0; i < 24; i++) {
    float a = .42 * float(i) / 24.;
    p -= 2. * smoothstep(a, a + .55, F) * max(0., dot(p, plano[i].xyz) - plano[i].w) * plano[i].xyz;
  }
  // Y al final se aprieta: queda redondo, con la superficie quebrada.
  p.z += .1 * F * (g.x + g.y);
  p = mix(p, p / (length(p) + 1e-4) * (.235 + .06 * g.z + .07 * q.z), .78 * smoothstep(.4, 1., F));
  float c = cos(giro), s = sin(giro);
  p.xz = mat2(c, -s, s, c) * p.xz;
  c = cos(giro * .6); s = sin(giro * .6);
  p.yz = mat2(c, -s, s, c) * p.yz;
  vP = p;
  gl_Position = vec4(p.xy * escala / (1. - p.z * .28) + lugar, -p.z * .4, 1.);
}`;

const COLORES = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vP;
uniform float W, F;
uniform vec2 espejo;
uniform sampler2D tinta, fino;
out vec4 sale;
void main() {
  vec4 t = texture(tinta, vUv);
  if (t.a < .5) discard;
  vec3 px = dFdx(vP), py = dFdy(vP);
  vec2 ux = dFdx(vUv), uy = dFdy(vUv);
  vec3 N = normalize(cross(px, py));
  if (N.z < 0.) N = -N;
  vec3 T = normalize(px * uy.y - py * ux.y + 1e-6), B = normalize(py * ux.x - px * uy.x + 1e-6);
  vec2 r = .5 + (vUv - .5) * espejo;
  vec3 g = texture(fino, r).xyz * 2. - 1., q = texture(fino, r * 3.1 + .21).xyz * 2. - 1.;
  g.xy *= espejo;
  // Quieta, se ve que es papel por la luz y la sombra, que no tocan las letras.
  float k = min(W * 1.1, .62) + F * .25;
  // En el bollo, el medio de la hoja queda estirado: lleva quiebres más chicos.
  g.xy = mix(g.xy, g.xy * .7 + q.xy * .9, F);
  vec3 n = normalize(N - (T * g.x + B * g.y) * (gl_FrontFacing ? k : -k));
  vec3 L = normalize(vec3(-.5, .62, .95));
  float d = dot(n, L) / L.z;
  float luz = d < 1. ? mix(.5, 1., smoothstep(-.15, 1., d)) : 1. + min(.06, (d - 1.) * .3);
  luz *= 1. - .1 * W * (.5 - .5 * g.z);
  luz *= 1. - F * .34 * smoothstep(.05, -.26, vP.y + vP.z * .4);
  // Del revés el papel no lleva tinta, pero se trasluce apenas.
  vec3 c = gl_FrontFacing ? t.rgb : mix(vec3(.93, .915, .905), t.rgb, .1);
  sale = vec4(c * luz * mix(vec3(1.), vec3(.97, .985, 1.03), clamp(1. - d, 0., 1.)), 1.);
}`;

const pausa = (ms = 0) => new Promise<void>((listo) => setTimeout(listo, ms));

/** Números al azar que salen siempre iguales para la misma semilla. */
function azar(semilla: number) {
  let s = semilla;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Caras planas con un filo entre una y otra, que es como se quiebra el papel. En cada punto, hacia dónde mira y qué tan alto está. */
async function relieve(ancho: number, alto: number, octavas: [frecuencia: number, peso: number][]) {
  const suerte = azar(5);
  const capas = octavas.map(([frecuencia, peso]) => {
    const giro = suerte() * 6.28;
    return { frecuencia, peso, c: Math.cos(giro), s: Math.sin(giro), tabla: Float32Array.from({ length: 4096 }, () => suerte() * 2 - 1) };
  });
  const valor = (tabla: Float32Array, i: number, j: number) => tabla[(((i * 73 + j * 151) % 4096) + 4096) % 4096];
  const cara = (tabla: Float32Array, x: number, y: number) => {
    const s = (x + y) * 0.3660254;
    const [i, j] = [Math.floor(x + s), Math.floor(y + s)];
    const [u, v] = [x + s - i, y + s - j];
    return u > v
      ? valor(tabla, i, j) * (1 - u) + valor(tabla, i + 1, j) * (u - v) + valor(tabla, i + 1, j + 1) * v
      : valor(tabla, i, j) * (1 - v) + valor(tabla, i, j + 1) * (v - u) + valor(tabla, i + 1, j + 1) * u;
  };
  const alturas = new Float32Array(ancho * alto);
  let desde = performance.now();
  for (let y = 0; y < alto; y++) {
    // Nunca más de unos milisegundos seguidos.
    if (performance.now() - desde > 6) {
      await pausa();
      desde = performance.now();
    }
    for (let x = 0; x < ancho; x++) {
      const X = x / ancho + 0.035 * Math.sin((y / alto) * 5.3 + 1);
      const Y = y / alto + 0.035 * Math.sin((x / ancho) * 4.7 + 2);
      let suma = 0;
      capas.forEach((o, k) => (suma += o.peso * cara(o.tabla, (X * o.c - Y * o.s) * o.frecuencia + k * 9, (X * o.s + Y * o.c) * o.frecuencia + k * 5)));
      alturas[y * ancho + x] = suma;
    }
  }
  const en = (x: number, y: number) => alturas[Math.min(alto - 1, Math.max(0, y)) * ancho + Math.min(ancho - 1, Math.max(0, x))];
  const puntos = new Uint8ClampedArray(ancho * alto * 4);
  for (let y = 0; y < alto; y++)
    for (let x = 0; x < ancho; x++)
      puntos.set([(en(x + 1, y) - en(x - 1, y)) * (ancho / 18), (en(x, y + 1) - en(x, y - 1)) * (ancho / 18), en(x, y) * 0.75, 1].map((v) => 127.5 + 127.5 * v), (y * ancho + x) * 4);
  return { ancho, alto, puntos: new Uint8Array(puntos.buffer) };
}

export type Pose = {
  /** De 0 a 1: lisa o arrugada, y abierta o hecha un bollo. */
  arrugas: number;
  pliegue: number;
  giro: number;
  /** En píxeles del lienzo: el centro del papel y su ancho. */
  x: number;
  y: number;
  ancho: number;
  /** Más arriba de acá no se pinta: es la ranura de la comandera. */
  desde: number;
};

/** Los pasos de la malla, a lo ancho y a lo alto. */
const NX = 110;
const NY = 134;

/**
 * `gl` es el del lienzo donde se ve; `hoja`, lo impreso. Devuelve `null` si la placa de video no lo pudo armar. Tarda
 * unas décimas de segundo, sin trabar la página.
 */
export async function crearPapel(gl: WebGL2RenderingContext, hoja: HTMLCanvasElement) {
  const programa = gl.createProgram();
  for (const [tipo, texto] of [[gl.VERTEX_SHADER, VERTICES], [gl.FRAGMENT_SHADER, COLORES]] as const) {
    const parte = gl.createShader(tipo)!;
    gl.shaderSource(parte, texto);
    gl.compileShader(parte);
    gl.attachShader(programa, parte);
  }
  gl.linkProgram(programa);
  // En Windows compilar puede llevar un rato: se espera sin preguntar por el resultado, que frenaría todo.
  const aparte = gl.getExtension("KHR_parallel_shader_compile");
  while (aparte && !gl.isContextLost() && !gl.getProgramParameter(programa, aparte.COMPLETION_STATUS_KHR)) await pausa(20);
  if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) return null;

  const [fino, bajo] = [await relieve(320, 384, [[2.3, 1], [4.9, 0.5], [9.5, 0.22], [19, 0.07]]), await relieve(96, 115, [[2.3, 1], [4.9, 0.5]])];
  if (gl.isContextLost()) return null;
  gl.useProgram(programa);

  const malla = new Float32Array((NX + 1) * (NY + 1) * 2);
  for (let y = 0, k = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) malla.set([x / NX, y / NY], 2 * k++);
  const caras = new Uint16Array(NX * NY * 6);
  for (let y = 0, k = 0; y < NY; y++)
    for (let x = 0; x < NX; x++, k += 6) {
      const a = y * (NX + 1) + x;
      const [b, c, d] = [a + 1, a + NX + 1, a + NX + 2];
      caras.set((x + y) % 2 ? [a, c, b, b, c, d] : [a, c, d, a, d, b], k);
    }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, malla, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, caras, gl.STATIC_DRAW);

  const textura = (lugar: number, borde: number, achica: number) => {
    gl.activeTexture(gl.TEXTURE0 + lugar);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, borde);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, borde);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, achica);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  };
  [fino, bajo].forEach((r, i) => {
    textura(i + 1, gl.MIRRORED_REPEAT, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, r.ancho, r.alto, 0, gl.RGBA, gl.UNSIGNED_BYTE, r.puntos);
  });
  textura(0, gl.CLAMP_TO_EDGE, gl.LINEAR_MIPMAP_LINEAR);
  const filo = gl.getExtension("EXT_texture_filter_anisotropic");
  if (filo) gl.texParameterf(gl.TEXTURE_2D, filo.TEXTURE_MAX_ANISOTROPY_EXT, 4);

  const u = Object.fromEntries(["W", "F", "alto", "giro", "lugar", "escala", "espejo", "plano", "tinta", "fino", "bajo"].map((n) => [n, gl.getUniformLocation(programa, n)]));
  ["tinta", "fino", "bajo"].forEach((n, i) => gl.uniform1i(u[n], i));
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);

  return {
    /** Lo impreso cambió: se vuelve a leer la hoja. */
    leerHoja() {
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, hoja);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.uniform1f(u.alto, hoja.height / hoja.width);
    },
    /** Otro papel: se quiebra y se pliega por otros lados. */
    otro(cual: number) {
      gl.uniform2f(u.espejo, cual & 1 ? -1 : 1, cual & 2 ? -1 : 1);
      const suerte = azar(cual * 7 + 38);
      const planos = Array.from({ length: 24 }, (_, i) => {
        const z = suerte() * 2 - 1;
        const a = suerte() * 6.283;
        const q = Math.sqrt(1 - z * z);
        return [q * Math.cos(a), q * Math.sin(a), z, 0.5 - (0.23 * i) / 23 + suerte() * 0.03];
      });
      gl.uniform4fv(u.plano, planos.flat());
    },
    /** Sin pose, el lienzo vacío. */
    pintar(pose: Pose | null) {
      const { width: w, height: h } = gl.canvas;
      gl.viewport(0, 0, w, h);
      gl.disable(gl.SCISSOR_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!pose) return;
      if (pose.desde > 0) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, 0, w, Math.max(0, Math.round(h - pose.desde)));
      }
      gl.uniform1f(u.W, pose.arrugas);
      gl.uniform1f(u.F, pose.pliegue);
      gl.uniform1f(u.giro, pose.giro);
      gl.uniform2f(u.lugar, (pose.x / w) * 2 - 1, 1 - (pose.y / h) * 2);
      gl.uniform2f(u.escala, (pose.ancho / w) * 2, (pose.ancho / h) * 2);
      gl.drawElements(gl.TRIANGLES, caras.length, gl.UNSIGNED_SHORT, 0);
    },
  };
}
export type Papel = NonNullable<Awaited<ReturnType<typeof crearPapel>>>;
