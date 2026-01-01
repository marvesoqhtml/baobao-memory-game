/* BaoBao Memory Game
   6 cards on screen, random 3 pairs each round from a big pool

   Mat tiles -> actions:
   1=Left, 2=Right, 3=Up, 4=Down, 5=Flip/Select, 6=Restart
*/

const PAIR_POOL = [
  { key: "A", label: "Apple",  emoji: "🍎" },
  { key: "B", label: "Bear",   emoji: "🐻" },
  { key: "H", label: "Honey",  emoji: "🍯" },
  { key: "S", label: "Star",   emoji: "⭐" },
  { key: "F", label: "Flower", emoji: "🌸" },
  { key: "P", label: "Paw",    emoji: "🐾" },
  { key: "M", label: "Moon",   emoji: "🌙" },
  { key: "C", label: "Cookie", emoji: "🍪" },
  { key: "I", label: "Ice",    emoji: "🍦" },
  { key: "G", label: "Grapes", emoji: "🍇" },
  { key: "K", label: "Cake",   emoji: "🍰" },
  { key: "L", label: "Leaf",   emoji: "🍃" },
];

const LEVELS = {
  easy:   { name: "Easy",   timeSec: 40, previewMs: 1200 },
  medium: { name: "Medium", timeSec: 30, previewMs: 700 },
  hard:   { name: "Hard",   timeSec: 20, previewMs: 0 }, // ✅ NO preview
};

// ===== DOM =====
const timerEl = document.getElementById("timer");
const connEl = document.getElementById("connState");
const levelEl = document.getElementById("levelPill");
const scoreEl = document.getElementById("scorePill");
const cards = Array.from(document.querySelectorAll(".card"));
const restartBtn = document.getElementById("restartBtn");

// End popup
const endScreen = document.getElementById("endScreen");
const endTitle = document.getElementById("endTitle");
const endPercent = document.getElementById("endPercent");
const endMistakes = document.getElementById("endMistakes");
const endBonus = document.getElementById("endBonus");
const endRestart = document.getElementById("endRestart");
const endNext = document.getElementById("endNext");
const confettiContainer = document.getElementById("confettiContainer");

// ===== Level (from URL) =====
const urlLevel = new URLSearchParams(location.search).get("level");
const levelKey = (urlLevel && LEVELS[urlLevel]) ? urlLevel : "easy";
const level = LEVELS[levelKey];
if (levelEl) levelEl.textContent = `Level: ${level.name}`;

// ===== State =====
let deck = [];               // 6 cards
let revealedIdx = [];        // currently flipped (max 2)
let matched = new Set();
let lock = false;

let mistakes = 0;
let score = 0;

let timeLeft = level.timeSec;
let timerId = null;

// selection cursor
let cursor = 0;

// Firebase
let db = null;

// ===== Audio (SFX + BGM) =====
function safeAudio(src, volume = 0.75, loop = false) {
  try {
    const a = new Audio(src);
    a.volume = volume;
    a.loop = loop;
    a.preload = "auto";
    return a;
  } catch {
    return null;
  }
}

const SFX = {
  flip:    safeAudio("Assets/sfx/flip.mp3", 0.65),
  correct: safeAudio("Assets/sfx/correct.mp3", 0.8),
  wrong:   safeAudio("Assets/sfx/wrong.mp3", 0.8),
};

const BGM = safeAudio("Assets/sfx/bgm.mp3", 0.35, true);

let audioUnlocked = false;
function unlockAudioOnce() {
  if (audioUnlocked) return;
  audioUnlocked = true;

  // unlock SFX
  Object.values(SFX).forEach(a => {
    if (!a) return;
    try {
      a.muted = true;
      a.play().then(() => {
        a.pause(); a.currentTime = 0; a.muted = false;
      }).catch(()=>{ a.muted = false; });
    } catch {}
  });

  // unlock BGM
  if (BGM) {
    try {
      BGM.muted = true;
      BGM.play().then(() => {
        BGM.pause(); BGM.currentTime = 0; BGM.muted = false;
        // start bgm after unlock
        BGM.play().catch(()=>{});
      }).catch(()=>{ BGM.muted = false; });
    } catch {}
  }
}
document.addEventListener("click", unlockAudioOnce, { once:true });

