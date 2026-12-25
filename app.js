"use strict";

const cfg = window.SITE_CONFIG || {};
const connected =
  cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-PROJECT") &&
  cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR-ANON");
const siteUrl = cfg.SITE_URL || (location.origin + location.pathname);

let events = [];        // each event has .rsvps array
let hostPin = null;     // memory only — never saved to storage
let editingId = null;
const chosen = {};      // eventId -> status picked on this device

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString(undefined,
    { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}
function fmtTime(t) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const d = new Date(); d.setHours(h, m || 0);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
function whenText(ev) {
  return [fmtDate(ev.event_date), fmtTime(ev.event_time)].filter(Boolean).join(" · ");
}
function isPast(ev) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return new Date(ev.event_date + "T12:00:00") < today;
}

async function api(path, options = {}) {
  const res = await fetch(cfg.SUPABASE_URL.replace(/\/$/, "") + path, {
    ...options,
    headers: {
      apikey: cfg.SUPABASE_ANON_KEY,
      Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.message || data.hint)) || ("Request failed (" + res.status + ")");
    throw new Error(msg);
  }
  return data;
}
const rpc = (name, body) =>
  api("/rest/v1/rpc/" + name, { method: "POST", body: JSON.stringify(body) });

async function load() {
  if (!connected) {
    $("notice").hidden = false;
    $("notice").textContent =
      "Not connected yet. The website is built — it just needs its database " +
      "hooked up (see README). Get-togethers will show here once that's done.";
    $("events").innerHTML = "";
    return;
  }
  try {
    events = await api(
      "/rest/v1/events?select=*,rsvps(*)&order=event_date.asc,event_time.asc");
    render();
  } catch (e) {
    $("notice").hidden = false;
    $("notice").textContent = "Could not load get-togethers. Check your internet and reload. (" + e.message + ")";
  }
}

/* ---------- rendering ---------- */

function answerGroups(ev) {
  const g = { yes: [], maybe: [], no: [] };
  for (const r of ev.rsvps || []) if (g[r.status]) g[r.status].push(r);
  return g;
}
function countWithGuests(list) {
  return list.reduce((n, r) => n + 1 + (Number(r.guests) || 0), 0);
}
function answerList(list, host) {
  if (!list.length) return "<li>Nobody yet</li>";
  return list.map((r) => {
    const extra = [];
    if (Number(r.guests) > 0) extra.push("+" + r.guests + " guest" + (r.guests > 1 ? "s" : ""));
    if (r.bringing) extra.push("bringing: " + esc(r.bringing));
    const remove = host
      ? ` <button class="remove-btn" data-remove="${esc(r.id)}" type="button">Remove</button>` : "";
    return `<li><strong>${esc(r.name)}</strong>${extra.length ? " (" + extra.join(", ") + ")" : ""}${remove}</li>`;
  }).join("");
}
function countsAndAnswers(ev, host) {
  const g = answerGroups(ev);
  return `
    <p class="counts">${countWithGuests(g.yes)} coming · ${countWithGuests(g.maybe)} maybe · ${g.no.length} can't</p>
    <p class="counts">Coming:</p><ul class="answers">${answerList(g.yes, host)}</ul>
    <p class="counts">Maybe:</p><ul class="answers">${answerList(g.maybe, host)}</ul>
    <p class="counts">Can't:</p><ul class="answers">${answerList(g.no, host)}</ul>`;
}
function eventHead(ev) {
  return `
    <h3>${esc(ev.title)}</h3>
    <p class="when">${esc(whenText(ev))}${isPast(ev) ? ' <span class="past-tag">(past)</span>' : ""}</p>
    ${ev.place ? `<p class="place">${esc(ev.place)}</p>` : ""}
    ${ev.note ? `<p class="note">${esc(ev.note)}</p>` : ""}`;
}

function render() {
  // Host sees one list only (no duplicate friends list below).
  $("friendsMain").hidden = !!hostPin;
  // Friends: upcoming only, soonest first.
  const upcoming = events.filter((e) => !isPast(e));
  $("events").innerHTML = upcoming.length
    ? upcoming.map(friendCard).join("")
    : '<p class="card">No get-togethers posted yet. Check back soon.</p>';
  wireFriendCards();

  // Host: everything, upcoming first then past.
  if (hostPin) {
    const all = [...events].sort((a, b) =>
      (isPast(a) - isPast(b)) || a.event_date.localeCompare(b.event_date));
    $("hostEvents").innerHTML = all.length
      ? all.map(hostCard).join("")
      : '<p class="card">Nothing posted yet. Tap “New get-together.”</p>';
    wireHostCards();
  }
}

