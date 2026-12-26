import ASSETS from "./assets.js";
import { CSS_R3 } from "./redesign.js";
import { CSS_TEXTURES } from "./textures.js";

const ICON = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg>',
  gauge: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15a8 8 0 1116 0"/><path d="M12 15l4-5"/><circle cx="12" cy="15" r="1.6" fill="currentColor" stroke="none"/></svg>',
  layers: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4l8 4-8 4-8-4 8-4z"/><path d="M4 12l8 4 8-4"/><path d="M4 16l8 4 8-4"/></svg>',
  target: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
  spark: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2l2.2 6.3L21 10l-6.8 1.7L12 18l-2.2-6.3L3 10l6.8-1.7L12 2z"/></svg>',
  quote: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M9.5 5C6 6.5 4 9.5 4 13.5V19h6v-6H7c0-2.2 1-3.8 3-4.6L9.5 5zm10 0C16 6.5 14 9.5 14 13.5V19h6v-6h-3c0-2.2 1-3.8 3-4.6L19.5 5z"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9L12 2.6z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11a7 7 0 0112-4l2 2"/><path d="M18 5v4h-4"/><path d="M20 13a7 7 0 01-12 4l-2-2"/><path d="M6 19v-4h4"/></svg>',
  wand: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19L15 9"/><path d="M16 4l.9 2.6L19.5 7.5l-2.6.9L16 11l-.9-2.6L12.5 7.5l2.6-.9L16 4z"/></svg>'
};

const SECURITY = {
  "content-type": "text/html; charset=utf-8",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer"
};

function html(body, status = 200, headers = {}) {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } });
}
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}
function uid() { return crypto.randomUUID(); }
function now() { return new Date().toISOString(); }

function asset(name) {
  const b64 = ASSETS[name];
  if (!b64) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, {
    headers: {
      "content-type": "image/webp",
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff"
    }
  });
}

