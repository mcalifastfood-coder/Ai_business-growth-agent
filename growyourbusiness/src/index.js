import ASSETS from "./assets.js";
import { CSS_R3 } from "./redesign.js";
import { CSS_TEXTURES } from "./textures.js";
import { OG_PNG_B64 } from "./og.js";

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
function escapeHtml(s) { return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
function nicheLabel(slug) {
  const map = {
    "local-service-businesses": "Local service businesses",
    "dental-and-medical-clinics": "Dental and medical clinics",
    "contractors-and-trades": "Contractors and trades",
    "marketing-agencies": "Marketing agencies",
    "saas-startups": "SaaS startups"
  };
  return map[slug] || slug;
}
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

function ogImage() {
  const bin = atob(OG_PNG_B64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
}

function favicon() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2B4BFF"/><stop offset="55%" stop-color="#C8F53C"/><stop offset="100%" stop-color="#FF7A59"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><path d="M18 34l8 8L46 22" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
  return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
}

function pageShell(title, body, head = "", bodyClass = "", desc = null, titleSuffix = " — Business Growth Check") {
  const metaDesc = desc || "Business Growth Check: 7 questions to score your growth readiness.";
  return `<!doctype html><html lang="en"><head><script>document.documentElement.classList.add('js');</script>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-4Y3SHJNMMT"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-4Y3SHJNMMT');</script>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#FFF3E8">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="any">
<title>${title}${titleSuffix}</title>
<meta name="description" content="${metaDesc}">
${head}<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600..800&family=Inter:wght@400..700&display=swap" rel="stylesheet">
<style>${CSS}${CSS_R3}${CSS_TEXTURES}</style></head><body class="${bodyClass}"><div class="wrap">${body}</div>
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
</script>
<script>
(function(){
  function gtag(){ if (typeof window.gtag === 'function') window.gtag.apply(null, arguments); }
  function pagePath(){ return window.location.pathname + window.location.search; }
  function sectionOf(el){ var n = el; while (n && n !== document.body) { if (n.getAttribute && n.getAttribute('data-section')) return n.getAttribute('data-section'); if (n.id) return n.id; n = n.parentElement; } return ''; }
  function buttonText(el){ return (el.innerText || el.textContent || el.getAttribute('aria-label') || '').trim().slice(0,100); }
  function send(name, params){ try { gtag('event', name, params || {}); } catch (e) {} }
  document.addEventListener('click', function(e){
    var t = e.target && e.target.closest ? e.target.closest('a,button') : null;
    if (!t) return;
    var href = t.getAttribute('href') || t.getAttribute('data-href') || '';
    var text = buttonText(t);
    var section = sectionOf(t);
    if (href && (href.indexOf('http://') === 0 || href.indexOf('https://') === 0) && href.indexOf(window.location.origin) !== 0) {
      send('outbound_click', { page_path: pagePath(), button_text: text, section: section, link_url: href });
    }
    var lower = (href + ' ' + text).toLowerCase();
    if (/polar|checkout|buy/.test(lower) || href.indexOf('/plan') === 0) {
      if (/polar|checkout/.test(lower)) send('checkout_click', { page_path: pagePath(), button_text: text, section: section, link_url: href, product: 'growth-check-49' });
      send('buy_click', { page_path: pagePath(), button_text: text, section: section, link_url: href, product: 'growth-check-49' });
    }
    var isCta = t.hasAttribute('data-cta') || /start|check|plan|\$49|roadmap|templates|result|quiz|free|send|copy/i.test(lower);
    if (isCta) {
      send('cta_click', { page_path: pagePath(), button_text: text, section: section, link_url: href });
    }
  }, true);
  document.addEventListener('submit', function(e){
    var form = e.target;
    if (!form) return;
    var id = form.id || form.getAttribute('name') || '';
    send('form_submit', { page_path: pagePath(), form_id: id });
    if (form.querySelector && form.querySelector('input[type="email"]')) {
      send('lead_submit', { page_path: pagePath(), form_id: id });
    }
  }, true);
})();
</script></body></html>`;
}

function nav() {
  return `<nav class="nav"><a class="wordmark" href="/">Business Growth <span>Check</span></a><div class="navlinks"><a class="nav-opt" href="/#how">How it works</a><a class="nav-opt" href="/#result">Result</a><a class="nav-opt" href="/#faq">FAQ</a><a href="/guides">Guides</a><a href="/plan">Plan</a><a href="/test" class="nav-cta">Start free</a></div></nav>`;
}

function footer() {
  return `<footer class="footer"><div class="cols"><div><div class="wordmark">Business Growth <span>Check</span></div><p>Score your growth readiness in one minute.</p></div><div><h3>Pages</h3><p class="links"><a href="/">Home</a><br><a href="/guides">Guides</a><br><a href="/guides/how-to-grow-a-small-business">How to grow a small business</a><br><a href="/guides/how-to-get-more-google-reviews-for-small-business">Google reviews</a><br><a href="/guides/how-to-get-more-customers-for-small-business">More customers</a><br><a href="/guides/missed-calls-after-hours">Missed calls</a><br><a href="/guides">All guides</a><br><a href="/blog">Resources</a><br><a href="/for/local-service-businesses">Local services</a><br><a href="/for/dental-and-medical-clinics">Clinics</a><br><a href="/for/contractors-and-trades">Trades</a><br><a href="/for/marketing-agencies">Agencies</a><br><a href="/for/saas-startups">SaaS</a><br><a href="/test">7-question check</a><br><a href="/plan">$49 plan</a></p></div><a href="/test">7-question check</a><br><a href="/plan">$49 plan</a></p></div><div><h3>Contact</h3><p><a href="mailto:support@growyourbusiness.store">support@growyourbusiness.store</a></p><p style="font-size:12.5px;color:var(--muted)">© 2026 Business Growth Check</p></div></div></footer>`;
}

function guidePage(g) {
  const origin = "https://growyourbusiness.store";
  const url = origin + g.slug;
  const sectionsHtml = g.sections.map(s => `<section class="guide-sec"><h2>${s.h2}</h2>${s.body}</section>`).join("");
  const tableHtml = g.table ? `<div class="guide-table"><h3>${g.table.caption}</h3><table><thead><tr>${g.table.headers.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${g.table.rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : "";
  const checklistHtml = g.checklist ? `<div class="guide-checklist"><h2>${g.checklist.title}</h2><ul>${g.checklist.items.map(i=>`<li>${i}</li>`).join("")}</ul></div>` : "";
  const linksHtml = g.internalLinks.map(l=>`<a href="${l.href}">${l.text}</a>`).join(" · ");
  const jsonLd = `<script type="application/ld+json">${JSON.stringify({
    "@context":"https://schema.org",
    "@type":"Article",
    "headline": g.h1,
    "description": g.metaDescription,
    "author": {"@type":"Organization","name":"Business Growth Check team"},
    "publisher": {"@type":"Organization","name":"Business Growth Check"},
    "mainEntityOfPage": {"@type":"WebPage","@id": url},
    "datePublished": "2026-12-28",
    "dateModified": "2026-12-28"
  })}</script>
  <script type="application/ld+json">${JSON.stringify({
    "@context":"https://schema.org",
    "@type":"BreadcrumbList",
    "itemListElement":[
      {"@type":"ListItem","position":1,"name":"Home","item":"https://growyourbusiness.store/"},
      {"@type":"ListItem","position":2,"name":"Guides","item":"https://growyourbusiness.store/guides"},
      {"@type":"ListItem","position":3,"name":g.h1,"item":url}
    ]
  })}</script>`;
  const head = `
    <meta name="description" content="${g.metaDescription}">
    <link rel="canonical" href="${url}">
    <meta property="og:type" content="article">
    <meta property="og:title" content="${g.h1} — Business Growth Check">
    <meta property="og:description" content="${g.metaDescription}">
    <meta property="og:url" content="${url}">
    <meta property="og:image" content="https://growyourbusiness.store/assets/hero.webp">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${g.h1} — Business Growth Check">
    <meta name="twitter:description" content="${g.metaDescription}">
    <style>.guide-answer{background:#EEF1FF;border:1.5px solid #D7DEFF;border-radius:18px;padding:16px 18px;margin:18px 0;font-size:16px;color:#141A2E}.guide-sec{margin:28px 0}.guide-sec h2{margin-top:8px}.guide-table table{width:100%;border-collapse:collapse;margin:12px 0}.guide-table th,.guide-table td{padding:10px 8px;border-bottom:1px solid #F1E6DA;text-align:left}.guide-table th{color:#5B6478;font-weight:600}.guide-checklist ul{list-style:none;padding:0;margin:12px 0;display:flex;flex-direction:column;gap:8px}.guide-checklist li{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:13px;background:#FFF8F2;border:1px solid #F1E4D7}.guide-checklist li::before{content:"✓";flex:0 0 20px;width:20px;height:20px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:800;background:#141A2E;color:#C8F53C}.guide-links{margin:24px 0;padding:14px;border-radius:16px;background:#FFF8F2;border:1px solid #F1E4D7}</style>
    ${jsonLd}`;
  const body = `
    ${nav()}
    <article class="guide">
      <header class="page-head">
        <span class="eyebrow">Guide</span>
        <h1>${g.h1}</h1>
        <p class="muted">By Business Growth Check team</p>
      </header>
      <div class="guide-answer"><strong>Short answer:</strong> ${g.directAnswer}</div>
      ${g.intro ? `<p class="lead">${g.intro}</p>` : ""}
      ${sectionsHtml}
      ${g.extra || ""}
      ${tableHtml}
      ${checklistHtml}
      <div class="guide-links"><p>Read next: ${linksHtml}</p></div>
      <div class="cta-band"><div class="cta-copy"><h2>Take the free 7-question check</h2><p>${g.cta}</p><div class="cta-actions"><a class="btn" href="/test">Start free check${ICON.arrow}</a><a class="btn secondary" href="/plan">See the $49 plan</a></div></div></div>
      <p class="muted" style="margin-top:24px">Author: Business Growth Check team</p>
    </article>
    ${footer()}`;
  return pageShell(g.title, body, head, "", g.metaDescription, "");
}

function guideGrow() {
  return guidePage({
    slug: "/guides/how-to-grow-a-small-business",
    title: "How to Grow a Small Business: Practical Steps",
    metaDescription: "Grow a small business with a clear ideal customer, steady leads, fast follow-up, better pricing and repeat sales. Free 7-question check.",
    h1: "How to Grow a Small Business",
    directAnswer: "Growth comes from five habits: know your best customer, get steady leads, follow up fast, price with care, and bring customers back. Start with a free 7-question check to find your weakest habit.",
    intro: "This guide is for owners of small shops, salons, trades, and offices. It uses plain words. No jargon, no fake case studies. There are only three ways to grow: more customers, a bigger average sale, or more purchases per customer. Work through the steps in order, or jump to the part you need.",
    extra: `<section class="guide-sec"><h3>Common mistakes to avoid</h3><p>Many owners try to grow by doing more of everything. That usually leads to burnout, not growth. Focus on one customer type, one lead channel, and one weekly review. Another common mistake is copying a competitor's tactics without knowing why they work. Your customers, area, and skills differ. Test small changes and keep what works for you.</p><p>Do not ignore retention while chasing new customers. A steady base of repeat customers makes every new lead more valuable. Finally, avoid spending on ads before your follow-up is reliable. Traffic without follow-up wastes money.</p></section><section class="guide-sec"><h3>How to review progress each month</h3><p>At the end of each month, compare leads, customers, and revenue to the previous month. Note one thing that worked and one thing that did not. Change only one thing for the next month. Over a year, these small changes compound into steady growth.</p></section><section class="guide-sec"><h3>A simple weekly routine</h3><p>Block 30 minutes each week to review leads, customers, and revenue. Update your one-sentence ideal customer if you learned something new. Send one follow-up to a quiet lead. Ask one happy customer for a review. These small actions, repeated, build a growth habit that does not depend on motivation.</p><p>Write the routine on a single card and keep it visible. When you feel stuck, return to the routine instead of searching for a new tactic. Consistency is the real secret behind most small business growth.</p></section><section class="guide-sec"><h3>A 90-day growth plan</h3><p>Month one: define your ideal customer and write it down. Set up one lead channel and run it weekly. Month two: improve your follow-up speed and add a simple tracking sheet. Ask your last five happy customers for reviews. Month three: review the numbers, drop what did not work, and double down on what did. By the end of 90 days you will have a simple system you can repeat and improve.</p><p>Do not change everything at once. One change per month is enough to learn what works. Write your plan on one page and revisit it at the end of each month.</p></section><section class="guide-sec"><h3>Common mistakes to avoid</h3><p>Trying to grow by working more hours usually leads to burnout. Growth comes from better systems, not more effort. Another mistake is copying a competitor without understanding why it works. Your customers and area are different.</p><p>Do not ignore retention while chasing new customers. A steady base of repeat customers makes every new lead more valuable. Finally, avoid spending on ads before your follow-up is reliable. Traffic without follow-up wastes money.</p></section><section class="guide-sec"><h3>Pricing and repeat business</h3><p>Price is one of the strongest growth levers. Review your true cost, including your own time, and test a modest rise for new customers. Bring customers back with timely reminders, a maintenance plan, or a complementary offer. Selling to an existing customer usually costs less than finding a new one.</p><p>Document one task you do and hand it off. If everything depends on you, the business cannot grow past your hours.</p></section>`,
    sections: [
      { h2: "What does growing a small business really mean?", body: "<p>Growth is not more work for the same money. Growth is a steady rise in paying customers and profit, without you working every hour. Most small businesses already have a good product. What they lack is a simple system for finding people, talking to them, and keeping them.</p><p>There are only three ways to grow: more customers, a bigger average sale, or more purchases per customer. A 10 percent gain in all three adds about a third to revenue. None of these needs a big budget or a marketing team. A good system has five parts: a clear picture of your best customer, one or two steady ways to reach them, a fast follow-up habit, fair pricing, and a weekly check on what worked.</p>" },
      { h2: "Who is your best customer?", body: "<p>Before you spend money on ads or posts, write one sentence that describes the customer who already buys from you and is happy. Include what they need, where they live, and why they chose you. This is your ideal customer.</p><p>Use that sentence in your next post, your next email, and your next conversation. When you know who you want, your message gets shorter and clearer, and the right people reply.</p>" },
      { h2: "How do you get a steady flow of leads?", body: "<p>Pick one or two channels you can run every week for three months. Options: ask current customers for referrals, post helpful tips on one social platform, partner with a nearby business, or improve your Google Business Profile. Do not try all of them at once.</p><p>Put the chosen channel on your calendar as a recurring task. Consistency beats intensity. A small action every week for a quarter beats a big push that stops after two weeks.</p>" },
      { h2: "How fast should you follow up?", body: "<p>Reply to every new lead the same day, even with a short message. Speed is one of the strongest signals of care. A lead who waits three days often buys from someone else, even if your price is better.</p><p>Set a simple rule: no new lead waits more than one business day. Keep a short template ready so you can reply in two minutes.</p>" },
      { h2: "How do you turn leads into customers?", body: "<p>Ask what the person needs before you pitch. Listen, then offer the smallest useful next step: a quote, a short call, or a visit. Remove friction: clear prices, easy booking, and a clear answer to the question they asked. A prospect should know what you do, what they get, why choose you, and what it costs, in under a minute.</p><p>Review your price at least once a year. Many owners set prices at the start and never revisit them. A small rise for new customers flows almost straight to profit. After the sale, ask for feedback and a review. Happy customers are your best channel for the next customer.</p>" },
      { h2: "How do you know if growth is working?", body: "<p>Track five numbers each week: new leads, new customers, revenue, profit, and cash. Write them in one place. If leads rise but customers do not, your follow-up or offer needs work. If customers rise but revenue does not, your pricing needs work. If revenue rises but profit does not, your costs need work.</p><p>Review the numbers every Friday for ten minutes. Growth uses cash, so keep a simple cash view if you are growing fast. Small, regular reviews beat big quarterly plans that no one reads.</p>" },
      { h2: "What should you fix first?", body: "<p>Fix the weakest part of your system, not the part you like least. If you get few leads, fix lead flow. If you get leads but few sales, fix follow-up or pricing. If you sell but cannot tell what worked, fix tracking. If everything depends on you, document one task and hand it off.</p><p>Take the free 7-question check to score your readiness and see your three weakest spots and your first fix.</p>" }
    ],
    table: { caption: "Growth checklist", headers: ["Area", "Action this week"], rows: [
      ["Customer", "Write your one-sentence ideal customer"],
      ["Leads", "Run one lead channel on a fixed day"],
      ["Follow-up", "Reply to every new lead the same day"],
      ["Sales", "Offer the smallest useful next step"],
      ["Tracking", "Record leads, customers, revenue weekly"]
    ]},
    internalLinks: [
      { href: "/test", text: "Take the free 7-question check" },
      { href: "/plan", text: "See the $49 plan" },
      { href: "/guides/how-to-get-more-customers-for-small-business", text: "How to get more customers for a small business" },
      { href: "/guides/how-to-get-more-google-reviews-for-small-business", text: "How to get more Google reviews" }
    ],
    cta: "Score your growth readiness in one minute. Seven questions. No account needed."
  });
}

