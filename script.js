/* ===== FIREBASE CONFIG (apni keys yaha daal) ===== */
const firebaseConfig = {
  apiKey: "AIzaSyDF1G06f5ls7QWiEJ0ogNwZqBQ5KEJ0TTU",
  authDomain: "rmcs-afa84.firebaseapp.com",
  databaseURL: "https://rmcs-afa84-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "rmcs-afa84",
  storageBucket: "rmcs-afa84.firebasestorage.app",
  messagingSenderId: "725559803226",
  appId: "1:725559803226:web:e96646c2e7b9ad2594c763",
  measurementId: "G-DQDX4H69XH"
};
firebase.initializeApp(firebaseConfig);
const db = firebase.database();

/* ===== Constants + helpers ===== */
const TOTAL = 10;                                   // total round
const EMOJI = { Raja: "👑", Mantri: "🧠", Chor: "🦹", Sipahi: "💂" };
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// har browser tab ki unique id (refresh par same rahe)
const pid = sessionStorage.pid || (sessionStorage.pid = Math.random().toString(36).slice(2, 10));
let code = null, ref = null, room = null, flipped = false, lastRound = -1;

function show(id) { ["home", "lobby", "game", "result"].forEach(s => $(s).classList.toggle("d-none", s !== id)); }
function toast(msg, type = "danger") {
  $("alertBox").innerHTML = `<div class="alert alert-${type} py-2">${esc(msg)}</div>`;
  setTimeout(() => $("alertBox").innerHTML = "", 3000);
}
const players = () => Object.entries(room.players || {}).sort((a, b) => a[1].t - b[1].t); // join order
const isHost = () => room.host === pid;
const whoIs = role => Object.keys(room.roles || {}).find(id => room.roles[id] === role); // role -> player id

/* ===== Create / Join ===== */
async function createRoom() {
  const name = $("nameInp").value.trim();
  if (!name) return toast("Naam daal");
  let c;
  do { // 4 letter unique code
    c = Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]).join("");
  } while ((await db.ref("rooms/" + c).get()).exists());
  await db.ref("rooms/" + c).set({
    host: pid, status: "lobby", round: 0, phase: "",
    players: { [pid]: { name, score: 0, online: true, t: Date.now() } }
  });
  enter(c);
}

async function joinRoom() {
  const name = $("nameInp").value.trim(), c = $("codeInp").value.trim().toUpperCase();
  if (!name || c.length !== 4) return toast("Naam aur 4 letter code daal");
  const snap = await db.ref("rooms/" + c).get();
  if (!snap.exists()) return toast("Room nahi mila");
  const r = snap.val(), ps = r.players || {};
  if (!ps[pid]) {
    if (r.status !== "lobby") return toast("Game shuru ho chuka hai");
    if (Object.keys(ps).length >= 4) return toast("Room full hai");
    await db.ref(`rooms/${c}/players/${pid}`).set({ name, score: 0, online: true, t: Date.now() });
  }
  enter(c);
}

function enter(c) {
  code = c; ref = db.ref("rooms/" + c);
  const me = ref.child("players/" + pid + "/online");
  // connection ke saath online flag; disconnect par false (host ko dikhega)
  db.ref(".info/connected").on("value", s => { if (s.val()) { me.onDisconnect().set(false); me.set(true); } });
  ref.on("value", s => { room = s.val(); if (room) render(); });
}

/* ===== Game actions ===== */
function dealData(round) {
  const r = ["Raja", "Mantri", "Chor", "Sipahi"];
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } // shuffle
  const roles = {};
  players().forEach(([id], i) => roles[id] = r[i]);
  return { round, phase: "deal", roles, guess: null, pts: null };
}
const startGame = () => ref.update({ status: "play", ...dealData(1) });

function nextRound() {
  if (room.round >= TOTAL) ref.update({ status: "done" });
  else ref.update(dealData(room.round + 1));
}

// Mantri ka guess -> score calculate + sabko sync
function guess(g) {
  if (room.phase !== "guess") return;
  const raja = whoIs("Raja"), chor = whoIs("Chor"), sipahi = whoIs("Sipahi"), ok = g === chor;
  const pts = { [raja]: 1000, [sipahi]: 500, [pid]: ok ? 800 : 0, [chor]: ok ? 0 : 800 };
  const up = { guess: g, phase: "reveal", pts };
  for (const id in pts) up[`players/${id}/score`] = (room.players[id].score || 0) + pts[id];
  ref.update(up);
}

function playAgain() {
  const up = { status: "lobby", round: 0, phase: "", roles: null, guess: null, pts: null };
  players().forEach(([id]) => up[`players/${id}/score`] = 0);
  ref.update(up);
}

/* ===== Render ===== */
function render() {
  const ps = players();
  const off = ps.filter(([, p]) => !p.online).map(([, p]) => p.name);
  $("dcBox").innerHTML = isHost() && off.length && room.status !== "done"
    ? `<div class="alert alert-warning py-2">⚠️ Disconnect ho gaya: ${esc(off.join(", "))}</div>` : "";
  if (room.status === "lobby") renderLobby(ps);
  else if (room.status === "play") renderGame(ps);
  else renderResult(ps);
}

