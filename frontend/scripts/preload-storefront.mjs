import { readFile, writeFile } from 'node:fs/promises'

if (process.env.GITHUB_ACTIONS !== 'true' && !process.argv.includes('--preview')) process.exit(0)

const firstImage = '/portada/cortantes-florales-v1.webp'
const head = `<link rel="preload" as="image" fetchpriority="high" href="${firstImage}">
  <style>
    #initial-storefront { color:#231f2d; background:#fffbf3; min-height:100vh; }
    #initial-storefront + #root:not(:has([data-storefront-ready])) { display:none; }
    body:has([data-storefront-ready]) #initial-storefront { display:none; }
    .initial-notice { color:white; background:#332359; padding:8px 16px; text-align:center; font-size:12px; line-height:16px; font-weight:700; }
    .initial-header { background:#fffefa; }
    .initial-header-row { margin:auto; max-width:1280px; padding:0 24px; height:64px; display:flex; align-items:center; justify-content:space-between; }
    .initial-header-row img { width:auto; height:48px; display:block; }
    .initial-header-row a { color:#38216a; font-size:14px; font-weight:700; }
    .initial-nav { height:44px; }
    .initial-banner { position:relative; display:grid; grid-template-columns:1fr 1.03fr; min-height:365px; max-width:1720px; margin:auto; background:#f9d458; overflow:hidden; }
    .initial-banner:after { content:""; position:absolute; pointer-events:none; inset:auto -1px -1px; height:clamp(30px,6vw,88px); background:#fffbf3; clip-path:ellipse(66% 76% at 60% 100%); }
    @supports (clip-path:shape(from 0 0,line to 100% 100%,close)) {
      .initial-banner:after { clip-path:shape(from 0 45%,curve to 50% 53% with 17% 112% / 33% 94%,curve to 100% 42% with 68% 3% / 83% -10%,line to 100% 100%,line to 0 100%,close); }
    }
    .initial-copy { padding:clamp(2rem,5.3vw,5.5rem); padding-bottom:calc(clamp(2rem,5vw,5rem) + clamp(30px,6vw,88px) * .35); display:grid; align-content:center; justify-items:start; gap:15px; }
    .initial-copy p { margin:0; }
    .initial-copy p:first-child { font-size:12px; font-weight:800; text-transform:uppercase; letter-spacing:.14em; }
    .initial-copy p:last-of-type { max-width:37ch; font-size:clamp(.94rem,1.4vw,1.2rem); }
    .initial-copy h1 { font-weight:800; margin:0; letter-spacing:-.038em; line-height:1.06; font-size:clamp(2.5rem,5.05vw,5.35rem); text-wrap:balance; }
    .initial-copy a { display:inline-flex; align-items:center; min-height:44px; border-radius:999px; padding:0 19px; color:white; background:#38216a; font-size:13px; font-weight:750; }
    .initial-media { position:relative; }
    .initial-media img { position:absolute; inset:0; display:block; width:100%; height:100%; object-fit:cover; }
    @media (max-width:767px) { .initial-header-row { height:64px; padding-inline:16px; } .initial-header-row img { height:40px; } .initial-mobile-search { height:49px; } }
    @media (max-width:650px) { .initial-banner { grid-template-columns:1fr; min-height:unset; } .initial-copy { padding:25px 18px 20px; gap:12px; } .initial-copy h1 { font-size:clamp(2.3rem,9vw,3.6rem); } .initial-media { min-height:155px; } }
  </style>`

const preview = `<div id="initial-storefront">
  <div class="initial-notice">Envío local gratis desde $30.000 | Entrega local en La Costa, excepto Costa Esmeralda</div>
  <header class="initial-header"><div class="initial-header-row"><img src="/logo.png" width="300" height="131" alt="3LD"><a href="/tienda">Catálogo ↗</a></div><div class="initial-mobile-search"></div></header>
  <div class="initial-nav"></div>
  <main class="initial-banner">
    <div class="initial-copy"><p>Tienda 3LD</p><h1>Ideas para manos curiosas.</h1><p>Didácticos, herramientas para crear y objetos que le dan color a tu casa.</p><a href="/tienda">Explorá las categorías ↓</a></div>
    <div class="initial-media"><img src="${firstImage}" alt="Cortantes y galletas con forma de flor" width="960" height="720" fetchpriority="high"></div>
  </main>
</div>`

const index = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8')
if (!index.includes('<div id="root"></div>')) throw new Error('No se encontró el nodo de la aplicación')
const storefront = index
  .replace(/<meta charset=[^>]+>/i, match => match + '\n    ' + head)
  .replace('<div id="root"></div>', match => preview + '\n    ' + match)
await writeFile(new URL('../dist/storefront.html', import.meta.url), storefront)
console.log('Portada preparada con su banner inicial.')
