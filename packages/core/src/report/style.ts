// The style of the HTML report. No web font and no other remote source.
export const STYLE = `:root{color-scheme:light dark;--bg:#fff;--ink:#1c2733;--quiet:#55616e;--line:#d7dde3;--pass:#6b7886;--broken:#b3261e;--flaky:#8a5a00;--suspect:#6a3fa0;--link:#1d5a96}
@media (prefers-color-scheme:dark){:root{--bg:#18202a;--ink:#e4e9ee;--quiet:#a9b4c0;--line:#35414f;--pass:#8695a5;--broken:#ff8a80;--flaky:#e0b054;--suspect:#c3a2f5;--link:#8cc2f2}}
*{box-sizing:border-box}
body{margin:0;padding:12px 32px;overflow-wrap:anywhere;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums}
h1{font-size:20px;margin:0 0 8px}
.answer{font-size:18px;font-weight:600}
h2{font-size:17px;border-top:2px solid var(--ink);padding-top:12px;margin-top:28px}
h3{font-size:14px;margin:20px 0 6px}
p{margin:2px 0;max-width:80ch}
a{color:var(--link)}
ul{list-style:none;padding:0;margin:0}
li{padding:5px 0;border-bottom:1px solid var(--line)}
.quiet{color:var(--quiet);font-size:13px}
.name,.text{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;overflow-wrap:anywhere}
pre{margin:4px 0;padding:6px 8px;border-left:2px solid var(--line);white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}
.banner{border:2px solid var(--broken);color:var(--broken);padding:8px 12px;font-weight:600;max-width:none}
.skip{position:absolute;left:-999px}
.skip:focus{left:8px;top:8px;background:var(--bg);padding:4px 8px}
:focus-visible{outline:3px solid var(--link);outline-offset:2px}
fieldset{min-width:0;border:1px solid var(--line);display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;margin:16px 0}
input,button{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--quiet);border-radius:3px;padding:2px 8px}
button{cursor:pointer}
table{border-collapse:collapse}
table.tests{width:100%}
th,td{text-align:left;vertical-align:top;padding:5px 12px 5px 0;border-bottom:1px solid var(--line)}
th{white-space:nowrap}
th button{border:0;padding:0;font-weight:600}
th[aria-sort=ascending] button::after{content:" \\2191"}
th[aria-sort=descending] button::after{content:" \\2193"}
.status{font-weight:600;white-space:nowrap}
.broken{color:var(--broken)}
.flaky{color:var(--flaky)}
.suspect{color:var(--suspect)}
.number,.date{white-space:nowrap}
.history{width:612px}
.strip{display:flex;flex-direction:column;align-items:flex-start}
.strip svg{display:block}
.mark-p,.mark-x{fill:var(--pass)}
.mark-f,.mark-b{fill:var(--broken)}
table.runs{font-size:12px;margin:4px 0}
@media (max-width:1099px){
body{padding:12px}
table.tests,table.tests tbody,table.tests tr,table.tests td{display:block;width:auto}
table.tests thead tr{display:flex;flex-wrap:wrap;gap:0 16px}
table.tests th:last-child{display:none}
table.tests thead tr::before{content:"Sort by"}
table.tests td{border:0;padding:2px 0}
table.tests tr{border-bottom:1px solid var(--line);padding:6px 0}
.history{width:auto}
}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`;