function renderLobby(ps) {
  show("lobby");
  $("roomCode").textContent = code;
  $("lobbyList").innerHTML = ps.map(([id, p]) =>
    `<li class="list-group-item d-flex justify-content-between">
      <span>${esc(p.name)}${id === room.host ? " 👑 Host" : ""}${id === pid ? " (tu)" : ""}</span>
      <span>${p.online ? "🟢" : "🔴"}</span></li>`).join("");
  $("lobbyMsg").textContent = `${ps.length}/4 player` + (isHost() ? "" : " - host ka wait...");
  $("startBtn").classList.toggle("d-none", !isHost());
  $("startBtn").disabled = ps.length < 4;   // 4 player hone par hi start
}

function renderGame(ps) {
  show("game");
  if (room.round !== lastRound) { lastRound = room.round; flipped = false; } // naya round = parchi band
  const reveal = room.phase === "reveal";
  $("flipCard").classList.toggle("flipped", flipped || reveal);
  const my = room.roles[pid], raja = whoIs("Raja"), mantri = whoIs("Mantri"), chor = whoIs("Chor");
  const nm = id => esc(room.players[id].name);
  $("roundBadge").textContent = `Round ${room.round}/${TOTAL}`;
  $("gameRoom").textContent = "Room " + code;
  $("cardBack").innerHTML = `<div class="em">${EMOJI[my]}</div><b>${my}</b>`;

  let st = "", act = "";
  if (room.phase === "deal") {
    if (my === "Raja") { st = "Tu Raja hai! Sabko bata de."; act = `<button id="rajaBtn" class="btn btn-warning">👑 Raja Reveal</button>`; }
    else st = "Apni parchi dekh (tap kar). Raja ka wait...";
  } else if (room.phase === "guess") {
    st = `👑 Raja: <b>${nm(raja)}</b><br>`;
    if (my === "Mantri") {
      st += "Chor kaun hai? Chun:";
      act = ps.map(([id]) => id).filter(id => id !== raja && id !== mantri)
        .map(id => `<button class="btn btn-danger m-1 gbtn" data-id="${id}">${nm(id)}</button>`).join("");
    } else st += `Mantri <b>${nm(mantri)}</b> soch raha hai...`;
  } else {
    const ok = room.guess === chor;
    st = `Chor tha <b>${nm(chor)}</b>. Mantri ne <b>${nm(room.guess)}</b> pakda - ${ok ? "✅ sahi!" : "❌ galat!"}`;
    act = isHost()
      ? `<button id="nextBtn" class="btn btn-success">${room.round >= TOTAL ? "Final Result" : "Next Round"}</button>`
      : `<span class="small text-secondary">Host ka wait...</span>`;
  }
  $("status").innerHTML = st;
  $("actions").innerHTML = act;
  if ($("rajaBtn")) $("rajaBtn").onclick = () => ref.update({ phase: "guess" });
  if ($("nextBtn")) $("nextBtn").onclick = nextRound;
  document.querySelectorAll(".gbtn").forEach(b => b.onclick = () => guess(b.dataset.id));

  // live scoreboard
  $("scoreBody").innerHTML = ps.slice().sort((a, b) => b[1].score - a[1].score).map(([id, p]) => {
    const mid = reveal ? `${EMOJI[room.roles[id]]} +${room.pts[id]}` : (id === raja && room.phase !== "deal" ? "👑" : "-");
    return `<tr><td>${esc(p.name)}${id === pid ? " (tu)" : ""}${p.online ? "" : " 🔴"}</td><td>${mid}</td><td class="text-end fw-bold">${p.score}</td></tr>`;
  }).join("");
}

function renderResult(ps) {
  show("result");
  const s = ps.slice().sort((a, b) => b[1].score - a[1].score), top = s[0][1].score;
  $("winner").textContent = "🏆 " + s.filter(x => x[1].score === top).map(x => x[1].name).join(" & ");
  $("ranking").innerHTML = s.map(([, p]) =>
    `<li class="list-group-item d-flex justify-content-between"><span>${esc(p.name)}</span><b>${p.score}</b></li>`).join("");
  $("againBtn").classList.toggle("d-none", !isHost());
  $("againMsg").textContent = isHost() ? "" : "Host ka wait...";
  lastRound = -1;
}

/* ===== Events ===== */
$("createBtn").onclick = createRoom;
$("joinBtn").onclick = joinRoom;
$("startBtn").onclick = startGame;
$("againBtn").onclick = playAgain;
$("copyBtn").onclick = () => navigator.clipboard.writeText(code).then(() => toast("Code copy ho gaya", "success"));
$("flipCard").onclick = () => { flipped = !flipped; $("flipCard").classList.toggle("flipped", flipped || room?.phase === "reveal"); };
