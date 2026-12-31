// Settings
const MODEL = "model/";        // folder with model.json, metadata.json and weights.bin
const SURE = 0.8;              // from this certainty on, a key counts as recognised
const HOLD = 700;              // how long (ms) the model has to stay certain
const DOUBT_AFTER = 3000;      // after this many ms without certainty, show a tip
const CLEAR_AFTER = 3000;      // after this many ms without a key, go back to the start text
const DEMO = new URLSearchParams(location.search).has("demo"); // index.html?demo: test without a model

const $ = (id) => document.getElementById(id);
const ctx = $("view").getContext("2d");
const START_TITLE = $("title").textContent, START_HINT = $("hint").textContent;

let model;
let running = false;
let wanted = null;   // the key you are looking for
let shown = null;    // the class that is on screen now
let average = {};    // average probability per class
let candidate = null, since = 0, doubtSince = 0, emptySince = 0;

/* ---------- Screen ---------- */

const clean = (text) => text.trim().toLowerCase();

// A class that is not in keys.js gets a neutral look
const keyFor = (label) => KEYS.find((k) => clean(k.label) === label)
  || { label, name: label, opens: label, color: "#d5d5d8" };

function say(title, hint) {
  if ($("title").textContent !== title) $("title").textContent = title;
  if ($("hint").textContent !== hint) $("hint").textContent = hint;
  // The marker lettering only exists for the start text
  $("words").dataset.art = title === START_TITLE && hint === START_HINT ? "on" : "off";
}

// Shows the recognised class, or the start text when label is null
function show(label, announce = true) {
  shown = label;
  document.body.dataset.state = "scan";
  if (label === null) {
    say(wanted ? `Looking for: ${wanted.name}` : START_TITLE,
        wanted ? "Hold your keys in the circle, one by one." : START_HINT);
    return;
  }
  if (label === clean(OTHER_LABEL)) {
    say(wanted ? "No, not this one" : "I do not know this key", "Try the next key.");
    return;
  }

  const key = keyFor(label);
  if (wanted && key !== wanted) {
    say("No, not this one", `This opens ${key.opens}. Try the next key.`);
    if (announce) navigator.vibrate?.(60);
    return;
  }

  // The colour spreads from the camera
  const box = $("circle").getBoundingClientRect();
  const root = document.documentElement.style;
  root.setProperty("--x", `${box.left + box.width / 2}px`);
  root.setProperty("--y", `${box.top + box.height / 2}px`);
  document.body.style.setProperty("--key", key.color);
  document.body.dataset.state = "found";
  if (wanted) say("Yes, this is it", `This opens ${key.opens}.`);
  else say(`This opens ${key.opens}`, "Show another key to continue.");
  if (announce) navigator.vibrate?.([120, 60, 120]);
}

for (const key of KEYS) {
  const tag = document.createElement("button");
  tag.textContent = key.name;
  tag.style.setProperty("--tag", key.color);
  tag.setAttribute("aria-pressed", "false");
  tag.onclick = () => {
    wanted = wanted === key ? null : key;
    [...$("tags").children].forEach((t, i) => t.setAttribute("aria-pressed", String(KEYS[i] === wanted)));
    resetScan();
    show(null);
    if (!running) startCamera();
  };
  $("tags").append(tag);
}

/* ---------- Dots around the camera ---------- */

const DOTS = 72;
const dots = Array.from({ length: DOTS }, (_, i) => {
  const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  const angle = (i / DOTS) * 2 * Math.PI; // starts at the top, clockwise
  dot.setAttribute("cx", 50 + 49 * Math.sin(angle));
  dot.setAttribute("cy", 50 - 49 * Math.cos(angle));
  dot.setAttribute("r", 0.85);
  $("dots").append(dot);
  return dot;
});

// Certainty from 0 to 1: at 0.5 half of the dots are on
function showCertainty(chance) {
  const count = Math.round(chance * DOTS);
  dots.forEach((dot, i) => dot.classList.toggle("on", i < count));
}