function friendCard(ev) {
  const myName = localStorage.getItem("rsvp-name") || "";
  const sel = chosen[ev.id] || "";
  const btn = (status, label) =>
    `<button type="button" class="rsvp-btn ${status}${sel === status ? " selected" : ""}"
       data-status="${status}">${label}</button>`;
  return `
  <article class="card event" data-event="${esc(ev.id)}">
    ${eventHead(ev)}
    ${countsAndAnswers(ev, false)}
    <label>Your name
      <input class="r-name" maxlength="60" placeholder="Type your name" value="${esc(myName)}">
    </label>
    <div class="rsvp-row">${btn("yes", "Yes")}${btn("maybe", "Maybe")}${btn("no", "No")}</div>
    <details class="optional">
      <summary>Guests / bringing something? (optional)</summary>
      <label>Coming with you (how many extra people)
        <input class="r-guests" type="number" min="0" max="20" value="0">
      </label>
      <label>What are you bringing?
        <input class="r-bringing" maxlength="120" placeholder="Can leave blank">
      </label>
      <button type="button" class="big-btn plain r-update">Save guests / bringing</button>
    </details>
    <p class="msg r-msg" role="status"></p>
  </article>`;
}

function hostCard(ev) {
  return `
  <article class="card event${isPast(ev) ? " past" : ""}" data-event="${esc(ev.id)}">
    ${eventHead(ev)}
    ${countsAndAnswers(ev, true)}
    <button type="button" class="big-btn green h-whatsapp">Copy WhatsApp message</button>
    <button type="button" class="big-btn plain h-link">Copy link — safe to send</button>
    <div class="host-actions">
      <button type="button" class="big-btn plain h-edit">Edit</button>
      <button type="button" class="big-btn red h-delete">Delete</button>
    </div>
    <p class="msg h-msg" role="status"></p>
  </article>`;
}

/* ---------- copy helpers ---------- */

function whatsappText(ev) {
  const bits = [ev.title, whenText(ev), ev.place].filter(Boolean).join(", ");
  return `It's me, Agripino. ${bits}. Safe link from me — no download, no password. ` +
         `Tap it and hit Yes, Maybe, or No so I know: ${siteUrl}`;
}
async function copyText(text, msgEl, doneText) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    if (!ok) {
      if (msgEl) msgEl.textContent = "Copy didn't work. Press and hold this text, tap Copy: " + text;
      return false;
    }
  }
  if (msgEl) msgEl.textContent = doneText;
  return true;
}

/* ---------- friends answering ---------- */

function wireFriendCards() {
  document.querySelectorAll("#events .event").forEach((card) => {
    const id = card.dataset.event;
    const msg = card.querySelector(".r-msg");
    const save = async (status) => {
      const name = card.querySelector(".r-name").value.trim();
      if (!name) {
        msg.textContent = "Type your name first, then hit Yes, Maybe, or No.";
        card.querySelector(".r-name").focus();
        return;
      }
      chosen[id] = status;
      localStorage.setItem("rsvp-name", name);
      msg.textContent = "Saving…";
      try {
        await api("/rest/v1/rsvps?on_conflict=event_id,name_key", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({
            event_id: id, name, status,
            guests: Math.max(0, Math.min(20, Number(card.querySelector(".r-guests").value) || 0)),
            bringing: card.querySelector(".r-bringing").value.trim()
          })
        });
        await load();
        const fresh = document.querySelector(`#events .event[data-event="${CSS.escape(id)}"] .r-msg`);
        const word = status === "yes" ? "you're coming. See you there!"
          : status === "maybe" ? "you're a maybe." : "you can't make it.";
        if (fresh) fresh.textContent = `Saved — ${name}, ${word}`;
      } catch (e) {
        msg.textContent = "Did not save. Try again. (" + e.message + ")";
      }
    };
    card.querySelectorAll(".rsvp-btn").forEach((b) =>
      b.addEventListener("click", () => save(b.dataset.status)));
    card.querySelector(".r-update").addEventListener("click", () => {
      const name = card.querySelector(".r-name").value.trim();
      const mine = (events.find((e) => e.id === id)?.rsvps || [])
        .find((r) => r.name.trim().toLowerCase() === name.toLowerCase());
      save(chosen[id] || mine?.status || "yes");
    });
  });
}

/* ---------- host ---------- */

$("hostBtn").addEventListener("click", () => {
  if (hostPin) { $("hostPanel").scrollIntoView({ behavior: "smooth" }); return; }
  $("pinBox").hidden = false;
  $("pinBox").scrollIntoView({ behavior: "smooth" });
  $("pinInput").focus();
});
$("cancelPinBtn").addEventListener("click", () => { $("pinBox").hidden = true; });

$("unlockBtn").addEventListener("click", async () => {
  const pin = $("pinInput").value.trim();
  if (!pin) { $("pinMsg").textContent = "Type your PIN first."; return; }
  if (!connected) { $("pinMsg").textContent = "Not connected yet — finish the database setup first (README)."; return; }
  $("pinMsg").textContent = "Checking…";
  try {
    const ok = await rpc("verify_host_pin", { p_pin: pin });
    if (ok !== true) { $("pinMsg").textContent = "Wrong PIN. Try again."; return; }
    hostPin = pin;
    $("pinInput").value = "";
    $("pinBox").hidden = true;
    $("hostPanel").hidden = false;
    $("hostBtn").textContent = "Host: on";
    render();
    $("hostPanel").scrollIntoView({ behavior: "smooth" });
  } catch (e) {
    $("pinMsg").textContent = "Could not check PIN. (" + e.message + ")";
  }
});
$("pinInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("unlockBtn").click();
});