function playSfx(name) {
  const a = SFX[name];
  if (!a) return;
  try { a.currentTime = 0; a.play().catch(()=>{}); } catch {}
}

// ===== Helpers =====
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function formatTime(s) {
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function setCardFace(index, text) {
  const back = cards[index].querySelector(".card-back");
  back.textContent = text;
}

function setSelected(index) {
  cards.forEach(c => c.classList.remove("selected"));
  cards[index].classList.add("selected");
}

function updateUI() {
  timerEl.textContent = formatTime(timeLeft);
  if (scoreEl) scoreEl.textContent = `Score: ${score}`;
}

function clearFeedbackClasses() {
  cards.forEach(c => c.classList.remove("wrongFlash", "correctFlash"));
}

function resetBoardVisual() {
  cards.forEach(c => c.classList.remove("revealed", "matched", "selected", "wrongFlash", "correctFlash"));
  revealedIdx = [];
  matched = new Set();
  lock = false;
  setSelected(cursor);
}

function pick3PairsFromPool() {
  const picked = shuffle(PAIR_POOL).slice(0, 3);
  const pairs = [];
  picked.forEach(p => {
    pairs.push({ key: p.key, emoji: p.emoji, label: p.label });
    pairs.push({ key: p.key, emoji: p.emoji, label: p.label });
  });
  return shuffle(pairs);
}

function buildRound() {
  deck = pick3PairsFromPool();
  for (let i = 0; i < 6; i++) setCardFace(i, deck[i].emoji);
}

// ✅ HARD truly no preview
async function previewIfNeeded() {
  // Always ensure cards are hidden before preview
  cards.forEach(c => c.classList.remove("revealed"));

  if (level.previewMs <= 0) return; // hard: 0 => no preview

  lock = true;
  cards.forEach(c => c.classList.add("revealed"));
  await new Promise(r => setTimeout(r, level.previewMs));
  cards.forEach(c => c.classList.remove("revealed"));
  lock = false;
}

function startTimer() {
  clearInterval(timerId);
  timerId = setInterval(() => {
    timeLeft--;
    if (timeLeft < 0) timeLeft = 0;
    updateUI();
    if (timeLeft === 0) endGame(false);
  }, 1000);
}

function restartGame() {
  clearInterval(timerId);
  endScreen.style.display = "none";
  confettiContainer.innerHTML = "";
  clearFeedbackClasses();

  timeLeft = level.timeSec;
  mistakes = 0;
  score = 0;
  cursor = 0;

  buildRound();
  resetBoardVisual();
  updateUI();

  previewIfNeeded().then(startTimer);
}

function allMatched() {
  return matched.size === 6;
}

// ===== Match feedback =====
function flashWrong(a, b) {
  cards[a].classList.add("wrongFlash");
  cards[b].classList.add("wrongFlash");
  playSfx("wrong");
  setTimeout(() => {
    cards[a].classList.remove("wrongFlash");
    cards[b].classList.remove("wrongFlash");
  }, 450);
}

function flashCorrect(a, b) {
  cards[a].classList.add("correctFlash");
  cards[b].classList.add("correctFlash");
  playSfx("correct");
  setTimeout(() => {
    cards[a].classList.remove("correctFlash");
    cards[b].classList.remove("correctFlash");
  }, 450);
}

function flipCard(index) {
  if (lock) return;
  if (matched.has(index)) return;

  const card = cards[index];
  if (card.classList.contains("revealed")) return;

  clearFeedbackClasses();

  card.classList.add("revealed");
  revealedIdx.push(index);
  playSfx("flip");

  score += 1;
  updateUI();

  if (revealedIdx.length === 2) {
    lock = true;
    const [a, b] = revealedIdx;
    const same = deck[a].key === deck[b].key;

    if (same) {
      matched.add(a); matched.add(b);
      cards[a].classList.add("matched");
      cards[b].classList.add("matched");

      flashCorrect(a, b);

      score += 20;
      revealedIdx = [];
      lock = false;
      updateUI();

      if (allMatched()) endGame(true);
    } else {
      mistakes += 1;
      score = Math.max(0, score - 2);
      updateUI();

      flashWrong(a, b);

      setTimeout(() => {
        cards[a].classList.remove("revealed");
        cards[b].classList.remove("revealed");
        revealedIdx = [];
        lock = false;
      }, 750);
    }
  }
}

// ===== End game + confetti =====
function endGame(win) {
  clearInterval(timerId);

  const totalPairs = 3;
  const matchedPairs = matched.size / 2;
  const percent = Math.round((matchedPairs / totalPairs) * 100);

  const timeBonus = timeLeft;
  score += timeBonus;
  updateUI();

  endTitle.textContent = win ? "level 1 clear !!!" : "time's up!";
  endPercent.textContent = `${percent}%`;
  endMistakes.textContent = `mistakes: ${mistakes}`;
  endBonus.textContent = `time bonus ${timeBonus}pt`;

  endScreen.style.display = "block";
  if (win) spawnConfetti(70);
}

function spawnConfetti(count = 60) {
  confettiContainer.innerHTML = "";
  const colors = ["#ff4d6d","#ffd166","#06d6a0","#4cc9f0","#b5179e","#f77f00"];
  for (let i = 0; i < count; i++) {
    const el = document.createElement("div");
    el.className = "confetti";
    el.style.left = (Math.random() * 812) + "px";
    el.style.background = colors[Math.floor(Math.random() * colors.length)];
    const dur = 900 + Math.random() * 900;
    el.style.animationDuration = dur + "ms";
    confettiContainer.appendChild(el);
    setTimeout(() => el.remove(), dur + 250);
  }
}

// ===== Cursor nav =====
function moveCursor(dx, dy) {
  const cols = 3;
  let x = cursor % cols;
  let y = Math.floor(cursor / cols);

  x = Math.max(0, Math.min(cols - 1, x + dx));
  y = Math.max(0, Math.min(1, y + dy));

  cursor = y * cols + x;
  setSelected(cursor);
}

// ===== Firebase listen (mat_presses) =====
async function initFirebaseAndListen() {
  try {
    if (typeof firebase === "undefined") throw new Error("Firebase SDK not loaded");
    if (typeof firebaseConfig === "undefined") throw new Error("firebaseConfig missing");

    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    db = firebase.database();

    const pressesRef = db.ref("mat_presses").limitToLast(1);

    pressesRef.on("value", (snap) => {
      connEl.textContent = "Smart Mat: connected ✅";
      snap.forEach((child) => {
        const data = child.val();
        if (!data) return;
        const n = Number(data.matNumber);
        handleTile(n);
      });
    }, () => {
      connEl.textContent = "Smart Mat: disconnected ❌";
    });

  } catch (e) {
    connEl.textContent = "Smart Mat: offline (keyboard demo)";
    console.warn(e);
  }
}

function handleTile(n) {
  if (endScreen.style.display === "block") return;

  switch (n) {
    case 1: moveCursor(-1, 0); break;
    case 2: moveCursor( 1, 0); break;
    case 3: moveCursor( 0,-1); break;
    case 4: moveCursor( 0, 1); break;
    case 5: flipCard(cursor); break;
    case 6: restartGame(); break;
    default: break;
  }
}

// Keyboard fallback
window.addEventListener("keydown", (e) => {
  if (endScreen.style.display === "block") return;

  if (e.key === "ArrowLeft")  moveCursor(-1, 0);
  if (e.key === "ArrowRight") moveCursor( 1, 0);
  if (e.key === "ArrowUp")    moveCursor( 0,-1);
  if (e.key === "ArrowDown")  moveCursor( 0, 1);
  if (e.key === "Enter" || e.key === " ") flipCard(cursor);
  if (e.key.toLowerCase() === "r") restartGame();
});

// Click support
cards.forEach((card, i) => {
  card.addEventListener("click", () => {
    cursor = i;
    setSelected(cursor);
    flipCard(i);
  });
});

restartBtn.addEventListener("click", restartGame);
endRestart.addEventListener("click", restartGame);
endNext.addEventListener("click", () => window.location.href = "level_select.html");

// Boot
(function boot() {
  connEl.textContent = "Smart Mat: connecting…";
  timeLeft = level.timeSec;
  timerEl.textContent = formatTime(level.timeSec);

  buildRound();
  cursor = 0;
  setSelected(cursor);

  updateUI();
  previewIfNeeded().then(startTimer);
  initFirebaseAndListen();
})();
