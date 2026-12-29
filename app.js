"use strict";
// Neural map of the Second Brain. Plain WebGL2, no libraries. See README.md.
const $ = s => document.querySelector(s), TAU = Math.PI * 2, NOW = () => Date.now() / 1000;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, small = () => innerWidth <= 760;
// Where the data comes from: this Mac's service, or, on a phone, phone.js. The research areas' names, colors and places come with
// the data (look.json), because this file is also published for the phone.
const getJson = u => fetch(u).then(r => { if (!r.ok) throw Error(r.status); return r.json(); });
const SRC = window.BRAIN_SOURCE || {graph: () => getJson("api/graph"), health: () => getJson("api/health"), page: id => getJson("api/page?id=" + encodeURIComponent(id)), search: q => getJson("api/search?q=" + encodeURIComponent(q))};
const COLORS = {context: "#7fd6ff"};
const SPARE = ["#f4f06a", "#5ff0e6", "#ff9ea0", "#c7f28a"];
const NAMES = {context: "Your context"};
const FOLDERS = {me: "You", people: "People", orgs: "Organizations", projects: "Projects", decisions: "Decisions", topics: "Topics", sources: "Sources", health: "Your health", essays: "Essays"};
const STATES = {ok: "Working", working: "Running now", minor: "Small failure", problem: "Needs attention", active: "Active", quiet: "Quiet", none: "Nothing recorded yet"};
const STATE_COLOR = {ok: "#52e0a0", working: "#6aa8ff", minor: "#ffc24b", problem: "#ff5d6c", active: "#e9eefb", quiet: "#7a84a6", none: "#4c5575"};
// where each area sits: your context is the left hemisphere, research domains are the right
const HOME = {"context/me": [-.34, .22, 1], "context/decisions": [-.62, -.02, .72], "context/projects": [-.42, .58, .42], "context/people": [-.86, -.08, .12],
  "context/orgs": [-.7, .42, -.14], "context/topics": [-.32, .7, -.3], "context/sources": [-.55, .12, -.78], "context/health": [-.55, -.42, -.05], "context/essays": [-.8, .34, .52]};