function guideReviews() {
  return guidePage({
    slug: "/guides/how-to-get-more-google-reviews-for-small-business",
    title: "How to Get More Google Reviews for Small Business",
    metaDescription: "Ask every customer, send a direct Google review link, and reply to every review. Honest, policy-safe steps for small businesses.",
    h1: "How to Get More Google Reviews for Small Business",
    directAnswer: "Ask every customer at the right moment, send a direct Google review link or QR code, and reply to every review. Do not offer payment, discounts or gifts in exchange.",
    intro: "Reviews help people choose you. They also help your Google Business Profile show up in local search. This guide covers honest, policy-safe ways to ask for reviews and to handle the ones you get.",
    extra: `<section class="guide-sec"><h3>Mistakes that hurt your review profile</h3><p>Asking every customer at once can look unnatural and trigger platform filters. Spread requests over time. Another mistake is arguing with a negative review in public. It rarely helps and can make you look defensive. Reply once, calmly, and move on.</p><p>Do not copy and paste the same request to everyone without a personal touch. A short personal line increases the chance of a reply. Also avoid asking for a specific star rating. Ask for an honest review instead.</p></section><section class="guide-sec"><h3>Building a review habit</h3><p>Set a monthly goal for new reviews, such as two or three. Track it alongside your other growth numbers. Celebrate when you reach it. Over time, a steady review flow becomes part of normal business, not a special campaign.</p></section><section class="guide-sec"><h3>What to do with the reviews you receive</h3><p>Read each review and note one thing you can improve. Share good reviews with your team. Use a short quote, with permission, on your website or social page. Reviews are not only for prospects; they are feedback for you.</p><p>If a review mentions a specific person or service, thank them by name in your reply. Personal replies show that a real person runs the business. Over time, this builds a reputation that is hard for competitors to copy.</p></section><section class="guide-sec"><h3>A 90-day review plan</h3><p>Month one: create your short review link and test it. Add it to your follow-up message. Ask your last five happy customers. Month two: build the ask into your closing step. Track requests and reviews weekly. Month three: review your rating and feedback. Improve one thing customers mention. By the end of 90 days, reviews become a normal part of your process, not a one-time push.</p><p>Keep the plan simple and repeatable. A steady flow of honest reviews beats a sudden burst followed by silence.</p></section><section class="guide-sec"><h3>Common mistakes to avoid</h3><p>Buying reviews or offering payment breaks platform rules and can get reviews removed. Another mistake is asking only your happiest customers and ignoring everyone else. Ask all customers fairly. Do not reply to negative reviews with anger or excuses. A calm, helpful reply shows character.</p><p>Finally, do not let your review profile go stale. A steady flow of recent reviews matters more than a large number of old ones.</p></section><section class="guide-sec"><h3>Google rules to follow</h3><p>Google allows you to ask for reviews and gives you a link and a QR code. Google does not allow incentives of any kind, including discounts, freebies, cash, or prize draws. Do not ask only happy customers. Do not set staff review quotas or ask customers to name staff. Do not review your own business or pay for reviews. Breaking these rules can get reviews removed or your profile restricted.</p></section><section class="guide-sec"><h3>How many reviews do you need?</h3><p>There is no magic number. Google says more reviews and positive ratings can help your local ranking, but reviews are only one factor. Many customers look for a recent flow of reviews, not just a large total. Compare your count and pace with the businesses you compete with on Google Maps, then set a steady monthly goal.</p></section>`,
    sections: [
      { h2: "Why do Google reviews matter for a small business?", body: "<p>People read reviews before they call, visit, or buy. A steady flow of recent, honest reviews builds trust. It also helps your Google Business Profile show up in local search. Google says more reviews and positive ratings can help your local ranking, but reviews are only one factor alongside relevance and distance.</p><p>Recent reviews matter as much as the total. A business with many old reviews and none this year looks stale. Aim for a steady flow of new reviews each month, earned the right way. Compare your count and pace with the businesses you compete with on Google Maps.</p>" },
      { h2: "When should you ask for a review?", body: "<p>Ask right after a good experience, while the customer is still pleased. Good moments: after a successful job, after a compliment, after a repeat purchase, or after you solved a problem. Do not ask when the customer is stressed or waiting.</p><p>If you wait a week, the moment passes and the request feels random. Build the ask into your closing step.</p>" },
      { h2: "How do you ask for a review without being pushy?", body: "<p>Keep it short and personal. Say you are glad they are happy, then ask if they would share their experience on Google. Give them the link. Make clear that a few words are enough.</p><p>Example: \"Thank you for choosing us. If you have a minute, a Google review helps other people find us. Here is the link. A sentence or two is perfect.\"</p>" },
      { h2: "How do you make leaving a review easy?", body: "<p>Get your direct Google review link from your Business Profile: open Read reviews, then Get more reviews. The link opens the review form in one tap. You can also make a QR code and print it on receipts, cards, or a counter sign.</p><p>Test the link on your own phone before you share it. If it takes more than a few seconds, fix it. A QR code supports your request; it does not replace it. Point to it when you ask.</p>" },
      { h2: "What should you say in the review request?", body: "<p>Ask for an honest review of their experience, not a specific star rating or specific words. Do not script the review. Real reviews in the customer's own words are more trusted and more useful.</p><p>Ask every customer the same way. Google does not allow asking only happy customers or offering discounts, gifts, cash, or prize draws in exchange. Staff should not have review quotas or be asked to get named in reviews. Breaking these rules can get reviews removed.</p>" },
      { h2: "How do you handle negative reviews?", body: "<p>Reply calmly and publicly. Thank the person, acknowledge the issue, and offer to fix it offline. Do not argue. A thoughtful reply to a bad review often helps more than the review hurts. Most businesses do not reply at all, so a calm reply stands out.</p><p>If the review is false or spam, report it through Google's tools. Ask Google to remove reviews that break its rules. Otherwise, focus on earning the next good one and learning from the feedback.</p>" },
      { h2: "How do you keep reviews coming in?", body: "<p>Make review requests part of your routine, not a campaign. Decide who asks and when, such as at sign-off or with the invoice. Ask after every job. Track requests and reviews each month. If the rate is low, simplify the link or change the timing.</p><p>Reply to every review in your own words. Canned replies put people off. A profile where every review has a thoughtful reply shows that reviews get read, which makes the next customer more willing to write one.</p>" }
    ],
    checklist: { title: "Review request checklist", items: [
      "Create a short Google review link and test it on your phone",
      "Add the link to your follow-up message and email signature",
      "Ask after a good experience, within the same day",
      "Keep the ask short and personal",
      "Reply to every review, good or bad",
      "Track requests and reviews each month"
    ]},
    internalLinks: [
      { href: "/test", text: "Take the free 7-question check" },
      { href: "/plan", text: "See the $49 plan" },
      { href: "/guides/how-to-grow-a-small-business", text: "How to grow a small business" },
      { href: "/guides/how-to-get-more-customers-for-small-business", text: "How to get more customers" }
    ],
    cta: "Find your growth gaps in one minute, then act on the first fix."
  });
}