// Dots close to a finger or mouse grow
function touchDots(event) {
  const box = $("dots").getBoundingClientRect();
  const x = ((event.clientX - box.left) / box.width) * 100;
  const y = ((event.clientY - box.top) / box.height) * 100;
  for (const dot of dots) {
    const gap = Math.hypot(dot.cx.baseVal.value - x, dot.cy.baseVal.value - y);
    dot.style.setProperty("--near", Math.max(0, 1 - gap / 22).toFixed(2));
  }
}
const releaseDots = () => dots.forEach((dot) => dot.style.setProperty("--near", 0));
addEventListener("pointerdown", touchDots);
addEventListener("pointermove", touchDots);
for (const name of ["pointerup", "pointercancel"]) {
  addEventListener(name, (event) => { if (event.pointerType !== "mouse") releaseDots(); });
}
document.documentElement.addEventListener("pointerleave", releaseDots);

/* ---------- Recognising ---------- */

function resetScan() {
  average = {};
  emptySince = 0;
  showCertainty(0);
  candidate = null;
  doubtSince = 0;
}

// The grid with the certainty of every class
const rows = {};
let numbersAt = 0;

function addRow(label) {
  const key = KEYS.find((k) => clean(k.label) === label);
  const row = document.createElement("li"), name = document.createElement("span"), chance = document.createElement("b");
  name.textContent = key ? key.name : label[0].toUpperCase() + label.slice(1);
  chance.textContent = "0%";
  row.append(name, chance);
  $("numbers").append(row);
  rows[label] = chance;
}
[...KEYS.map((k) => clean(k.label)), clean(EMPTY_LABEL)].forEach(addRow);

function showNumbers(now) {
  if (now - numbersAt < 200) return; // five times a second, so you can read it
  numbersAt = now;
  for (const label in average) if (!rows[label]) addRow(label);
  for (const label in rows) rows[label].textContent = `${Math.round((average[label] ?? 0) * 100)}%`;
}

// Handles one prediction. The average keeps the screen calm.
function judge(predictions, now) {
  for (const { className, probability } of predictions) {
    const label = clean(className);
    average[label] = (average[label] ?? 0) * 0.7 + probability * 0.3;
  }
  const [label, chance] = Object.entries(average).sort((a, b) => b[1] - a[1])[0];

  showCertainty(label === clean(EMPTY_LABEL) ? 0 : chance);

  showNumbers(now);

  // Nothing in view: the last answer stays on screen for a moment
  if (label === clean(EMPTY_LABEL)) {
    candidate = null;
    doubtSince = 0;
    emptySince ||= now;
    if (shown === null || now - emptySince > CLEAR_AFTER) show(null);
    return;
  }
  emptySince = 0;

  if (chance < SURE) {
    candidate = null;
    doubtSince ||= now;
    if (now - doubtSince > DOUBT_AFTER) {
      if (shown !== null) show(null);
      say("Not sure yet", "Turn the key over, move closer or find more light.");
    }
    return;
  }

  doubtSince = 0;
  if (label === shown) { candidate = null; return; }
  if (label !== candidate) { candidate = label; since = now; }
  if (now - since >= HOLD) { candidate = null; show(label); }
}

// Cuts a square from the middle, just like Teachable Machine does
function drawSquare(source, w, h) {
  const side = Math.min(w, h), size = $("view").width;
  ctx.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
}

async function loop() {
  while (running) {
    await new Promise(requestAnimationFrame);
    if (!running) break;
    try {
      if (DEMO) {
        judge(demoFrame(), performance.now());
      } else if ($("webcam").readyState >= 2) {
        drawSquare($("webcam"), $("webcam").videoWidth, $("webcam").videoHeight);
        const predictions = await model.predict($("view"));
        if (running) judge(predictions, performance.now());
      }
    } catch (error) {
      console.error(error);
      stopCamera();
      say("Recognition stopped", "Reload the page and try again.");
    }
  }
}