const CSS = `
:root{
--bg:#FFF3E8;--surface:#FFFFFF;--ink:#141A2E;--muted:#5B6478;--ink-soft:#3A4257;
--cobalt:#2B4BFF;--cobalt-d:#1E36D6;--lime:#C8F53C;--lime-soft:#F0FBC6;--coral:#FF7A59;--coral-soft:#FFE6DD;--peach:#F8CDB3;
--line:rgba(20,26,46,.10);
--display:"Space Grotesk",ui-sans-serif,system-ui,sans-serif;--body:"Inter",ui-sans-serif,system-ui,sans-serif;
--shadow-sm:0 1px 2px rgba(20,26,46,.04),0 10px 24px -14px rgba(150,88,48,.22);
--shadow:0 2px 4px rgba(20,26,46,.04),0 20px 40px -22px rgba(150,88,48,.32);
--shadow-lg:0 8px 16px -10px rgba(20,26,46,.10),0 42px 80px -36px rgba(150,88,48,.48);
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
html{overflow-x:clip;scroll-behavior:smooth}
body{font-family:var(--body);color:var(--ink);min-height:100vh;line-height:1.6;overflow-x:hidden;-webkit-font-smoothing:antialiased;background-color:var(--bg);
background-image:radial-gradient(920px 560px at 92% -12%,#FFE0C6 0%,rgba(255,224,198,0) 62%),radial-gradient(760px 520px at -12% 8%,#FFF9EC 0%,rgba(255,249,236,0) 60%),radial-gradient(680px 520px at 50% 108%,#FFE9D8 0%,rgba(255,233,216,0) 62%);background-repeat:no-repeat}
a{color:var(--cobalt);text-decoration:none}
a:hover{text-decoration:underline}
.wrap{max-width:1160px;margin:0 auto;padding:0 18px;position:relative}
.section{padding:46px 0}
h1,h2,h3{font-family:var(--display);margin:0 0 12px;letter-spacing:-.03em;color:var(--ink)}
h1{font-size:clamp(40px,6.2vw,68px);line-height:1.02;font-weight:700}
h2{font-size:clamp(28px,4.4vw,44px);line-height:1.08;font-weight:700}
h3{font-size:18px}
p{color:var(--ink-soft);margin:0 0 12px}
.muted{color:var(--muted)}
.hl{background:linear-gradient(transparent 64%,var(--lime) 64%,var(--lime) 94%,transparent 94%);padding:0 3px;border-radius:4px}
.eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--cobalt);font-weight:700;margin-bottom:12px}
.eyebrow::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--coral)}
.lead{font-size:18px;color:var(--ink-soft);max-width:560px;margin:16px 0 0;line-height:1.6}
.sec-head{max-width:720px}
.sec-head p{font-size:16.5px;color:var(--ink-soft);margin:12px 0 0}
:focus-visible{outline:3px solid var(--cobalt);outline-offset:3px;border-radius:10px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:52px;padding:0 26px;border-radius:16px;border:1.5px solid transparent;font-family:var(--display);font-weight:600;font-size:16px;letter-spacing:-.01em;cursor:pointer;text-decoration:none;color:#fff;background:var(--cobalt);box-shadow:0 16px 30px -12px rgba(43,75,255,.62),inset 0 1px 0 rgba(255,255,255,.28),inset 0 -2px 0 rgba(16,28,140,.28);transition:transform .18s ease,box-shadow .18s ease,background .18s ease}
.btn:hover{transform:translateY(-2px);text-decoration:none;background:var(--cobalt-d);box-shadow:0 20px 36px -12px rgba(43,75,255,.7),inset 0 1px 0 rgba(255,255,255,.3)}
.btn:active{transform:translateY(0) scale(.99)}
.btn[disabled]{opacity:.65;cursor:wait;transform:none}
.btn.secondary{background:transparent;color:var(--ink);border-color:rgba(20,26,46,.18);box-shadow:none}
.btn.secondary:hover{background:#fff;border-color:rgba(20,26,46,.28);box-shadow:var(--shadow-sm)}
/* nav */
.nav{position:sticky;top:12px;z-index:50;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px;padding:8px 8px 8px 16px;border-radius:999px;background:rgba(255,255,255,.88);border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow-sm),0 0 0 1px rgba(20,26,46,.04);backdrop-filter:blur(16px) saturate(140%);-webkit-backdrop-filter:blur(16px) saturate(140%)}
.nav .wordmark{font-family:var(--display);font-weight:700;font-size:16px;color:var(--ink);letter-spacing:-.02em;white-space:nowrap;text-decoration:none;display:inline-flex;align-items:center;gap:9px}
.nav .wordmark::before{content:"";width:24px;height:24px;border-radius:8px;flex:0 0 24px;background:conic-gradient(from 210deg,var(--cobalt) 0 42%,var(--lime) 42% 74%,var(--coral) 74% 100%);box-shadow:0 6px 14px -6px rgba(43,75,255,.6),inset 0 0 0 3px rgba(255,255,255,.35)}
.nav .wordmark span{color:var(--cobalt)}
.navlinks{display:flex;align-items:center;gap:2px;font-size:14px;white-space:nowrap}
.navlinks a{padding:9px 12px;border-radius:999px;color:var(--ink-soft);font-weight:500;text-decoration:none;transition:color .18s,background .18s}
.navlinks a:hover{color:var(--ink);background:#FFF3E8}
.navlinks a.nav-cta{color:#fff;font-weight:600;background:var(--cobalt);box-shadow:0 8px 18px -8px rgba(43,75,255,.7);padding:9px 16px;margin-left:4px}
.navlinks a.nav-cta:hover{background:var(--cobalt-d);color:#fff}
/* hero */
.hero{display:grid;grid-template-columns:1fr;gap:26px;padding:34px 0 36px;align-items:center}
.hero-copy{min-width:0}
.hero h1{margin-bottom:0}
.hero .cta-row{display:flex;flex-wrap:wrap;gap:12px;margin-top:28px}
.micro{margin-top:18px;display:flex;flex-wrap:wrap;gap:8px 20px;font-size:14px;color:var(--ink-soft);font-weight:500}
.micro span{display:inline-flex;align-items:center;gap:8px}
.micro span::before{content:"✓";display:inline-grid;place-items:center;width:18px;height:18px;border-radius:50%;background:var(--lime);color:var(--ink);font-size:10px;font-weight:800}
.hero-art{position:relative;perspective:1100px;display:flex;justify-content:center;padding:20px 10px 14px}
.hero-art::before{content:"";position:absolute;inset:8% 2% 4%;border-radius:50%;background:radial-gradient(closest-side,rgba(200,245,60,.5),rgba(255,122,89,.16) 55%,transparent 76%);filter:blur(14px);pointer-events:none}
.hero-tilt{position:relative;z-index:1;width:min(100%,520px);transform:rotateX(var(--rx,3deg)) rotateY(var(--ry,-7deg));transform-style:preserve-3d;transition:transform .2s ease-out;will-change:transform}
.hero-tilt.tilting{transition:transform .06s linear}
.hero-float{animation:floatY 7s ease-in-out infinite;transform-style:preserve-3d}
.hero-frame{position:relative;border-radius:34px;overflow:hidden;background:var(--peach);border:7px solid #fff;box-shadow:var(--shadow-lg),0 0 0 1px rgba(20,26,46,.06)}
.hero-frame img{display:block;width:100%;height:auto;aspect-ratio:1/1;object-fit:cover}
.badge{position:absolute;z-index:2;display:flex;align-items:center;gap:9px;font-family:var(--display);font-size:13px;font-weight:600;color:var(--ink);background:#fff;border-radius:14px;padding:10px 13px;box-shadow:var(--shadow);white-space:nowrap;animation:floatY 6.5s ease-in-out infinite}
.badge i{width:9px;height:9px;border-radius:50%;background:var(--lime);box-shadow:0 0 0 4px rgba(200,245,60,.3)}
.badge.b-left{left:0;top:10%;animation-delay:.5s}
.badge.b-right{right:0;bottom:12%;animation-delay:1.2s}
.badge.b-right i{background:var(--coral);box-shadow:0 0 0 4px rgba(255,122,89,.25)}
@keyframes floatY{0%,100%{transform:translateY(0)}50%{transform:translateY(-12px)}}
/* stats */
.stats{display:grid;grid-template-columns:repeat(2,1fr);gap:14px;margin-top:24px}
.stat{position:relative;border-radius:24px;padding:22px 18px 20px;overflow:hidden;border:1px solid rgba(255,255,255,.9);box-shadow:var(--shadow);transition:transform .25s ease,box-shadow .25s ease}
.stat:nth-child(odd){background:linear-gradient(160deg,#F4FDCB,#E6F8A6)}
.stat:nth-child(even){background:linear-gradient(160deg,#FFE9E0,#FFD9CB)}
.stat::after{content:"";position:absolute;right:-26px;top:-26px;width:96px;height:96px;border-radius:50%;background:rgba(255,255,255,.55);box-shadow:inset 0 -6px 14px rgba(20,26,46,.05);pointer-events:none}
.stat:hover{transform:translateY(-5px);box-shadow:var(--shadow-lg)}
.stat-num{position:relative;display:block;font-family:var(--display);font-size:clamp(34px,8vw,44px);font-weight:700;line-height:1;color:var(--ink);letter-spacing:-.03em}
.stat-txt{position:relative;display:block;font-size:13.5px;color:#333A4D;margin-top:9px;line-height:1.45;font-weight:500}
.trust-src{font-size:12.5px;color:var(--muted);margin-top:14px}
/* how to use it */
.how{display:grid;grid-template-columns:1fr;gap:16px;margin-top:24px}
.how-card{display:flex;flex-direction:column;background:var(--surface);border-radius:28px;padding:14px 14px 20px;border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow);transition:transform .25s ease,box-shadow .25s ease;overflow:hidden}
.how-card:hover{transform:translateY(-4px);box-shadow:var(--shadow-lg)}
.how-media{position:relative;border-radius:20px;overflow:hidden;background:var(--peach);aspect-ratio:5/4}
.how-media img{display:block;width:100%;height:100%;object-fit:cover}
.how-media.demo{display:grid;place-items:center;background:linear-gradient(140deg,#FFE4D2 0%,#FFF4E6 55%,#EEFBC8 100%);padding:16px}
.how-body{padding:16px 6px 0;display:flex;gap:12px;align-items:flex-start}
.how-num{flex:0 0 38px;width:38px;height:38px;border-radius:12px;display:inline-grid;place-items:center;font-family:var(--display);font-weight:700;font-size:16px;background:var(--ink);color:var(--lime);box-shadow:0 10px 18px -10px rgba(20,26,46,.55)}
.how-card:nth-child(2) .how-num{background:var(--cobalt);color:#fff}
.how-card:nth-child(3) .how-num{background:var(--coral);color:#fff}
.how-card:nth-child(4) .how-num{background:var(--lime);color:var(--ink)}
.how-body h3{margin:2px 0 4px;font-size:18px;letter-spacing:-.02em}
.how-body p{margin:0;font-size:14.5px;color:var(--ink-soft)}
.demo-card{display:flex;flex-direction:column;align-items:center;gap:10px;background:#fff;border-radius:20px;padding:20px 22px;box-shadow:var(--shadow);border:1px solid rgba(255,255,255,.95)}
.demo-kicker{font-family:var(--display);font-weight:700;font-size:16px;color:var(--ink)}
.demo-btn{display:inline-block;background:var(--cobalt);color:#fff;font-family:var(--display);font-weight:600;font-size:14px;padding:11px 18px;border-radius:12px;box-shadow:0 12px 22px -10px rgba(43,75,255,.65)}
.demo-meta{font-size:12px;color:var(--muted)}
.demo-opts{display:flex;flex-direction:column;gap:9px;width:min(100%,250px)}
.demo-opt{display:flex;align-items:center;gap:9px;background:#fff;border:1.5px solid rgba(20,26,46,.08);border-radius:13px;padding:11px 13px;font-size:13.5px;font-weight:500;color:var(--ink-soft);box-shadow:var(--shadow-sm)}
.demo-opt i{width:16px;height:16px;border-radius:50%;border:2px solid rgba(20,26,46,.22);flex:0 0 16px}
.demo-opt.on{background:#EEF1FF;border-color:var(--cobalt);color:var(--ink)}
.demo-opt.on i{border-color:var(--cobalt);background:radial-gradient(circle,var(--cobalt) 0 45%,transparent 48%)}
/* result sample */
.result-grid{display:grid;grid-template-columns:1fr;gap:20px;margin-top:24px;align-items:center}
.sample{position:relative;width:100%;max-width:440px;margin:0 auto;background:var(--surface);border-radius:32px;padding:28px 22px 24px;border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow-lg);text-align:center}
.sample-tag{display:inline-block;font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:var(--cobalt);background:#EEF1FF;border-radius:999px;padding:6px 12px}
.gauge{width:186px;height:186px;margin:18px auto 10px;border-radius:50%;display:grid;place-items:center;position:relative;background:#F3E9DE;box-shadow:0 18px 34px -18px rgba(20,26,46,.28)}
.gauge.sample{background:conic-gradient(from -90deg,var(--cobalt) 0 22%,var(--lime) 22% 46%,var(--coral) 46% 66%,#F3E9DE 66% 100%)}
.gauge::before{content:"";position:absolute;inset:18px;border-radius:50%;background:#fff;box-shadow:inset 0 2px 8px rgba(20,26,46,.07)}
.gauge-in{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;line-height:1}
.gauge-score{font-family:var(--display);font-weight:700;font-size:48px;letter-spacing:-.04em;color:var(--ink)}
.gauge-score small{font-size:18px;color:var(--muted);font-weight:600;letter-spacing:0}
.gauge-lbl{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);font-weight:600;margin-top:6px}
.level-pill{display:inline-block;font-family:var(--display);font-weight:700;font-size:16px;padding:7px 16px;border-radius:999px;margin-top:4px;background:var(--lime);color:var(--ink);box-shadow:inset 0 0 0 1px rgba(20,26,46,.08)}
.level-pill.starting{background:var(--coral-soft);color:#8A2F18}
.level-pill.scaling{background:var(--cobalt);color:#fff}
.sample p{font-size:14px;color:var(--ink-soft);margin:12px auto 0;max-width:330px}
.weak{margin-top:16px;display:flex;flex-direction:column;gap:8px}
.weak-item{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:13px;background:#FFF4EE;border:1px solid #FFE1D6;font-size:13.5px;font-weight:500;color:var(--ink);text-align:left}
.weak-item b{flex:0 0 22px;width:22px;height:22px;border-radius:7px;display:inline-grid;place-items:center;font-size:11.5px;color:#fff;background:var(--coral)}
.first-fix{margin-top:8px;display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-radius:14px;background:#EEF1FF;border:1px solid #D7DEFF;font-size:13.5px;color:var(--ink);font-weight:500;text-align:left}
.first-fix b{color:var(--cobalt);font-weight:700;white-space:nowrap}
.points{display:flex;flex-direction:column;gap:14px}
.point{display:flex;gap:14px;align-items:flex-start;background:var(--surface);border-radius:22px;padding:18px;border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow-sm);transition:transform .2s ease,box-shadow .2s ease}
.point:hover{transform:translateY(-3px);box-shadow:var(--shadow)}
.point-ico{flex:0 0 44px;width:44px;height:44px;border-radius:14px;display:grid;place-items:center;font-family:var(--display);font-weight:700;font-size:17px;color:var(--ink)}
.point:nth-child(1) .point-ico{background:var(--lime)}
.point:nth-child(2) .point-ico{background:#E4E9FF;color:var(--cobalt)}
.point:nth-child(3) .point-ico{background:var(--coral-soft);color:#B23A1E}
.point h3{font-size:17px;margin:1px 0 4px;letter-spacing:-.015em}
.point p{margin:0;font-size:14.5px;color:var(--ink-soft)}
/* why it matters */
.why{display:grid;grid-template-columns:1fr;gap:16px;margin-top:24px}
.why-card{border-radius:28px;padding:26px 22px;border:1px solid rgba(255,255,255,.9);box-shadow:var(--shadow)}
.why-card.pain{background:linear-gradient(160deg,#FFE8DF,#FFDCCE)}
.why-card.gain{background:linear-gradient(160deg,#F3FCCB,#E4F7A2)}
.why-card h3{font-size:20px;letter-spacing:-.02em;margin:0 0 14px}
.why-quote{font-family:var(--display);font-size:17px;font-weight:600;line-height:1.4;color:var(--ink);margin:0 0 14px;padding-left:14px;border-left:3px solid var(--coral);letter-spacing:-.01em}
.why-quote:last-child{margin-bottom:0}
.why-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}
.why-list li{display:flex;gap:10px;font-size:15px;font-weight:500;color:var(--ink);line-height:1.45}
.why-list li::before{content:"✓";flex:0 0 22px;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:800;background:var(--ink);color:var(--lime);margin-top:1px}
/* faq */
.faq details{background:var(--surface);border-radius:20px;margin-bottom:12px;border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow-sm);overflow:hidden}
.faq details[open]{box-shadow:var(--shadow)}
.faq summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:18px 20px;font-family:var(--display);font-weight:600;font-size:16.5px;color:var(--ink);letter-spacing:-.01em}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";flex:0 0 28px;width:28px;height:28px;border-radius:50%;background:var(--lime);color:var(--ink);display:grid;place-items:center;font-size:18px;font-weight:600;transition:transform .2s ease}
.faq details[open] summary::after{transform:rotate(45deg)}
.faq p{padding:0 20px 18px;margin:0;font-size:15px;color:var(--ink-soft)}
/* cta band */
.cta-band{position:relative;display:grid;grid-template-columns:1fr;gap:22px;align-items:center;padding:30px 22px;border-radius:34px;overflow:hidden;background:linear-gradient(135deg,#EFFCC2 0%,#D9F77C 100%);border:1px solid rgba(255,255,255,.7);box-shadow:0 30px 60px -30px rgba(140,180,40,.55),inset 0 1px 0 rgba(255,255,255,.6)}
.cta-band::before{content:"";position:absolute;width:420px;height:420px;right:-120px;top:-220px;border-radius:50%;background:radial-gradient(closest-side,rgba(255,255,255,.6),transparent 72%);pointer-events:none}
.cta-copy{position:relative;min-width:0}
.cta-band h2{color:var(--ink)}
.cta-band p{color:#374018;font-size:17px;margin:10px 0 0;max-width:480px}
.cta-actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}
.cta-band .btn.secondary{background:#fff;border-color:transparent;box-shadow:var(--shadow-sm)}
.cta-band .btn.secondary:hover{background:#fff;box-shadow:var(--shadow)}
.cta-art{position:relative;justify-self:center;width:min(100%,330px)}
.cta-art img{display:block;width:100%;height:auto;aspect-ratio:1/1;border-radius:26px;border:6px solid #fff;box-shadow:var(--shadow-lg);transform:rotate(2.5deg);background:var(--peach)}
/* footer */
.footer{border-top:1px solid var(--line);padding:36px 0 30px;margin-top:48px;color:var(--muted);font-size:14px}
.footer .cols{display:grid;grid-template-columns:1fr;gap:22px}
.footer h3{font-family:var(--display);font-size:12.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-bottom:10px}
.footer p{font-size:14px;margin:0 0 8px;color:var(--ink-soft)}
.footer a{color:var(--ink-soft);font-weight:500}
.footer a:hover{color:var(--cobalt)}
.footer .links a{display:inline-block;padding:3px 0}
.footer .wordmark{font-family:var(--display);font-weight:700;font-size:18px;color:var(--ink);margin-bottom:8px;display:inline-flex;align-items:center;gap:8px}
.footer .wordmark::before{content:"";width:20px;height:20px;border-radius:7px;background:conic-gradient(from 210deg,var(--cobalt) 0 42%,var(--lime) 42% 74%,var(--coral) 74% 100%)}
.footer .wordmark span{color:var(--cobalt)}
/* test page */
.page-head{padding:36px 0 8px}
.page-head h1{font-size:clamp(36px,5.6vw,56px)}
.page-head p{font-size:17px;color:var(--ink-soft);max-width:640px;margin-top:12px}
.form-shell{margin:18px 0 6px}
.progress-wrap{grid-column:1/-1;position:sticky;top:78px;z-index:40;display:flex;align-items:center;gap:12px;padding:10px 14px;margin:0 0 2px;border-radius:16px;background:rgba(255,255,255,.92);border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow-sm);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.pbar{flex:1;height:12px;border-radius:999px;background:#F3E7DB;overflow:hidden;box-shadow:inset 0 1px 2px rgba(20,26,46,.08)}
.pbar span{display:block;height:100%;width:0%;border-radius:999px;background:linear-gradient(90deg,#2B4BFF 0%,#7A8CFF 35%,#C8F53C 70%,#FF7A59 100%);transition:width .3s ease}
.pcount{font-family:var(--display);font-weight:700;font-size:13px;color:var(--ink);white-space:nowrap;min-width:92px;text-align:right}
#check-form{display:grid;grid-template-columns:1fr;gap:16px}
.qcard{margin:0;padding:20px 18px 18px;border-radius:24px;background:var(--surface);border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow);transition:box-shadow .2s ease}
.qcard:focus-within{box-shadow:var(--shadow-lg),0 0 0 2px rgba(43,75,255,.22)}
.qcard h3{margin:0 0 12px;font-family:var(--display);font-size:18px;line-height:1.32;letter-spacing:-.015em;color:var(--ink);display:flex;gap:12px;align-items:flex-start}
.qnum{flex:0 0 32px;width:32px;height:32px;border-radius:10px;display:inline-grid;place-items:center;font-size:14px;font-weight:700;color:#fff;background:var(--cobalt);box-shadow:0 8px 16px -8px rgba(43,75,255,.7)}
.qcard:nth-child(4n+3) .qnum{background:var(--coral);box-shadow:0 8px 16px -8px rgba(255,122,89,.7)}
.qcard:nth-child(4n+4) .qnum{background:var(--ink);color:var(--lime);box-shadow:0 8px 16px -8px rgba(20,26,46,.6)}
.qcard:nth-child(4n+5) .qnum{background:var(--lime);color:var(--ink);box-shadow:0 8px 16px -8px rgba(160,200,40,.7)}
.opt{display:flex;align-items:center;gap:12px;min-height:56px;padding:13px 15px;margin-top:9px;border-radius:16px;background:#FFF8F2;border:1.5px solid #F1E4D7;cursor:pointer;font-size:15.5px;font-weight:500;color:var(--ink-soft);transition:background .18s ease,border-color .18s ease}
.opt:hover{background:#FFF1E6;border-color:#E7D3C2}
.opt input{flex:0 0 22px;width:22px;height:22px;min-height:0;margin:0;padding:0;appearance:none;-webkit-appearance:none;border-radius:50%;border:2px solid #C9B8A6;background:#fff;display:grid;place-items:center;transition:border-color .18s ease,background .18s ease}
.opt input:checked{border-color:var(--cobalt);background:radial-gradient(circle,var(--cobalt) 0 42%,#fff 46% 100%)}
.opt:has(input:checked){background:#EEF1FF;border-color:var(--cobalt);color:var(--ink);box-shadow:0 10px 20px -14px rgba(43,75,255,.55)}
.opt:has(input:focus-visible){outline:3px solid var(--cobalt);outline-offset:2px}
.submit-bar{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-top:6px;padding:20px;border-radius:24px;background:var(--surface);border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow)}
.submit-bar .hint{margin:0;font-size:14px;color:var(--ink-soft)}
#msg{margin-top:12px;font-size:14px;color:#C43A1C;font-weight:500}
/* result page */
.result-stage{padding:30px 0 16px;display:flex;flex-direction:column;align-items:center;gap:20px}
.result-card{position:relative;width:min(100%,560px);margin:0 auto;padding:34px 24px 30px;border-radius:34px;text-align:center;background:var(--surface);border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow-lg)}
.result-card .gauge{width:206px;height:206px;margin:20px auto 14px}
.result-card .gauge::before{inset:20px}
.result-card p{max-width:430px;margin:12px auto 0;font-size:15.5px;color:var(--ink-soft)}
.result-card .weak{max-width:360px;margin-left:auto;margin-right:auto}
.btn-row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:22px}
.share-card{width:min(100%,560px);padding:20px 22px;border-radius:24px;background:var(--surface);border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow-sm)}
.share-card h2{font-size:17px;font-family:var(--display);margin:0 0 4px}
.share-card p{font-size:13.5px;color:var(--ink-soft);margin:0 0 10px}
/* plan page */
.plan-head{text-align:center;padding:38px 0 4px}
.plan-head .lead{margin-left:auto;margin-right:auto}
.plan-wrap{display:flex;justify-content:center;padding-top:10px}
.plan-card{position:relative;width:min(100%,620px);padding:32px 26px;border-radius:34px;background:var(--surface);border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow-lg);overflow:hidden}
.plan-card::before{content:"";position:absolute;right:-60px;top:-60px;width:220px;height:220px;border-radius:50%;background:radial-gradient(closest-side,rgba(200,245,60,.5),transparent 72%);pointer-events:none}
.plan-top{position:relative;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.plan-tag{display:inline-block;font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:var(--ink);background:var(--lime);border-radius:999px;padding:6px 12px}
.plan-top .plan-once{font-size:13px;color:var(--muted);font-weight:500}
.price{position:relative;font-family:var(--display);font-size:clamp(56px,12vw,76px);font-weight:700;line-height:1;letter-spacing:-.04em;color:var(--ink);margin:16px 0 6px}
.price small{font-size:17px;font-weight:600;color:var(--muted);letter-spacing:0}
.plan-includes{position:relative;list-style:none;padding:0;margin:20px 0 0;display:flex;flex-direction:column;gap:12px;text-align:left}
.plan-includes li{display:flex;gap:12px;align-items:flex-start;font-size:15.5px;color:var(--ink);font-weight:600}
.plan-includes li::before{content:"✓";flex:0 0 24px;width:24px;height:24px;border-radius:50%;background:var(--lime);color:var(--ink);display:grid;place-items:center;font-size:12px;font-weight:800;margin-top:1px}
.plan-includes li span{display:block;font-weight:400;font-size:14px;color:var(--ink-soft);margin-top:2px}
.plan-cta{position:relative;margin-top:26px}
.plan-cta .btn{width:100%;min-height:58px;font-size:17px}
.plan-note{margin-top:12px;font-size:13px;color:var(--muted);text-align:center}
.plan-fallback{padding:18px;border-radius:20px;background:#FFF8F2;border:1.5px dashed #EAD6C4}
.plan-back{margin-top:18px;text-align:center}
/* admin */
.admin-gate{max-width:470px;margin:48px auto;padding:30px 26px;border-radius:30px;background:var(--surface);border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow-lg)}
.admin-card{margin-top:18px;padding:22px;border-radius:24px;background:var(--surface);border:1px solid rgba(255,255,255,.95);box-shadow:var(--shadow);overflow-x:auto}
.admin-card h2{font-size:19px;font-family:var(--display)}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th,td{padding:10px 8px;border-bottom:1px solid #F1E6DA;text-align:left;white-space:nowrap}
th{color:var(--muted);font-weight:600}
input,select,textarea{width:100%;padding:12px 14px;border-radius:14px;border:1.5px solid #E8DACB;background:#FFFDFB;color:var(--ink);font-size:15px;min-height:48px;font-family:var(--body)}
input:focus,select:focus,textarea:focus{border-color:var(--cobalt);box-shadow:0 0 0 4px rgba(43,75,255,.16);outline:none}
label{display:block;margin:12px 0 6px;font-size:13.5px;color:var(--ink-soft);font-weight:500}
.reveal{opacity:0;transform:translateY(22px);transition:opacity .7s cubic-bezier(.22,.8,.28,1),transform .7s cubic-bezier(.22,.8,.28,1)}
.reveal.in{opacity:1;transform:none}
.stats .reveal:nth-child(2),.how .reveal:nth-child(2),.points .reveal:nth-child(2){transition-delay:.08s}
.stats .reveal:nth-child(3),.how .reveal:nth-child(3),.points .reveal:nth-child(3){transition-delay:.16s}
.stats .reveal:nth-child(4),.how .reveal:nth-child(4){transition-delay:.24s}
@media (min-width:680px){
.stats{grid-template-columns:repeat(4,1fr)}
.footer .cols{grid-template-columns:1.3fr 1fr 1fr}
.result-grid{grid-template-columns:1fr 1fr;gap:28px}
.why{grid-template-columns:1fr 1fr}
.cta-art{width:min(100%,360px)}
}
@media (min-width:860px){
.how{grid-template-columns:repeat(2,1fr)}
#check-form{grid-template-columns:repeat(2,1fr)}
}
@media (min-width:960px){
.hero{grid-template-columns:1.02fr .98fr;gap:34px;padding:52px 0 58px}
.section{padding:56px 0}
.cta-band{grid-template-columns:1.08fr .92fr;padding:46px 44px}
}
@media (min-width:1080px){
.how{grid-template-columns:repeat(4,1fr)}
}
@media (max-width:700px){
.section{padding:34px 0}
.hero{padding:26px 0 22px;gap:12px}
.hero-art{padding:16px 6px 10px}
.badge{font-size:11.5px;padding:8px 10px}
.show-desktop{display:none}
}
@media (max-width:620px){
.nav-opt{display:none!important}
.nav{padding:7px 7px 7px 12px;gap:6px}
.navlinks{font-size:13px}
.navlinks a{padding:8px 9px}
.navlinks a.nav-cta{padding:8px 12px}
.result-card{padding:28px 18px 24px}
.cta-band{padding:26px 18px;border-radius:28px}
.plan-card{padding:26px 20px}
.page-head{padding:26px 0 4px}
}
@media (max-width:430px){
.nav .wordmark{font-size:13px;gap:6px}
.nav .wordmark::before{width:20px;height:20px;flex-basis:20px}
.navlinks{font-size:12px}
.navlinks a{padding:8px 7px}
.navlinks a.nav-cta{padding:8px 10px}
.badge.b-left{top:6%}
.badge.b-right{bottom:6%}
.gauge{width:164px;height:164px}
.gauge-score{font-size:42px}
.result-card .gauge{width:180px;height:180px}
.pcount{min-width:84px;font-size:12px}
}
@media (max-width:359px){
.nav .wordmark{font-size:12px;gap:6px}
.nav .wordmark::before{width:19px;height:19px;flex-basis:19px}
.navlinks a:not(.nav-cta){display:none}
.navlinks a.nav-cta{padding:8px 11px}
}
@media (prefers-reduced-motion: reduce){
html{scroll-behavior:auto}
*,*::before,*::after{animation-duration:.001ms !important;animation-iteration-count:1 !important;transition-duration:.001ms !important}
.reveal{opacity:1;transform:none}
.hero-tilt{transition:none}
.hero-float,.badge{animation:none !important}
.btn:hover,.stat:hover,.how-card:hover,.point:hover{transform:none}
.pbar span{transition:none}
}
`;