function guideCustomers() {
  return guidePage({
    slug: "/guides/how-to-get-more-customers-for-small-business",
    title: "How to Get More Customers for a Small Business",
    metaDescription: "Get more customers by winning back past buyers, plugging lead leaks, showing up on Google, and asking for referrals. Free check.",
    h1: "How to Get More Customers for Small Business",
    directAnswer: "Get more customers by winning back past buyers, plugging lead leaks, showing up on Google, and asking for referrals. Fix follow-up before you pay for ads.",
    intro: "More customers rarely comes from one big idea. It comes from a few small, repeated actions, in the right order. Start with people who already know you.",
    extra: `<section class="guide-sec"><h3>Channels that often work for small businesses</h3><p>Local search, referrals, and partnerships often outperform broad social media for small businesses. A complete Google Business Profile and a simple, clear website can bring steady calls. Referrals from happy customers are usually the cheapest and best leads.</p><p>Partnerships with nearby businesses that serve the same customer can be powerful. For example, a cleaner and a mover, or a salon and a boutique. Share referrals and build trust over time.</p></section><section class="guide-sec"><h3>Keeping your pipeline healthy</h3><p>Do not let leads sit. Review your open leads once a week and follow up. A short, friendly reminder often converts a lead that went quiet. Track which channel each lead came from so you can invest in what works.</p></section><section class="guide-sec"><h3>A simple offer test</h3><p>Try changing one thing in your offer and measure the result for two weeks. For example, add a clear price range, a guarantee, or a faster booking option. Keep the change if more people contact you. Revert it if nothing improves. Small tests beat big guesses.</p><p>Write down what you changed and the result. Over time you build a playbook of what works for your specific customers and area.</p></section><section class="guide-sec"><h3>A 90-day customer growth plan</h3><p>Month one: define your ideal customer and improve your Google Business Profile or main page. Month two: run one lead channel weekly and reply fast. Ask happy customers for reviews. Month three: review which channel brought paying customers. Drop weak channels and keep strong ones. By the end of 90 days you will have a simple, repeatable way to attract customers.</p><p>Keep the plan on one page. Adjust one thing at a time so you know what caused the change.</p></section><section class="guide-sec"><h3>Common mistakes to avoid</h3><p>Trying to be everywhere at once spreads your effort thin. Pick one or two channels and do them well. Another mistake is chasing vanity metrics like followers or likes instead of leads and customers. Focus on numbers that affect revenue.</p><p>Do not ignore existing customers while hunting for new ones. A simple follow-up after the sale often brings repeat business and referrals. Finally, avoid changing your offer too often. Give each change time to show results before you switch again.</p></section><section class="guide-sec"><h3>Turning first-time buyers into repeat customers</h3><p>After the sale, send a short thank-you message and ask if everything went well. Offer a small reason to return, such as a maintenance plan, a seasonal check, or a loyalty discount. Happy customers who return cost far less than new ones.</p><p>Ask for referrals at the right moment, when the customer is pleased. Make it easy by giving them a link or a card. A simple referral thank-you builds goodwill and brings warm leads.</p></section><section class="guide-sec"><h3>Win back past customers first</h3><p>Go through last year's bookings or invoices and contact those who have not been back. A short, personal message works better than a newsletter. Ask if they still need help and offer a small reason to return.</p><p>Also contact people who asked for a price and went quiet. Some picked someone else, but others got busy and will be glad you asked.</p></section><section class="guide-sec"><h3>Plug lead leaks before buying ads</h3><p>Check the last three months of inquiries and quotes. Unanswered or slow replies are your fastest source of new customers and cost nothing to fix. Make sure your phone gets answered and your forms reach you.</p><p>Only pay for ads after the basics work and you can tell which calls came from where. Ask every new customer how they found you and write it down.</p></section>`,
    sections: [
      { h2: "Who are you trying to reach?", body: "<p>Define your ideal customer in one sentence. Include need, location, and why they would choose you. Every message you write after this gets shorter and clearer.</p><p>Start with people who already bought from you. Go through last year's bookings or invoices and contact those who have not been back. A short, personal message works better than a newsletter. If you try to serve everyone, your message fits no one. A narrow focus feels risky but usually brings more customers, not fewer.</p>" },
      { h2: "Where do your customers already look?", body: "<p>Find the one or two places your ideal customer already searches or spends time: Google search, Google Maps, a local Facebook group, Instagram, or a trade directory. Show up there well instead of everywhere poorly.</p><p>Claim and complete your Google Business Profile if you serve a local area. It is free and often the first thing people see. Check your hours, category, photos, and phone number. Ask for reviews and reply to them. Do this before you pay for ads.</p>" },
      { h2: "What is your simplest offer?", body: "<p>Make your offer easy to understand in one line: what you do, for whom, and the result. Avoid long lists of services. People buy clarity.</p><p>Your website must answer three questions on a phone screen: do you do this, are you near me, and how do I get it. Give each service its own page with a photo, a price or range, and a button that calls you. Give one clear next step: call, book, or request a quote.</p>" },
      { h2: "How do you turn interest into a sale?", body: "<p>Reply fast, ask what they need, and propose the smallest useful next step. A short call or a quick visit often beats a long proposal. Plug lead leaks first: check the last three months of inquiries and quotes. Unanswered or slow replies are your fastest source of new customers.</p><p>Follow up once or twice if they go quiet. Many people need a reminder, not a new pitch. Ask every new customer how they found you and write it down.</p>" },
      { h2: "How do you get customers to come back?", body: "<p>After the sale, follow up to check they are happy. Ask for feedback. Offer a reason to return: a maintenance plan, a seasonal check, or a referral thank-you. Ask for referrals at a good moment, when the customer is pleased.</p><p>Keeping a customer costs less than finding a new one. A small gesture after the sale often earns repeat business. Referrals are often the top source of new customers for small businesses.</p>" },
      { h2: "How do you measure customer growth?", body: "<p>Track new leads, new customers, and revenue each week. Note where each new customer came from. Over time, the channels that bring paying customers become clear.</p><p>Drop channels that bring attention but not customers. Keep the ones that bring both.</p>" },
      { h2: "What is the first thing to do this week?", body: "<p>Win back past customers first, then plug lead leaks, then improve your Google Business Profile and website. Ask happy customers for reviews and referrals. Pay for ads only after the basics work.</p><p>Take the free 7-question check to see where your growth process is weakest.</p>" }
    ],
    table: { caption: "Customer growth checklist", headers: ["Step", "Action"], rows: [
      ["1", "Write your one-sentence ideal customer"],
      ["2", "Show up well in one or two channels"],
      ["3", "Make your offer clear in one line"],
      ["4", "Reply to every lead the same day"],
      ["5", "Follow up after the sale"],
      ["6", "Track leads, customers, and revenue weekly"]
    ]},
    internalLinks: [
      { href: "/test", text: "Take the free 7-question check" },
      { href: "/plan", text: "See the $49 plan" },
      { href: "/guides/how-to-grow-a-small-business", text: "How to grow a small business" },
      { href: "/guides/how-to-get-more-google-reviews-for-small-business", text: "How to get more Google reviews" }
    ],
    cta: "Score your growth readiness and find your first fix in one minute."
  });
}

