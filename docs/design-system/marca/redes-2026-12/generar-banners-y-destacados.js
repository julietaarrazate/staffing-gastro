// Dibuja los banners y las tapas de destacados (ver README.md de esta carpeta).
// Necesita Playwright y, en esta carpeta: `fuentes/` con los paquetes de npm
// @fontsource/archivo y @fontsource/covered-by-your-grace desempaquetados
// (`npm pack` + `tar xzf`), y `riel-1.jpg` (frontend/public/landing/pase/riel-1.webp
// pasada a JPG). Escribe en `redes2/`.
const { chromium } = require('playwright'); const fs = require('fs');
const b64 = p => fs.readFileSync(p).toString('base64');
const svg = fs.readFileSync('../../../../frontend/public/logo-oido.svg','utf8');
const logo = (color, w) => svg.replace('<svg ', `<svg style="width:${w}px;display:block;overflow:visible;flex:none" fill="${color}" `);
const T='#d63b22', N='#0a0a0a';
const css = `@font-face{font-family:Tiza;src:url(data:font/woff2;base64,${b64('fuentes/cbyg/package/files/covered-by-your-grace-latin-400-normal.woff2')})}
@font-face{font-family:A;font-weight:600;src:url(data:font/woff2;base64,${b64('fuentes/package/files/archivo-latin-600-normal.woff2')})}
*{margin:0;box-sizing:border-box}body{width:100vw;height:100vh;overflow:hidden;background:${N};position:relative;color:#fff}
.foto{position:absolute;inset:0;background:url(data:image/jpeg;base64,${b64('riel-1.jpg')}) center/cover}
.tiza{font-family:Tiza;text-transform:uppercase;letter-spacing:.01em;line-height:.95}
.raya{display:inline-block;border-bottom:.09em solid ${T};padding-bottom:.02em;line-height:.8}`;
const banner = (w,h,opt) => `<div class="foto" style="background-position:${opt.pos}"></div>
<div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(10,10,10,.96) 0%,rgba(10,10,10,.82) ${opt.corte}%,rgba(10,10,10,.25) 100%)"></div>
<div style="position:absolute;inset:0;display:flex;align-items:center;gap:${opt.gap}px;padding-left:${opt.izq}px">
  ${logo('#fff',opt.logo)}
  <div style="width:3px;height:${opt.tit*1.1}px;background:rgba(255,255,255,.25)"></div>
  <p class="tiza" style="font-size:${opt.tit}px">Personal gastronómico, <span class="raya">ya.</span></p></div>`;
const dest = n => `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">
  <p class="tiza" style="text-align:center;white-space:nowrap;font-size:${n.length>7?140:170}px"><span class="raya">${n.split(' ')[0]}</span>${n.includes(' ')?'<br>'+n.split(' ').slice(1).join(' '):''}</p></div>`;
const piezas = [
  ['X - banner (con la landing)',1500,500, banner(1500,500,{pos:'70% 40%',corte:45,gap:44,izq:330,logo:250,tit:92})],
  ['LinkedIn - banner (con la landing)',2256,382, banner(2256,382,{pos:'70% 35%',corte:50,gap:56,izq:560,logo:300,tit:104})],
  ...['Cómo funciona','Locales','Trabajar','Precios','Puestos','Preguntas'].map(n=>[`Instagram - destacado ${n.toLowerCase().replace('ó','o').replace(' ','-')} (tiza)`,1080,1920,dest(n)]),
  ['Instagram - destacado oido (negro)',1080,1920,`<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">${logo('#fff',440)}</div>`],
];
(async()=>{ const b=await chromium.launch();
  for (const [n,w,h,html] of piezas){ const p=await b.newPage({viewport:{width:w,height:h}});
    await p.setContent(`<style>${css}</style>${html}`); await p.evaluate(()=>document.fonts.ready); await p.waitForTimeout(200); await p.screenshot({path:`redes2/${n}.png`}); await p.close(); }
  await b.close(); })();
