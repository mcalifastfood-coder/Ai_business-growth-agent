// Visual texture layer (Round 4): paper, grain, fluted glass, topo lines, iridescent hero.
export const CSS_TEXTURES = `
/* 1. Paper texture on background (very subtle) */
body::before{content:"";position:fixed;inset:0;z-index:0;pointer-events:none;opacity:.035;
background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0 0 0 0 .95  0 0 0 0 .93  0 0 0 0 .88  0 0 0 .6 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23p)'/%3E%3C/svg%3E");
background-size:200px 200px;mix-blend-mode:multiply}
.wrap,.nav,.footer{position:relative;z-index:1}
/* 2. Grainy gradients in colored bands */
.band::after,.cta-band::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:.07;z-index:0;
background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.4' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E");
background-size:120px 120px;mix-blend-mode:overlay}
.band > *,.cta-band > *{position:relative;z-index:1}
/* 3. Fluted glass on cards */
.glass,.sample,.how-card,.point,.qcard,.stat,.plan-card,.result-card,.share-card,.admin-card,.admin-gate{
background-image:linear-gradient(180deg,rgba(255,255,255,.92),rgba(255,255,255,.82)),repeating-linear-gradient(90deg,rgba(20,26,46,.035) 0px,rgba(20,26,46,.035) 1px,transparent 1px,transparent 14px);
background-blend-mode:normal}
/* 4. Topographic lines in stats section */
.stats{position:relative}
.stats::before{content:"";position:absolute;inset:-20px -10px;pointer-events:none;opacity:.12;z-index:-1;
background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240' viewBox='0 0 240 240'%3E%3Cg fill='none' stroke='%23141A2E' stroke-width='.8'%3E%3Cellipse cx='120' cy='120' rx='30' ry='18'/%3E%3Cellipse cx='120' cy='120' rx='60' ry='36'/%3E%3Cellipse cx='120' cy='120' rx='90' ry='54'/%3E%3Cellipse cx='120' cy='120' rx='120' ry='72'/%3E%3Cellipse cx='40' cy='60' rx='24' ry='14'/%3E%3Cellipse cx='200' cy='180' rx='24' ry='14'/%3E%3C/g%3E%3C/svg%3E");
background-size:240px 240px}
/* 5. Iridescent 3D accent on hero */
.hero::after{content:"";position:absolute;right:-8%;top:-12%;width:46%;height:70%;pointer-events:none;z-index:-1;opacity:.55;
background:radial-gradient(circle at 30% 30%,rgba(200,245,60,.45),transparent 45%),radial-gradient(circle at 70% 60%,rgba(43,75,255,.35),transparent 50%),radial-gradient(circle at 50% 80%,rgba(255,122,89,.3),transparent 50%);
filter:blur(2px) saturate(1.4);mix-blend-mode:screen}
/* keep text readable: ensure content above textures */
.hero-copy,.hero-stage,.sec-head,.stats,.points,.how,.why,.quotes,.faq,.cta-band,.result-grid{position:relative;z-index:1}
/* reduce motion already handled in base */
@media (prefers-reduced-motion: reduce){body::before,.hero::after{display:none}}
@media (max-width:430px){.hero::after{opacity:.35}}
`;