function guideCalls() {
  return guidePage({
    slug: "/guides/missed-calls-after-hours",
    title: "How to Stop Missing Customer Calls After Hours",
    metaDescription: "Capture every call with a clear after-hours plan, a specific voicemail, and a callback rule. Simple steps for small businesses.",
    h1: "How to Stop Missing Customer Calls After Hours",
    directAnswer: "Capture every call with a clear after-hours plan, a specific voicemail, and a callback rule. Track missed calls weekly and fix the biggest gap.",
    intro: "Many small businesses lose customers not from bad service, but from unanswered calls. Calls are usually missed for five ordinary reasons: you are on a job, with a customer, on another call, closed, or the call is routed wrong. This guide covers simple, low-cost ways to handle calls after hours and on busy days.",
    extra: `<section class="guide-sec"><h3>Low-cost tools worth trying first</h3><p>Start with a better voicemail and a short callback form. These cost little and fix most gaps. If calls are frequent and urgent, consider a text-back service or an answering service that takes messages and forwards them.</p><p>Test each option for a month before deciding. Measure missed calls before and after. Keep only what reduces missed calls at a cost you can afford.</p></section><section class="guide-sec"><h3>Handling busy periods during the day</h3><p>Missed calls are not only an after-hours problem. Lunch breaks and peak hours also cause losses. Consider call forwarding to a second phone or a short-term answering service during known busy windows. Even a clear voicemail that promises a callback within an hour helps.</p></section><section class="guide-sec"><h3>Measuring the impact</h3><p>Track missed calls and new customers from calls each week. If missed calls drop and new customers rise, your plan works. If not, adjust the voicemail, the callback time, or the tool you use. Small changes, measured weekly, lead to a reliable system.</p><p>Share the numbers with your team. When everyone sees the link between answering calls and new customers, the habit sticks.</p></section><section class="guide-sec"><h3>A 90-day call plan</h3><p>Week one: rewrite your voicemail and add a callback form. Week two: set a rule to return every message the next business day. Month one: check missed calls each morning and note patterns. Month two: add coverage for busy windows if needed. Month three: review the count and the new customers from calls. By the end of 90 days, you will have a simple system that captures most opportunities.</p><p>Keep the plan visible and review it monthly. Small, steady improvements protect revenue you already earned.</p></section><section class="guide-sec"><h3>Common mistakes to avoid</h3><p>Leaving a generic voicemail that says only your name wastes the opportunity. Tell callers when you will call back and what to do. Another mistake is promising a callback and not doing it. Reliability matters more than speed.</p><p>Do not ignore busy periods during the day. Missed calls at lunch or peak hours also cost customers. Finally, do not buy an expensive tool before you have fixed your voicemail and callback habit. Start simple and upgrade only if needed.</p></section><section class="guide-sec"><h3>Find your missed-call pattern first</h3><p>Pull two to four weeks of your call log before you buy anything. Note the date and time, whether the caller left a voicemail or text, whether anyone called back, and how long it took. Most missed calls cluster at predictable times, such as early mornings, lunch, or after hours.</p><p>Fix the cheapest gaps first. A specific voicemail, a callback rule, and conditional call forwarding often solve most of the problem.</p></section><section class="guide-sec"><h3>When outside help makes sense</h3><p>If calls still ring out after the simple fixes, an answering service or AI voice agent can pick up every call. Compare the cost with the value of the calls you capture. Upgrade only when the numbers support it.</p><p>Keep measuring missed calls and new customers from calls each week. A falling missed-call count means your plan works.</p></section>`,
    sections: [
      { h2: "Why do missed calls cost a small business?", body: "<p>When a caller reaches voicemail with no clear next step, many hang up and call someone else. A missed call is often a missed customer, especially for urgent services like repairs, health, or home care.</p><p>Estimate the cost with your own numbers: missed calls times the share from new customers times booking rate times average job value. You do not need to answer every call yourself. You need a clear path for the caller when you cannot pick up.</p>" },
      { h2: "What happens to calls after hours?", body: "<p>After hours, callers expect one of three things: a voicemail that tells them when you will call back, a way to leave details, or a live person. If none of these is clear, they leave. Many calls also arrive outside weekday hours, so an after-hours plan matters even if you answer well during the day.</p><p>Decide what you want callers to do, then set it up and test it on your own phone.</p>" },
      { h2: "What are your options for answering after hours?", body: "<p>Simple options: a friendly, specific voicemail; a callback form on your site; a text-back service; a ring group or call forwarding to a second phone; or an answering service or AI voice agent that takes messages. Choose based on call volume and budget.</p><p>Start with the cheapest option that gives callers a clear next step. Free phone settings, such as conditional call forwarding, often catch daytime calls. Upgrade only if missed calls stay high.</p>" },
      { h2: "How do you write a good voicemail?", body: "<p>Say who you are, that you are closed, when you will call back, and what to do in an emergency. Ask callers to leave name, number, and a short message. Keep it under 20 seconds.</p><p>Example: \"You reached [business]. We are closed now and will call back tomorrow by 9 am. Leave your name, number, and a short message. For urgent issues, text this number.\"</p>" },
      { h2: "How do you make sure callers leave details?", body: "<p>Ask one clear question in the voicemail and on your site: what do you need? A short form with name, number, and reason is enough. The less effort, the more messages you receive.</p><p>Reply to every message the next business day, as promised. Reliability builds trust.</p>" },
      { h2: "How do you track missed calls?", body: "<p>Check your missed-call log and voicemail each morning. Count how many, and note the time of day. Pull two to four weeks of data to see patterns: calls may cluster at lunch, early morning, or after hours. Note whether the caller left a voicemail or text, whether anyone called back, and how long it took.</p><p>Set a callback rule and name one person to own it. Check missed calls at set times each day. Review the count weekly. A falling number means your plan works. Most missed calls get no callback within two days, so a simple rule beats good intentions.</p>" },
      { h2: "What is the first step this week?", body: "<p>Rewrite your voicemail to be specific and under 20 seconds. Add a short callback form to your site. Set a rule to return every message the next business day.</p><p>Fix routing first: make sure the phone rings somewhere a person answers. Take the free 7-question check to see how follow-up speed and other growth habits score for your business.</p>" }
    ],
    checklist: { title: "After-hours call plan checklist", items: [
      "Rewrite voicemail to be specific and under 20 seconds",
      "Add a short callback form to your site",
      "Set a rule to return every message the next business day",
      "Check missed-call log each morning",
      "Count missed calls weekly and look for patterns",
      "Upgrade only if missed calls stay high"
    ]},
    internalLinks: [
      { href: "/test", text: "Take the free 7-question check" },
      { href: "/plan", text: "See the $49 plan" },
      { href: "/guides/how-to-grow-a-small-business", text: "How to grow a small business" },
      { href: "/guides/how-to-get-more-customers-for-small-business", text: "How to get more customers" }
    ],
    cta: "Find your weakest growth habit in one minute and get your first fix."
  });
}