const QUESTIONS = [
  { id: 1, text: "How clearly defined is your ideal customer profile?", opts: ["Not defined", "Somewhat defined", "Clearly defined", "Documented & tested"], short: "Ideal customer", tip: "Write one sentence that describes your best customer, and use it in your next post." },
  { id: 2, text: "How consistent is your lead generation?", opts: ["Rare / ad hoc", "Occasional", "Regular", "Predictable weekly"], short: "Lead generation", tip: "Pick one simple way to get leads every week, and put it on your calendar." },
  { id: 3, text: "How personalized is your outreach?", opts: ["Generic templates", "Light personalization", "Tailored per segment", "One-to-one personalized"], short: "Personalization", tip: "Add one personal line to your next 10 outreach messages." },
  { id: 4, text: "How do you track pipeline health?", opts: ["No tracking", "Spreadsheet", "CRM basic", "CRM + metrics"], short: "Pipeline tracking", tip: "List every open lead in one place and update it once a week." },
  { id: 5, text: "How fast do you follow up on new leads?", opts: ["> 1 week", "3-7 days", "1-2 days", "Same day"], short: "Follow-up speed", tip: "Reply to every new lead the same day, even with a short message." },
  { id: 6, text: "How aligned are sales and marketing?", opts: ["Not aligned", "Informal", "Regular syncs", "Shared goals & data"], short: "Sales–marketing alignment", tip: "Hold a 15-minute weekly talk between sales and marketing." },
  { id: 7, text: "How do you measure growth ROI?", opts: ["Not measured", "Basic revenue", "CAC/LTV", "Full funnel attribution"], short: "ROI tracking", tip: "Ask each new customer how they found you, and write it down for 30 days." }
];