const FREE = [[.36, .02, .62], [.4, -.24, -.66], [.34, .58, -.52], [.78, .1, -.4], [.3, -.1, 0]];

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;
const color = v => v.startsWith("context/") ? SHADE[v.slice(8)] || COLORS.context : COLORS[v] || SPARE[[...v].reduce((a, c) => a + c.charCodeAt(0), 0) % SPARE.length];
// your own pages stay in one cool family, so that every other color means research
const SHADE = {me: "#ffffff", people: "#58e6ff", orgs: "#5aa2ff", projects: "#b9ecff", decisions: "#8f9dff", topics: "#3fc4f0", sources: "#7c9ddb", health: "#c9d4ff", essays: "#2f8dff"};
const tint = n => n.vault === "context" ? SHADE[n.folder] || COLORS.context : color(n.vault);
const nameOf = v => v.startsWith("context/") ? folderOf(v.slice(8)) : NAMES[v] || v.replace(/-/g, " ").replace(/^./, c => c.toUpperCase());
const folderOf = f => FOLDERS[f] || f.replace(/-/g, " ").replace(/^./, c => c.toUpperCase());
function rng(seed) { // the same page always lands in the same place
  let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ h >>> 15, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
const ago = t => { const h = (NOW() - t) / 3600; return !t ? "never" : h < 1 ? "just now" : h < 24 ? `${Math.floor(h)}h ago` : h < 48 ? "yesterday" : h < 24 * 14 ? `${Math.floor(h / 24)} days ago` : new Date(t * 1000).toLocaleDateString([], {month: "short", day: "numeric"}); };
const stamp = t => new Date(t * 1000).toLocaleString([], {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"});

// ---------- state ----------
let G = null, H = {t: 0, checks: []}, sel = null, hover = null, mode = null, only = null;
let T = 0, T0 = 0, T1 = 1, live = true, playing = false, showAgents = true;
let since = +localStorage.getItem("brain-before") || 0;
{ // a visit counts as new after half an hour away
  const last = +localStorage.getItem("brain-last") || 0;
  if (last && NOW() - last > 1800) { since = last; localStorage.setItem("brain-before", last); }
  if (!since) since = NOW() - 86400;
  const mark = () => localStorage.setItem("brain-last", NOW()); mark(); setInterval(mark, 60000);
}
// which side is on screen: "all", "you" or "research"
const GAP = .2; let view = localStorage.getItem("brain-view"); if (!["you", "research"].includes(view)) view = "all";
const sideOn = s => view === "all" || (view === "you") === (s < 0), sideOf = v => v.split("/")[0] === "context" ? -1 : 1;
const uses = a => [...a.reads, ...a.writes], agentOn = a => uses(a).some(w => w === "*" || sideOn(sideOf(w)));
const ideaOn = c => view === "all" || (view === "you" ? c.left : c.right) >= 2;
// which kind of thing: "all", "people", "projects", "orgs" or "ideas"
let kind = "all"; const PLAIN = new Set(["people", "projects", "orgs", "sources", "studies", "results", "decisions", "me", "health", "essays"]);
const kindOn = n => kind === "all" || (kind === "ideas" ? !PLAIN.has(n.folder) : n.folder === kind), nodeOn = n => sideOn(n.side) && kindOn(n), noteOn = i => kind === "all" && sideOn(sideOf(i.vault));
const wordOn = c => (kind === "all" || kind === "ideas") && ideaOn(c);
const inArea = (n, v) => n.vault === v || n.key === v, touches_ = (w, v) => w !== "*" && (w === v || w === v.split("/")[0] || w.split("/")[0] === v);
const shift = p => [p[0] + Math.sign(p[0]) * GAP, p[1], p[2]];
const home = () => { const d = wide(); return view === "all" ? {at: [0, .05, 0], dist: d} : {at: [view === "you" ? -.72 : .72, .1, 0], dist: d * .86}; };
let windowStart = since, windowName = "visit";
const cam = {yaw: .2, pitch: .34, dist: 4.4, at: [0, .05, 0], goal: null, spin: calm ? 0 : .045, idle: 99};

// ---------- layout ----------
function inside(p, side) { // keep a point inside its half of the brain
  p[0] = side * Math.max(.09, p[0] * side);
  const k = (p[0] / 1.06) ** 2 + ((p[1] - .08) / .84) ** 2 + (p[2] / 1.3) ** 2;
  if (k > 1) { const s = 1 / Math.sqrt(k); p[0] *= s; p[1] = (p[1] - .08) * s + .08; p[2] *= s; }
}
function homeOf(v, f) {
  if (v === "context") return HOME["context/" + f] || HOME["context/topics"];
  if (!HOME[v]) HOME[v] = FREE.shift() || [.5, 0, 0];
  return HOME[v];
}
function layout(g) {
  const N = g.nodes, count = {};
  N.forEach((n, i) => { n.i = i; n.status ||= ""; n.side = n.vault === "context" ? -1 : 1; n.key = n.vault === "context" ? "context/" + n.folder : n.vault; count[n.key] = (count[n.key] || 0) + 1; n.near = new Set(); n.ideas = []; });
  for (const n of N) {
    const r = rng(n.id), R = .14 + .12 * Math.cbrt(count[n.key]) * 1.5, h = homeOf(n.vault, n.folder), a = r() * TAU, z = r() * 2 - 1, d = R * Math.cbrt(r()), q = Math.sqrt(1 - z * z);
    n.home = h; n.p = [h[0] + d * q * Math.cos(a), h[1] + d * z, h[2] + d * q * Math.sin(a)]; n.seed = r();
    n.born = n.events[0][0]; n.last = n.events.at(-1)[0];
  }
  for (const [a, b] of g.links) { N[a].near.add(b); N[b].near.add(a); }
  for (let step = 0; step < 130; step++) {
    const k = 1 - step / 130;
    for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
      const a = N[i].p, b = N[j].p, x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2], d = x * x + y * y + z * z;
      if (d < .075) { const f = .02 * k * (1 - d / .075) / (Math.sqrt(d) + .01); a[0] += x * f; a[1] += y * f; a[2] += z * f; b[0] -= x * f; b[1] -= y * f; b[2] -= z * f; }
    }
    for (const [i, j] of g.links) for (let c = 0; c < 3; c++) { const f = (N[j].p[c] - N[i].p[c]) * .012 * k; N[i].p[c] += f; N[j].p[c] -= f; }
    for (const n of N) { for (let c = 0; c < 3; c++) n.p[c] += (n.home[c] - n.p[c]) * .011 * k; inside(n.p, n.side); }
  }
  for (const n of N) n.p[0] += n.side * GAP;
  g.concepts.forEach((c, i) => {
    c.i = i; c.p = [0, 0, 0]; let l = 0, w = 0;
    for (const x of c.pages) { const n = N[x], k = n.vault === "context" ? 1 : 2.4; n.ideas.push(i); n.side < 0 ? l++ : w++; for (let q = 0; q < 3; q++) c.p[q] += n.p[q] * k; c.k = (c.k || 0) + k; }
    c.p = c.p.map(x => x / c.k); c.bridge = l > 0 && w > 0; c.left = l; c.right = w; c.born = [...c.pages.map(x => N[x].born)].sort((a, b) => a - b)[Math.min(2, c.pages.length - 1)];
    const r = rng(c.term); for (let q = 0; q < 3; q++) c.p[q] += (r() - .5) * .3;
    const vs = {}; for (const x of c.pages) vs[N[x].vault] = (vs[N[x].vault] || 0) + (N[x].vault === "context" ? 1 : 2.4);
    c.vault = Object.keys(vs).sort((a, b) => vs[b] - vs[a])[0];
  });
  for (let s = 0; s < 70; s++) for (const a of g.concepts) for (const b of g.concepts) if (a.i < b.i) { // words need room
    const x = a.p[0] - b.p[0], y = (a.p[1] - b.p[1]) * 1.8, z = a.p[2] - b.p[2], d = Math.hypot(x, y, z);
    if (d < .3) { const f = (.3 - d) * .16 / (d + .01); a.p[0] += x * f; a.p[1] += y * f; a.p[2] += z * f; b.p[0] -= x * f; b.p[1] -= y * f; b.p[2] -= z * f; }
  }
  for (const c of g.concepts) {
    const mid = q => { const ns = c.pages.map(x => N[x]).filter(n => n.side === q), r = rng(c.term + q); return ns.length ? [0, 1, 2].map(i => ns.reduce((t, n) => t + n.p[i], 0) / ns.length + (r() - .5) * .5) : c.p; };
    c.spot = {all: [...c.p], you: mid(-1), research: mid(1)}; c.p = [...c.spot[view]];
  }
  g.vaults = [...new Set([...N.map(n => n.vault), ...Object.keys(g.questions)])].sort((a, b) => (b === "context") - (a === "context") || N.filter(n => n.vault === b).length - N.filter(n => n.vault === a).length);
  g.inbox.forEach(x => { const r = rng(x.id), h = x.vault === "context" ? [-.7, .1, 0] : homeOf(x.vault), a = r() * TAU, z = r() * 1.6 - .8, q = Math.sqrt(1 - z * z); const out = 1.36 + r() * .16;
    x.p = x.vault === "context" ? [-Math.abs(q * Math.cos(a)) * out, z * .9 * out + .08, q * Math.sin(a) * 1.2 * out] : h.map(v => v * (1.45 + r() * .25) + (r() - .5) * .3); x.p = shift(x.p); x.seed = r(); });
  const apps = [...new Set(g.agents.map(a => a.app))]; let i = 0; const total = g.agents.length + apps.length;
  for (const app of apps) { for (const a of g.agents.filter(a => a.app === app)) { const w = i / total * TAU + .5; const far = small() ? 1.5 : 1.85; a.p = [Math.cos(w) * far, Math.sin(w * 2) * .1 - .1, Math.sin(w) * 1.85]; a.spot = [...a.p]; a.angle = w; i++; } i++; }
}
function placeOf(where) { // the middle of an area, such as "health" or "context/me"
  if (where === "*") return [0, .1, 0];
  if (where === "context") return [-.75, .15, 0];
  if (where === "research") return [.75, .15, 0];
  return shift(HOME[where] || homeOf(where.split("/")[0], where.split("/")[1]));
}
function stateOf(a) {
  const c = a.check && H.checks.find(c => c.name === a.check);
  if (c) return {state: c.state, detail: c.detail, sure: true};
  if (!a.last) return {state: "none"};
  return {state: NOW() - a.last < 172800 ? "active" : "quiet"};
}

// ---------- drawing ----------
const gl = $("#gl").getContext("webgl2", {antialias: false, alpha: false, powerPreference: "high-performance"});
const lab = $("#labels").getContext("2d");
const SHARE = `uniform mat4 V; uniform vec2 S; uniform float time; uniform float far;`;
const PROGS = gl && {
  dot: program(`${SHARE} uniform float px; uniform float fade; layout(location=0) in vec3 p; layout(location=1) in vec4 c; layout(location=2) in vec4 k; out vec4 C; out vec4 K;
    void main(){ gl_Position=V*vec4(p,1.); float w=gl_Position.w; gl_PointSize=clamp(k.x*px/w,1.,420.); C=c; C.a*=clamp(1.75-w*.2*far,.22,1.2)*fade; K=k; }`,
  `precision highp float; uniform float time; in vec4 C; in vec4 K; out vec4 o;
    void main(){ vec2 q=gl_PointCoord*2.-1.; float r=length(q); if(r>1.) discard; float a=atan(q.y,q.x), v;
      vec3 col=C.rgb;
      if(K.y<.5){ // a neuron: soma, glow and fine spines
        float beat=1.+K.w*.5*sin(time*2.6+K.z*40.); float body=smoothstep(.17,.09,r); float halo=exp(-r*7.5)*.55*beat;
        float sp=pow(abs(cos(a*2.5+K.z*20.)),26.)+pow(abs(cos(a*3.5+K.z*51.)),40.)*.7; halo+=sp*exp(-r*4.5)*.16;
        v=(body*.95+halo)*smoothstep(1.,.55,r); col=mix(col,vec3(1.),body*(.22+.3*min(K.w,1.4))); v*=.8+K.w*.75;
      } else if(K.y<1.5){ v=smoothstep(1.,.0,r); }
      else if(K.y<2.5){ // an agent: ring with a state light inside
        float ring=smoothstep(.09,.03,abs(r-.62)); float core=smoothstep(.36,.26,r); float g=exp(-r*3.4)*.35;
        v=1.; o=vec4((vec3(.86,.9,1.)*ring*.9+col*core*1.5+col*g)*C.a,1.); return; }
      else if(K.y>3.5){ // a research page: a cut crystal instead of a soft cell
        float beat=1.+K.w*.5*sin(time*2.6+K.z*40.), m=abs(q.x)+abs(q.y); float body=smoothstep(.2,.15,m); float edge=smoothstep(.035,.0,abs(m-.33)); float halo=exp(-r*7.5)*.5*beat;
        v=(body*1.05+edge*.6+halo)*smoothstep(1.,.55,r); col=mix(col,vec3(1.),body*(.12+.3*min(K.w,1.4))); v*=.85+K.w*.75;
      } else { float ring=smoothstep(.05,.0,abs(r-.88+.05*sin(time*3.))); v=ring; }
      o=vec4(col*v*C.a,1.); }`),
  line: program(`${SHARE} uniform float dpr; layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in vec3 m; layout(location=3) in vec4 c; layout(location=4) in vec4 k; out vec4 C; out vec2 uv; out vec4 K;
    vec3 at(float t){ return mix(mix(a,m,t),mix(m,b,t),t); }
    void main(){ float t=float(gl_VertexID/2)/20.; float side=float(gl_VertexID%2)*2.-1.; vec4 p=V*vec4(at(t),1.), q=V*vec4(at(t+.02),1.);
      vec2 d=(q.xy/q.w-p.xy/p.w)*S; d=length(d)>1e-6?normalize(d):vec2(1.,0.); float taper=k.y>1.5?1.-t*.92:.72+.28*abs(t*2.-1.);
      float w=max(k.x*taper*dpr*3.6/p.w,.9*dpr); p.xy+=vec2(-d.y,d.x)*side*w/S*2.*p.w*step(.01,p.w); gl_Position=p;
      C=c; C.a*=clamp(1.7-p.w*.2*far,.15,1.1); uv=vec2(t,side); K=k; }`,
  `precision highp float; uniform float time; in vec4 C; in vec2 uv; in vec4 K; out vec4 o;
    void main(){ float edge=1.-abs(uv.y); edge=smoothstep(0.,.75,edge); float v=1.;
      if(K.y<1.5&&K.w>0.){ float ph=fract(uv.x-time*K.w+K.z); float pulse=exp(-pow((ph-.5)*22.,2.)); v=1.+pulse*(K.y>.5?9.:5.); }
      if(K.y>1.5) v=1.-uv.x*.75;
      o=vec4(C.rgb*C.a*v*edge,1.); }`),
  blur: program(`const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.)); out vec2 uv; void main(){ gl_Position=vec4(P[gl_VertexID],0.,1.); uv=P[gl_VertexID]*.5+.5; }`,
  `precision highp float; uniform sampler2D tex; uniform vec2 dir; in vec2 uv; out vec4 o;
    void main(){ vec3 s=texture(tex,uv).rgb*.227; s+=(texture(tex,uv+dir*1.385).rgb+texture(tex,uv-dir*1.385).rgb)*.316; s+=(texture(tex,uv+dir*3.231).rgb+texture(tex,uv-dir*3.231).rgb)*.07; o=vec4(s,1.); }`),
  mix: program(`const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.)); out vec2 uv; void main(){ gl_Position=vec4(P[gl_VertexID],0.,1.); uv=P[gl_VertexID]*.5+.5; }`,
  `precision highp float; uniform sampler2D tex; uniform sampler2D glow; uniform vec2 S; in vec2 uv; out vec4 o;
    void main(){ vec3 c=texture(tex,uv).rgb+texture(glow,uv).rgb*.5; float m=max(c.r,max(c.g,c.b)); c=mix(c*(1.-exp(-m*1.35))/max(m,1e-4),1.-exp(-c*1.35),.3); vec2 q=(uv-.5)*vec2(S.x/S.y,1.); float d=length(q);
      vec3 bg=mix(vec3(.032,.038,.085),vec3(.014,.016,.036),smoothstep(0.,.85,d)); float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
      o=vec4(bg+c+(n-.5)/255.,1.); }`),
};
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const x = gl.createShader(t); gl.shaderSource(x, "#version 300 es\n" + s); gl.compileShader(x);
    if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x);
  }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
  return {p, u};
}
function mesh(sizes, instanced) { // one interleaved buffer
  const vao = gl.createVertexArray(), buf = gl.createBuffer(), stride = sizes.reduce((a, b) => a + b, 0); let at = 0;
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  sizes.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, at * 4); if (instanced) gl.vertexAttribDivisor(i, 1); at += n; });
  return {vao, buf, stride, n: 0, set(d) { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, d instanceof Float32Array ? d : new Float32Array(d), gl.DYNAMIC_DRAW); this.n = d.length / stride; }};
}
let W = 1, Hh = 1, dpr = 1, buffers = null, shell, dots, lines, arbor, sides = [-1, 1].map(s => sideOn(s) ? 1 : 0), float = false;
function target(w, h) {
  const tex = gl.createTexture(), fb = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, float ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, float ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return {tex, fb, w, h, free() { gl.deleteTexture(tex); gl.deleteFramebuffer(fb); }};
}
function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2); W = Math.max(1, Math.round(innerWidth * dpr)); Hh = Math.max(1, Math.round(innerHeight * dpr));
  for (const c of [$("#gl"), $("#labels")]) { c.width = W; c.height = Hh; }
  buffers?.forEach(b => b.free());
  buffers = [target(W, Hh), ...[4, 4, 12, 12].map(d => target(Math.ceil(W / d), Math.ceil(Hh / d)))];
  drawBars();
}
function cortex(left) { // faint folds of the brain, drawn as dots along the grooves
  const r = rng("cortex"), out = [], want = small() ? 4500 : 8500;
  for (let i = 0; i < 260000 && out.length < want * 11; i++) {
    const z = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - z * z); let x = q * Math.cos(a), y = z, w = q * Math.sin(a);
    const f = Math.sin(x * 11.3 + Math.sin(w * 7.1 + y * 5.7) * 1.9) * Math.cos(w * 9.7 + Math.sin(y * 8.7 - x * 6.3) * 1.8) + .5 * Math.sin(y * 13.1 + Math.sin(x * 8.9 + w * 6.1) * 2.1);
    if (Math.abs(f) > .06) continue;
    const front = 1 - .16 * Math.max(0, w) ** 2; x = x * 1.16 * front; y = (y < 0 ? y * .72 : y * .96) + .08; w = w * 1.42;
    if (Math.abs(x) < .05) continue; x += Math.sign(x) * (.03 + GAP);
    const L = x < 0; if (L !== left) continue; out.push(x, y, w, L ? .26 : .92, L ? .56 : .5, L ? .95 : .36, .14 + r() * .2, .0065 + r() * .005, 1, 0, 0);
  }
  return out;
}