const NICHES = [
  { slug: "local-service-businesses", title: "Growth Check for Local Service Businesses", meta: "Score your local service business in 1 minute. Find weak spots in leads, follow-up, and reviews. Free 7-question check.", h1: "Growth readiness for local service businesses", sub: "For plumbers, cleaners, salons, and other local services. Score your growth habits in one minute and see the first fix.", bottlenecks: ["Missed calls and slow replies cost you jobs.", "Reviews are few or stale, so you lose trust in local search.", "No steady lead channel beyond word of mouth."] },
  { slug: "dental-and-medical-clinics", title: "Growth Check for Dental and Medical Clinics", meta: "Score your clinic's growth readiness in 1 minute. Spot gaps in booking, follow-up, and patient retention. Free check.", h1: "Growth readiness for dental and medical clinics", sub: "For clinics that want a fuller schedule and happier patients. Seven questions, one clear score.", bottlenecks: ["New patients wait too long for a reply.", "Recall and follow-up are manual or missed.", "No clear view of which channels bring patients."] },
  { slug: "contractors-and-trades", title: "Growth Check for Contractors and Trades", meta: "Score your trade business in 1 minute. Find gaps in leads, quotes, and follow-up. Free check.", h1: "Growth readiness for contractors and trades", sub: "For builders, electricians, roofers, and other trades. Score your growth habits and get your first fix.", bottlenecks: ["Quotes go out but follow-up stops.", "Calls missed on the job site.", "No simple system to ask for reviews."] },
  { slug: "marketing-agencies", title: "Growth Check for Marketing Agencies", meta: "Score your agency's growth readiness in 1 minute. Spot gaps in pipeline, retention, and reporting. Free check.", h1: "Growth readiness for marketing agencies", sub: "For agencies that want steadier revenue and clearer results. Seven questions, one score.", bottlenecks: ["New business depends on founder hustle.", "Client reporting takes time but shows little.", "No clear link between effort and revenue."] },
  { slug: "saas-startups", title: "Early-Stage SaaS Growth Readiness Score (Free 1-Minute Check)", meta: "Score your SaaS go-to-market readiness in 1 minute. Find gaps in trials, demo follow-up, and attribution. Free check.", h1: "Is Your SaaS Go-To-Market Engine Ready to Scale?", sub: "For founders building repeatable growth. Seven questions, one score, one first fix.", bottlenecks: ["Unqualified trial signups waste sales time.", "Slow demo and inbound follow-up loses deals.", "Broken funnel attribution hides what works."] }
];

function nichePage(slug) {
  const n = NICHES.find(x => x.slug === slug);
  if (!n) return null;
  const others = NICHES.filter(x => x.slug !== slug);
  const cross = others.map(x => `<a href="/for/${x.slug}">${escapeHtml(x.h1)}</a>`).join(" · ");
  const bn = n.bottlenecks.map(b => `<li>${escapeHtml(b)}</li>`).join("");
  const body = `
    ${nav()}
    <section class="page-head">
      <span class="eyebrow">Niche check</span>
      <h1>${escapeHtml(n.h1)}</h1>
      <p class="lead">${escapeHtml(n.sub)}</p>
    </section>
    <section class="section">
      <h2>Three common bottlenecks</h2>
      <ul style="list-style:none;padding:0;margin:12px 0;display:flex;flex-direction:column;gap:8px">
        ${n.bottlenecks.map(b => `<li style="padding:10px 12px;border-radius:13px;background:#FFF8F2;border:1px solid #F1E4D7">${escapeHtml(b)}</li>`).join("")}
      </ul>
    </section>
    <section class="cta-band">
      <div class="cta-copy">
        <h2>Take the free 7-question check</h2>
        <p>Score your growth readiness in one minute. No account needed.</p>
        <div class="cta-actions"><a class="btn" href="/test?niche=${n.slug}">Start free check</a><a class="btn secondary" href="/plan">See the $49 plan</a></div>
      </div>
    </section>
    <div class="guide-links"><p>Other niches: ${cross}</p></div>
    ${footer()}`;
  const head = `
    <meta name="description" content="${n.meta}">
    <link rel="canonical" href="https://growyourbusiness.store/for/${n.slug}">
    <meta property="og:type" content="website">
    <meta property="og:title" content="${n.title}">
    <meta property="og:description" content="${n.meta}">
    <meta property="og:url" content="https://growyourbusiness.store/for/${n.slug}">
    <meta property="og:image" content="https://growyourbusiness.store/og-scorecard.png">
    <meta name="twitter:card" content="summary_large_image">
  `;
  return pageShell(n.title, body, head, "", n.meta, "");
}

function contactPage() {
  const body = `
    ${nav()}
    <section class="page-head"><span class="eyebrow">Contact</span><h1>Contact us</h1><p class="lead">Email us at <a href="mailto:support@growyourbusiness.store">support@growyourbusiness.store</a>. We reply within one business day.</p></section>
    ${footer()}`;
  return pageShell("Contact | Business Growth Check", body, `<meta name="description" content="Contact Business Growth Check. Email support@growyourbusiness.store."><link rel="canonical" href="https://growyourbusiness.store/contact">`, "", "Contact Business Growth Check. Email support@growyourbusiness.store.", "");
}