function levelFor(score) {
  if (score <= 7) return { key: "starting", label: "Starting out", desc: "You have a foundation to build. Focus on defining your ideal customer and consistent lead flow." };
  if (score <= 14) return { key: "growing", label: "Growing", desc: "You have momentum. Improve personalization and follow-up speed to convert more." };
  return { key: "scaling", label: "Scaling", desc: "You operate like a growth engine. Optimize attribution and alignment to scale further." };
}

function pageShell(title, body, head = "", bodyClass = "") {
  return `<!doctype html><html lang="en"><head><script>document.documentElement.classList.add('js');</script>
<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-PG2P9CNC"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}</script>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#FFF3E8">
<title>${title} — Business Growth Check</title>
<meta name="description" content="Business Growth Check: 7 questions to score your growth readiness.">
${head}<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600..800&family=Inter:wght@400..700&display=swap" rel="stylesheet">
<style>${CSS}${CSS_R3}${CSS_TEXTURES}</style></head><body class="${bodyClass}"><noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-PG2P9CNC" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript><div class="wrap">${body}</div>
<script>
(function(){
  var rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var reveals = Array.prototype.slice.call(document.querySelectorAll('.reveal'));
  function showAll(){ reveals.forEach(function(e){ e.classList.add('in'); }); }
  if (rm || !('IntersectionObserver' in window)) { showAll(); }
  else {
    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(e){ if(e.isIntersecting){ e.target.classList.add('in'); io.unobserve(e.target); } });
    },{threshold:0.08,rootMargin:'0px 0px -4% 0px'});
    reveals.forEach(function(e){ io.observe(e); });
  }
  function count(el){
    if (el.getAttribute('data-done')) return;
    el.setAttribute('data-done','1');
    var to = Number(el.getAttribute('data-count')) || 0;
    if (rm || !to || !window.requestAnimationFrame) { el.textContent = String(to); return; }
    var dur = 1300, t0 = 0;
    function tick(ts){
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur);
      el.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
  window.__countUp = function(root){
    Array.prototype.slice.call((root || document).querySelectorAll('[data-count]')).forEach(count);
  };
  if (!rm && 'IntersectionObserver' in window) {
    var cio = new IntersectionObserver(function(entries){
      entries.forEach(function(e){ if (e.isIntersecting) { count(e.target); cio.unobserve(e.target); } });
    },{threshold:0.5});
    Array.prototype.slice.call(document.querySelectorAll('[data-count]')).forEach(function(e){ cio.observe(e); });
  }
  var mini = document.getElementById('mini');
  if (mini) {
    var mfill = document.getElementById('mini-fill'), mbar = document.getElementById('mini-bar'), mstep = document.getElementById('mini-step');
    var mbody = document.getElementById('mini-body'), mres = document.getElementById('mini-result'), mreset = document.getElementById('mini-reset'), mlive = document.getElementById('mini-live');
    var mopts = Array.prototype.slice.call(mini.querySelectorAll('.mopt'));
    mopts.forEach(function(b){
      b.addEventListener('click', function(){
        if (mini.getAttribute('data-state') === 'done') return;
        mini.setAttribute('data-state','done');
        mopts.forEach(function(x){ x.disabled = true; x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        mfill.style.width = '100%'; mbar.setAttribute('aria-valuenow','7'); mstep.textContent = 'Sample ready';
        function reveal(){
          mbody.hidden = true; mres.hidden = false;
          requestAnimationFrame(function(){ mres.classList.add('show'); });
          mreset.hidden = false;
          window.__countUp(mres);
          if (mlive) mlive.textContent = 'Sample score: 14 out of 21. Level: Growing.';
        }
        if (rm) reveal(); else setTimeout(reveal, 280);
      });
    });
    mreset.addEventListener('click', function(){
      mini.setAttribute('data-state','idle');
      mres.hidden = true; mres.classList.remove('show');
      var n = mres.querySelector('[data-count]');
      if (n) { n.removeAttribute('data-done'); n.textContent = n.getAttribute('data-count'); }
      mbody.hidden = false; mreset.hidden = true;
      mopts.forEach(function(x){ x.disabled = false; x.classList.remove('on'); x.removeAttribute('aria-pressed'); });
      mfill.style.width = '0%'; mbar.setAttribute('aria-valuenow','0'); mstep.textContent = 'Question 1 of 7';
      if (mlive) mlive.textContent = '';
    });
  }
  var sc = document.getElementById('sticky-cta');
  if (sc) {
    var foot = document.querySelector('.footer'), footOn = false, sTick = false;
    function syncSC(){
      sTick = false;
      var y = window.pageYOffset || document.documentElement.scrollTop || 0;
      sc.classList.toggle('show', y > 260 && !footOn);
    }
    function onSC(){ if (!sTick) { sTick = true; requestAnimationFrame(syncSC); } }
    if ('IntersectionObserver' in window && foot) {
      new IntersectionObserver(function(en){ footOn = en[0].isIntersecting; syncSC(); },{threshold:0.05}).observe(foot);
    }
    window.addEventListener('scroll', onSC, {passive:true});
    syncSC();
  }
  if (!rm) {
    document.querySelectorAll('[data-tilt]').forEach(function(el){
      var max = Number(el.getAttribute('data-tilt')) || 8;
      function set(x,y){
        var r = el.getBoundingClientRect();
        if (!r.width || !r.height) return;
        var px = (x - r.left) / r.width - 0.5;
        var py = (y - r.top) / r.height - 0.5;
        el.style.setProperty('--ry', (px * 2 * max).toFixed(2) + 'deg');
        el.style.setProperty('--rx', (-py * 2 * max).toFixed(2) + 'deg');
      }
      function reset(){ el.classList.remove('tilting'); el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); }
      el.addEventListener('pointermove', function(e){ if (e.pointerType === 'touch') return; set(e.clientX, e.clientY); el.classList.add('tilting'); });
      el.addEventListener('pointerleave', reset);
      el.addEventListener('touchmove', function(e){ var t = e.touches[0]; if (t) { set(t.clientX, t.clientY); el.classList.add('tilting'); } }, {passive:true});
      el.addEventListener('touchend', reset, {passive:true});
      el.addEventListener('touchcancel', reset, {passive:true});
    });
  }
})();
</script></body></html>`;
}