// ---------- what is visible, and how brightly ----------
const at = n => { let l = n.events[0][1], t = n.born; for (const e of n.events) { if (e[0] > T) break; l = e[1]; t = e[0]; } return [l, t]; };
function relevant() { // what the current selection lights up, or null for everything
  const s = hover || sel; if (!s && !mode && !only) return null;
  const R = {n: new Set(), c: new Set(), a: new Set()};
  if (s?.kind === "node") { const n = s.o; R.n.add(n.i); n.near.forEach(i => R.n.add(i)); n.ideas.forEach(i => R.c.add(i)); }
  else if (s?.kind === "idea") { R.c.add(s.o.i); s.o.pages.forEach(i => R.n.add(i)); }
  else if (s?.kind === "agent") { R.a.add(s.o.name); const see = [...s.o.reads, ...s.o.writes]; G.nodes.forEach(n => { if (see.some(w => w === "*" || w === n.vault || w === n.key)) R.n.add(n.i); }); }
  else if (s?.kind === "vault" || only) { const v = s?.kind === "vault" ? s.o : only; G.nodes.forEach(n => { if (inArea(n, v)) R.n.add(n.i); }); G.concepts.forEach(c => { if (c.pages.filter(i => inArea(G.nodes[i], v)).length >= 2) R.c.add(c.i); });
    G.agents.forEach(a => { if (uses(a).some(w => touches_(w, v))) R.a.add(a.name); }); }
  else if (s?.kind === "agents") G.agents.forEach(a => R.a.add(a.name));
  else if (mode === "found") { for (const x of G.insights) { const n = byId(x.page); if (n && foundOn(x)) { R.n.add(n.i); n.near.forEach(i => R.n.add(i)); } } }
  else if (mode === "new") { G.nodes.forEach(n => { if (n.last > windowStart) R.n.add(n.i); }); G.agents.forEach(a => { if (a.last > windowStart) R.a.add(a.name); }); }
  else return null;
  return R;
}
const bow = (a, b, k, s) => { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); return [m[0] + (s - .5) * d * k, m[1] + d * k * .5, m[2] + ((s * 7.7) % 1 - .5) * d * k]; };
function growArbor() { // every neuron gets a few branching dendrites
  const out = [];
  for (const n of G.nodes) {
    const r = rng(n.id + "d"), c = hex(tint(n)), many = 4 + Math.min(5, n.near.size >> 1), len = .035 + .02 * Math.log2(1 + n.words / 60);
    n.arbor = [out.length / 17]; const grow = (p, dir, l, w, deep) => {
      const e = p.map((x, i) => x + dir[i] * l), m = p.map((x, i) => x + dir[i] * l * .5 + (r() - .5) * l * .7);
      out.push(...p, ...e, ...m, ...c, .3, w, 2, 0, 0);
      if (deep) for (let i = 0; i < 2; i++) { const d = dir.map(x => x + (r() - .5) * 1.3), q = Math.hypot(...d); grow(e, d.map(x => x / q), l * .62, w * .55, deep - 1); }
    };
    for (let i = 0; i < many; i++) { const z = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - z * z); grow(n.p, [q * Math.cos(a), z, q * Math.sin(a)], len * (.7 + r() * .7), .55, 1); }
    n.arbor.push(out.length / 17);
  }
  arborData = new Float32Array(out);
}
let arborData, eased = [], easedC = [], stale = true, lastKey = "";
function scene(dt) {
  const R = relevant(), one = R && ["node", "idea"].includes((hover || sel)?.kind), d = [], l = [], N = G.nodes, k = calm ? 1 : clamp(dt * 7), dim = R ? .1 : 1; let moving = false;
  const ab = arborData; sides = sides.map((x, i) => lerp(x, sideOn(i ? 1 : -1) ? 1 : 0, k));
  for (const n of N) {
    const [size, t] = at(n), on = n.born <= T && sideOn(n.side) && (kindOn(n) || (one && R.n.has(n.i))), lit = !R || R.n.has(n.i), heat = Math.exp(-(T - t) / 43200) * .8 + (mode === "new" && n.last > windowStart ? .5 : 0);
    const fresh = on ? Math.exp(-Math.max(0, T - n.born) / ((T1 - T0) / 55)) * (playing ? 1 : 0) : 0;
    const want = on ? (lit ? 1 : .11) : 0, was = eased[n.i] ?? 0, e = eased[n.i] = lerp(was, want, k); if (Math.abs(e - want) > .004) moving = true;
    n.show = e; n.heat = heat; const c = hex(tint(n)), grown = Math.sqrt(size / n.events.at(-1)[1]);
    n.r = (.058 + .027 * Math.log2(1 + n.words / 40) + .008 * n.near.size) * lerp(.5, 1, Math.min(1.2, grown));
    if (e > .005) d.push(...n.p, ...c, .82 * e, n.r * 2 * (1 + fresh * 1.6), n.side < 0 ? 0 : 4, n.seed, clamp(heat + fresh * 2, 0, 2.2));
    if (sel?.o === n) d.push(...n.p, 1, 1, 1, .5, n.r * .95, 3, 0, 0);
    for (let i = n.arbor[0]; i < n.arbor[1]; i++) ab[i * 17 + 12] = .3 * e * (1 + heat);
  }
  for (const [a, b] of G.links) {
    const x = N[a], y = N[b], e = Math.min(x.show, y.show); if (e < .01) continue;
    const c = hex(tint(x)), s = (x.seed + y.seed) % 1, hot = Math.max(x.heat, y.heat), chosen = R && R.n.has(a) && R.n.has(b) && (hover || sel)?.kind === "node";
    l.push(...x.p, ...y.p, ...bow(x.p, y.p, .34, s), ...c, e * (chosen ? .55 : .2 + .1 * hot), chosen ? 1.1 : .75, 0, s, calm ? 0 : .05 + .1 * hot + (chosen ? .16 : 0));
  }
  for (const c of G.concepts) {
    const on = c.born <= T && ideaOn(c) && (wordOn(c) || (one && R.c.has(c.i))), lit = R && R.c.has(c.i), want = on ? (R ? (lit ? 1 : .05) : 1) : 0, e = easedC[c.i] = lerp(easedC[c.i] ?? 0, want, k); if (Math.abs(e - want) > .004) moving = true;
    c.show = e; for (let q = 0; q < 3; q++) c.p[q] = lerp(c.p[q], c.spot[view][q], k); const focus = (hover || sel)?.o === c;
    if (focus || (c.bridge && !R && on && view === "all")) { // threads that cross between your work and your research
      let left = 0, right = 0;
      for (const i of c.pages) { const n = N[i]; if (n.show < .05) continue; if (!focus && (n.side < 0 ? left++ : right++) >= 2) continue;
        l.push(...n.p, ...c.p, ...bow(n.p, c.p, .3, n.seed), ...hex(color(n.vault)), e * (focus ? .42 : .035 + .07 * c.weight), focus ? 1 : .55, 0, n.seed, calm ? 0 : focus ? .22 : .04); }
    }
  }
  for (const x of G.inbox) if (x.t <= T && noteOn(x)) d.push(...x.p, 1, .97, .86, .8 * dim * (.65 + .35 * Math.sin(clock * 1.7 + x.seed * 30)), .055, 1, x.seed, 0);
  if (showAgents) for (const a of G.agents) {
    for (let q = 0; q < 3; q++) a.p[q] = lerp(a.p[q], view === "all" ? a.spot[q] : a.spot[q] * .8 + (q ? 0 : view === "you" ? -.72 : .72), k);
    const lit = !R || R.a.has(a.name), st = stateOf(a).state, deep = sel && !['agent', 'agents'].includes(sel.kind) || cam.dist < 2.8, e = a.show = lerp(a.show ?? 0, !agentOn(a) ? 0 : lit && !(deep && !R) ? 1 : deep ? 0 : .16, k), on = (hover || sel)?.o === a || (R && R.a.has(a.name) && (hover || sel)?.kind !== "agents" && mode !== "new"), busy = live && NOW() - a.last < 86400;
    if (e < .01) continue;
    d.push(...a.p, ...hex(STATE_COLOR[st]), e, .15, 2, 0, 0);
    if (!on && !busy) continue;
    const go = (list, write) => { for (const w of list) { if (w !== "*" && !sideOn(sideOf(w))) continue; const q = placeOf(w === "*" && view !== "all" ? view === "you" ? "context" : "research" : w), c = w === "*" ? [.8, .88, 1] : hex(color(w.split("/")[0])), s = rng(a.name + w)(), m = [(a.p[0] + q[0]) * .56, (a.p[1] + q[1]) / 2 + .42 + s * .3, (a.p[2] + q[2]) * .56];
      const [f, t] = write ? [a.p, q] : [q, a.p]; l.push(...f, ...t, ...m, ...c, e * (on ? .34 : .07), on ? 1.1 : .6, 1, s + (write ? 0 : .5), calm ? 0 : on ? .3 : .12); } };
    if (on) go(a.reads.filter(w => !only || w === "*" || touches_(w, only)), false);
    go(on ? a.writes : [...new Set(a.acts.filter(x => NOW() - x.t < 86400 && x.where).map(x => x.where))], true);
  }
  dots.set(d); lines.set(l); arbor.set(ab); return moving;
}