function guideLeadResponse() {
  return guidePage({
    slug: "/guides/5-minute-lead-response-rule",
    title: "5-Minute Lead Response Rule for Small Business",
    metaDescription: "Reply to new leads within five minutes. Why fast replies win jobs, how to set a simple rule, and how to track it. Free check.",
    h1: "The 5-Minute Lead Response Rule",
    directAnswer: "Reply to every new lead within five minutes when you can, and always the same day. Speed beats a perfect message: a fast, clear reply wins more jobs than a slow, polished one.",
    intro: "This guide is for owners who already get some inquiries but lose them to slow replies. It covers why speed matters, how to set a simple rule, and how to track it without extra tools. No invented statistics, no fake case studies.",
    extra: `<section class="guide-sec"><h3>The 5-minute rule in practice</h3><p>Set a timer or a phone reminder for new messages. If you cannot reply in five minutes, send a short holding message: who you are, that you received the message, and when you will call back. Then follow up as promised. Consistency builds trust.</p><p>Share the rule with anyone who answers the phone or inbox. When the whole team knows the standard, gaps shrink fast. Review missed replies each week and fix the cause, not the person.</p></section><section class="guide-sec"><h3>Low-cost ways to speed up</h3><p>Use saved replies for common questions. Turn on notifications for your main channels. Add a short form to your site so callers can leave details. Route calls to a second phone during busy hours. None of these needs a big budget.</p><p>Test one change at a time for two weeks. Keep what reduces wait time. Drop what adds work without results.</p></section><section class="guide-sec"><h3>Tracking and reviewing</h3><p>Count new leads, replies within five minutes, and jobs won each week. If replies are fast but jobs are low, your offer or price may need work. If replies are slow, fix routing or coverage first.</p><p>Share the numbers with your team. When everyone sees the link between fast replies and new jobs, the habit sticks.</p></section><section class="guide-sec"><h3>A 30-day plan</h3><p>Week one: write the five-minute rule and tell the team. Week two: add saved replies and turn on notifications. Week three: add a callback form to your site. Week four: review the numbers and adjust. By the end of the month, fast replies become normal, not heroic.</p></section>`,
    sections: [
      { h2: "Why does response speed matter?", body: "<p>When someone asks for a service, they often contact more than one business. The first clear reply often wins the job, even if it is not the cheapest. A slow reply can look like poor service before any work begins.</p><p>Speed is also a signal of care. A fast reply tells the customer you are organized and easy to work with. That feeling carries into the job itself.</p>" },
      { h2: "What is the 5-minute lead response rule?", body: "<p>The rule is simple: reply to every new lead within five minutes when you can. If you cannot, send a short holding message and call back the same day. The goal is not perfection; it is a clear, fast next step.</p><p>Write the rule in one sentence and put it where you work. Make it a habit, not a heroic effort.</p>" },
      { h2: "How do you reply fast without being always on?", body: "<p>You do not need to answer every message yourself. Use saved replies, auto-replies with a callback time, and call forwarding during busy hours. A short form on your site captures details when you cannot talk.</p><p>Set office hours and tell callers when to expect a reply. Reliability beats availability.</p>" },
      { h2: "What should a fast reply say?", body: "<p>Keep it short: who you are, that you received the message, one question about their need, and a proposed next step. Avoid long quotes or forms in the first message.</p><p>Example: \"Hi, thanks for reaching out. I can help with that. Are you free for a quick call tomorrow morning, or would you prefer a quote by email?\"</p>" },
      { h2: "How do you handle after-hours inquiries?", body: "<p>After hours, set a clear expectation. A specific voicemail and a callback form work well. Tell callers when you will reply and give an emergency option if needed.</p><p>Do not promise instant replies you cannot deliver. A clear callback time builds more trust than silence.</p>" },
      { h2: "How do you measure response speed?", body: "<p>Track three numbers weekly: new leads, replies within five minutes, and jobs won. Write them in one place. If speed is high but wins are low, review your offer and price. If speed is low, fix routing and coverage.</p><p>Review the numbers every Friday for ten minutes. Small, regular reviews beat big plans that no one reads.</p>" },
      { h2: "What is the first step this week?", body: "<p>Write the five-minute rule and share it. Add one saved reply for your most common question. Turn on notifications for your main channel. Then check your missed-call log each morning.</p><p>Take the free 7-question check to see how follow-up speed and other growth habits score for your business.</p>" }
    ],
    table: { caption: "Fast reply checklist", headers: ["Step", "Action"], rows: [
      ["1", "Write the five-minute rule in one sentence"],
      ["2", "Share it with everyone who answers"],
      ["3", "Add one saved reply for common questions"],
      ["4", "Turn on notifications for main channels"],
      ["5", "Add a callback form to your site"],
      ["6", "Track leads, fast replies, and jobs weekly"]
    ]},
    internalLinks: [
      { href: "/test", text: "Take the free 7-question check" },
      { href: "/plan", text: "See the $49 plan" },
      { href: "/guides/missed-calls-after-hours", text: "How to stop missing customer calls after hours" },
      { href: "/guides/how-to-get-more-customers-for-small-business", text: "How to get more customers for a small business" }
    ],
    cta: "Score your growth readiness in one minute and find your first fix."
  });
}

function guidesIndex() {
  const body = `
    ${nav()}
    <section class="page-head"><span class="eyebrow">Guides</span><h1>Business growth guides</h1><p>Plain, honest guides for small business owners.</p></section>
    <ul style="list-style:none;padding:0;margin:24px 0;display:flex;flex-direction:column;gap:12px">
      <li><a href="/guides/how-to-grow-a-small-business"><strong>How to grow a small business</strong></a></li>
      <li><a href="/guides/how-to-get-more-google-reviews-for-small-business"><strong>How to get more Google reviews for small business</strong></a></li>
      <li><a href="/guides/how-to-get-more-customers-for-small-business"><strong>How to get more customers for small business</strong></a></li>
      <li><a href="/guides/missed-calls-after-hours"><strong>How to stop missing customer calls after hours</strong></a></li>
      <li><a href="/guides/5-minute-lead-response-rule"><strong>The 5-minute lead response rule</strong></a></li>
    </ul>
    ${footer()}`;
  return pageShell("Business Growth Guides", body, "", "", "Plain, honest guides for small business owners.");
}

function homePage() {
  return pageShell("Free Business Growth Readiness Check (1-Minute Assessment) | Business Growth Check", `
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

    <section class="section" aria-labelledby="niches-h">
      <div class="sec-head reveal">
        <span class="eyebrow">Programs by niche</span>
        <h2 id="niches-h">Growth checks for your type of business.</h2>
        <p>Short, focused pages for common business types. Each links to the free check.</p>
      </div>
      <div class="points">
        <div class="point reveal"><span class="point-ico">${ICON.target}</span><div><h3><a href="/for/local-service-businesses">Local service businesses</a></h3><p>Plumbers, cleaners, salons, and other local services.</p></div></div>
        <div class="point reveal"><span class="point-ico">${ICON.target}</span><div><h3><a href="/for/dental-and-medical-clinics">Dental and medical clinics</a></h3><p>Clinics that want a fuller schedule.</p></div></div>
        <div class="point reveal"><span class="point-ico">${ICON.target}</span><div><h3><a href="/for/contractors-and-trades">Contractors and trades</a></h3><p>Builders, electricians, roofers, and other trades.</p></div></div>
        <div class="point reveal"><span class="point-ico">${ICON.target}</span><div><h3><a href="/for/marketing-agencies">Marketing agencies</a></h3><p>Agencies that want steadier revenue.</p></div></div>
        <div class="point reveal"><span class="point-ico">${ICON.target}</span><div><h3><a href="/for/saas-startups">SaaS startups</a></h3><p>Founders building repeatable growth.</p></div></div>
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
  `, `<link rel="preload" as="image" href="/assets/hero.webp" type="image/webp" fetchpriority="high">
    <link rel="canonical" href="https://growyourbusiness.store/">
    <meta property="og:type" content="website">
    <meta property="og:title" content="Free Business Growth Readiness Check (1-Minute Assessment) | Business Growth Check">
    <meta property="og:description" content="Score your business growth readiness in 1 minute. 7 questions. See your score out of 21, your level, and the first fix to make this week.">
    <meta property="og:url" content="https://growyourbusiness.store/">
    <meta property="og:image" content="https://growyourbusiness.store/og-scorecard.png">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="Free Business Growth Readiness Check (1-Minute Assessment) | Business Growth Check">
    <meta name="twitter:description" content="Score your business growth readiness in 1 minute. 7 questions. See your score out of 21, your level, and the first fix to make this week.">
    <meta name="twitter:image" content="https://growyourbusiness.store/og-scorecard.png">
    <script type="application/ld+json">${JSON.stringify({"@context":"https://schema.org","@graph":[{"@type":"WebApplication","name":"Business Growth Check","url":"https://growyourbusiness.store/","applicationCategory":"BusinessApplication","operatingSystem":"Web","description":"Score your business growth readiness in 1 minute with 7 questions. See your score out of 21, your growth level, and your first fix.","offers":[{"@type":"Offer","name":"Free 7-question check","price":"0","priceCurrency":"USD"},{"@type":"Offer","name":"$49 growth plan","price":"49","priceCurrency":"USD"}]},{"@type":"FAQPage","mainEntity":[{"@type":"Question","name":"How long does the check take?","acceptedAnswer":{"@type":"Answer","text":"About one minute. There are 7 questions, each with a simple choice, and no account is needed."}},{"@type":"Question","name":"Is my data stored?","acceptedAnswer":{"@type":"Answer","text":"We store your answers, score and level only to build your result link. No account and no email needed."}},{"@type":"Question","name":"What is the $49 plan?","acceptedAnswer":{"@type":"Answer","text":"A one-time payment for a personalized growth roadmap, priority email support, and growth templates. No auto-renew."}},{"@type":"Question","name":"Do I need an account or a card to start?","acceptedAnswer":{"@type":"Answer","text":"No. The check is free and open. You only pay if you choose the $49 plan."}}]}]})}</script>`, "home", "Score your business growth readiness in 1 minute. 7 questions. See your score out of 21, your level, and the first fix to make this week.", "");
}