function nav() {
  return `<nav class="nav"><a class="wordmark" href="/">Business Growth <span>Check</span></a><div class="navlinks"><a class="nav-opt" href="/#how">How it works</a><a class="nav-opt" href="/#result">Result</a><a class="nav-opt" href="/#faq">FAQ</a><a href="/plan">Plan</a><a href="/test" class="nav-cta">Start free</a></div></nav>`;
}

function footer() {
  return `<footer class="footer"><div class="cols"><div><div class="wordmark">Business Growth <span>Check</span></div><p>Score your growth readiness in one minute.</p></div><div><h3>Pages</h3><p class="links"><a href="/">Home</a><br><a href="/test">7-question check</a><br><a href="/plan">$49 plan</a><br><a href="/admin">Admin</a></p></div><div><h3>Contact</h3><p><a href="mailto:support@growyourbusiness.store">support@growyourbusiness.store</a></p><p style="font-size:12.5px;color:var(--muted)">© 2026 Business Growth Check</p></div></div></footer>`;
}

function homePage() {
  return pageShell("Home", `
    ${nav()}
    <section class="hero">
      <div class="hero-bg" aria-hidden="true"><span class="blob b1"></span><span class="blob b2"></span><span class="blob b3"></span><span class="blob b4"></span></div>
      <div class="hero-copy">
        <span class="eyebrow">Growth readiness check</span>
        <h1>Find out how ready your business is to <span class="hl">grow.</span></h1>
        <p class="lead">Seven simple questions. One clear score out of 21. You see your growth level, your three weakest spots, and the one thing to fix first.</p>
        <div class="cta-row">
          <a class="btn" href="/test">Start the 7-question check${ICON.arrow}</a>
          <a class="btn secondary" href="/plan">See the $49 plan</a>
        </div>
        <div class="micro"><span><i class="tick">${ICON.check}</i>7 questions</span><span><i class="tick">${ICON.check}</i>about 1 minute</span><span><i class="tick">${ICON.check}</i>no account needed</span></div>
      </div>
      <div class="hero-stage">
        <span class="hero-glow" aria-hidden="true"></span>
        <img class="hero-clay" src="/assets/hero.webp" width="900" height="900" alt="Clay 3D illustration of a small shop next to a phone with a rising bar chart" fetchpriority="high" decoding="async">
        <div class="mini" id="mini" data-state="idle">
          <div class="mini-top"><span class="mini-tag">${ICON.spark}Live sample</span><span class="mini-step" id="mini-step">Question 1 of 7</span></div>
          <div class="mini-bar" id="mini-bar" role="progressbar" aria-label="Sample check progress" aria-valuemin="0" aria-valuemax="7" aria-valuenow="0"><span id="mini-fill"></span></div>
          <div class="mini-body" id="mini-body">
            <h2 class="mini-q">Do you reply to every new lead within an hour?</h2>
            <div class="mini-opts" role="group" aria-label="Pick an answer">
              <button type="button" class="mopt" data-v="3">Yes, every time</button>
              <button type="button" class="mopt" data-v="2">Most of the time</button>
              <button type="button" class="mopt" data-v="1">Not yet</button>
            </div>
            <p class="mini-hint">Tap an answer. See how the score works.</p>
          </div>
          <div class="mini-result" id="mini-result" hidden>
            <div class="mini-ring"><div class="ring-in"><span class="ring-score"><span data-count="14">14</span><small>/21</small></span><span class="ring-lbl">Sample score</span></div></div>
            <div class="mini-res-copy">
              <div class="level-pill growing">Growing</div>
              <p>One answer moves your score. The full check has 7 questions and shows your 3 weak spots.</p>
              <a class="mini-link" href="/test">Start the real check${ICON.arrow}</a>
            </div>
          </div>
          <p class="sr" id="mini-live" role="status" aria-live="polite"></p>
          <button class="mini-reset" id="mini-reset" type="button" hidden>Try again</button>
        </div>
      </div>
    </section>

    <section class="section" aria-labelledby="stats-h">
      <div class="sec-head reveal">
        <span class="eyebrow">The cost of small gaps</span>
        <h2 id="stats-h">Small gaps add up.</h2>
      </div>
      <div class="stats">
        <div class="stat reveal"><span class="stat-ico">${ICON.star}</span><span class="stat-num"><span data-count="47">47</span>%</span><span class="stat-txt">ignore a business with fewer than 20 reviews</span></div>
        <div class="stat reveal"><span class="stat-ico">${ICON.clock}</span><span class="stat-num"><span data-count="62">62</span>%</span><span class="stat-txt">of after-hours requests wait until the next day</span></div>
        <div class="stat reveal"><span class="stat-ico">${ICON.repeat}</span><span class="stat-num"><span data-count="48">48</span>%</span><span class="stat-txt">do not follow up with new leads</span></div>
        <div class="stat reveal"><span class="stat-ico">${ICON.wand}</span><span class="stat-num"><span data-count="28">28</span>%</span><span class="stat-txt">find marketing too complex to run</span></div>
      </div>
      <p class="trust-src">Source: market data. These figures describe general market behavior, not our customers or our sales.</p>
    </section>

    <section class="band band-navy" id="result" aria-labelledby="result-h">
      <div class="sec-head reveal">
        <span class="eyebrow">What your result shows</span>
        <h2 id="result-h">One card. Three clear answers.</h2>
        <p>Take the check, then open a result like this one.</p>
      </div>
      <div class="result-grid">
        <div class="sample glass reveal" role="img" aria-label="Sample result card: score 14 out of 21, level Growing, three weak spots and a first fix">
          <span class="sample-tag">Your growth score</span>
          <div class="gauge navy"><div class="ring-in"><span class="ring-score"><span data-count="14">14</span><small>/21</small></span><span class="ring-lbl">Your score</span></div></div>
          <div class="level-pill growing">Growing</div>
          <p>You have momentum. Fix follow-up and tracking to turn more leads into customers.</p>
          <div class="weak">
            <span class="weak-item"><b>1</b>Follow-up speed</span>
            <span class="weak-item"><b>2</b>ROI tracking</span>
            <span class="weak-item"><b>3</b>Sales &amp; marketing alignment</span>
          </div>
          <div class="first-fix"><b>First fix:</b><span>Reply to every new lead the same day.</span></div>
        </div>
        <div class="points">
          <div class="point glass reveal"><span class="point-ico">${ICON.gauge}</span><div><h3>A score out of 21</h3><p>One number that shows how ready your business is to grow today. Take the check again later and track it.</p></div></div>
          <div class="point glass reveal"><span class="point-ico">${ICON.layers}</span><div><h3>Your growth level</h3><p>Starting out (0–7), Growing (8–14), or Scaling (15–21), with a short explanation in plain words.</p></div></div>
          <div class="point glass reveal"><span class="point-ico">${ICON.target}</span><div><h3>3 weak spots + your first fix</h3><p>Your three lowest answers and the one step to take first. No long report, no jargon.</p></div></div>
        </div>
      </div>
    </section>

    <section class="section" id="how" aria-labelledby="how-h">
      <div class="sec-head reveal">
        <span class="eyebrow">How to use it</span>
        <h2 id="how-h">Four easy steps. No tech skills needed.</h2>
        <p>If you run a shop, a salon, or a small office, this takes one minute and asks nothing you do not already know.</p>
      </div>
      <div class="how">
        <div class="how-card reveal">
          <div class="how-media"><img src="/assets/step-quiz.webp" width="900" height="900" loading="lazy" decoding="async" alt="Clay 3D phone showing quiz answer cards with a coral check mark badge"></div>
          <div class="how-body"><span class="how-num">1</span><div><h3>Press Start and open the check</h3><p>Tap the blue button on this page. The check opens right away. No sign-up, no card.</p></div></div>
        </div>
        <div class="how-card reveal">
          <div class="how-media demo" aria-hidden="true">
            <div class="demo-card">
              <span class="demo-kicker">Pick the closest answer</span>
              <div class="demo-opts">
                <span class="demo-opt on"><i class="dot">${ICON.check}</i>Yes, every week</span>
                <span class="demo-opt"><i class="dot"></i>Partly</span>
                <span class="demo-opt"><i class="dot"></i>No, not yet</span>
              </div>
            </div>
          </div>
          <div class="how-body"><span class="how-num">2</span><div><h3>Answer 7 questions</h3><p>Pick the answer that fits best: yes, no, or partly. There are no wrong answers. It takes about a minute.</p></div></div>
        </div>
        <div class="how-card reveal">
          <div class="how-media"><img src="/assets/result-gauge.webp" width="900" height="900" loading="lazy" decoding="async" alt="Clay 3D gauge dial with a lime needle and a coral award ribbon with three stars"></div>
          <div class="how-body"><span class="how-num">3</span><div><h3>See your result</h3><p>Get your score out of 21, your level, and your 3 weakest spots with your first fix.</p></div></div>
        </div>
        <div class="how-card reveal">
          <div class="how-media"><img src="/assets/roadmap.webp" width="900" height="900" loading="lazy" decoding="async" alt="Clay 3D roadmap with three numbered blocks and a rocket lifting off"></div>
          <div class="how-body"><span class="how-num">4</span><div><h3>Open your plan</h3><p>See what to fix first this week. Share your result, or get the full $49 plan.</p></div></div>
        </div>
      </div>
    </section>

    <section class="section" aria-labelledby="why-h">
      <div class="sec-head reveal">
        <span class="eyebrow">Why it matters</span>
        <h2 id="why-h">You feel the gaps. Now see where they are.</h2>
      </div>
      <div class="why">
        <div class="why-card pain reveal">
          <h3>In your words</h3>
          <p class="why-quote">“People message us at night. By morning, they booked somewhere else.”</p>
          <p class="why-quote">“I pay for ads, but I can't tell what brings me customers.”</p>
          <p class="why-quote">“Some weeks are full. Some are empty. I don't know why.”</p>
          <p class="why-quote">“I don't have time for a complicated marketing course.”</p>
        </div>
        <div class="why-card gain reveal">
          <h3>After the check</h3>
          <ul class="why-list">
            <li><i class="tick dark">${ICON.check}</i>You know your score out of 21 and what it means.</li>
            <li><i class="tick dark">${ICON.check}</i>You see the 3 weak spots that cost you customers.</li>
            <li><i class="tick dark">${ICON.check}</i>You get one clear first fix for this week.</li>
            <li><i class="tick dark">${ICON.check}</i>You can share the result with your partner or team.</li>
          </ul>
        </div>
      </div>
    </section>

    <section class="band band-coral" aria-labelledby="say-h">
      <div class="sec-head center reveal">
        <span class="eyebrow">Example quotes</span>
        <h2 id="say-h">What owners might say</h2>
        <p>These are illustrative examples, not real customer quotes.</p>
      </div>
      <div class="quotes">
        <figure class="quote-card reveal">${ICON.quote}
          <blockquote>“I ran the check between clients. The first fix took ten minutes: a same-day reply to every message. Two new bookings came in that week.”</blockquote>
          <figcaption><span class="avatar">E</span><span><b>Illustrative example</b><small>Not a real customer</small></span></figcaption>
        </figure>
        <figure class="quote-card reveal">${ICON.quote}
          <blockquote>“I thought ads were the problem. The weak spots showed me it was follow-up. Now every new lead gets an answer the same day.”</blockquote>
          <figcaption><span class="avatar av-b">E</span><span><b>Illustrative example</b><small>Not a real customer</small></span></figcaption>
        </figure>
        <figure class="quote-card reveal">${ICON.quote}
          <blockquote>“One number out of 21 made it easy to talk to my partner. We picked one thing to fix and stopped guessing.”</blockquote>
          <figcaption><span class="avatar av-c">E</span><span><b>Illustrative example</b><small>Not a real customer</small></span></figcaption>
        </figure>
      </div>
      <p class="quotes-note">Illustrative examples only. Not real customer quotes.</p>
    </section>

    <section class="section" id="faq" aria-labelledby="faq-h">
      <div class="sec-head reveal">
        <span class="eyebrow">FAQ</span>
        <h2 id="faq-h">Good to know.</h2>
      </div>
      <div class="faq">
        <details><summary>How long does the check take?</summary><p>About one minute. There are 7 questions, each with a simple choice, and no account is needed.</p></details>
        <details><summary>Is my data stored?</summary><p>We store your answers, score and level only to build your result link. No account and no email needed.</p></details>
        <details><summary>What is the $49 plan?</summary><p>A one-time payment for a personalized growth roadmap, priority email support, and growth templates. No auto-renew.</p></details>
        <details><summary>Do I need an account or a card to start?</summary><p>No. The check is free and open. You only pay if you choose the $49 plan.</p></details>
      </div>
    </section>

    <section class="band band-lime" aria-labelledby="cta-h">
      <div class="cta-band">
        <div class="cta-copy">
          <span class="eyebrow">Ready when you are</span>
          <h2 id="cta-h">Ready to see where your business can grow?</h2>
          <p>Start now. Seven questions, one minute, and one clear first step.</p>
          <div class="cta-actions">
            <a class="btn" href="/test">Start the 7-question check${ICON.arrow}</a>
            <a class="btn secondary" href="/plan">See the $49 plan</a>
          </div>
        </div>
        <div class="cta-art">
          <img src="/assets/roadmap.webp" width="900" height="900" loading="lazy" decoding="async" alt="Clay 3D roadmap with three numbered blocks and a rocket lifting off toward a flag">
        </div>
      </div>
    </section>
    <div class="sticky-cta" id="sticky-cta" role="region" aria-label="Start the free check">
      <div class="sc-txt">Free check · 1 min<small>7 questions · no account</small></div>
      <a class="btn" href="/test">Start free${ICON.arrow}</a>
    </div>
    ${footer()}
  `, `<link rel="preload" as="image" href="/assets/hero.webp" type="image/webp" fetchpriority="high">`, "home");
}