// ---------- camera ----------
let M = new Float32Array(16), clock = 0;
function camera() {
  const cp = Math.cos(cam.pitch), f = [Math.sin(cam.yaw) * cp, Math.sin(cam.pitch), Math.cos(cam.yaw) * cp], eye = cam.at.map((x, i) => x + f[i] * cam.dist);
  const r = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)], u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  const view = [r[0], u[0], f[0], 0, r[1], u[1], f[1], 0, r[2], u[2], f[2], 0, -dotp(r, eye), -dotp(u, eye), -dotp(f, eye), 1];
  const asp = W / Hh, fov = 1 / Math.tan(.42), px = fov / asp, near = .05, far = 40;
  // slide the picture left while the panel is open, or up on a phone
  const open = !$("#panel").hidden, sx = open && !small() ? -.24 : 0, sy = open && small() ? .42 : small() ? .06 : .07;
  cam.sx = lerp(cam.sx ?? sx, sx, .12); cam.sy = lerp(cam.sy ?? sy, sy, .12);
  const P = [px, 0, 0, 0, 0, fov, 0, 0, -cam.sx, -cam.sy, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
  for (let c = 0; c < 4; c++) for (let o = 0; o < 4; o++) M[c * 4 + o] = P[o] * view[c * 4] + P[4 + o] * view[c * 4 + 1] + P[8 + o] * view[c * 4 + 2] + P[12 + o] * view[c * 4 + 3];
  return fov;
}
const dotp = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function project(p) { const w = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]; return [((M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]) / w + 1) * W / 2, (1 - (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]) / w) * Hh / 2, w]; }
const wide = () => small() ? 6.3 : innerWidth / innerHeight < 1.2 ? 5.8 : 4.4;

// ---------- words ----------
let words = [], alpha = new Map();
function labels(dt) {
  lab.clearRect(0, 0, W, Hh); const R = relevant(), focus = hover || sel, list = [];
  const add = (key, text, p, size, prio, a, c, kind, o, font, dy = 0) => { const [x, y, w] = project(p); if (w < .15 || x < -80 || x > W + 80 || y < -40 || y > Hh + 40) return; list.push({key, text, x, y: y + dy * dpr / w, w, size: clamp(size / w * 4.6, size * .62, size * 1.7) * dpr, prio, a: a * clamp(2.15 - w * .24 + (cam.dist - 4.6) * .24, .25, 1), c, kind, o, font}); };
  const cond = '"Avenir Next Condensed","Avenir Next","Arial Narrow",sans-serif', sans = '"Avenir Next","Segoe UI",system-ui,sans-serif';
  if (!focus && !mode && !only) {
    const areas = view === "you" ? [...new Set(G.nodes.filter(n => n.side < 0).map(n => n.key))] : G.vaults.filter(v => v !== "context");
    if (kind === "all") for (const v of areas) if (G.nodes.some(n => inArea(n, v) && n.born <= T)) add("v" + v, nameOf(v), placeOf(v), 14, 60, .95, color(v), "vault", v, "600 $ " + sans, -150);
    if (view !== "research") add("s-you", "Your context", [-.78, 1.1, 0], 20, 90, 1, "#a8e3ff", "side", "you", "600 $ " + sans);
    if (view !== "you") add("s-research", "Research", [.78, 1.1, 0], 20, 90, 1, "#ffc2a3", "side", "research", "600 $ " + sans);
  }
  for (const c of G.concepts) if (c.show > .15) add("c" + c.i, c.term, c.p, 10.5 + 19 * Math.pow(c.weight, .8), (R?.c.has(c.i) ? 40 : 10) + c.weight * 20, c.show * (focus?.o === c ? 1 : .6 + .4 * c.weight), focus?.o === c ? "#ffffff" : mixc(color(view === "you" ? "context" : c.vault), .55), "idea", c, (c.weight > .4 ? "600" : "500") + " $ " + cond);
  for (const n of G.nodes) {
    const main = focus?.o === n, close = R && R.n.has(n.i) && (focus?.kind === "node" || focus?.kind === "idea" || mode === "new"); if (n.show < .3) continue;
    if (kind !== "all" && !focus && !mode) { add("n" + n.i, short(n.title, 34), n.p, 11.5 + 2.6 * Math.sqrt(n.near.size), 20 + n.near.size, .95, mixc(tint(n), .45), "node", n, "600 $ " + cond, 30 + n.r * 90); continue; }
    const near = cam.dist < 2.6; if (main || close || near) add("n" + n.i, short(n.title, main ? 60 : 34), n.p, main ? 15 : 11.5, main ? 100 : close ? 50 + n.near.size * .3 + n.heat * 5 : 5 + n.near.size, main ? 1 : close ? .88 : .7, main ? "#ffffff" : "#d5def5", "node", n, (main ? "600" : "500") + " $ " + sans, 46 + n.r * 120);
  }
  if (showAgents) for (const a of G.agents) if ((a.show ?? 0) > .3) add("a" + a.name, a.label, a.p, 11.5, focus?.o === a ? 100 : 45, (a.show ?? 1) * .85, "#e9eefb", "agent", a, "500 $ " + sans, 92);
  const held = ["#view", "#kinds"].map(s => $(s).getBoundingClientRect()).map(r => [r.left * dpr, r.top * dpr, r.right * dpr, r.bottom * dpr]); // nothing is drawn under the buttons
  list.sort((a, b) => b.prio - a.prio); const boxes = small() ? [] : held, seen = new Set(); words = [];
  lab.textAlign = "center"; lab.textBaseline = "middle"; lab.lineJoin = "round";
  for (const x of list) {
    lab.font = x.font.replace("$", x.size.toFixed(1) + "px"); const w = lab.measureText(x.text).width, h = x.size, b = [x.x - w / 2 - 5 * dpr, x.y - h * .6, x.x + w / 2 + 5 * dpr, x.y + h * .6];
    const free = !boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]); if (free) boxes.push(b);
    const v = lerp(alpha.get(x.key) || 0, free ? x.a : 0, calm ? 1 : clamp(dt * 8)); alpha.set(x.key, v); seen.add(x.key); if (v < .02) continue;
    lab.globalAlpha = v; lab.strokeStyle = "rgba(5,6,13,.6)"; lab.lineWidth = 2.6 * dpr; lab.strokeText(x.text, x.x, x.y); lab.fillStyle = x.c; lab.fillText(x.text, x.x, x.y);
    if (free) words.push({b, kind: x.kind, o: x.o});
  }
  for (const k of alpha.keys()) if (!seen.has(k)) alpha.delete(k); lab.globalAlpha = 1;
}
const short = (s, n) => s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s;
const mixes = {}; function mixc(h, t) { return mixes[h + t] ||= "rgb(" + hex(h).map(x => Math.round(lerp(x, 1, t) * 255)).join() + ")"; }

// ---------- the loop ----------
let before = 0, spent = 0;
function frame(ms) {
  requestAnimationFrame(frame); if (!G) return;
  const dt = Math.min(.1, (ms - before) / 1000 || .016); before = ms; if (!calm) clock += dt; cam.idle += dt;
  if (playing) { spent += dt; T = lerp(T0, T1, clamp(spent / 22)); if (spent >= 22) { playing = false; live = true; T = NOW(); $("#play").textContent = "▶"; } $("#slider").value = clamp((T - T0) / (T1 - T0)) * 1000; tellTime(); }
  else if (live) T = NOW();
  if (cam.goal) { const g = cam.goal, k = calm ? 1 : 1 - Math.exp(-dt * 4.2); for (let i = 0; i < 3; i++) cam.at[i] = lerp(cam.at[i], g.at[i], k); cam.dist = lerp(cam.dist, g.dist, k); if (Math.abs(cam.dist - g.dist) < .002 && Math.hypot(...cam.at.map((x, i) => x - g.at[i])) < .002) cam.goal = null; }
  if (!drag && !hover && !calm) {
    if (view === "all" && !sel) { if (cam.idle > 12) { const front = Math.round(cam.yaw / TAU) * TAU; cam.yaw = lerp(cam.yaw, front + .34 * Math.sin(clock * .16 + .6), 1 - Math.exp(-dt * .7)); } }
    else if (cam.idle > 2) cam.yaw += cam.spin * dt * (sel ? .4 : 1);
  }
  scene(dt); const fov = camera();
  const [main, a, b, c, d] = buffers; gl.bindFramebuffer(gl.FRAMEBUFFER, main.fb); gl.viewport(0, 0, W, Hh); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  const use = (p, f) => { gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.V, false, M); if (p.u.S) gl.uniform2f(p.u.S, W, Hh); if (p.u.time) gl.uniform1f(p.u.time, clock); gl.uniform1f(p.u.far, Math.min(1, 4.4 / cam.dist)); f(p.u); };
  use(PROGS.line, u => { gl.uniform1f(u.dpr, dpr); for (const m of [arbor, lines]) { gl.bindVertexArray(m.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 42, m.n); } });
  use(PROGS.dot, u => { gl.uniform1f(u.px, Hh * fov / 2); [...shell, dots].forEach((m, i) => { const f = i < 2 ? sides[i] : 1; if (f < .01) return; gl.uniform1f(u.fade, f); gl.bindVertexArray(m.vao); gl.drawArrays(gl.POINTS, 0, m.n); }); });
  gl.disable(gl.BLEND); gl.useProgram(PROGS.blur.p); const pass = (from, to, x, y) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb); gl.viewport(0, 0, to.w, to.h); gl.bindTexture(gl.TEXTURE_2D, from.tex); gl.uniform2f(PROGS.blur.u.dir, x / to.w, y / to.h); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  gl.activeTexture(gl.TEXTURE0); pass(main, a, 1, 0); pass(a, b, 0, 1); pass(b, c, 1, 0); pass(c, d, 0, 1);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, Hh); gl.useProgram(PROGS.mix.p); gl.uniform1i(PROGS.mix.u.tex, 0); gl.uniform1i(PROGS.mix.u.glow, 1); gl.uniform2f(PROGS.mix.u.S, W, Hh);
  gl.bindTexture(gl.TEXTURE_2D, main.tex); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, buffersMix(b, d)); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
  labels(dt);
}
function buffersMix(b, d) { // add the wide glow into the tight one
  gl.activeTexture(gl.TEXTURE0); gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.viewport(0, 0, b.w, b.h); gl.useProgram(PROGS.blur.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.bindTexture(gl.TEXTURE_2D, d.tex); gl.uniform2f(PROGS.blur.u.dir, 1 / b.w, 1 / b.h); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, Hh); gl.useProgram(PROGS.mix.p); gl.bindTexture(gl.TEXTURE_2D, buffers[0].tex); gl.activeTexture(gl.TEXTURE1); return b.tex;
}

