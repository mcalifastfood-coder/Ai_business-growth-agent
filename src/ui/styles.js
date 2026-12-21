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
`;