/* ---------- Model and camera ---------- */

async function loadModel() {
  if (model || DEMO) return;
  if (!window.tmImage) throw new Error("library");
  try {
    model = await tmImage.load(MODEL + "model.json", MODEL + "metadata.json");
  } catch (error) {
    console.error(error);
    throw new Error("model");
  }
  const labels = model.getClassLabels().map(clean);
  const missing = KEYS.filter((k) => !labels.includes(clean(k.label))).map((k) => k.label);
  if (missing.length) console.warn("In keys.js but not in the model:", missing);
}

function explain(error) {
  if (error.message === "library") say("No connection", "Check your internet and reload the page.");
  else if (error.message === "model") say("Model not found", "Put model.json, metadata.json and weights.bin in the model folder.");
  else if (error.name === "NotAllowedError") say("Camera blocked", "Allow the camera for this site in your browser.");
  else say("No camera found", "Open this site on your phone.");
}

async function startCamera() {
  if (running || $("start").disabled) return;
  $("start").disabled = true;
  $("start").textContent = "Loading";
  try {
    await loadModel();
    if (!DEMO) {
      if (!navigator.mediaDevices) throw new Error("camera");
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      $("webcam").srcObject = stream;
      await $("webcam").play();
      stream.getVideoTracks()[0].onended = stopCamera;
    }
    running = true;
    $("start").hidden = true;
    resetScan();
    show(null);
    loop();
  } catch (error) {
    console.error(error);
    stopCamera();
    explain(error);
  }
  $("start").disabled = false;
  $("start").textContent = "Start camera";
}

function stopCamera() {
  running = false;
  average = {};
  showNumbers(Infinity);
  numbersAt = 0;
  showCertainty(0);
  $("webcam").srcObject?.getTracks().forEach((track) => track.stop());
  $("webcam").srcObject = null;
  $("start").hidden = false;
}

$("start").onclick = startCamera;

/* ---------- Scrolling on a phone ---------- */

// 0 at the top of the page, 1 at the bottom. style.css uses it for the sizes.
function followScroll() {
  const distance = document.documentElement.scrollHeight - innerHeight;
  const p = distance > 0 ? Math.min(Math.max(scrollY / distance, 0), 1) : 0;
  document.body.style.setProperty("--p", p.toFixed(3));
}
addEventListener("scroll", followScroll, { passive: true });
addEventListener("resize", followScroll);
followScroll();

$("down").onclick = () => scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });

// Reaching a tag with the keyboard also brings the search into view
$("tags").addEventListener("focusin", (event) => {
  if (event.target.matches(":focus-visible")) scrollTo(0, document.documentElement.scrollHeight);
});

// Camera off when you leave the page, to save battery
document.addEventListener("visibilitychange", () => { if (document.hidden && running) stopCamera(); });

/* ---------- Demo: pretends that a different key comes into view every three seconds ---------- */

function demoFrame() {
  const time = performance.now() / 3000, turn = Math.floor(time);
  const sure = Math.min(0.97, 0.3 + (time - turn) * 1.6); // slowly more certain
  const key = KEYS[turn % KEYS.length];
  ctx.fillStyle = "#b99b78";
  ctx.fillRect(0, 0, 448, 448);
  ctx.fillStyle = "#e3e6e8";
  ctx.fillRect(194, 250, 60, 198);
  ctx.beginPath();
  ctx.arc(224, 190, 110, 0, 2 * Math.PI);
  ctx.moveTo(246, 130);
  ctx.arc(224, 130, 22, 0, 2 * Math.PI);
  ctx.fill("evenodd");
  return KEYS.map((k) => ({ className: k.label, probability: k === key ? sure : (1 - sure) / (KEYS.length - 1) }));
}