// ---------- pointing ----------
let drag = null; const touches = new Map(), cv = $("#gl");
function pick(x, y) {
  x *= dpr; y *= dpr; const w = words.find(w => x > w.b[0] && x < w.b[2] && y > w.b[1] && y < w.b[3]); let best = null, bd = 1e9; const reach = (touches.size || small() ? 24 : 13) * dpr;
  const test = (kind, o, p, r) => { const q = project(p); if (q[2] < .15) return; const d = Math.hypot(q[0] - x, q[1] - y), size = Math.max(reach, r * Hh / q[2]); if (d < size && d + q[2] * 3 < bd) { bd = d + q[2] * 3; best = {kind, o}; } };
  for (const n of G.nodes) if (n.show > .3) test("node", n, n.p, n.r * .25);
  if (showAgents) for (const a of G.agents) if ((a.show ?? 0) > .1) test("agent", a, a.p, .06);
  for (const i of G.inbox) if (i.t <= T) noteOn(i) && test("inbox", i, i.p, .02);
  return w && (!best || bd > 8 * dpr) ? {kind: w.kind, o: w.o} : best;
}
cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); drag = {x: e.clientX, y: e.clientY, moved: 0}; cam.idle = 0; cv.classList.add("drag"); });
cv.addEventListener("pointermove", e => {
  if (!G) return;
  if (!drag) { if (e.pointerType === "mouse") { const h = pick(e.clientX, e.clientY); hover = h && !["inbox", "side"].includes(h.kind) ? h : null; cv.classList.toggle("hit", !!h); } return; }
  const was = touches.get(e.pointerId); if (!was) return; cam.idle = 0;
  if (touches.size === 2) { const o = [...touches].find(([k]) => k !== e.pointerId)[1], d0 = Math.hypot(was[0] - o[0], was[1] - o[1]), d1 = Math.hypot(e.clientX - o[0], e.clientY - o[1]); zoom(d0 / Math.max(1, d1)); drag.moved = 99; }
  else { const dx = e.clientX - was[0], dy = e.clientY - was[1]; drag.moved += Math.abs(dx) + Math.abs(dy); if (drag.moved > 4) { hover = null;
    if (e.shiftKey) { const s = cam.dist * .0011; cam.goal = null; cam.at[0] -= dx * s * Math.cos(cam.yaw); cam.at[2] += dx * s * Math.sin(cam.yaw); cam.at[1] += dy * s; }
    else { cam.yaw -= dx * .0052; cam.pitch = clamp(cam.pitch + dy * .0052, -1.35, 1.45); } } }
  touches.set(e.pointerId, [e.clientX, e.clientY]);
});
const lift = e => { const click = drag && drag.moved < 6 && touches.size === 1 && e.type === "pointerup"; touches.delete(e.pointerId); if (!touches.size) { drag = null; cv.classList.remove("drag"); } if (click && G) { const h = pick(e.clientX, e.clientY); !h ? close() : h.kind === "side" ? setView(view === h.o ? "all" : h.o) : choose(h); } };
cv.addEventListener("pointerup", lift); cv.addEventListener("pointercancel", lift); cv.addEventListener("pointerleave", () => { if (!drag) hover = null; });
const zoom = k => { cam.goal = null; cam.dist = clamp(cam.dist * k, .5, 10); cam.idle = 0; };
cv.addEventListener("wheel", e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -80, 80) * (e.ctrlKey ? .012 : .0028))); }, {passive: false});
addEventListener("keydown", e => {
  if (e.key === "Escape") { $("#hits").hidden = true; $("#q").blur(); close(); }
  else if (e.key === "k" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $("#q").focus(); }
  else if (e.target.matches?.("input")) return;
  else if ("123".includes(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) setView(["all", "you", "research"][e.key - 1]);
  else if (e.key === "/") { e.preventDefault(); $("#q").focus(); }
  else if (e.key === " " && e.target === document.body) { e.preventDefault(); $("#play").click(); }
});

// ---------- the panel ----------
const byId = id => G.nodes.find(n => n.id === id) || null;
function setView(v, stay) { // stay: something is about to be opened, so leave the panel and camera alone
  view = v; localStorage.setItem("brain-view", v);
  if (!stay) { if (sel) close(); hover = null; cam.goal = home(); if (mode === "new") showNew(); else if (kind !== "all" && mode !== "health") showKind(); }
  chrome(); drawBars(); tellTime();
}
function setKind(k) { kind = k; close(); chrome(); drawBars(); tellTime(); if (k !== "all") showKind(); }
const wrote = n => /^\d/.test(n.status) ? new Date(n.status + "T12:00").toLocaleDateString([], {month: "short", day: "numeric", year: "numeric"}) : "";
function showEssays() { // your essays by where they stand, newest first
  const N = G.nodes.filter(n => n.folder === "essays" && nodeOn(n)).sort((a, b) => b.status.localeCompare(a.status) || a.title.localeCompare(b.title)), part = (t, f) => { const l = N.filter(f); return l.length ? `<h3>${t}, ${l.length}</h3>${l.map(n => rowPage(n, wrote(n))).join("")}` : ""; };
  panel(`<h2>Essays</h2><p class="meta">Each page tells how an essay came together, then gives the essay as published.</p>` + (part("Published", wrote) + part("Drafts", n => n.status === "Draft") + part("Planned", n => n.status === "Planned") + part("Plans and collections", n => !n.status) || "<p>None on this side yet.</p>"));
}
function showKind() {
  if (kind === "essays") return showEssays();
  // everything of one kind as a list, since only some names fit on the map
  const N = G.nodes.filter(nodeOn).sort((a, b) => a.title.localeCompare(b.title)), words = kind === "ideas" ? G.concepts.filter(wordOn) : [], links = n => n.near.size ? plural(n.near.size, "link") : "";
  panel(`<h2>${{people: "People", projects: "Projects", ideas: "Ideas", orgs: "Organizations", essays: "Essays"}[kind]}</h2>` + (words.length ? `<h3>Shared across pages, ${words.length}</h3>${chips(words)}` : "")
    + [["Your context", N.filter(n => n.side < 0)], ["Research", N.filter(n => n.side > 0)]].filter(x => x[1].length).map(([t, l]) => `<h3>${t}, ${l.length}</h3>${l.map(n => rowPage(n, links(n), n.side > 0 ? nameOf(n.vault) : "")).join("")}`).join("") + (N.length || words.length ? "" : "<p>None on this side yet.</p>"));
}
function choose(s, keep) {
  const o = s.o, seen = s.kind === "node" ? sideOn(o.side) : s.kind === "inbox" ? sideOn(sideOf(o.vault)) : s.kind === "vault" ? sideOn(sideOf(o)) : s.kind === "idea" ? ideaOn(o) : s.kind === "agent" ? agentOn(o) : true;
  if (!seen) setView("all", true); // following a link to the other side shows both
  sel = s; hover = null; mode = null; if (s.kind !== "vault") only = null; press();
  if (!keep) { const p = s.kind === "vault" ? placeOf(s.o) : s.kind === "agents" ? [0, 0, 0] : s.kind === "agent" ? s.o.p.map(x => x * .3) : s.o.p, d = {node: 1.7, idea: 3.1, vault: 2.9, agent: 4.3, agents: 5, inbox: 2.4}[s.kind]; cam.goal = {at: [...p], dist: d * (small() ? 1.5 : 1)}; }
  history.replaceState(null, "", "#" + encodeURIComponent(s.kind + ":" + (s.kind === "vault" ? s.o : s.o?.id || s.o?.name || s.o?.term || "")));
  ({node: showPage, inbox: showPage, idea: showIdea, agent: showAgent, vault: showVault, agents: showRoster})[s.kind](s.o);
}
function close() { sel = mode = only = null; hover = null; $("#panel").hidden = true; press(); cam.goal = home(); history.replaceState(null, "", location.pathname); }
function panel(html) { const b = $("#body"); b.innerHTML = html; $("#panel").hidden = false; b.scrollTop = 0; }
function press() {
  document.body.classList.toggle('deep', !!sel && ['node', 'idea', 'inbox'].includes(sel.kind));
  document.querySelectorAll("#view button").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === view));
  document.querySelectorAll("#kinds button").forEach(b => b.setAttribute("aria-pressed", b.dataset.kind === kind));
  $("#b-found").setAttribute("aria-pressed", mode === "found"); $("#b-new").setAttribute("aria-pressed", mode === "new"); $("#b-health").setAttribute("aria-pressed", mode === "health");
  if (G) foundCount();
  document.querySelectorAll("#legend button").forEach(b => b.classList.toggle("on", b.dataset.v === (sel?.kind === "vault" ? sel.o : sel?.kind === "agents" ? "agents" : "")));
}
const rowPage = (n, right = "", sub = "") => `<button class="row" type="button" data-go="node:${esc(n.id)}" style="--c:${color(n.vault)}"><i></i><span>${esc(n.title)}${sub && `<em>${esc(sub)}</em>`}</span><small>${esc(right)}</small></button>`;
const rowNote = x => `<button class="row" type="button" data-go="inbox:${esc(x.id)}" style="--c:#fff4d6"><i></i><span>${esc(x.title)}</span><small>${ago(x.t)}</small></button>`;
// what a defined concept means, and the other meanings of the same word
const defined = c => { const twins = G.concepts.filter(x => x.word === c.word && x !== c), near = (c.relates || []).filter(r => G.concepts.some(x => x.term === r.to) && !twins.some(x => x.term === r.to));
  return `<p><strong>Means</strong> ${esc(c.means)}</p>${c.is_not ? `<p><strong>Is not</strong> ${esc(c.is_not)}</p>` : ""}${c.contested ? `<p><strong>Contested</strong> ${esc(c.contested)}</p>` : ""}`
    + (twins.length ? `<h3>Same word, different meaning</h3>${chips(twins)}` : "") + (near.length ? `<h3>Relates to</h3>${near.map(r => `<p class="meta">${esc(r.how[0].toUpperCase() + r.how.slice(1))}</p>${chips([{term: r.to}])}`).join("")}` : ""); };