$("lockBtn").addEventListener("click", () => {
  hostPin = null; editingId = null;
  $("hostPanel").hidden = true;
  $("postedBox").hidden = true;
  $("hostBtn").textContent = "I’m the host";
  render();
});

$("newBtn").addEventListener("click", () => {
  editingId = null;
  $("formTitle").textContent = "New get-together";
  $("saveEventBtn").textContent = "Post get-together";
  $("eventForm").reset();
  $("formMsg").textContent = "";
  $("eventForm").hidden = false;
  $("eventForm").scrollIntoView({ behavior: "smooth" });
  $("fTitle").focus();
});
$("cancelFormBtn").addEventListener("click", () => { $("eventForm").hidden = true; });

$("eventForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    p_pin: hostPin,
    p_title: $("fTitle").value.trim(),
    p_event_date: $("fDate").value,
    p_event_time: $("fTime").value || null,
    p_place: $("fPlace").value.trim(),
    p_note: $("fNote").value.trim()
  };
  if (!payload.p_title || !payload.p_event_date) {
    $("formMsg").textContent = "Fill in what it is and the day.";
    return;
  }
  $("formMsg").textContent = "Posting…";
  try {
    let saved;
    if (editingId) {
      saved = await rpc("update_event", { ...payload, p_id: editingId });
    } else {
      saved = await rpc("create_event", payload);
    }
    const ev = Array.isArray(saved) ? saved[0] : saved;
    $("eventForm").hidden = true;
    editingId = null;
    await load();
    if (ev) showPosted(ev);
  } catch (err) {
    $("formMsg").textContent = "Did not post. (" + err.message + ")";
  }
});

function showPosted(ev) {
  const box = $("postedBox");
  box.hidden = false;
  box.innerHTML = `
    <h2>Posted! Now send it</h2>
    <p><strong>${esc(ev.title)}</strong> — ${esc(whenText(ev))}${ev.place ? " · " + esc(ev.place) : ""}</p>
    <button type="button" class="big-btn green" id="postedWhatsapp">Copy WhatsApp message</button>
    <button type="button" class="big-btn plain" id="postedLink">Copy link — safe to send</button>
    <button type="button" class="big-btn plain" id="postedClose">Done</button>
    <p class="msg" id="postedMsg" role="status"></p>`;
  $("postedWhatsapp").addEventListener("click", () =>
    copyText(whatsappText(ev), $("postedMsg"), "Copied — now paste it in WhatsApp."));
  $("postedLink").addEventListener("click", () =>
    copyText(siteUrl, $("postedMsg"), "Link copied — paste it to your friends."));
  $("postedClose").addEventListener("click", () => { box.hidden = true; });
  box.scrollIntoView({ behavior: "smooth" });
}

function wireHostCards() {
  document.querySelectorAll("#hostEvents .event").forEach((card) => {
    const id = card.dataset.event;
    const ev = events.find((e) => e.id === id);
    const msg = card.querySelector(".h-msg");
    card.querySelector(".h-whatsapp").addEventListener("click", () =>
      copyText(whatsappText(ev), msg, "Copied — now paste it in WhatsApp."));
    card.querySelector(".h-link").addEventListener("click", () =>
      copyText(siteUrl, msg, "Link copied — paste it to your friends."));
    card.querySelector(".h-edit").addEventListener("click", () => {
      editingId = id;
      $("formTitle").textContent = "Edit get-together";
      $("saveEventBtn").textContent = "Save changes";
      $("fTitle").value = ev.title || "";
      $("fDate").value = ev.event_date || "";
      $("fTime").value = (ev.event_time || "").slice(0, 5);
      $("fPlace").value = ev.place || "";
      $("fNote").value = ev.note || "";
      $("formMsg").textContent = "";
      $("eventForm").hidden = false;
      $("eventForm").scrollIntoView({ behavior: "smooth" });
    });
    card.querySelector(".h-delete").addEventListener("click", async () => {
      if (!confirm(`Delete “${ev.title}” and all its answers?`)) return;
      try {
        await rpc("delete_event", { p_pin: hostPin, p_id: id });
        await load();
      } catch (err) { msg.textContent = "Did not delete. (" + err.message + ")"; }
    });
    card.querySelectorAll("[data-remove]").forEach((b) =>
      b.addEventListener("click", async () => {
        if (!confirm("Remove this answer?")) return;
        try {
          await rpc("delete_rsvp", { p_pin: hostPin, p_rsvp_id: b.dataset.remove });
          await load();
        } catch (err) { msg.textContent = "Did not remove. (" + err.message + ")"; }
      }));
  });
}

load();
