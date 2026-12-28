"use strict";
// Runs before app.js on a phone. Reads the finished map from a private GitHub repository, with a read-only key that stays on this
// device. This page holds no data of its own.
const said = t => { const b = document.createElement("p"); b.style.cssText = "position:fixed;left:16px;right:16px;bottom:90px;z-index:20;color:#ff9aa4;font:14px/1.4 system-ui"; b.textContent = "Something went wrong: " + t; document.body.append(b); };
addEventListener("error", e => said(e.message || "a file didn’t load")); // shown on screen, since a phone has no console
(() => {
  const API = "https://api.github.com", BRANCH = "map-data", STORE = "brain-data", owner = location.hostname.split(".")[0], el = s => document.querySelector(s);
  let key = localStorage.getItem("brain-key"), repo = localStorage.getItem("brain-repo"), sha = "", got = {}, wake = null;
  const call = (path, accept = "application/vnd.github+json", k = key) => fetch(API + path, {cache: "no-store", headers: {Authorization: "Bearer " + k, Accept: accept, "X-GitHub-Api-Version": "2022-11-28"}});
  const saved = async name => { try { const r = await (await caches.open(STORE)).match("/" + name); return r && await r.json(); } catch { return null; } };
  const save = async (name, text) => { try { await (await caches.open(STORE)).put("/" + name, new Response(text)); } catch {} };

  async function file(name) { // one file of the newest map, kept for when there is no signal
    if (got[name]?.sha === sha) return got[name].data;
    const r = await call(`/repos/${repo}/contents/${name}?ref=${sha}`, "application/vnd.github.raw+json"); if (!r.ok) throw Error(r.status);
    const text = await r.text(), data = JSON.parse(text); got[name] = {sha, data}; await save(name, text); return data;
  }
  async function newest() {
    const r = await call(`/repos/${repo}/commits/${BRANCH}`, "application/vnd.github.sha");
    if (r.status === 401) { ask("Your key has expired or was removed. Create a new one to keep going."); throw Error("key"); }
    if (!r.ok) throw Error(r.status); sha = (await r.text()).trim();
  }
  const ready = () => key && repo ? Promise.resolve() : new Promise(done => { const before = wake; wake = () => { before?.(); done(); }; ask(); });
  async function read(name) {
    await ready();
    try { return await file(name); } catch (e) { const old = got[name]?.data || await saved(name); if (old) return old; throw e; }
  }
  let turn = null; const latest = () => turn ||= ready().then(newest).catch(() => {}).finally(() => { turn = null; });

  window.BRAIN_SOURCE = {
    graph: async () => { await latest(); const g = await read("graph.json"); read("pages.json").catch(() => {}); return g; },
    health: async () => { await latest(); return read("health.json"); },
    page: async id => (await read("pages.json"))[id],
    search: async q => { // the same rules as search() in the Mac service
      const words = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8), out = [], pages = await read("pages.json"); if (!words.length) return [];
      for (const p of Object.values(pages)) { const body = p.plain ||= p.text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/\(src:[^)]*\)|\[\[[^\]]*\]\]|https?:\/\/\S+/g, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_#>|`]+/g, " ").replace(/\s+/g, " ").trim(), low = body.toLowerCase();
        if (!words.every(w => low.includes(w))) continue; const whole = low.indexOf(words.join(" ")), at = whole >= 0 ? whole : low.indexOf([...words].sort((a, b) => b.length - a.length)[0]), a = Math.max(0, at - 50), cut = body.slice(a, at + 110);
        out.push([(whole >= 0 ? 5 : 0) + Math.min(6, words.reduce((n, w) => n + low.split(w).length - 1, 0) / words.length), p.id, (a ? "…" + cut.slice(cut.indexOf(" ") + 1) : cut) + "…"]); }
      return out.sort((a, b) => b[0] - a[0]).slice(0, 30).map(([, id, text]) => ({id, text}));
    },
    fail: "Can’t reach GitHub. Check your connection. The map will load as soon as it can.",
    footer: `<h3>This phone</h3><p class="meta">Your read-only key and a copy of the map are stored on this phone.</p><button class="lk" type="button" data-forget>Remove them</button>`,
    forget: async () => { if (!confirm("Remove the key and the saved map from this phone?")) return; for (const k of ["brain-key", "brain-repo"]) localStorage.removeItem(k); try { await caches.delete(STORE); } catch {} location.replace(location.pathname); },
  };

  // ---------- first run ----------
  const make = `https://github.com/settings/personal-access-tokens/new?name=Second%20Brain%20phone&description=Read-only%20key%20for%20the%20phone%20app&expires_in=365&contents=read`;
  function ask(why = "") {
    if (el("#setup")) return; const s = document.createElement("section"); s.id = "setup"; document.body.append(s);
    const apple = /iPhone|iPad/.test(navigator.userAgent), installed = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
    if (apple && !installed) {
      s.innerHTML = `<div><h2>Add this to your Home Screen</h2><p>Do this before connecting, because the Home Screen app keeps its own copy of your key.</p><ol><li>Tap the Share button in Safari.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>Second Brain</b> from your Home Screen.</li></ol><button class="lk" type="button">Use it in Safari instead</button></div>`;
      s.querySelector("button").onclick = () => form(s, why); return;
    }
    form(s, why);
  }
  function form(s, why) {
    s.innerHTML = `<div><h2>Connect your brain</h2>${why ? "<p class=say></p>" : ""}<p>The app reads your private GitHub repository with a key that can look but not change anything.</p>
      <ol><li><a href="${make}" target="_blank" rel="noopener">Create the key on GitHub</a>.</li><li>Under <b>Repository access</b>, choose <b>Only select repositories</b> and pick your brain’s repository.</li><li>Check that <b>Contents</b> says <b>Read-only</b>, then tap <b>Generate token</b> and copy it.</li><li>Paste it here.</li></ol>
      <form><label for="key">GitHub key</label><input id="key" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="github_pat_…"><button type="submit">Connect</button><p class="err" role="alert"></p></form><p class="meta">The key is stored only on this phone and sent only to GitHub.</p></div>`;
    if (why) s.querySelector(".say").textContent = why;
    s.querySelector("form").onsubmit = async e => {
      e.preventDefault(); const b = s.querySelector("[type=submit]"), err = s.querySelector(".err"), k = s.querySelector("#key").value.trim(); err.textContent = ""; if (!k) { err.textContent = "Paste the key first."; return; }
      b.disabled = true; b.textContent = "Connecting…";
      try { const name = await find(k); key = k; repo = name; localStorage.setItem("brain-key", k); localStorage.setItem("brain-repo", name); s.remove(); wake?.(); wake = null; }
      catch (x) { err.textContent = x.say || "Couldn’t reach GitHub. Check your connection and try again."; b.disabled = false; b.textContent = "Connect"; }
    };
  }
  const no = say => Object.assign(Error(say), {say});
  async function find(k) { // the key itself says which repository it opens, so the name isn't written in this public file
    const r = await call("/user/repos?affiliation=owner&visibility=private&per_page=100", undefined, k).catch(() => { throw Error(); });
    if (r.status === 401) throw no("GitHub doesn’t recognize that key. Copy the whole key and paste it again.");
    if (!r.ok) throw no(`GitHub refused that key (${r.status}).`);
    const list = (await r.json()).filter(x => x.private && x.owner.login === owner);
    if (!list.length) throw no("That key can’t open a private repository. Edit it on GitHub, and pick your brain’s repository under Only select repositories.");
    if (list.length > 1) throw no(`That key opens ${list.length} private repositories. Edit it on GitHub so it opens only your brain’s.`);
    const t = await call(`/repos/${list[0].full_name}/contents/health.json?ref=${BRANCH}`, "application/vnd.github.raw+json", k);
    if (t.status === 403 || t.status === 404) throw no("That key opens the repository but can’t read the map. Check that you picked your brain’s repository and that Contents is set to Read-only.");
    if (!t.ok) throw no(`GitHub answered with an error (${t.status}). Try again in a minute.`);
    return list[0].full_name;
  }
  // drop the offline helper an earlier version installed
  if ("serviceWorker" in navigator) navigator.serviceWorker.getRegistrations().then(l => l.forEach(r => r.unregister())).catch(() => {});
  try { caches.delete("brain-shell").catch(() => {}); } catch {}
  el("#boot")?.remove(); // the "Opening" line in the page: if it stays, this file never ran
})();