const chips = list => `<div class="chips">${list.map(c => `<button type="button" data-go="idea:${esc(c.term)}">${esc(c.term)}</button>`).join("")}</div>`;
async function showPage(o) {
  const v = o.vault, page = byId(o.id), waiting = !page;
  const head = `<p class="where" style="--c:${waiting ? "#fff4d6" : color(v)}"><i></i>${esc(nameOf(v))}${waiting ? ", waiting to be filed" : ` / ${esc(folderOf(o.folder))}`}</p><h2>${esc(o.title)}</h2>`;
  panel(head + `<p class="meta">Opening…</p>`);
  let d; try { d = await SRC.page(o.id); if (!d) throw 0; } catch { if (sel?.o === o) panel(head + "<p>This page couldn’t be opened. It may have just been filed or moved. Try again in a few minutes.</p>"); return; }
  if (sel?.o !== o) return;
  const latest = d.changes[0], near = page ? [...page.near].map(i => G.nodes[i]) : [];
  const change = c => `<div class="change"><p class="meta">${stamp(c.t)}</p>${c.added.slice(0, 8).map(l => `<p class="add">${inline(l.replace(/^[-*#>\s]+/, ""), o)}</p>`).join("")}${c.removed.slice(0, 4).map(l => `<p class="cut">${inline(l.replace(/^[-*#>\s]+/, ""), o)}</p>`).join("")}${c.added.length > 8 ? `<p class="meta">and ${plural(c.added.length - 8, "more line")}</p>` : ""}</div>`;
  const grew = d.changes.length > 1;
  panel(head + `<p class="meta">${waiting ? `Arrived ${ago(o.t)}` : `Updated ${ago(page.last)}, first filed ${ago(page.born)}`}</p>`
    + (grew ? `<h3>Latest change</h3>${change(latest)}` : "") + `<div class="md">${markdown(d.text, o)}</div>`
    + (near.length ? `<h3>Connected pages</h3>${near.sort((a, b) => b.near.size - a.near.size).map(n => rowPage(n, folderOf(n.folder))).join("")}` : "")
    + (page?.ideas.length ? `<h3>Ideas it shares</h3>${chips(page.ideas.map(i => G.concepts[i]))}` : "")
    + (grew ? `<h3>Earlier changes</h3>${d.changes.slice(1).map((c, i, a) => i === a.length - 1 ? `<div class="change"><p class="meta">${stamp(c.t)}</p><p>First filed</p></div>` : change(c)).join("")}` : ""));
}
function showIdea(c) {
  const by = {}; c.pages.map(i => G.nodes[i]).forEach(n => (by[n.vault] ||= []).push(n));
  panel(`<p class="where"><i style="background:#fff"></i>Shared idea</p><h2>${esc(c.term)}</h2><p>${c.bridge ? `Appears in both your own work and your research, on ${plural(c.pages.length, "page")}.` : `Appears on ${plural(c.pages.length, "page")}.`}</p>` + (c.means ? defined(c) : "")
    + G.vaults.filter(v => by[v]).map(v => `<h3>${esc(nameOf(v))}</h3>${by[v].sort((a, b) => b.last - a.last).map(n => rowPage(n, folderOf(n.folder))).join("")}`).join(""));
}
const areaName = w => w === "*" ? "Everything it needs" : w.includes("/") ? folderOf(w.split("/")[1]) : nameOf(w);
const stateChip = s => `<span class="state" style="--c:${STATE_COLOR[s.state]}"><i></i>${STATES[s.state]}</span>`;
function days(a) {
  const have = Object.fromEntries(a.days), out = []; for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; out.push([k, have[k] || 0]); }
  const top = Math.max(1, ...out.map(x => x[1])); return `<div class="days" role="img" aria-label="Actions per day over two weeks">${out.map(([k, n]) => `<u class="${n ? "" : "z"}" style="height:${n ? 12 + 88 * n / top : 4}%" title="${k}: ${n}"></u>`).join("")}</div><p class="meta">Last 14 days, ${plural(out.reduce((s, x) => s + x[1], 0), "action")}</p>`;
}
function showAgent(a) {
  const s = stateOf(a);
  panel(`<p class="where"><i style="background:${STATE_COLOR[s.state]}"></i>${esc(a.app)}</p><h2>${esc(a.label)}</h2><p>${esc(a.job)}</p><p>${stateChip(s)}${s.detail ? `<br><span class="meta">${esc(s.detail)}</span>` : ""}</p>
    <p class="meta">${a.last ? `Last seen in the brain ${ago(a.last)}. ` : esc(a.silent || "It hasn’t added anything to the brain yet.") + " "}${s.sure ? "Checked from its own logs or output." : a.last ? "This shows when it last wrote something. Its reading isn’t recorded." : ""}</p>
    <h3>Runs</h3><p>${esc(a.when || "Not set")}</p>${a.score ? `<h3>Quality score</h3><p>${a.score.value} out of 100 on ${esc(a.score.date)}</p>` : ""}
    <h3>Reads</h3><p>${a.reads.map(areaName).map(esc).join(", ") || "Not set"}</p><h3>Adds to</h3><p>${a.writes.map(areaName).map(esc).join(", ") || "Nothing here"}</p>
    ${a.count ? `<h3>Activity</h3>${days(a)}<h3>Recent</h3>${a.acts.map(x => act(x)).join("")}` : ""}`);
}
function act(x, who = "") {
  const go = x.id && (G.inbox.some(i => i.id === x.id) ? "inbox:" + x.id : ""), what = x.what[0].toUpperCase() + x.what.slice(1), tag = go ? "button" : "div";
  return `<${tag} class="row"${go ? ` type="button" data-go="${esc(go)}"` : ""} style="--c:${x.where ? color(x.where) : "#7a84a6"}"><i></i><span>${who ? esc(who) + " " + esc(x.what) : esc(what)}${x.title ? `<em>${esc(x.title)}</em>` : ""}</span><small>${ago(x.t)}</small></${tag}>`;
}
function showRoster() {
  const apps = [...new Set(G.agents.map(a => a.app))];
  panel(`<p class="where"><i style="background:#fff"></i>Around the brain</p><h2>${plural(G.agents.length, "agent")}</h2><p class="meta">Some are checked from their own logs and output. For the rest, this shows when they last added something.</p>`
    + apps.map(p => `<h3>${esc(p)}</h3>${G.agents.filter(a => a.app === p).map(a => { const s = stateOf(a); return `<button class="row" type="button" data-go="agent:${esc(a.name)}" style="--c:${STATE_COLOR[s.state]}"><i></i><span>${esc(a.label)}<em>${STATES[s.state]}</em></span><small>${a.last ? ago(a.last) : ""}</small></button>`; }).join("")}`).join(""));
}
function showVault(v) {
  const N = G.nodes.filter(n => inArea(n, v)), by = {}, wait = G.inbox.filter(i => i.vault === v); N.forEach(n => (by[n.folder] ||= []).push(n));
  const users = G.agents.filter(a => uses(a).some(w => touches_(w, v))), ideas = G.concepts.filter(c => c.pages.filter(i => inArea(G.nodes[i], v)).length >= 2).slice(0, 18);
  panel(`<p class="where" style="--c:${color(v)}"><i></i>${v === "context" ? "Left hemisphere" : sideOf(v) < 0 ? "Your context" : "Research domain"}</p><h2>${esc(nameOf(v))}</h2><p class="meta">${plural(N.length, "page")}, ${plural(N.reduce((s, n) => s + n.words, 0), "word")}${G.questions[v] ? `, ${plural(G.questions[v], "open question")}` : ""}</p>`
    + (ideas.length ? `<h3>Main ideas</h3>${chips(ideas)}` : "") + (wait.length ? `<h3>Waiting to be filed</h3>${wait.sort((a, b) => b.t - a.t).map(rowNote).join("")}` : "")
    + (users.length ? `<h3>Agents that use it</h3>${users.map(a => `<button class="row" type="button" data-go="agent:${esc(a.name)}" style="--c:${STATE_COLOR[stateOf(a).state]}"><i></i><span>${esc(a.label)}</span><small>${esc(a.app)}</small></button>`).join("")}` : "")
    + Object.keys(by).sort((a, b) => by[b].length - by[a].length).map(f => `<h3>${esc(folderOf(f))}, ${by[f].length}</h3>${by[f].sort((a, b) => b.last - a.last).map(n => rowPage(n, ago(n.last))).join("")}`).join(""));
}
function showNew() {
  const opts = {visit: ["Since last visit", since], day: ["24 hours", NOW() - 86400], week: ["7 days", NOW() - 604800]}; windowStart = opts[windowName][1];
  const N = G.nodes.filter(n => n.last > windowStart && nodeOn(n)).sort((a, b) => b.last - a.last), born = N.filter(n => n.born > windowStart), grew = N.filter(n => n.born <= windowStart), wait = G.inbox.filter(i => i.t > windowStart && noteOn(i)).sort((a, b) => b.t - a.t);
  const acts = G.agents.flatMap(a => a.acts.filter(x => x.t > windowStart && x.what !== "filed" && kind === "all" && (!x.where || sideOn(sideOf(x.where)))).map(x => [x, a.label])).sort((a, b) => b[0].t - a[0].t).slice(0, 20);
  const list = n => rowPage(n, ago(n.last), nameOf(n.vault));
  panel(`<h2>What’s new</h2><div class="seg">${Object.entries(opts).map(([k, [t]]) => `<button type="button" data-win="${k}" aria-pressed="${k === windowName}">${t}</button>`).join("")}</div>`
    + (N.length + wait.length + acts.length ? "" : `<p>Nothing has changed ${windowName === "visit" ? `since you were last here, ${ago(since)}` : "in this time"}. Try a longer window.</p>`)
    + (wait.length ? `<h3>Notes that arrived, ${wait.length}</h3>${wait.map(rowNote).join("")}` : "") + (born.length ? `<h3>New pages, ${born.length}</h3>${born.map(list).join("")}` : "") + (grew.length ? `<h3>Pages that changed, ${grew.length}</h3>${grew.map(list).join("")}` : "")
    + (acts.length ? `<h3>What your agents did</h3>${acts.map(([x, w]) => act(x, w)).join("")}` : ""));
}
// ---------- insights: what the overnight research found ----------
const KEEP = "brain-found", seenFound = new Set(JSON.parse(localStorage.getItem(KEEP) || "[]")); let area = "all";
const foundOn = x => area === "all" || x.vault === area, fresh = () => G.insights.filter(x => !seenFound.has(x.note));
const dayName = d => { const t = new Date(d + "T12:00"), n = Math.round((new Date().setHours(12, 0, 0, 0) - t) / 864e5); return n <= 0 ? "Today" : n === 1 ? "Yesterday" : t.toLocaleDateString([], {weekday: "long", month: "long", day: "numeric"}); };
function saw(list) { list.forEach(x => seenFound.add(x.note)); localStorage.setItem(KEEP, JSON.stringify([...seenFound].slice(-600))); }
function showFound(marked) {
  const all = G.insights, unread = marked instanceof Set ? marked : new Set(fresh().map(x => x.note)), areas = [...new Set(all.map(x => x.vault))].sort(), list = all.filter(foundOn), by = {}; list.forEach(x => (by[x.date] ||= []).push(x)); showFound.unread = unread;
  const idea = i => i["Working title"] ? `<div class="idea"><p class="meta">Idea for an essay</p><p><strong>${esc(i["Working title"])}</strong></p><p>${inline(i.Through || "", {id: ""})}</p>${i["The question it opens"] ? `<p><em>${esc(i["The question it opens"])}</em></p>` : ""}</div>` : "";
  panel(`<h2>What your research found</h2><p class="meta">New findings arrive each morning. A person hasn’t checked them, so open the note and its sources before you rely on one.</p>`
    + (areas.length > 1 ? `<div class="seg wrap">${["all", ...areas].map(v => `<button type="button" data-area="${esc(v)}" aria-pressed="${v === area}"${v === "all" ? "" : ` style="--c:${color(v)}"`}>${v === "all" ? "All" : `<i></i>${esc(nameOf(v))}`}</button>`).join("")}</div>` : "")
    + Object.keys(by).map(d => `<h3>${dayName(d)}</h3>` + by[d].map(x => `<article class="found${unread.has(x.note) ? " fresh" : ""}" style="--c:${color(x.vault)}"><p class="where"><i></i>${esc(nameOf(x.vault))}${unread.has(x.note) ? "<b>New</b>" : ""}</p><h4>${esc(x.headline)}</h4><p>${esc(x.what)}</p>${x.why ? `<p class="why"><strong>Why it matters</strong> ${esc(x.why)}</p>` : ""}${idea(x.idea)}
      <p class="meta"><button class="lk" type="button" data-go="${x.filed ? "node" : "inbox"}:${esc(x.page)}">Read the full note</button> ${plural(x.sources, "source")}${x.partly ? ", partly answered" : ""}</p></article>`).join("")).join("")
    + (list.length ? "" : "<p>Nothing here yet. The research runs overnight, from 10 PM to 2 AM.</p>"));
  saw(all); foundCount();
}
function foundCount() { // the number on the button, and the newest finding on the map itself
  const f = fresh(), x = f[0], c = $("#card"); $("#b-found b").textContent = f.length || ""; c.hidden = !x || !!sel || !!mode || kind !== "all" || view === "you";
  if (x) { c.style.setProperty("--c", color(x.vault)); $("#card-go").innerHTML = `<span class="where"><i></i>New insight, ${esc(nameOf(x.vault))}</span><strong>${esc(x.headline)}</strong>`; $("#card-go").onclick = toggle("found", showFound); $("#card-x").onclick = () => { saw(f); foundCount(); }; }
}
function showHealth() {
  const bad = H.checks.filter(c => c.state === "problem"), rows = [...H.checks].sort((a, b) => "problem minor working ok".indexOf(a.state) - "problem minor working ok".indexOf(b.state));
  panel(`<h2>${!H.checks.length ? "Health checks" : bad.length ? `${plural(bad.length, "thing")} to look at` : "Everything is running"}</h2>` + (H.checks.length ? `<p class="meta">${plural(H.checks.length, "check")}, last run ${ago(H.t)}. A small failure is tried again the next night.</p>` + rows.map(c => `<div class="row" style="--c:${STATE_COLOR[c.state]}"><i></i><span>${esc(c.name)}${c.detail ? `<em>${esc(c.detail)}</em>` : ""}</span><small>${STATES[c.state]}</small></div>`).join("") : `<p>${esc(H.error || "No results yet. They are published a few times a day.")}</p>`)
    + `<h3>Agents</h3><button class="lk" type="button" data-go="agents:">See all ${G.agents.length} agents</button>` + (SRC.footer || ""));
}
$("#panel").addEventListener("click", e => {
  if (e.target.closest("[data-forget]")) return SRC.forget();
  const b = e.target.closest("[data-go],[data-win],[data-area]"); if (!b) return; e.preventDefault();
  if (b.dataset.area) { area = b.dataset.area; return showFound(showFound.unread); }
  if (b.dataset.win) { windowName = b.dataset.win; return showNew(); }
  go(b.dataset.go);
});
function go(ref) {
  const i = ref.indexOf(":"), kind = ref.slice(0, i), id = ref.slice(i + 1);
  const o = {node: () => byId(id), inbox: () => G.inbox.find(x => x.id === id), idea: () => G.concepts.find(c => c.term === id), agent: () => G.agents.find(a => a.name === id), vault: () => (G.vaults.includes(id) || G.nodes.some(n => inArea(n, id))) && id, agents: () => ({name: ""})}[kind]?.();
  if (o) { if (kind === "vault") only = o; choose({kind, o}); }
}
$("#close").onclick = close;
$("#view").addEventListener("click", e => { const v = e.target.closest("button")?.dataset.view; if (v && G) setView(v); });
$("#kinds").addEventListener("click", e => { const k = e.target.closest("button")?.dataset.kind; if (k && G) setKind(k === kind ? "all" : k); });
const toggle = (m, f) => () => { if (mode === m) return close(); sel = only = null; mode = m; cam.goal = home(); press(); f(); };
$("#b-found").onclick = toggle("found", showFound); $("#b-new").onclick = toggle("new", showNew); $("#b-health").onclick = toggle("health", showHealth);

// ---------- page text ----------
function inline(s, o) {
  const keep = [], put = h => `\u0001${keep.push(h) - 1}\u0002`;
  s = s.replace(/[\u0001\u0002]/g, "").replace(/`([^`]+)`/g, (_, c) => put(`<code>${esc(c)}</code>`))
    .replace(/\[\[([^\]|#]+)[^\]|]*(?:\|([^\]]+))?\]\]/g, (_, l, t) => { l = l.trim().replace(/\.md$/, ""); const root = o.id.slice(0, o.id.search(/(wiki|inbox)\//)), n = byId(root + l) || byId(l) || byId(root + "wiki/" + l); return put(n ? `<a href="#" data-go="node:${esc(n.id)}">${esc(t || short(n.title, 48))}</a>` : esc(t || l.split("/").pop().replace(/-/g, " "))); })
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => put(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`))
    .replace(/https?:\/\/[^\s)<>\]]+/g, u => put(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(short(u.replace(/^https?:\/\/(www\.)?/, ""), 42))}</a>`));
  s = esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|\W)\*([^*\s][^*]*)\*(?=\W|$)/g, "$1<em>$2</em>");
  for (let i = 0; i < 3; i++) s = s.replace(/\u0001(\d+)\u0002/g, (_, i) => keep[i]); return s;
}
function markdown(t, o) {
  t = t.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^\s*#\s+.*\n?/, ""); const out = []; let list = false, table = false, para = [];
  const flush = () => { if (para.length) out.push(`<p>${inline(para.join(" "), o)}</p>`); para = []; }, end = () => { flush(); if (list) out.push("</ul>"); if (table) out.push("</table>"); list = table = false; };
  for (const l of t.split("\n")) { let m;
    if (!l.trim()) end();
    else if ((m = l.match(/^#{1,6}\s+(.*)/))) { end(); out.push(`<h3>${inline(m[1], o)}</h3>`); }
    else if ((m = l.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/))) { flush(); if (table) end(); if (!list) { out.push("<ul>"); list = true; } out.push(`<li>${inline(m[1], o)}</li>`); }
    else if (/^\s*\|/.test(l)) { flush(); if (/^[\s|:-]+$/.test(l)) continue; if (!table) { end(); out.push("<table>"); table = true; } out.push("<tr>" + l.trim().replace(/^\||\|$/g, "").split("|").map(c => `<td>${inline(c.trim(), o)}</td>`).join("") + "</tr>"); }
    else if (list && /^\s+/.test(l)) out[out.length - 1] = out.at(-1).replace(/<\/li>$/, " " + inline(l.trim(), o) + "</li>");
    else { if (list || table) end(); para.push(l.replace(/^>\s?/, "").trim()); }
  }
  end(); return out.join("");
}

// ---------- search ----------
let hits = [], cur = 0, wait = 0;
function search() {
  const q = $("#q").value.trim().toLowerCase(), u = $("#hits"); if (!q || !G) { u.hidden = true; return; }
  const score = (t, x = "") => { t = t.toLowerCase(); return t === q ? 5 : t.startsWith(q) ? 4 : (" " + t).includes(" " + q) ? 3 : t.includes(q) ? 2 : x.toLowerCase().includes(q) ? 1 : 0; };
  hits = [...G.agents.map(a => [score(a.label, a.name) + .4, "agent:" + a.name, a.label, "Agent, " + a.app]), ...G.concepts.map(c => [score(c.term) + .3, "idea:" + c.term, c.term, plural(c.pages.length, "page") + " share this idea"]),
    ...G.nodes.map(n => [score(n.title, n.excerpt) + Math.min(.29, n.near.size / 60), "node:" + n.id, n.title, nameOf(n.vault) + " / " + folderOf(n.folder)]), ...G.inbox.map(x => [score(x.title), "inbox:" + x.id, x.title, "Waiting to be filed"])].filter(h => h[0] >= 1).sort((a, b) => b[0] - a[0]).slice(0, 8);
  cur = 0; listHits(q, q.length > 1); clearTimeout(wait);
  if (q.length > 1) wait = setTimeout(async () => { // then look through the full text
    let found = []; try { found = await SRC.search(q); } catch {} if ($("#q").value.trim().toLowerCase() !== q) return;
    for (const f of found) { const old = hits.find(h => h[1].endsWith(":" + f.id)); if (old) { old[4] = f.text; continue; } if (hits.length >= 24) continue;
      const n = byId(f.id), x = !n && G.inbox.find(i => i.id === f.id); if (n) hits.push([0, "node:" + n.id, n.title, nameOf(n.vault) + " / " + folderOf(n.folder), f.text]); else if (x) hits.push([0, "inbox:" + x.id, x.title, "Waiting to be filed", f.text]); }
    listHits(q, false);
  }, 160);
}
function listHits(q, looking) {
  const words = q.split(/\s+/).filter(Boolean).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), mark = t => { const re = new RegExp("(" + words.join("|") + ")", "ig"); return t.split(re).map((p, i) => i % 2 ? `<mark>${esc(p)}</mark>` : esc(p)).join(""); };
  $("#hits").innerHTML = hits.map((h, i) => `<li><button type="button" data-i="${i}" class="${i === cur ? "on" : ""}">${mark(h[2])}<small>${esc(h[3])}</small>${h[4] ? `<em>${mark(h[4])}</em>` : ""}</button></li>`).join("") || (looking ? "<p>Searching…</p>" : "<p>Nothing in your brain matches that.</p>"); $("#hits").hidden = false;
}
$("#q").addEventListener("input", search); $("#q").addEventListener("focus", search);
$("#q").addEventListener("keydown", e => { if (e.key === "Enter" && hits[cur]) take(cur); else if (/^Arrow(Up|Down)$/.test(e.key) && hits.length) { e.preventDefault(); cur = (cur + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length; document.querySelectorAll("#hits button").forEach((b, i) => { b.classList.toggle("on", i === cur); if (i === cur) b.scrollIntoView({block: "nearest"}); }); } });
const take = i => { const r = hits[i][1]; $("#hits").hidden = true; $("#q").value = ""; $("#q").blur(); go(r); };
$("#hits").addEventListener("click", e => { const b = e.target.closest("button"); if (b) take(+b.dataset.i); });
document.addEventListener("pointerdown", e => { if (!e.target.closest("#find")) $("#hits").hidden = true; });

// ---------- time ----------
function tellTime() {
  const n = G.nodes.filter(n => n.born <= T && nodeOn(n)).length, w = $("#when"); w.innerHTML = live && !playing ? `<b>Now</b>${plural(n, "page")}` : `<b>${new Date(T * 1000).toLocaleDateString([], {month: "short", day: "numeric"})}</b>${plural(n, "page")}`;
}
$("#slider").addEventListener("input", e => { playing = false; $("#play").textContent = "▶"; const v = e.target.value / 1000; live = v >= .999; T = live ? NOW() : lerp(T0, T1, v); tellTime(); });
$("#play").onclick = () => { if (playing) { playing = false; $("#play").textContent = "▶"; return; } const v = +$("#slider").value / 1000; spent = live || v > .98 ? 0 : v * 22; if (sel || mode) close(); live = false; playing = true; $("#play").textContent = "❚❚"; };
function drawBars() {
  if (!G) return; const c = $("#bars"), r = c.getBoundingClientRect(), x = c.getContext("2d"), n = Math.max(20, Math.floor(r.width / 7)), v = Array.from({length: n}, () => ({}));
  c.width = r.width * dpr; c.height = r.height * dpr; x.scale(dpr, dpr);
  for (const p of G.nodes) if (nodeOn(p)) for (const e of p.events) { const b = v[clamp(Math.floor((e[0] - T0) / (T1 - T0) * n), 0, n - 1)]; b[p.vault] = (b[p.vault] || 0) + 1; }
  const top = Math.sqrt(Math.max(1, ...v.map(b => Object.values(b).reduce((a, q) => a + q, 0))));
  v.forEach((b, i) => { const sum = Object.values(b).reduce((a, q) => a + q, 0), h = Math.sqrt(sum) / top * (r.height - 14); let y = r.height - 9; for (const k of G.vaults) if (b[k]) { const q = h * b[k] / sum; x.fillStyle = color(k); x.globalAlpha = .8; x.fillRect(i * r.width / n + 1, y - q, r.width / n - 2, Math.max(1, q - .5)); y -= q; } });
}

// ---------- data ----------
function take_graph(g) {
  const old = G, look = g.look || {}; Object.assign(COLORS, look.colors); Object.assign(NAMES, look.names); for (const v in look.home) HOME[v] ||= look.home[v]; g.insights ||= []; layout(g); G = g; T1 = NOW(); T0 = Math.min(...g.nodes.map(n => n.born)) - 3600; if (live) T = T1;
  if (old) { // keep what was on screen as it was, and let the new parts grow in
    const was = new Map(old.nodes.map(n => [n.id, eased[n.i]])), wasC = new Map(old.concepts.map(c => [c.term, easedC[c.i]])); eased = g.nodes.map(n => was.get(n.id) ?? 0); easedC = g.concepts.map(c => wasC.get(c.term) ?? 0);
    const fresh = g.nodes.filter(n => n.last > Math.max(...old.nodes.map(o => o.last))).length, notes = g.inbox.filter(x => !old.inbox.some(o => o.id === x.id)).length;
    if (fresh || notes) toast([fresh && plural(fresh, "page") + " updated", notes && plural(notes, "note") + " arrived"].filter(Boolean).join(", "));
    if (sel) { const k = sel.kind, o = k === "node" ? byId(sel.o.id) : k === "idea" ? g.concepts.find(c => c.term === sel.o.term) : k === "agent" ? g.agents.find(a => a.name === sel.o.name) : k === "inbox" ? g.inbox.find(x => x.id === sel.o.id) : sel.o; o ? sel = {kind: k, o} : close(); }
    hover = null;
  }
  growArbor(); chrome(); drawBars(); tellTime();
}
function chrome() {
  $("#q").placeholder = small() ? "Search" : "Search your brain";
  const N = G.nodes.filter(nodeOn), notes = G.inbox.filter(noteOn);
  $("#stats").textContent = [plural(N.length, "page"), plural(G.links.filter(([a, b]) => nodeOn(G.nodes[a]) && nodeOn(G.nodes[b])).length, "link"), plural(G.concepts.filter(wordOn).length, "shared idea"), plural(notes.length, "note") + " waiting"].filter((t, i) => !i || !t.startsWith("0 ")).slice(0, small() ? 1 : innerWidth < 1400 ? 3 : 4).join("  ·  ");
  const n = N.filter(n => n.last > since).length + notes.filter(i => i.t > since).length; $("#b-new b").textContent = n || "";
  const row = v => `<button type="button" data-v="${esc(v)}" class="${sideOf(v) < 0 ? "" : "gem"}" style="--c:${color(v)}"><i></i>${esc(nameOf(v))}<span>${N.filter(n => inArea(n, v)).length}</span></button>`;
  const folders = [...new Set(N.filter(n => n.side < 0).map(n => n.key))].sort((a, b) => N.filter(n => n.key === b).length - N.filter(n => n.key === a).length), domains = G.vaults.filter(v => v !== "context" && (kind === "all" ? sideOn(sideOf(v)) : N.some(n => n.vault === v)));
  $("#legend").innerHTML = (view === "you" ? folders.map(row).join("") : view === "research" ? domains.map(row).join("") : (N.some(n => n.side < 0) ? row("context") : "") + `<hr><p>Research</p>` + domains.map(row).join("")) + `<hr><button type="button" data-v="agents"><i class="ring"></i>Agents<span>${G.agents.filter(agentOn).length}</span></button>`; press();
}
$("#legend").addEventListener("click", e => { const v = e.target.closest("button")?.dataset.v; if (!v) return; if (v === "agents") return sel?.kind === "agents" ? close() : go("agents:"); sel?.kind === "vault" && sel.o === v ? close() : go("vault:" + v); });
function toast(t) { const x = $("#toast"); x.textContent = t; x.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => x.hidden = true, 6000); }
function light() { const s = !H.checks.length ? "quiet" : H.checks.some(c => c.state === "problem") ? "problem" : H.checks.some(c => c.state === "minor") ? "minor" : "ok"; $("#b-health i").style.background = STATE_COLOR[s]; $("#b-health").title = {problem: "Something needs attention", minor: "A small failure, tried again tonight", ok: "Everything is running", quiet: "Not checked yet"}[s]; }
async function poll() {
  try { const [g, h] = await Promise.all([SRC.graph(), SRC.health()]); H = h; light(); if (!G || g.version !== G.version) take_graph(g); if (mode === "health") showHealth(); $("#fail").hidden = true; return true; }
  catch (e) { if (!G) { $("#fail").textContent = SRC.fail || "The map’s data service isn’t answering on this Mac. It restarts by itself, so try again in a moment."; $("#fail").hidden = false; } return false; }
}
(async () => {
  if (!gl) { $("#fail").textContent = "This browser can’t draw the map. Turn on WebGL or hardware acceleration, or try another browser."; $("#fail").hidden = false; return; }
  float = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
  shell = [mesh([3, 4, 4]), mesh([3, 4, 4])]; dots = mesh([3, 4, 4]); lines = mesh([3, 3, 3, 4, 4], true); arbor = mesh([3, 3, 3, 4, 4], true); shell[0].set(cortex(true)); shell[1].set(cortex(false));
  cam.dist = calm ? wide() : wide() * 1.9; cam.goal = home(); resize(); addEventListener("resize", resize);
  $("#gl").addEventListener("webglcontextlost", e => { e.preventDefault(); setTimeout(() => location.reload(), 1000); });
  while (!await poll()) await new Promise(r => setTimeout(r, 5000));
  requestAnimationFrame(frame); setInterval(poll, 60000);
  if (location.hash.length > 1) { try { go(decodeURIComponent(location.hash.slice(1))); } catch {} }
})();