function testPage(niche) {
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
      ${niche ? `<p class="muted" style="margin-top:6px">Context: ${escapeHtml(nicheLabel(niche))}.</p>` : ""}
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
      var started = false;
      form.addEventListener('change', function(){ update(); if (!started) { started = true; try { if (typeof gtag === 'function') gtag('event', 'quiz_start', { page_path: location.pathname + location.search }); } catch (e) {} } });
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
          if (data.id) {
            try { if (typeof gtag === 'function') gtag('event', 'quiz_complete', { score: data.score, level: data.level, event_callback: function(){ window.location.href = '/result?id=' + data.id; } }); } catch (e) {}
            setTimeout(function(){ window.location.href = '/result?id=' + data.id; }, 300);
            return;
          }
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

async function resultPage(env, id) {
  let score = null, level = null;
  if (id && env && env.DB) {
    try {
      const row = await withSchema(env, () => env.DB.prepare("SELECT score, level FROM results WHERE id=?").bind(id).first());
      if (row) { score = Number(row.score); level = String(row.level); }
    } catch (e) { /* ignore */ }
  }
  const labels = {starting:"Starting out", growing:"Growing", scaling:"Scaling"};
  const lvlLabel = labels[level] || "Starting out";
  const title = score !== null ? `My Business Growth Check: ${score}/21 (${lvlLabel})` : "Business Growth Check Result";
  const desc = score !== null ? `I scored ${score} out of 21 (${lvlLabel}) on the Business Growth Check. See your own score in one minute.` : "See your Business Growth Check result: score out of 21 and growth level.";
  const head = `
    <link rel="canonical" href="https://growyourbusiness.store/result${id ? '/' + encodeURIComponent(id) : ''}">
    <meta property="og:type" content="website">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${desc}">
    <meta property="og:url" content="https://growyourbusiness.store/result${id ? '/' + encodeURIComponent(id) : ''}">
    <meta property="og:image" content="https://growyourbusiness.store/og-scorecard.png">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${desc}">
  `;
  return pageShell(title, `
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
            '<div class="share-card" style="margin-top:12px"><h2>The 5-Minute Lead Response Rule</h2><p>Fast replies win jobs. When a new inquiry arrives, the first clear reply often wins, even if it is not the cheapest. Aim to reply within five minutes when you can, or send a short holding message and call back the same day.</p></div>' +
            '<div class="share-card" style="margin-top:12px"><h2>Free Score Summary &amp; Top 3 Quick Wins</h2><p>Get your score and your top 3 fixes by email. Optional. No account needed.</p><div class="btn-row" style="margin-top:10px"><input id="email-input" type="email" placeholder="you@example.com" style="flex:1;min-width:180px;padding:12px 14px;border-radius:14px;border:1.5px solid #E8DACB"><button class="btn" id="email-btn" type="button">Send summary</button></div><p id="email-msg" class="muted" style="margin-top:8px;font-size:13px"></p></div>' +
            '<div class="btn-row" style="margin-top:12px">' +
              '<button class="btn" id="share-btn" type="button">Share result</button>' +
              '<a class="btn" href="/plan">Get the full roadmap &amp; templates — $49</a>' +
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
        var emailBtn = document.getElementById('email-btn'), emailInput = document.getElementById('email-input'), emailMsg = document.getElementById('email-msg');
        if (emailBtn) emailBtn.addEventListener('click', async function(){
          try { if (typeof gtag === 'function') gtag('event', 'lead_submit', { page_path: location.pathname + location.search }); } catch (e) {}
          var val = (emailInput.value || '').trim();
          emailMsg.textContent = '';
          emailBtn.disabled = true; emailBtn.textContent = 'Sending…';
          try {
            var res = await fetch('/api/email-summary', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({email: val, id: (new URLSearchParams(location.search)).get('id'), score: s, level: lvl, answers: r.answers})});
            var d = await res.json();
            if (d && d.ok) { emailMsg.textContent = 'Sent. Check your inbox.'; emailInput.value = ''; }
            else { emailMsg.textContent = (d && (d.error === 'email_not_configured' ? 'Email sending is not configured yet.' : (d.detail || d.error || 'Something went wrong.'))) || 'Something went wrong.'; }
          } catch (e) { emailMsg.textContent = 'Connection problem. Please try again.'; }
          emailBtn.disabled = false; emailBtn.textContent = 'Send summary';
        });
        if (shareBtn) shareBtn.addEventListener('click', async function(){
          var text = 'I scored ' + s + '/21 (' + (labels[lvl] || lvl) + ') on the Business Growth Check';
          if (navigator.share) { try { await navigator.share({title:'My Business Growth Check', text:text, url:location.href}); } catch (e) {} }
          else { copy(); }
        });
        if (window.__countUp) window.__countUp(wrap);
        try { if (typeof gtag === 'function') gtag('event', 'result_view', { score: s, level: lvl, page_path: location.pathname + location.search }); } catch (e) {}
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
  `, head, "", desc, "");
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

let POLAR_CACHE = null;
const CHECKOUT_STATUS_CACHE = new Map();
const CHECKOUT_RATE = new Map();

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

  if (path === "/api/checkout-status" && method === "GET") {
    const u = new URL(request.url);
    const checkoutId = (u.searchParams.get("checkout_id") || "").trim();
    if (!checkoutId) return json({error:"checkout_id_required"},400);
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "unknown";
    const now = Date.now();
    const rl = CHECKOUT_RATE.get(ip);
    if (!rl || now - rl.start > 60000) { CHECKOUT_RATE.set(ip, {start: now, count: 1}); }
    else { rl.count += 1; if (rl.count > 5) return json({error:"rate_limited"},429); }
    const cached = CHECKOUT_STATUS_CACHE.get(checkoutId);
    if (cached && now - cached.at < 30000) return json(cached.payload);
    const token = env.POLAR_API_KEY;
    if (!token) return json({error:"polar_not_configured"},503);
    let resp, data;
    try {
      resp = await fetch("https://api.polar.sh/v1/checkouts/" + encodeURIComponent(checkoutId), { headers: { "Authorization": "Bearer " + token } });
      data = await resp.json();
    } catch (e) { return json({error:"polar_error"},502); }
    if (!resp.ok) {
      if (resp.status === 404) return json({error:"not_found"},404);
      return json({error:"polar_error"},502);
    }
    const status = String(data.status || "");
    const paid = status === "succeeded" || status === "confirmed" || status === "paid";
    const payload = {
      checkout_id: data.id,
      status,
      amount: data.amount,
      currency: data.currency,
      product_name: (data.product && data.product.name) ? data.product.name : null,
      paid,
      created_at: data.created_at
    };
    CHECKOUT_STATUS_CACHE.set(checkoutId, {at: now, payload});
    return json(payload);
  }

  if (path === "/api/admin/polar" && method === "GET") {
    const key = request.headers.get("x-admin-key") || "";
    if (!env.ADMIN_PASSWORD || key !== env.ADMIN_PASSWORD) return json({error:"unauthorized"},401);
    const u = new URL(request.url);
    const checkoutId = (u.searchParams.get("checkout_id") || "").trim();
    if (!checkoutId) return json({error:"checkout_id_required"},400);
    const token = env.POLAR_API_KEY;
    if (!token) return json({error:"polar_not_configured"},503);
    const now = Date.now();
    const cacheKey = "polar:" + checkoutId;
    if (POLAR_CACHE && POLAR_CACHE.key === cacheKey && now - POLAR_CACHE.at < 45000) {
      return json(POLAR_CACHE.payload);
    }
    let checkout = null;
    try {
      const cr = await fetch("https://api.polar.sh/v1/checkouts/" + encodeURIComponent(checkoutId), { headers: { "Authorization": "Bearer " + token } });
      if (cr.ok) checkout = await cr.json();
    } catch (e) { /* ignore */ }
    let orders = [];
    try {
      const or = await fetch("https://api.polar.sh/v1/orders?limit=10", { headers: { "Authorization": "Bearer " + token } });
      if (or.ok) { const d = await or.json(); orders = Array.isArray(d.items) ? d.items : []; }
    } catch (e) { /* ignore */ }
    const payload = {
      checkout: checkout ? {
        id: checkout.id,
        status: checkout.status,
        amount: checkout.amount,
        currency: checkout.currency,
        product_id: checkout.product_id,
        customer_email: checkout.customer_email,
        created_at: checkout.created_at,
        expires_at: checkout.expires_at
      } : null,
      orders: orders.map((o) => ({
        id: o.id,
        amount: o.amount,
        status: o.status,
        product_id: o.product_id,
        customer_email: o.customer_email,
        created_at: o.created_at
      })),
      cached_at: new Date().toISOString()
    };
    POLAR_CACHE = { key: cacheKey, at: now, payload };
    return json(payload);
  }

  if (path === "/api/polar-webhook" && method === "POST") {
    let body = null;
    try { body = await request.json(); } catch { body = null; }
    const eventType = String((body && (body.type || body.event)) || "").toLowerCase();
    const data = (body && (body.data || body)) || {};
    const status = String(data.status || "").toLowerCase();
    const paid = data.paid === true || status === "paid" || eventType.includes("paid");
    if (paid) {
      try {
        const apiKey = env.RESEND_API_KEY || env.EMAIL_API_KEY;
        const from = env.EMAIL_FROM || "support@growyourbusiness.store";
        if (apiKey) {
          const productName = data.product_name || data.product?.name || "Business Growth Check - $49 one-time";
          const amount = (typeof data.amount === "number" ? data.amount : 4900) / 100;
          const customerEmail = data.customer_email || data.customer?.email || "(unknown)";
          const when = data.created_at || new Date().toISOString();
          await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { "Authorization": "Bearer " + apiKey, "content-type": "application/json" },
            body: JSON.stringify({
              from,
              to: ["mcali.fastfood1@gmail.com"],
              subject: "New $49 payment received",
              text: "Product: " + productName + "\nAmount: $" + amount.toFixed(2) + "\nCustomer: " + customerEmail + "\nTime: " + when
            })
          });
        }
      } catch (e) { /* never break webhook */ }
    }
    return json({ok: true});
  }

  if (path === "/api/email-summary" && method === "POST") {
    let body; try { body = await request.json(); } catch { return json({error:"bad_json"},400); }
    const email = String(body.email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({error:"invalid_email"},400);
    let score = body.score, level = body.level, answers = body.answers;
    const id = body.id;
    if (id) {
      try {
        const row = await withSchema(env, () => env.DB.prepare("SELECT score, level, answers FROM results WHERE id=?").bind(id).first());
        if (row) { score = Number(row.score); level = row.level; try { answers = JSON.parse(row.answers); } catch {} }
      } catch (e) { /* ignore */ }
    }
    const lvlLabel = ({starting:"Starting out", growing:"Growing", scaling:"Scaling"})[level] || "Starting out";
    const TIPS = [
      {short:"Ideal customer", tip:"Write one sentence that describes your best customer, and use it in your next post."},
      {short:"Lead generation", tip:"Pick one simple way to get leads every week, and put it on your calendar."},
      {short:"Personalization", tip:"Add one personal line to your next 10 outreach messages."},
      {short:"Pipeline tracking", tip:"List every open lead in one place and update it once a week."},
      {short:"Follow-up speed", tip:"Reply to every new lead the same day, even with a short message."},
      {short:"Sales–marketing alignment", tip:"Hold a 15-minute weekly talk between sales and marketing."},
      {short:"ROI tracking", tip:"Ask each new customer how they found you, and write it down for 30 days."}
    ];
    let weak = "";
    if (Array.isArray(answers) && answers.length === 7) {
      const idx = answers.map((v, i) => ({i, v: Number(v) || 0})).sort((a, b) => (a.v - b.v) || (a.i - b.i)).slice(0, 3);
      weak = idx.map((o, k) => `${k + 1}. ${TIPS[o.i].short}: ${TIPS[o.i].tip}`).join("\n");
    }
    const apiKey = env.RESEND_API_KEY || env.EMAIL_API_KEY;
    const from = env.EMAIL_FROM || env.RESEND_FROM || "support@growyourbusiness.store";
    if (!apiKey) return json({error:"email_not_configured"},503);
    try {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {"Authorization": `Bearer ${apiKey}`, "content-type": "application/json"},
        body: JSON.stringify({
          from,
          to: [email],
          subject: `Your Business Growth Check: ${score}/21 (${lvlLabel})`,
          text: `You scored ${score} out of 21 (${lvlLabel}).\n\nTop 3 quick wins:\n${weak || "Take the check again to see your weak spots."}\n\nStart the full check: https://growyourbusiness.store/test\nSee the $49 plan: https://growyourbusiness.store/plan\n\nBusiness Growth Check team`
        })
      });
      if (!resp.ok) {
        const t = await resp.text();
        return json({error:"send_failed", detail: t}, 502);
      }
      return json({ok: true});
    } catch (e) {
      return json({error:"send_failed", detail: String(e && e.message ? e.message : e)}, 502);
    }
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

