export const SITE_CSS = String.raw`
:root{color-scheme:dark;--bg:#0b1020;--bg-soft:#0f1730;--card:#111a2e;--line:#26304b;--line-soft:#1c2540;--text:#f2f5ff;--muted:#9ba8c7;--accent:#7c6cff;--accent-strong:#6554f2;--ok:#7ee2b8;--warn:#f6d98a;--danger:#ff8f9c;--info:#96c8ff;font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--text);line-height:1.55;font-size:16px}
a{color:var(--info)}
a:hover{text-decoration:underline}
img{max-width:100%}
:focus-visible{outline:2px solid var(--info);outline-offset:2px;border-radius:4px}
.skip-link{position:absolute;left:-9999px;top:0;background:var(--accent);color:#fff;padding:10px 14px;z-index:100}
.skip-link:focus{left:12px;top:12px}
.container{max-width:1120px;margin:0 auto;padding:0 24px}
.site-header{border-bottom:1px solid var(--line);position:sticky;top:0;background:rgba(11,16,32,.94);backdrop-filter:blur(8px);z-index:20}
.nav-wrap{display:flex;align-items:center;gap:18px;min-height:64px;flex-wrap:wrap;padding-top:8px;padding-bottom:8px}
.brand{font-weight:750;letter-spacing:-.02em;color:var(--text);text-decoration:none;white-space:nowrap}
.nav{display:flex;gap:16px;flex-wrap:wrap;align-items:center;margin-right:auto}
.nav a{color:var(--muted);text-decoration:none;font-size:14px}
.nav a:hover{color:var(--text)}
.nav-actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:1px solid transparent;border-radius:9px;background:var(--accent);color:#fff;padding:10px 15px;font-weight:650;font-size:14px;cursor:pointer;text-decoration:none;font-family:inherit}
.btn:hover{background:var(--accent-strong);text-decoration:none}
.btn:disabled{opacity:.55;cursor:not-allowed}
.btn-secondary{background:transparent;border-color:#3c496b;color:var(--text)}
.btn-secondary:hover{background:#1a2440}
.btn-ghost{background:transparent;color:var(--muted);border-color:transparent}
.btn-ghost:hover{background:#16203a;color:var(--text)}
.btn-danger{background:#a33a4a}
.btn-danger:hover{background:#8f2f3e}
.btn-small{padding:6px 10px;font-size:13px;border-radius:7px}
.hero{padding:84px 0 56px}
.eyebrow{color:var(--muted);font-size:13px;letter-spacing:.08em;text-transform:uppercase;margin:0 0 12px}
h1{font-size:clamp(36px,6vw,64px);line-height:1.05;letter-spacing:-.04em;margin:0 0 18px;max-width:820px}
h2{font-size:clamp(24px,3vw,34px);letter-spacing:-.03em;margin:0 0 12px}
h3{font-size:18px;margin:0 0 8px}
p{margin:0 0 14px}
.lead{color:var(--muted);font-size:18px;max-width:700px}
.muted{color:var(--muted)}
.small{font-size:13px}
.actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:24px}
.section{padding:56px 0;border-top:1px solid var(--line-soft)}
.section-head{max-width:720px;margin-bottom:28px}
.grid{display:grid;gap:16px}
.grid-2{grid-template-columns:repeat(auto-fit,minmax(280px,1fr))}
.grid-3{grid-template-columns:repeat(auto-fit,minmax(250px,1fr))}
.grid-4{grid-template-columns:repeat(auto-fit,minmax(210px,1fr))}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:20px}
.card h3{font-size:17px}
.card p:last-child{margin-bottom:0}
.price-card{display:flex;flex-direction:column;gap:8px}
.price{font-size:34px;font-weight:760;letter-spacing:-.03em}
.price small{font-size:14px;color:var(--muted);font-weight:500}
.plan-list{list-style:none;padding:0;margin:8px 0 16px;display:grid;gap:6px;font-size:14px;color:var(--muted)}
.plan-list li{padding-left:18px;position:relative}
.plan-list li:before{content:"";position:absolute;left:0;top:8px;width:7px;height:7px;border-radius:50%;background:var(--ok)}
.badge{display:inline-block;padding:3px 9px;border-radius:99px;font-size:12px;font-weight:600;border:1px solid #3c496b;color:var(--muted);white-space:nowrap}
.badge-ok{color:var(--ok);border-color:#2f6b58}
.badge-warn{color:var(--warn);border-color:#7b6530}
.badge-danger{color:var(--danger);border-color:#7a3643}
.badge-info{color:var(--info);border-color:#35507a}
.alert{border:1px solid #3c496b;background:#131c33;border-radius:10px;padding:12px 14px;font-size:14px;margin:0 0 16px}
.alert-warn{border-color:#7b6530;background:#2a2313;color:var(--warn)}
.alert-danger{border-color:#7a3643;background:#2c161d;color:var(--danger)}
.alert-ok{border-color:#2f6b58;background:#12271f;color:var(--ok)}
details{border:1px solid var(--line);border-radius:10px;padding:14px 16px;background:var(--card);margin-bottom:10px}
details summary{cursor:pointer;font-weight:600}
details p{margin-top:10px;color:var(--muted)}
.site-footer{border-top:1px solid var(--line);padding:32px 0 48px;color:var(--muted);font-size:14px}
.footer-links{display:flex;gap:16px;flex-wrap:wrap;margin-bottom:12px}
.footer-links a{color:var(--muted)}
.prose{max-width:760px}
.prose h2{margin-top:28px}
.prose ul{padding-left:22px}
.auth-wrap{max-width:480px;margin:56px auto;padding:0 20px}
.auth-card{padding:28px}
.form-grid{display:grid;gap:14px}
.field{display:grid;gap:6px}
.field label{font-size:13px;color:var(--muted);font-weight:600}
.field input,.field select,.field textarea{width:100%;padding:10px 12px;border:1px solid #35415f;border-radius:9px;background:#0b1328;color:var(--text);font-family:inherit;font-size:14px}
.field textarea{min-height:84px;resize:vertical}
.field .hint{font-size:12px;color:var(--muted)}
.field .error{font-size:12px;color:var(--danger);min-height:0}
.form-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.check{display:flex;gap:8px;align-items:flex-start;font-size:14px;color:var(--text)}
.check input{width:16px;height:16px;margin-top:3px}
.app-shell{min-height:100vh;display:flex;flex-direction:column}
.topbar{display:flex;align-items:center;gap:14px;padding:12px 20px;border-bottom:1px solid var(--line);background:var(--bg-soft);flex-wrap:wrap}
.topbar .spacer{flex:1}
.who{font-size:13px;color:var(--muted);text-align:right}
.app-layout{display:grid;grid-template-columns:220px minmax(0,1fr);flex:1}
.sidebar{padding:18px 12px;border-right:1px solid var(--line);display:flex;flex-direction:column;gap:4px;background:#0d1428}
.sidebar a{padding:10px 12px;border-radius:8px;color:var(--muted);text-decoration:none;font-size:14px}
.sidebar a:hover{background:#17213b;color:var(--text)}
.sidebar a.active{background:#202b49;color:#fff;font-weight:600}
.main{padding:26px 28px 60px;min-width:0}
.main h1{font-size:28px;margin-bottom:6px;letter-spacing:-.03em}
.page-head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;margin-bottom:18px}
.page-head p{margin:0;color:var(--muted)}
.metric-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:20px}
.metric{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.metric small{color:var(--muted);display:block;font-size:12px}
.metric strong{font-size:26px;font-weight:750;display:block;margin-top:6px;letter-spacing:-.02em}
.stack{display:grid;gap:16px}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.row-between{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:12px;background:var(--card)}
table{width:100%;border-collapse:collapse;min-width:560px;font-size:14px}
th,td{text-align:left;padding:11px 12px;border-bottom:1px solid var(--line-soft);vertical-align:top}
th{color:var(--muted);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.04em}
tr:last-child td{border-bottom:0}
.table-wrap td .btn{margin:2px 4px 2px 0}
.empty{padding:28px;text-align:center;color:var(--muted);border:1px dashed var(--line);border-radius:12px}
.panel{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px}
.panel h3{margin-bottom:10px}
.list{list-style:none;padding:0;margin:0;display:grid;gap:10px}
.list li{padding:10px 12px;border:1px solid var(--line-soft);border-radius:9px;background:#0e1730}
.timeline{list-style:none;padding:0;margin:0;display:grid;gap:8px}
.timeline li{border-left:2px solid var(--line);padding:2px 0 2px 12px;font-size:14px}
.code-box{background:#0a1124;border:1px solid var(--line);border-radius:9px;padding:10px 12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;overflow-x:auto;white-space:pre-wrap;word-break:break-all}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}
.tabs button{border:1px solid #3c496b;background:transparent;color:var(--muted);border-radius:8px;padding:8px 12px;cursor:pointer;font-family:inherit;font-size:14px}
.tabs button.active{background:#202b49;color:#fff;border-color:#4a5a86}
.inline-form{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end}
.inline-form .field{flex:1;min-width:160px}
.banner-strip{padding:10px 20px;background:#2a2313;color:var(--warn);font-size:13px;border-bottom:1px solid #7b6530}
.hidden{display:none!important}
@media (max-width:900px){.app-layout{grid-template-columns:1fr}.sidebar{flex-direction:row;overflow-x:auto;border-right:0;border-bottom:1px solid var(--line);padding:10px 12px}.sidebar a{white-space:nowrap}.main{padding:18px 16px 48px}}
@media (max-width:640px){.container{padding:0 16px}.hero{padding:48px 0 36px}.nav{margin-right:0;width:100%;order:3}.topbar{padding:10px 14px}.who{text-align:left}.metric strong{font-size:22px}}
/* ScaleFlow workspace design */
body[data-page="app"]{background:radial-gradient(1200px 600px at 75% -10%,rgba(50,92,230,.16),transparent 60%),#050912}
body[data-page="app"] .app-shell{display:flex;align-items:stretch;min-height:100vh;flex-direction:row;padding:12px;gap:12px}
body[data-page="app"] .sidebar{width:236px;flex:0 0 236px;background:#080d19;border:1px solid #141d31;border-radius:18px;padding:20px 12px 14px;display:flex;flex-direction:column;gap:6px;position:sticky;top:12px;height:calc(100vh - 24px);overflow-y:auto}
.sf-brand{display:flex;align-items:center;padding:4px 10px 18px;text-decoration:none;font-size:22px;font-weight:850;letter-spacing:.02em;color:#f4f7ff}
.sf-brand:hover{text-decoration:none}
.sf-brand span{background:linear-gradient(92deg,#4f7cff,#8b5cf6);-webkit-background-clip:text;background-clip:text;color:transparent}
.sidebar-workspace{padding:0 10px 10px}
.sidebar-workspace .badge{max-width:100%;overflow:hidden;text-overflow:ellipsis}
.side-nav{display:flex;flex-direction:column;gap:4px}
body[data-page="app"] .sidebar .side-nav a{display:flex;align-items:center;gap:12px;padding:11px 13px;border-radius:11px;color:#93a0bf;font-size:14px;font-weight:550;text-decoration:none;border:1px solid transparent}
.side-nav a svg{width:18px;height:18px;flex:0 0 18px;opacity:.92}
body[data-page="app"] .sidebar .side-nav a:hover{background:#0f1728;color:#eef2ff}
body[data-page="app"] .sidebar .side-nav a.active{background:linear-gradient(90deg,#1a2a5c,#131f44);border-color:rgba(79,124,255,.38);color:#fff;box-shadow:0 6px 18px rgba(20,45,130,.28)}
.sidebar-foot{margin-top:auto;padding:12px 6px 2px;border-top:1px solid #141d31;display:flex;flex-direction:column;gap:10px}
body[data-page="app"] .sidebar-foot .who{text-align:left;font-size:12px;line-height:1.5;color:#8794b3;word-break:break-word}
.app-content{flex:1;min-width:0;display:flex;flex-direction:column}
body[data-page="app"] .main{padding:14px 20px 48px;max-width:1400px;width:100%;margin:0 auto}
.sf-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap;margin:6px 0 20px}
.sf-head h1{font-size:30px;font-weight:780;letter-spacing:-.03em;margin:0 0 4px;color:#f6f8ff}
.sf-head p{margin:0}
.sf-head-controls{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.sf-pill{display:inline-flex;align-items:center;gap:8px;background:#0d1424;border:1px solid #1e2942;border-radius:11px;padding:9px 12px;color:#c9d3ec;font-size:13px;text-decoration:none;font-family:inherit;cursor:pointer;font-weight:600}
.sf-pill:hover{border-color:#33456f;color:#fff;text-decoration:none}
.sf-pill svg{width:16px;height:16px;color:#7f8fb0;flex:0 0 16px}
.sf-pill select{background:transparent;border:0;color:#e6ecff;font-family:inherit;font-size:13px;font-weight:600;outline:none;cursor:pointer;padding-right:2px}
.sf-pill select option{background:#0d1424;color:#e6ecff}
.sf-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:14px;margin-bottom:16px}
.sf-kpi,.sf-card{background:linear-gradient(180deg,#0f1626,#0c1220);border:1px solid #1a2438;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.22)}
.sf-kpi{padding:16px 16px 10px;display:flex;flex-direction:column;min-width:0}
.sf-kpi-top{display:flex;align-items:center;gap:10px;margin-bottom:12px}
.sf-ico{width:34px;height:34px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex:0 0 34px}
.sf-ico svg{width:17px;height:17px}
.sf-ico-blue{background:rgba(63,123,255,.18);color:#5b93ff}
.sf-ico-purple{background:rgba(139,92,246,.18);color:#a17bff}
.sf-ico-teal{background:rgba(34,199,199,.16);color:#35d3d3}
.sf-ico-green{background:rgba(53,208,127,.16);color:#41dd90}
.sf-ico-orange{background:rgba(255,138,61,.16);color:#ff9c58}
.sf-kpi-label{font-size:13px;color:#c4cfe8;font-weight:600;line-height:1.25}
.sf-kpi-value{font-size:32px;font-weight:800;letter-spacing:-.03em;color:#f7f9ff;line-height:1.1}
.sf-kpi-delta{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;font-weight:700}
.sf-delta{display:inline-flex;align-items:center;gap:2px}
.sf-up{color:#3ddc84}
.sf-down{color:#ff7a8a}
.sf-flat{color:#8e9bb8}
.sf-kpi-compare{color:#7f8cac;font-weight:500}
.sf-spark{margin-top:8px;height:46px}
.sf-spark svg{width:100%;height:46px;display:block;overflow:visible}
.sf-card{padding:18px 18px 16px;margin-bottom:16px}
.sf-card h2{font-size:17px;font-weight:700;letter-spacing:-.01em;margin:0;color:#eef2ff}
.sf-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px}
.sf-seg{display:inline-flex;background:#0a101d;border:1px solid #1c2740;border-radius:9px;padding:3px;gap:2px}
.sf-seg button{border:0;background:transparent;color:#8e9bb8;font-family:inherit;font-size:12px;font-weight:600;padding:6px 12px;border-radius:7px;cursor:pointer}
.sf-seg button.active{background:#1b2f63;color:#fff;box-shadow:0 2px 10px rgba(30,70,200,.35)}
.sf-chart{position:relative}
.sf-chart svg{width:100%;height:auto;display:block}
.sf-chart-empty{color:#8e9bb8;font-size:13px;margin:8px 0 0}
.sf-grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-bottom:16px}
.sf-grid-3 .sf-card{margin-bottom:0}
.sf-grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-bottom:16px}
.sf-grid-2 .sf-card{margin-bottom:0}
.sf-donut-wrap{display:flex;align-items:center;gap:16px;margin-top:12px;flex-wrap:wrap}
.sf-donut{width:150px;height:150px;flex:0 0 150px}
.sf-donut svg{width:100%;height:100%;display:block}
.sf-legend{list-style:none;margin:0;padding:0;display:grid;gap:9px;flex:1;min-width:130px}
.sf-legend li{display:flex;align-items:center;gap:8px;font-size:13px;color:#cfd8ee;padding:0;border:0;background:transparent}
.sf-dot{width:9px;height:9px;border-radius:50%;flex:0 0 9px}
.sf-legend-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
.sf-legend-pct{color:#96a3c2;font-variant-numeric:tabular-nums;font-weight:600}
.sf-funnel{display:grid;gap:8px;margin-top:14px}
.sf-funnel-row{display:flex;align-items:center;gap:12px}
.sf-funnel-track{flex:1;display:flex;justify-content:center;min-width:0}
.sf-funnel-bar{height:34px;clip-path:polygon(0 0,100% 0,90% 100%,10% 100%);min-width:34px}
.sf-funnel-meta{flex:0 0 118px;display:grid;grid-template-columns:1fr auto;gap:0 6px;align-items:baseline}
.sf-funnel-label{grid-column:1/3;font-size:12px;color:#9aa7c7}
.sf-funnel-meta strong{font-size:16px;color:#f2f6ff}
.sf-funnel-pct{font-size:12px;font-weight:700;color:#3ddc84;text-align:right}
.sf-summary{display:grid;gap:12px;margin-top:12px}
.sf-sum-row{display:flex;align-items:center;gap:10px}
.sf-sum-text{flex:1;min-width:0}
.sf-sum-label{font-size:12px;color:#9aa7c7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sf-sum-value{display:flex;align-items:baseline;gap:8px;font-size:20px;font-weight:780;color:#f7f9ff;letter-spacing:-.02em}
.sf-sum-value .sf-delta{font-size:12px}
.sf-sum-spark{flex:0 0 92px;height:38px}
.sf-sum-spark svg{width:92px;height:38px;display:block;overflow:visible}
.sf-panel-title{font-size:15px;margin:0 0 10px}
@media (max-width:1180px){.sf-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}.sf-grid-3{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:900px){body[data-page="app"] .app-shell{flex-direction:column;padding:8px;gap:8px}body[data-page="app"] .sidebar{width:auto;flex:0 0 auto;height:auto;position:static;flex-direction:row;align-items:center;flex-wrap:wrap;padding:10px 12px;gap:8px;overflow:visible}.sf-brand{padding:2px 6px 2px 4px;font-size:19px}.sidebar-workspace{display:none}.side-nav{flex-direction:row;overflow-x:auto;flex:1;min-width:0}body[data-page="app"] .sidebar .side-nav a{white-space:nowrap;padding:8px 10px;gap:7px}.sidebar-foot{margin:0;padding:0;border:0;flex-direction:row;align-items:center;width:100%;justify-content:space-between}body[data-page="app"] .sidebar-foot .who{text-align:right}body[data-page="app"] .main{padding:8px 4px 40px}.sf-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.sf-grid-2,.sf-grid-3{grid-template-columns:1fr}}
@media (max-width:640px){.sf-kpis,.sf-grid-3{grid-template-columns:1fr}.sf-head h1{font-size:24px}.sf-funnel-meta{flex-basis:104px}}

/* SCALEFLOW premium public sales page */
:root{--sf-blue:#5b8cff;--sf-cyan:#53d5e8;--sf-ink:#080d18;--sf-panel:#101a2d;--sf-line:#22304a}
body{overflow-x:hidden}
.site-header{background:rgba(7,12,23,.92);border-bottom-color:rgba(130,158,210,.14)}
.brand{font-size:20px;letter-spacing:.08em;font-weight:900}
.brand:before{content:"S";display:inline-grid;place-items:center;width:27px;height:27px;margin-right:9px;border-radius:8px;background:linear-gradient(135deg,#477cff,#7b5cff);color:#fff;font-size:15px;vertical-align:middle}
.sf-hero{position:relative;isolation:isolate;overflow:hidden;padding:82px 0 28px;background:radial-gradient(ellipse at 75% 20%,rgba(51,106,228,.23),transparent 38%),radial-gradient(ellipse at 8% 15%,rgba(41,196,211,.10),transparent 30%),linear-gradient(180deg,#080d18,#0b1221 82%,#0b1020)}
.sf-hero:before{content:"";position:absolute;inset:0;z-index:-1;opacity:.24;background-image:linear-gradient(rgba(130,160,220,.08) 1px,transparent 1px),linear-gradient(90deg,rgba(130,160,220,.08) 1px,transparent 1px);background-size:48px 48px;mask-image:linear-gradient(90deg,transparent,#000 45%,#000)}
.sf-hero-grid{display:grid;grid-template-columns:minmax(0,.95fr) minmax(470px,1.05fr);align-items:center;gap:38px}
.sf-kicker{font-size:11px;letter-spacing:.16em;font-weight:800;color:#8daeff;margin:0 0 17px}
.sf-kicker-dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:#57d8d2;box-shadow:0 0 14px #57d8d2;margin-right:8px}
.sf-hero h1{font-size:clamp(44px,5.7vw,70px);line-height:1.02;letter-spacing:-.065em;max-width:660px;margin:0 0 22px;font-weight:850}
.sf-hero h1 span{background:linear-gradient(100deg,#76a5ff 8%,#5bd6df 78%);background-clip:text;-webkit-background-clip:text;color:transparent}
.sf-hero-lead{font-size:17px;line-height:1.75;color:#aebbd4;max-width:610px}
.sf-hero-actions{margin-top:28px}
.sf-btn-primary{background:linear-gradient(110deg,#4d7eff,#665df2);box-shadow:0 10px 28px rgba(68,104,238,.26);padding:13px 19px;border-radius:11px}
.sf-btn-primary:hover{background:linear-gradient(110deg,#6691ff,#796fff);transform:translateY(-1px)}
.sf-btn-secondary{border-color:#34435f;color:#e0e9ff;padding:13px 18px;border-radius:11px}
.sf-trust-row{display:flex;flex-wrap:wrap;gap:12px 20px;margin-top:26px;color:#a9b6cf;font-size:12px}
.sf-check{font-style:normal;color:#59d6bd;font-weight:900;margin-right:5px}
.sf-hero-visual{position:relative;min-width:0;padding:30px 12px 42px}
.sf-orbit{position:absolute;border:1px solid rgba(99,143,255,.18);border-radius:50%;pointer-events:none}
.sf-orbit-one{width:440px;height:440px;right:4%;top:0}
.sf-orbit-two{width:540px;height:540px;right:-8%;top:-50px;border-color:rgba(82,207,224,.10)}
.sf-window{position:relative;z-index:1;border:1px solid rgba(136,165,222,.28);border-radius:17px;background:rgba(10,17,31,.96);box-shadow:0 34px 90px rgba(0,0,0,.5),0 0 60px rgba(67,117,230,.13);overflow:hidden;transform:perspective(1200px) rotateY(-5deg) rotateX(2deg)}
.sf-window-top{height:43px;display:flex;align-items:center;justify-content:space-between;padding:0 14px;border-bottom:1px solid #202c43;color:#c8d5ef;font-size:10px;letter-spacing:.12em}
.sf-window-dots{display:flex;gap:5px}.sf-window-dots i{width:7px;height:7px;border-radius:50%;background:#4a5872}.sf-window-dots i:first-child{background:#f18b82}.sf-window-dots i:nth-child(2){background:#e7bd68}.sf-window-dots i:nth-child(3){background:#61c99b}
.sf-live{font-size:8px;letter-spacing:.08em;color:#7f93b7}.sf-live i,.sf-preview-foot i{display:inline-block;width:6px;height:6px;border-radius:50%;background:#58d8b3;margin-right:5px}
.sf-window-body{display:grid;grid-template-columns:116px 1fr;min-height:350px}
.sf-preview-sidebar{padding:17px 9px;display:flex;flex-direction:column;gap:7px;background:#0b1323;border-right:1px solid #202c43;color:#8291b1;font-size:10px}
.sf-preview-sidebar span,.sf-preview-sidebar b{padding:8px 9px;border-radius:6px}.sf-preview-sidebar b{background:#17264a;color:#e3ebff}
.sf-preview-main{padding:17px 16px}
.sf-preview-title{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}.sf-preview-title small{display:block;font-size:8px;color:#8294b8;letter-spacing:.12em}.sf-preview-title strong{display:block;font-size:18px;margin-top:3px}.sf-preview-avatar{width:28px;height:28px;display:grid;place-items:center;border-radius:9px;background:#1c3567;color:#9fc1ff;font-size:9px;font-weight:800}
.sf-preview-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:13px}.sf-preview-metrics div{padding:10px 9px;border:1px solid #263651;border-radius:8px;background:#101c31}.sf-preview-metrics small,.sf-preview-metrics em{display:block;color:#8c9dbd;font-size:8px;font-style:normal}.sf-preview-metrics b{display:block;font-size:22px;line-height:1.4;color:#edf3ff}.sf-preview-panel{border:1px solid #263651;border-radius:9px;padding:11px;background:#0e192b}.sf-preview-panel-head{display:flex;justify-content:space-between;margin-bottom:8px;font-size:10px}.sf-preview-panel-head small{font-size:7px;letter-spacing:.1em;color:#8c9dbd}
.sf-preview-step{display:flex;align-items:center;gap:9px;padding:8px 0;border-top:1px solid #1e2a40}.sf-preview-step>i{font-style:normal;display:grid;place-items:center;width:24px;height:24px;border-radius:7px;background:#172b4f;color:#86b0ff;font-size:9px}.sf-preview-step span{flex:1}.sf-preview-step b,.sf-preview-step small{display:block}.sf-preview-step b{font-size:9px}.sf-preview-step small{font-size:8px;color:#8392b1;margin-top:2px}.sf-preview-step em{font-style:normal;color:#8eaef1;font-size:7px;text-transform:uppercase;letter-spacing:.06em}
.sf-preview-foot{display:flex;justify-content:space-between;margin-top:11px;color:#8a9aba;font-size:7px;letter-spacing:.06em}
.sf-float-card{position:absolute;z-index:2;display:flex;align-items:center;gap:9px;padding:11px 14px;border:1px solid rgba(134,163,220,.28);border-radius:11px;background:rgba(14,24,42,.96);box-shadow:0 15px 35px rgba(0,0,0,.35)}.sf-float-top{top:7px;right:-4px}.sf-float-bottom{bottom:8px;left:-7px}.sf-float-icon{width:28px;height:28px;display:grid;place-items:center;border-radius:8px;background:#1c315d;color:#94b9ff}.sf-float-green{background:#123a39;color:#67e1c0}.sf-float-card b,.sf-float-card small{display:block}.sf-float-card b{font-size:10px}.sf-float-card small{font-size:8px;color:#92a1bf;margin-top:2px}
.sf-hero-bottom{display:flex;justify-content:space-between;gap:12px;padding-top:28px;margin-top:30px;border-top:1px solid rgba(137,164,215,.15);font-size:9px;letter-spacing:.14em;color:#8291ad}
.sf-proof-strip{background:#0d1628;border-top:1px solid #1b2a44;border-bottom:1px solid #1b2a44}
.sf-proof-grid{display:grid;grid-template-columns:repeat(4,1fr);padding-top:22px;padding-bottom:22px;gap:18px}.sf-proof-grid div{padding-left:17px;border-left:2px solid #385b9d}.sf-proof-grid b,.sf-proof-grid span{display:block}.sf-proof-grid b{font-size:13px;color:#e9efff}.sf-proof-grid span{font-size:11px;color:#8e9fbe;margin-top:3px}
.sf-section{padding:84px 0;border-top:1px solid rgba(117,144,194,.12)}
.sf-section-heading{max-width:720px;margin:0 0 34px}.sf-section-heading h2,.sf-agent-layout h2,.sf-control-card h2,.sf-final-cta h2{font-size:clamp(30px,4vw,46px);line-height:1.1;letter-spacing:-.045em;font-weight:800;margin-bottom:14px}.sf-section-heading>.muted{font-size:15px;line-height:1.8;max-width:660px}
.sf-pain-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.sf-pain-card{padding:25px;border:1px solid #26334b;border-radius:14px;background:linear-gradient(150deg,#121d31,#0d1525)}.sf-pain-card>span{font-size:11px;color:#80a7ff;letter-spacing:.12em}.sf-pain-card h3{margin-top:24px;font-size:19px}.sf-pain-card p{color:#9aa9c7;font-size:13px;line-height:1.75;margin:0}
.sf-dark-section{background:linear-gradient(180deg,#0a1221,#0b1020)}
.sf-capability-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.sf-capability{min-height:240px;padding:22px;border:1px solid #26344d;border-radius:13px;background:linear-gradient(145deg,#121d31,#0c1526);transition:transform .2s,border-color .2s}.sf-capability:hover{transform:translateY(-3px);border-color:#5277c3}.sf-capability-featured{background:radial-gradient(circle at 90% 0,rgba(68,121,255,.24),transparent 48%),linear-gradient(145deg,#172b4d,#101b30)}.sf-cap-icon{width:38px;height:38px;display:grid;place-items:center;border:1px solid #35558e;border-radius:10px;color:#9cc0ff;font-size:22px;margin-bottom:20px}.sf-cap-label{font-size:9px;letter-spacing:.12em;color:#86a9ed}.sf-capability h3{font-size:17px;margin:9px 0}.sf-capability p{color:#9baac7;font-size:12px;line-height:1.7}.sf-capability a{font-size:11px;color:#9dc0ff;text-decoration:none;font-weight:700}
.sf-flow{max-width:900px;margin:0 auto;border-top:1px solid #26344c}.sf-flow article{display:grid;grid-template-columns:58px 1fr auto;gap:16px;align-items:center;padding:22px 10px;border-bottom:1px solid #26344c}.sf-flow-number{font-size:22px;font-weight:850;color:#668ff0;letter-spacing:-.04em}.sf-flow h3{font-size:18px;margin:0 0 5px}.sf-flow p{font-size:13px;color:#9baac7;margin:0;line-height:1.65}.sf-flow-tag{font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:#8ea8d7;border:1px solid #2c426a;border-radius:99px;padding:7px 10px;white-space:nowrap}
.sf-agent-section{background:radial-gradient(ellipse at 15% 60%,rgba(48,100,215,.14),transparent 45%),#0a1120}.sf-agent-layout{display:grid;grid-template-columns:.9fr 1.1fr;gap:56px;align-items:center}.sf-agent-layout>div:first-child>p:not(.sf-kicker){color:#a2b0ca;font-size:15px;line-height:1.8;margin-bottom:24px}.sf-agent-stack{padding:10px;border:1px solid #273854;border-radius:16px;background:rgba(13,23,40,.8)}.sf-agent-row{display:flex;align-items:center;gap:12px;padding:13px 12px;border-bottom:1px solid #202f48}.sf-agent-row:last-child{border-bottom:0}.sf-agent-row>i{font-style:normal;width:29px;height:29px;display:grid;place-items:center;background:#172b4d;border-radius:8px;color:#8eb4ff;font-size:10px}.sf-agent-row span{flex:1}.sf-agent-row b,.sf-agent-row small{display:block}.sf-agent-row b{font-size:12px}.sf-agent-row small{font-size:10px;color:#8f9fbd;margin-top:3px}.sf-agent-row em{font-size:8px;letter-spacing:.08em;font-style:normal;color:#82a9ef}
.sf-control-card{display:grid;grid-template-columns:1fr 1fr;gap:38px;padding:38px;border:1px solid #2a3a57;border-radius:18px;background:radial-gradient(circle at 0 0,rgba(62,110,221,.17),transparent 45%),#101a2c}.sf-control-card>div>p:not(.sf-kicker){font-size:14px;line-height:1.8;color:#a2b1cb}.sf-control-list{list-style:none;margin:0;padding:0;display:grid;gap:13px;align-content:center}.sf-control-list li{display:flex;gap:10px;align-items:flex-start;color:#c6d2e8;font-size:13px}.sf-control-list i{font-style:normal;color:#5ed9bd;font-weight:900}
.sf-pricing-section{background:linear-gradient(180deg,#0c1424,#101a2c)}.sf-center{text-align:center;margin-left:auto;margin-right:auto}.sf-center .muted{margin-left:auto;margin-right:auto}.sf-pricing-section #founding{max-width:820px;margin:0 auto;padding:30px;border-radius:17px;background:linear-gradient(145deg,#142443,#10192b);border:1px solid #4265a2;box-shadow:0 22px 60px rgba(0,0,0,.22)}.sf-pricing-section #founding h3{font-size:21px}.sf-pricing-section #founding .price{font-size:48px;color:#fff}.sf-pricing-section #founding .plan-list{grid-template-columns:1fr 1fr;gap:12px 22px}.sf-pricing-section #founding .plan-list li{color:#bdcbe3;line-height:1.6}.sf-pricing-section #founding .actions{margin-top:22px}.sf-pricing-note{max-width:820px;margin:15px auto 0;color:#8798b7;font-size:11px;text-align:center}.sf-free-cta{max-width:820px;margin:22px auto 0;padding:18px 20px;border:1px solid #273750;border-radius:13px;display:flex;align-items:center;justify-content:space-between;gap:15px;background:#0d1728}.sf-free-cta b,.sf-free-cta span{display:block}.sf-free-cta b{font-size:13px}.sf-free-cta span{font-size:11px;color:#8e9fbe;margin-top:3px}
.sf-faq-layout{display:grid;grid-template-columns:.75fr 1.25fr;gap:45px}.sf-faq-layout .sf-section-heading{margin:0}.sf-text-link{font-size:12px;color:#9dbdff;text-decoration:none;font-weight:700}.sf-faq details{border-color:#27354d;background:#101a2c;padding:17px 18px}.sf-faq summary{font-size:13px;color:#e6edfc}.sf-faq p{font-size:12px;line-height:1.75;color:#a0aec8}
.sf-final-cta{padding:80px 0;text-align:center;background:radial-gradient(ellipse at 50% 100%,rgba(61,104,230,.24),transparent 55%),#0c1424;border-top:1px solid #273650}.sf-final-cta .container{max-width:760px}.sf-final-cta h2{max-width:650px;margin:0 auto 14px}.sf-final-cta p:not(.sf-kicker){color:#a7b5cf;font-size:14px}.sf-final-cta .actions{justify-content:center}
@media(max-width:1050px){.sf-hero-grid{grid-template-columns:1fr;gap:20px}.sf-hero-copy{max-width:760px}.sf-hero-visual{max-width:740px;width:100%;margin:0 auto}.sf-capability-grid{grid-template-columns:repeat(2,1fr)}.sf-agent-layout{gap:28px}}
@media(max-width:760px){.sf-hero{padding:55px 0 25px}.sf-hero-grid{grid-template-columns:minmax(0,1fr)}.sf-hero h1{font-size:clamp(42px,11vw,58px)}.sf-hero-lead{font-size:15px}.sf-hero-visual{padding:30px 0 38px}.sf-window{transform:none}.sf-window-body{grid-template-columns:86px 1fr;min-height:310px}.sf-preview-sidebar{font-size:8px;padding:12px 5px}.sf-preview-sidebar span,.sf-preview-sidebar b{padding:7px 5px}.sf-preview-main{padding:12px 9px}.sf-preview-metrics{gap:5px}.sf-preview-metrics div{padding:8px 6px}.sf-preview-metrics b{font-size:17px}.sf-preview-step{gap:6px}.sf-preview-step small{max-width:120px}.sf-preview-step em{display:none}.sf-float-top{right:-2px;top:0}.sf-float-bottom{left:-2px;bottom:0}.sf-float-card{padding:8px 9px}.sf-float-card b{font-size:9px}.sf-float-card small{font-size:7px}.sf-hero-bottom{font-size:7px;letter-spacing:.08em}.sf-proof-grid{grid-template-columns:repeat(2,1fr)}.sf-section{padding:62px 0}.sf-pain-grid{grid-template-columns:1fr}.sf-capability-grid{grid-template-columns:1fr 1fr}.sf-capability{min-height:225px;padding:16px}.sf-flow article{grid-template-columns:42px 1fr;gap:10px}.sf-flow-tag{grid-column:2;justify-self:start}.sf-agent-layout,.sf-control-card,.sf-faq-layout{grid-template-columns:1fr;gap:25px}.sf-control-card{padding:25px}.sf-pricing-section #founding{padding:22px}.sf-pricing-section #founding .plan-list{grid-template-columns:1fr}.sf-free-cta{align-items:flex-start;flex-direction:column}.sf-final-cta{padding:60px 0}}
@media(max-width:420px){.sf-capability-grid{grid-template-columns:1fr}.sf-hero-bottom{flex-direction:column}.sf-preview-title strong{font-size:15px}.sf-preview-step b{font-size:8px}.sf-preview-step small{font-size:7px}.sf-window-top{padding:0 9px}.sf-live{font-size:7px}}

`;