function testPage() {
  const qs = QUESTIONS.map(q => `
    <div class="qcard"><h3><span class="qnum">${q.id}</span><span>${q.text}</span></h3>
    ${q.opts.map((o, i) => `<label class="opt"><input type="radio" name="q${q.id}" value="${i}"> <span>${o}</span></label>`).join("")}
    </div>`).join("");
  return pageShell("7-Question Check", `
    ${nav()}
    <section class="page-head reveal">
      <span class="eyebrow">Growth check</span>
      <h1>7-Question <span class="hl">Growth Check</span></h1>
      <p>Answer all 7 questions. Pick the choice that fits your business best: yes, partly, or no. It takes about a minute.</p>
    </section>
    <section class="form-shell">
      <form id="check-form" novalidate>
        <div class="progress-wrap">
          <div class="pbar" id="pbar" role="progressbar" aria-label="Questions answered" aria-valuemin="0" aria-valuemax="7" aria-valuenow="0"><span id="pfill"></span></div>
          <span class="pcount" id="pcount">0 of 7 answered</span>
        </div>
        ${qs}
        <div class="submit-bar">
          <p class="hint">All 7 answers are needed for a clear score.</p>
          <button class="btn" type="submit">Get my result${ICON.arrow}</button>
        </div>
      </form>
      <div id="msg" role="status" aria-live="polite"></div>
    </section>
    ${footer()}
    <script>
    (function(){
      var form = document.getElementById('check-form');
      var fill = document.getElementById('pfill'), bar = document.getElementById('pbar'), cnt = document.getElementById('pcount'), msg = document.getElementById('msg');
      function update(){
        var n = 0;
        for (var i = 1; i <= 7; i++) { if (form.querySelector('input[name="q' + i + '"]:checked')) n++; }
        fill.style.width = (n / 7 * 100) + '%';
        bar.setAttribute('aria-valuenow', String(n));
        cnt.textContent = n + ' of 7 answered';
        form.querySelectorAll('.opt').forEach(function(l){ l.classList.toggle('picked', !!l.querySelector('input:checked')); });
      }
      form.addEventListener('change', update);
      form.addEventListener('submit', async function(e){
        e.preventDefault();
        var fd = new FormData(form), answers = [];
        for (var i = 1; i <= 7; i++) {
          var v = fd.get('q' + i);
          if (v === null) {
            msg.textContent = 'Please answer question ' + i + ' first.';
            var el = form.querySelector('input[name="q' + i + '"]');
            if (el) {
              var card = el.closest('.qcard');
              if (card) card.scrollIntoView({block:'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
              el.focus({preventScroll:true});
            }
            return;
          }
          answers.push(Number(v));
        }
        msg.textContent = '';
        var btn = form.querySelector('button[type="submit"]');
        if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
        try {
          var res = await fetch('/api/submit', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({answers: answers}) });
          var data = await res.json();
          if (data.id) { window.location.href = '/result?id=' + data.id; return; }
          msg.textContent = data.error || 'Something went wrong. Please try again.';
        } catch (err) {
          msg.textContent = 'Connection problem. Please try again.';
        }
        if (btn) { btn.disabled = false; btn.textContent = 'Get my result'; }
      });
    })();
    </script>
  `);
}