const NOT_FOUND = `<!doctype html><html lang="en"><head><script async src="https://www.googletagmanager.com/gtag/js?id=G-4Y3SHJNMMT"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-4Y3SHJNMMT');</script><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#FFF3E8"><title>404 — Business Growth Check</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#FFF3E8;color:#141A2E;font-family:"Bricolage Grotesque",system-ui,sans-serif;text-align:center;padding:24px}a{display:inline-block;margin-top:10px;background:#2B4BFF;color:#fff;padding:14px 24px;border-radius:16px;text-decoration:none;font-weight:600}</style></head><body><div><h1 style="font-size:56px;margin:0 0 8px">404</h1><p style="color:#5B6478;margin:0">This page does not exist.</p><a href="/">Back home</a></div></body></html>`;

function sitemapXml() {
  const nicheUrls = NICHES.map(n => `https://growyourbusiness.store/for/${n.slug}`);
  const urls = [
    "https://growyourbusiness.store/",
    "https://growyourbusiness.store/test",
    "https://growyourbusiness.store/plan",
    "https://growyourbusiness.store/contact",
    "https://growyourbusiness.store/guides",
    "https://growyourbusiness.store/guides/how-to-grow-a-small-business",
    "https://growyourbusiness.store/guides/how-to-get-more-google-reviews-for-small-business",
    "https://growyourbusiness.store/guides/how-to-get-more-customers-for-small-business",
    "https://growyourbusiness.store/guides/missed-calls-after-hours",
    "https://growyourbusiness.store/guides/5-minute-lead-response-rule"
  ].concat(nicheUrls);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u=>`  <url><loc>${u}</loc></url>`).join("\n")}\n</urlset>`;
}

export default {
  async fetch(request, env) {
    try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/,"") || "/";
    const method = request.method.toUpperCase();

    if (path.startsWith("/api/")) return handleApi(request, env, url);
    if (path.startsWith("/assets/")) return asset(path.slice(8));
    if (path === "/favicon.svg" || path === "/favicon.ico") return favicon();

    if (url.protocol === "http:") {
      const u = new URL(request.url); u.protocol = "https:"; return Response.redirect(u.toString(), 301);
    }
    if (path === "/check") {
      const u = new URL(request.url); u.pathname = "/test"; return Response.redirect(u.toString(), 301);
    }
    if (path === "/blog" || path.startsWith("/blog/")) {
      return Response.redirect("https://growyourbusiness.store/guides", 301);
    }
    if (path === "/og-scorecard.png") return ogImage();
    if (path === "/") return html(homePage());
    if (path === "/test") return html(testPage(url.searchParams.get("niche")));
    const resultMatch = path.match(/^\/result(?:\/(.+))?$/);
    if (resultMatch) return html(await resultPage(env, resultMatch[1] ? decodeURIComponent(resultMatch[1]) : url.searchParams.get("id")));
    if (path === "/plan") return html(planPage(env));
    if (path === "/admin") return html(adminPage());
    if (path === "/contact") return html(contactPage());
    if (path === "/guides") return html(guidesIndex());
    const forMatch = path.match(/^\/for\/(.+)$/);
    if (forMatch) {
      const page = nichePage(decodeURIComponent(forMatch[1]));
      if (page) return html(page);
    }
    if (path === "/guides/how-to-grow-a-small-business") return html(guideGrow());
    if (path === "/guides/how-to-get-more-google-reviews-for-small-business") return html(guideReviews());
    if (path === "/guides/how-to-get-more-customers-for-small-business") return html(guideCustomers());
    if (path === "/guides/missed-calls-after-hours") return html(guideCalls());
    if (path === "/guides/5-minute-lead-response-rule") return html(guideLeadResponse());
    if (path === "/sitemap.xml") return new Response(sitemapXml(), { status: 200, headers: { "content-type": "application/xml; charset=utf-8" } });
    if (path === "/robots.txt") return new Response("User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nSitemap: https://growyourbusiness.store/sitemap.xml\n", { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
    return html(NOT_FOUND, 404);
    } catch (e) {
      return json({error: "worker_exception", detail: String(e && e.message ? e.message : e), stack: String(e && e.stack ? e.stack : "")}, 500);
    }
  }
};