function resultPage() {
  return pageShell("Result", `
    ${nav()}
    <section>
      <div id="wrap"><p class="muted" style="padding:48px 0;text-align:center">Loading your result…</p></div>
    </section>
    ${footer()}
    <script>
    (function(){
      var params = new URLSearchParams(location.search);
      var id = params.get('id');
      var score = params.get('score');
      var level = params.get('level');
      var labels = {starting:'Starting out', growing:'Growing', scaling:'Scaling'};
      var descs = {
        starting:'You have a foundation to build. Focus on your ideal customer and a steady flow of leads.',
        growing:'You have momentum. Improve follow-up speed and tracking to turn more leads into customers.',
        scaling:'You operate like a growth engine. Sharpen tracking and alignment to scale further.'
      };
      var TIPS = [
        {short:'Ideal customer', tip:'Write one sentence that describes your best customer, and use it in your next post.'},
        {short:'Lead generation', tip:'Pick one simple way to get leads every week, and put it on your calendar.'},
        {short:'Personalization', tip:'Add one personal line to your next 10 outreach messages.'},
        {short:'Pipeline tracking', tip:'List every open lead in one place and update it once a week.'},
        {short:'Follow-up speed', tip:'Reply to every new lead the same day, even with a short message.'},
        {short:'Sales–marketing alignment', tip:'Hold a 15-minute weekly talk between sales and marketing.'},
        {short:'ROI tracking', tip:'Ask each new customer how they found you, and write it down for 30 days.'}
      ];
      function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
      function weakHtml(answers){
        if (!Array.isArray(answers) || answers.length !== 7) return '';
        var idx = answers.map(function(v, i){ return {i:i, v:Number(v) || 0}; })
          .sort(function(a, b){ return (a.v - b.v) || (a.i - b.i); }).slice(0, 3);
        var items = idx.map(function(o, k){ return '<span class="weak-item"><b>' + (k + 1) + '</b>' + esc(TIPS[o.i].short) + '</span>'; }).join('');
        return '<div class="weak">' + items + '</div><div class="first-fix"><b>First fix:</b><span>' + esc(TIPS[idx[0].i].tip) + '</span></div>';
      }
      function render(r){
        var lvl = r.level || 'starting';
        var s = Number(r.score) || 0;
        if (!(s >= 0 && s <= 21)) s = 0;
        var p = Math.round(s / 21 * 100);
        var c1 = (p * 0.34).toFixed(1), c2 = (p * 0.68).toFixed(1);
        var bg = 'conic-gradient(from -90deg,#2B4BFF 0 ' + c1 + '%,#C8F53C ' + c1 + '% ' + c2 + '%,#FF7A59 ' + c2 + '% ' + p + '%,#F3E9DE ' + p + '% 100%)';
        var wrap = document.getElementById('wrap');
        wrap.innerHTML = '<div class="result-stage">' +
          '<div class="result-card">' +
            '<span class="sample-tag">Your growth score</span>' +
            '<div class="gauge" style="background:' + bg + '"><div class="ring-in"><span class="ring-score"><span data-count="' + s + '">' + s + '</span><small>/21</small></span><span class="ring-lbl">out of 21</span></div></div>' +
            '<div class="level-pill ' + esc(lvl) + '">' + esc(labels[lvl] || lvl) + '</div>' +
            '<p>' + esc(descs[lvl] || '') + '</p>' +
            weakHtml(r.answers) +
            '<div class="btn-row">' +
              '<button class="btn" id="share-btn" type="button">Share result</button>' +
              '<a class="btn secondary" href="/plan">See the $49 plan</a>' +
            '</div>' +
          '</div>' +
          '<div class="share-card">' +
            '<h2>Shareable link</h2>' +
            '<p>Send this link to your partner or team.</p>' +
            '<input id="link" readonly value="' + esc(location.href) + '" aria-label="Result link">' +
            '<div class="btn-row" style="margin-top:12px">' +
              '<button class="btn secondary" id="copy-btn" type="button">Copy link</button>' +
              '<a class="btn secondary" href="/test">Take the check again</a>' +
            '</div>' +
          '</div>' +
        '</div>';
        var shareBtn = document.getElementById('share-btn'), copyBtn = document.getElementById('copy-btn'), linkEl = document.getElementById('link');
        function copy(){
          var done = function(){ copyBtn.textContent = 'Copied!'; setTimeout(function(){ copyBtn.textContent = 'Copy link'; }, 1800); };
          if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(location.href).then(done, function(){ linkEl.select(); }); }
          else { linkEl.select(); try { document.execCommand('copy'); done(); } catch (e) {} }
        }
        if (copyBtn) copyBtn.addEventListener('click', copy);
        if (shareBtn) shareBtn.addEventListener('click', async function(){
          var text = 'I scored ' + s + '/21 (' + (labels[lvl] || lvl) + ') on the Business Growth Check';
          if (navigator.share) { try { await navigator.share({title:'My Business Growth Check', text:text, url:location.href}); } catch (e) {} }
          else { copy(); }
        });
        if (window.__countUp) window.__countUp(wrap);
      }
      if (id) {
        fetch('/api/result/' + encodeURIComponent(id)).then(function(r){ return r.json(); }).then(function(d){
          if (d.error) document.getElementById('wrap').innerHTML = '<p class="muted" style="padding:48px 0;text-align:center">Result not found. <a href="/test">Take the check</a>.</p>';
          else render(d);
        }).catch(function(){ document.getElementById('wrap').innerHTML = '<p class="muted" style="padding:48px 0;text-align:center">Could not load the result. <a href="/test">Take the check</a>.</p>'; });
      } else if (score !== null) {
        render({score: Number(score), level: level || 'starting'});
      } else {
        document.getElementById('wrap').innerHTML = '<p class="muted" style="padding:48px 0;text-align:center">No result found. <a href="/test">Take the check</a>.</p>';
      }
    })();
    </script>
  `);
}

function planPage(env) {
  const polarUrl = (typeof env?.POLAR_CHECKOUT_URL === "string" && env.POLAR_CHECKOUT_URL.trim()) ? env.POLAR_CHECKOUT_URL.trim() : "";
  const cta = polarUrl
    ? `<a class="btn" href="${polarUrl}" target="_blank" rel="noopener">Get the plan — $49</a><p class="plan-note">Secure checkout by Polar. One-time payment, no auto-renew.</p>`
    : `<div class="plan-fallback"><h3>Plan (saved on request)</h3><p class="muted">Payment link not configured. Submit your email to request the $49 plan; we will save your order.</p>
       <form id="order-form"><label>Email</label><input type="email" name="email" required><div style="margin-top:12px"><button class="btn" type="submit">Request $49 plan</button></div></form>
       <div id="order-msg" class="muted" style="margin-top:12px"></div></div>
       <script>
       document.getElementById('order-form').addEventListener('submit', async (e)=>{
         e.preventDefault();
         const email = e.target.email.value;
         const res = await fetch('/api/order', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({email, plan:'growth-check-49'})});
         const d = await res.json();
         document.getElementById('order-msg').textContent = d.id ? 'Order saved: '+d.id : (d.error||'Error');
       });
       </script>`;
  return pageShell("Plan", `
    ${nav()}
    <section class="plan-head reveal">
      <span class="eyebrow">One-time plan</span>
      <h1>The $49 <span class="hl">growth plan</span></h1>
      <p class="lead">Turn your result into a simple plan: what to fix first, what to do next, and ready-to-use templates. Pay once. No subscription.</p>
    </section>
    <section class="plan-wrap reveal">
      <div class="plan-card">
        <div class="plan-top"><span class="plan-tag">Full plan</span><span class="plan-once">One-time payment</span></div>
        <div class="price">$49 <small>one time</small></div>
        <p style="color:var(--ink-soft);font-size:15.5px;position:relative">No subscription. No auto-renew. Keep the plan and the templates.</p>
        <ul class="plan-includes">
          <li><i class="tick">${ICON.check}</i><div>Personalized growth roadmap<span>Built from your score, level and 3 weakest spots.</span></div></li>
          <li><i class="tick">${ICON.check}</i><div>Priority email support<span>Direct help from our team at support@growyourbusiness.store.</span></div></li>
          <li><i class="tick">${ICON.check}</i><div>Growth templates<span>Ready-to-use messages, review requests and follow-ups.</span></div></li>
        </ul>
        <div class="guarantee">${ICON.shield}<div>One-time payment. No subscription.<span>Pay once. Keep the plan, the roadmap and the templates.</span></div></div>
        <div class="plan-cta">${cta}</div>
        <div class="plan-back"><a class="btn secondary" href="/">Back home</a></div>
      </div>
    </section>
    ${footer()}
  `);
}

function adminPage() {
  return pageShell("Admin", `
    ${nav()}
    <div class="admin-gate">
      <span class="eyebrow">Private area</span>
      <h1 style="font-size:32px">Admin</h1>
      <p class="muted">Enter admin password.</p>
      <form id="admin-form">
        <label>Password</label><input type="password" id="admin-pw" required>
        <div style="margin-top:14px"><button class="btn" type="submit">Connect</button></div>
      </form>
      <div id="admin-msg" class="muted" style="margin-top:12px"></div>
    </div>
    <div id="admin-data" style="display:none">
      <div class="admin-card"><h2>Orders</h2><div id="orders"></div></div>
      <div class="admin-card"><h2>Results</h2><div id="results"></div></div>
    </div>
    ${footer()}
    <script>
    let key = sessionStorage.getItem('admin_key') || '';
    async function load(){
      if(!key) return;
      const r = await fetch('/api/admin/data', {headers:{'x-admin-key': key}});
      if(!r.ok){ document.getElementById('admin-msg').textContent='Invalid password.'; sessionStorage.removeItem('admin_key'); key=''; return; }
      const d = await r.json();
      document.querySelector('.admin-gate').style.display='none';
      document.getElementById('admin-data').style.display='block';
      document.getElementById('orders').innerHTML = table(d.orders, ['id','email','plan','amount_usd','status','created_at']);
      document.getElementById('results').innerHTML = table(d.results, ['id','score','level','created_at']);
    }
    function table(rows, cols){ if(!rows||!rows.length) return '<p class="muted">None</p>'; return '<table><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+cols.map(c=>'<td>'+ (r[c]??'') +'</td>').join('')+'</tr>').join('')+'</tbody></table>'; }
    document.getElementById('admin-form').addEventListener('submit', async (e)=>{
      e.preventDefault();
      key = document.getElementById('admin-pw').value;
      sessionStorage.setItem('admin_key', key);
      await load();
    });
    if(key) load();
    </script>
  `);
}

async function handleApi(request, env, url) {
  try {
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (path === "/api/submit" && method === "POST") {
    let body; try { body = await request.json(); } catch { return json({error:"bad_json"},400); }
    const answers = Array.isArray(body.answers) ? body.answers : [];
    if (answers.length !== 7) return json({error:"need_7_answers"},400);
    const score = answers.reduce((a,b)=>a+Number(b||0),0);
    const lvl = levelFor(score).key;
    const id = uid();

    await withSchema(env, () => env.DB.prepare("INSERT INTO results (id,score,level,answers,created_at) VALUES (?,?,?,?,?)")
      .bind(id, score, lvl, JSON.stringify(answers), now()).run());
    return json({id, score, level: lvl});
  }

  const m = path.match(/^\/api\/result\/(.+)$/);
  if (m && method === "GET") {
    const row = await withSchema(env, () => env.DB.prepare("SELECT id,score,level,answers,created_at FROM results WHERE id=?").bind(m[1]).first());
    if (!row) return json({error:"not_found"},404);
    if (typeof row.answers === "string") { try { row.answers = JSON.parse(row.answers); } catch { row.answers = null; } }
    return json(row);
  }

  if (path === "/api/order" && method === "POST") {
    let body; try { body = await request.json(); } catch { return json({error:"bad_json"},400); }
    const email = (body.email||"").trim();
    const plan = body.plan || "growth-check-49";
    const id = uid();
    await withSchema(env, () => env.DB.prepare("INSERT INTO orders (id,email,plan,amount_usd,status,polar_url,created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(id, email||null, plan, 49, "pending", (env.POLAR_CHECKOUT_URL||"").trim()||null, now()).run());
    return json({id, status:"pending"});
  }

  if (path === "/api/admin/data" && method === "GET") {
    const key = request.headers.get("x-admin-key") || "";
    if (!env.ADMIN_PASSWORD || key !== env.ADMIN_PASSWORD) return json({error:"unauthorized"},401);
    let orders = [];
    try { const r = await withSchema(env, () => env.DB.prepare("SELECT id,email,plan,amount_usd,status,created_at FROM orders ORDER BY created_at DESC LIMIT 100").all()); orders = r.results||[]; } catch (e) { orders = []; }
    let results = [];
    try { const r = await withSchema(env, () => env.DB.prepare("SELECT id,score,level,created_at FROM results ORDER BY created_at DESC LIMIT 100").all()); results = r.results||[]; } catch (e) { results = []; }
    return json({orders, results});
  }

  } catch (e) {
    return json({error: "handleApi_exception", detail: String(e && e.message ? e.message : e), stack: String(e && e.stack ? e.stack : "")}, 500);
  }
  return json({error:"not_found"},404);
}

let _schemaEnsured = false;
async function ensureSchema(env) {
  if (_schemaEnsured) return;
  try {
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS results (id TEXT PRIMARY KEY, score INTEGER NOT NULL, level TEXT NOT NULL, answers TEXT NOT NULL, created_at TEXT NOT NULL)`).run();
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, email TEXT, plan TEXT NOT NULL, amount_usd REAL NOT NULL, status TEXT NOT NULL DEFAULT 'pending', polar_url TEXT, created_at TEXT NOT NULL)`).run();
    await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_results_created ON results(created_at)`).run();
    await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at)`).run();
    _schemaEnsured = true;
  } catch (e) { /* quota or already exists; ignore */ }
}

function isMissingTable(err) {
  const msg = String(err && err.message ? err.message : err);
  return /no such table/i.test(msg);
}

async function withSchema(env, op) {
  try {
    return await op();
  } catch (e) {
    if (isMissingTable(e)) {
      await ensureSchema(env);
      return await op();
    }
    throw e;
  }
}

const NOT_FOUND = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#FFF3E8"><title>404 — Business Growth Check</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#FFF3E8;color:#141A2E;font-family:"Bricolage Grotesque",system-ui,sans-serif;text-align:center;padding:24px}a{display:inline-block;margin-top:10px;background:#2B4BFF;color:#fff;padding:14px 24px;border-radius:16px;text-decoration:none;font-weight:600}</style></head><body><div><h1 style="font-size:56px;margin:0 0 8px">404</h1><p style="color:#5B6478;margin:0">This page does not exist.</p><a href="/">Back home</a></div></body></html>`;

export default {
  async fetch(request, env) {
    try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/,"") || "/";
    const method = request.method.toUpperCase();

    if (path.startsWith("/api/")) return handleApi(request, env, url);
    if (path.startsWith("/assets/")) return asset(path.slice(8));

    if (path === "/") return html(homePage());
    if (path === "/test") return html(testPage());
    if (path === "/result") return html(resultPage());
    if (path === "/plan") return html(planPage(env));
    if (path === "/admin") return html(adminPage());
    return html(NOT_FOUND, 404);
    } catch (e) {
      return json({error: "worker_exception", detail: String(e && e.message ? e.message : e), stack: String(e && e.stack ? e.stack : "")}, 500);
    }
  }
};
