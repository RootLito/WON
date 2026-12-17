const invoke =
  window.__TAURI__?.core?.invoke ||
  window.__TAURI__?.tauri?.invoke ||
  window.__TAURI__?.invoke;

const canvas = document.getElementById("wheelCanvas");
const ctx = canvas.getContext("2d");
const confettiCanvas = document.getElementById("confettiCanvas");
const confCtx = confettiCanvas.getContext("2d");

const entriesArea = document.getElementById("entriesArea");
const entriesCount = document.getElementById("entriesCount");
const resultsCount = document.getElementById("resultsCount");
const centerMainText = document.getElementById("centerMainText");
const centerSubText = document.getElementById("centerSubText");
const wheelTrigger = document.getElementById("wheelTrigger");
const resultsList = document.getElementById("resultsList");
const winnerModal = document.getElementById("winnerModal");
const winnerNameText = document.getElementById("winnerNameText");
const closeWinnerBtn = document.getElementById("closeWinnerBtn");
const restoreAllBtn = document.getElementById("restoreAllBtn");

// Drawer elements
const configDrawer = document.getElementById("configDrawer");
const drawerBackdrop = document.getElementById("drawerBackdrop");
const closeDrawerBtn = document.getElementById("closeDrawerBtn");
const comboboxWrap = document.getElementById("comboboxWrap");
const comboboxInput = document.getElementById("comboboxInput");
const dropdownMenu = document.getElementById("dropdownMenu");
const addOverrideBtn = document.getElementById("addOverrideBtn");
const overrideList = document.getElementById("overrideList");
const drawerStatusMsg = document.getElementById("drawerStatusMsg");
const saveWeightsBtn = document.getElementById("saveWeightsBtn");

let candidates = [];
let results = []; // Session-only results
let currentAngle = 0;
let isSpinning = false;
let syncTimeout = null;

let overrides = {};
let selectedComboboxName = null;

// High-DPI Offscreen Canvas for Lag-Free 60FPS Wheel Rotation
const bufferCanvas = document.createElement("canvas");
const bCtx = bufferCanvas.getContext("2d");
bufferCanvas.width = 1200;
bufferCanvas.height = 1200;

const PALETTE = [
  "#62b5f6",
  "#81c784",
  "#ffd54f",
  "#ba68c8",
  "#ff8a65",
  "#4db6ac",
  "#f06292",
  "#aed581",
];

function resizeConfetti() {
  confettiCanvas.width = window.innerWidth;
  confettiCanvas.height = window.innerHeight;
}
window.addEventListener("resize", resizeConfetti);
resizeConfetti();

/* ====================================================
   PHYSICAL ACOUSTIC SNARE DRUM ROLL
==================================================== */
let audioCtx = null;
function getAudioContext() {
  if (!audioCtx)
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function triggerSnareHit(volume = 0.5) {
  const actx = getAudioContext();
  const now = actx.currentTime;

  const osc = actx.createOscillator();
  const oscGain = actx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(185 + Math.random() * 20, now);
  osc.frequency.exponentialRampToValueAtTime(70, now + 0.04);
  oscGain.gain.setValueAtTime(volume * 0.45, now);
  oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
  osc.connect(oscGain);
  oscGain.connect(actx.destination);
  osc.start(now);
  osc.stop(now + 0.05);

  const bufferSize = actx.sampleRate * 0.06;
  const buffer = actx.createBuffer(1, bufferSize, actx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

  const noise = actx.createBufferSource();
  noise.buffer = buffer;
  const filter = actx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.setValueAtTime(1200, now);

  const noiseGain = actx.createGain();
  noiseGain.gain.setValueAtTime(volume * 0.55, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(actx.destination);
  noise.start(now);
}

let drumRollTimer = null;
function startDrumRoll() {
  clearInterval(drumRollTimer);
  let rollTime = 0;
  drumRollTimer = setInterval(() => {
    rollTime += 32;
    const progress = Math.min(rollTime / 4000, 1);
    const volume = 0.2 + progress * 0.55 + (Math.random() * 0.1 - 0.05);
    triggerSnareHit(volume);
  }, 32);
}

function stopDrumRoll() {
  clearInterval(drumRollTimer);
}

function playFanfare() {
  const actx = getAudioContext();
  triggerSnareHit(1.0);

  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    const osc = actx.createOscillator();
    const gain = actx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, actx.currentTime + idx * 0.09);
    gain.gain.setValueAtTime(0.001, actx.currentTime + idx * 0.09);
    gain.gain.linearRampToValueAtTime(
      0.12,
      actx.currentTime + idx * 0.09 + 0.04,
    );
    gain.gain.exponentialRampToValueAtTime(
      0.001,
      actx.currentTime + idx * 0.09 + 1.2,
    );

    osc.connect(gain);
    gain.connect(actx.destination);
    osc.start(actx.currentTime + idx * 0.09);
    osc.stop(actx.currentTime + idx * 0.09 + 1.3);
  });
}

function playTick() {
  try {
    const actx = getAudioContext();
    const osc = actx.createOscillator();
    const gain = actx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(750, actx.currentTime);
    gain.gain.setValueAtTime(0.02, actx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.02);
    osc.connect(gain);
    gain.connect(actx.destination);
    osc.start();
    osc.stop(actx.currentTime + 0.02);
  } catch (e) {}
}

/* ====================================================
   CONFETTI ENGINE
==================================================== */
let confettiParticles = [];
let confettiAnimationId = null;

function fireConfetti() {
  confettiParticles = [];
  const colors = [
    "#ff595e",
    "#ffca3a",
    "#8ac926",
    "#1982c4",
    "#6a4c93",
    "#ff924c",
  ];
  for (let i = 0; i < 180; i++) {
    confettiParticles.push({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
      w: Math.random() * 8 + 6,
      h: Math.random() * 5 + 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      vx: (Math.random() - 0.5) * 22,
      vy: (Math.random() - 0.7) * 24,
      gravity: 0.38,
      rotation: Math.random() * 360,
      vRot: (Math.random() - 0.5) * 14,
    });
  }
  if (confettiAnimationId) cancelAnimationFrame(confettiAnimationId);
  renderConfetti();
}

function renderConfetti() {
  confCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
  let active = false;

  for (let p of confettiParticles) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += p.gravity;
    p.rotation += p.vRot;
    p.vx *= 0.98;

    if (p.y < confettiCanvas.height) active = true;

    confCtx.save();
    confCtx.translate(p.x, p.y);
    confCtx.rotate((p.rotation * Math.PI) / 180);
    confCtx.fillStyle = p.color;
    confCtx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    confCtx.restore();
  }

  if (active) {
    confettiAnimationId = requestAnimationFrame(renderConfetti);
  } else {
    confCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
  }
}

/* ====================================================
   HIGH-PERFORMANCE WHEEL RENDERING
==================================================== */

// Pre-renders the wheel ONCE onto an offscreen canvas buffer
function rebuildWheelBuffer() {
  const center = bufferCanvas.width / 2; // 600px
  const radius = center - 12;
  const numSlices = candidates.length;

  bCtx.clearRect(0, 0, bufferCanvas.width, bufferCanvas.height);

  if (numSlices === 0) {
    bCtx.beginPath();
    bCtx.arc(center, center, radius, 0, 2 * Math.PI);
    bCtx.fillStyle = "#1e1e24";
    bCtx.fill();
    bCtx.strokeStyle = "#32323d";
    bCtx.lineWidth = 6;
    bCtx.stroke();
    return;
  }

  const arc = (2 * Math.PI) / numSlices;

  // Dynamic Font Size Calculation based on slice count
  const arcAtRim = arc * (radius - 60);
  let fontSize = Math.floor(arcAtRim * 0.75);
  fontSize = Math.max(8, Math.min(28, fontSize)); // clamp between 8px and 28px
  const shouldDrawText = arcAtRim >= 7 && numSlices <= 350;

  for (let i = 0; i < numSlices; i++) {
    const angle = i * arc;

    // Wedge
    bCtx.beginPath();
    bCtx.fillStyle = PALETTE[i % PALETTE.length];
    bCtx.moveTo(center, center);
    bCtx.arc(center, center, radius, angle, angle + arc);
    bCtx.lineTo(center, center);
    bCtx.fill();

    // Slices hairline separator
    if (numSlices < 180) {
      bCtx.strokeStyle = "#ffffff";
      bCtx.lineWidth = numSlices > 80 ? 1 : 2;
      bCtx.stroke();
    }

    // Smart Text (Only render if slice is wide enough, clip to prevent overlap)
    if (shouldDrawText) {
      bCtx.save();
      // Clip strictly inside slice boundary
      bCtx.beginPath();
      bCtx.moveTo(center, center);
      bCtx.arc(center, center, radius, angle, angle + arc);
      bCtx.lineTo(center, center);
      bCtx.clip();

      bCtx.translate(center, center);
      bCtx.rotate(angle + arc / 2);
      bCtx.textAlign = "right";
      bCtx.textBaseline = "middle";
      bCtx.fillStyle = "#1e1e24";
      bCtx.font = `${numSlices > 60 ? "600" : "bold"} ${fontSize}px -apple-system, Roboto, sans-serif`;

      // Truncate long names if many participants
      let displayName = candidates[i].name;
      if (numSlices > 80 && displayName.length > 18) {
        displayName = displayName.substring(0, 16) + "…";
      }

      bCtx.fillText(displayName, radius - 40, 0);
      bCtx.restore();
    }
  }
}

// Draw loop: 0ms GPU blit (Rotates pre-rendered buffer image without lag)
function drawWheel() {
  const center = canvas.width / 2;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(center, center);
  ctx.rotate(currentAngle);
  ctx.drawImage(bufferCanvas, -center, -center, canvas.width, canvas.height);
  ctx.restore();

  // Center Hub (Always drawn clean on top)
  ctx.beginPath();
  ctx.arc(center, center, 48, 0, 2 * Math.PI);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.08)";
  ctx.lineWidth = 4;
  ctx.stroke();
}

/* ====================================================
   DATA & SYNC LOGIC
==================================================== */
async function loadData() {
  if (!invoke) return;
  try {
    candidates = await invoke("get_candidates");
    entriesArea.value = candidates.map((c) => c.name).join("\n");

    // Only load session-relevant overrides
    for (let c of candidates) {
      if (c.weight > 0 && c.weight !== 10) {
        overrides[c.name] = c.weight;
      }
    }
  } catch (e) {
    console.error(e);
  }

  // Session-only results (starts empty for current entries)
  results = [];
  updateUIState();
  renderResults();
  rebuildWheelBuffer();
  drawWheel();
}

function updateUIState() {
  entriesCount.textContent = candidates.length;
  resultsCount.textContent = results.length;

  if (candidates.length === 0) {
    centerMainText.textContent = "Input entries";
    centerSubText.classList.add("hidden");
  } else {
    centerMainText.textContent = "Click to spin";
    centerSubText.classList.remove("hidden");
  }
}

entriesArea.addEventListener("input", () => {
  const names = entriesArea.value
    .split("\n")
    .map((n) => n.trim())
    .filter((n) => n.length > 0);

  candidates = names.map((name, idx) => {
    const existing = candidates.find((c) => c.name === name);
    return {
      id: existing ? existing.id : idx + 1,
      name: name,
      weight:
        overrides[name] !== undefined
          ? overrides[name]
          : existing
            ? existing.weight
            : 10,
      is_active: true,
    };
  });

  for (let key of Object.keys(overrides)) {
    if (!names.includes(key)) {
      delete overrides[key];
    }
  }

  updateUIState();
  rebuildWheelBuffer();
  drawWheel();

  clearTimeout(syncTimeout);
  syncTimeout = setTimeout(async () => {
    if (invoke) {
      await invoke("sync_candidates", { names });
      candidates = await invoke("get_candidates");
      await autoSaveWeights();
    }
  }, 350);
});

async function spin() {
  if (isSpinning || candidates.length === 0) return;
  try {
    const result = await invoke("spin_wheel");
    startDrumRoll();
    spinTo(result.winner_index, result.winner_name);
  } catch (err) {
    alert(err);
  }
}

function spinTo(winnerIndex, winnerName) {
  isSpinning = true;
  const numSlices = candidates.length;
  const arc = (2 * Math.PI) / numSlices;

  const sliceCenter = (winnerIndex + 0.5) * arc;
  const currentNorm = currentAngle % (2 * Math.PI);
  const targetStop = 2 * Math.PI - sliceCenter;

  let forwardDelta = (targetStop - currentNorm) % (2 * Math.PI);
  if (forwardDelta < 0) forwardDelta += 2 * Math.PI;

  const totalRotation = 6 * 2 * Math.PI + forwardDelta;
  const startAngle = currentAngle;
  const duration = 5000;
  let start = null;
  let lastSlice = -1;

  function frame(timestamp) {
    if (!start) start = timestamp;
    const progress = Math.min((timestamp - start) / duration, 1);
    const ease = 1 - Math.pow(1 - progress, 5);

    currentAngle = startAngle + totalRotation * ease;

    const currentSlice = Math.floor((currentAngle % (2 * Math.PI)) / arc);
    if (currentSlice !== lastSlice) {
      playTick();
      lastSlice = currentSlice;
    }

    drawWheel();

    if (progress < 1) {
      requestAnimationFrame(frame);
    } else {
      isSpinning = false;
      stopDrumRoll();
      onSpinCompleted(winnerName);
    }
  }

  requestAnimationFrame(frame);
}

async function onSpinCompleted(winnerName) {
  playFanfare();
  fireConfetti();

  const now = new Date();
  const time = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const rawTime = now.toISOString().replace("T", " ").substring(0, 19);

  // Add to active session results only
  results.unshift({ name: winnerName, time, rawTime });

  // 1. Remove winner from entries
  const remaining = entriesArea.value
    .split("\n")
    .filter((l) => l.trim() !== winnerName && l.trim().length > 0);
  entriesArea.value = remaining.join("\n");
  entriesArea.dispatchEvent(new Event("input"));

  // 2. Remove winner from probability overrides
  if (overrides[winnerName] !== undefined) {
    delete overrides[winnerName];
  }

  // 3. Auto-save remaining weights to SQLite
  await autoSaveWeights();

  if (configDrawer.classList.contains("open")) {
    renderOverrides();
  }

  renderResults();
  updateUIState();

  winnerNameText.textContent = winnerName;
  winnerModal.classList.remove("hidden");
}

closeWinnerBtn.onclick = () => {
  winnerModal.classList.add("hidden");
  confCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
};

/* ====================================================
   SESSION RESULTS (SCROLLABLE & DELETABLE)
==================================================== */
function renderResults() {
  if (results.length === 0) {
    resultsList.innerHTML = `<div class="empty-state">No winners yet.</div>`;
    return;
  }
  resultsList.innerHTML = results
    .map(
      (r, index) => `
    <div class="result-row">
      <div class="result-info">
        <span class="result-name">${r.name}</span>
        <span class="result-time">${r.time}</span>
      </div>
      <div class="result-actions">
        <button class="btn-restore-single" onclick="restoreSingle(${index})" title="Restore to wheel">
          <svg class="icon" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
          Restore
        </button>
        <button class="btn-delete-result" onclick="deleteSingleResult(${index})" title="Delete result">
          <svg class="icon" viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>
        </button>
      </div>
    </div>
  `,
    )
    .join("");
}

window.restoreSingle = (index) => {
  const item = results[index];
  if (!item) return;

  const currentNames = entriesArea.value
    .split("\n")
    .map((n) => n.trim())
    .filter((n) => n.length > 0);
  if (!currentNames.includes(item.name)) {
    currentNames.push(item.name);
    entriesArea.value = currentNames.join("\n");
    entriesArea.dispatchEvent(new Event("input"));
  }

  results.splice(index, 1);
  renderResults();
  updateUIState();
};

window.deleteSingleResult = async (index) => {
  const item = results[index];
  if (!item) return;

  results.splice(index, 1);
  renderResults();
  updateUIState();

  if (invoke && item.rawTime) {
    try {
      await invoke("delete_history_item", {
        winnerName: item.name,
        spunAt: item.rawTime,
      });
    } catch (e) {
      console.error(e);
    }
  }
};

restoreAllBtn.onclick = () => {
  if (results.length === 0) return;
  const currentNames = entriesArea.value
    .split("\n")
    .map((n) => n.trim())
    .filter((n) => n.length > 0);
  for (let r of results) {
    if (!currentNames.includes(r.name)) {
      currentNames.push(r.name);
    }
  }
  entriesArea.value = currentNames.join("\n");
  entriesArea.dispatchEvent(new Event("input"));
  results = [];
  renderResults();
  updateUIState();
};

document.getElementById("clearResultsBtn").onclick = async () => {
  results = [];
  if (invoke) await invoke("clear_history");
  renderResults();
  updateUIState();
};

/* ====================================================
   PROBABILITY CONFIGURATION (EXCLUSIVE RIGGING)
==================================================== */
function openDrawer() {
  configDrawer.classList.add("open");
  drawerBackdrop.classList.add("open");
  renderDropdown();
  renderOverrides();
}

function closeDrawer() {
  configDrawer.classList.remove("open");
  drawerBackdrop.classList.remove("open");
  dropdownMenu.style.display = "none";
}

closeDrawerBtn.onclick = closeDrawer;
drawerBackdrop.onclick = closeDrawer;

function renderDropdown(filterText = "") {
  const query = filterText.toLowerCase().trim();
  const available = candidates.filter(
    (c) =>
      overrides[c.name] === undefined && c.name.toLowerCase().includes(query),
  );

  if (available.length === 0) {
    dropdownMenu.innerHTML = `<div class="dropdown-item placeholder">No matching names</div>`;
  } else {
    dropdownMenu.innerHTML = `
      <div class="dropdown-item placeholder">Please select...</div>
      ${available
        .map(
          (c) => `
        <div class="dropdown-item" data-name="${c.name}">${c.name}</div>
      `,
        )
        .join("")}
    `;
  }
}

comboboxInput.addEventListener("focus", () => {
  renderDropdown(comboboxInput.value);
  dropdownMenu.style.display = "block";
});

comboboxInput.addEventListener("input", () => {
  selectedComboboxName = null;
  renderDropdown(comboboxInput.value);
  dropdownMenu.style.display = "block";
});

dropdownMenu.addEventListener("click", (e) => {
  const item = e.target.closest(".dropdown-item");
  if (!item || item.classList.contains("placeholder")) return;

  selectedComboboxName = item.dataset.name;
  comboboxInput.value = selectedComboboxName;
  dropdownMenu.style.display = "none";
});

document.addEventListener("click", (e) => {
  if (!comboboxWrap.contains(e.target)) {
    dropdownMenu.style.display = "none";
  }
});

addOverrideBtn.onclick = async () => {
  let nameToAdd = selectedComboboxName;
  if (!nameToAdd) {
    const directMatch = candidates.find(
      (c) =>
        c.name.toLowerCase() === comboboxInput.value.trim().toLowerCase() &&
        overrides[c.name] === undefined,
    );
    if (directMatch) nameToAdd = directMatch.name;
  }

  if (!nameToAdd) return;

  overrides[nameToAdd] = 100;

  comboboxInput.value = "";
  selectedComboboxName = null;
  dropdownMenu.style.display = "none";
  renderOverrides();
  await autoSaveWeights();
};

function renderOverrides() {
  const names = Object.keys(overrides);

  if (names.length === 0) {
    overrideList.innerHTML = `<div class="empty-state">No custom chances. All active participants have equal odds.</div>`;
    return;
  }

  let totalWeight = 0;
  for (let name of names) {
    totalWeight += overrides[name] || 0;
  }

  overrideList.innerHTML = names
    .map((name) => {
      const currentVal = overrides[name];
      const effectivePct =
        totalWeight > 0 ? ((currentVal / totalWeight) * 100).toFixed(1) : 0;

      return `
      <div class="candidate-card">
        <div style="display: flex; align-items: center; min-width: 0;">
          <span class="candidate-name" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 140px;">${name}</span>
          <span class="effective-badge">${effectivePct}% win</span>
        </div>
        <div class="controls">
          <input type="range" class="slider" min="0" max="100" value="${currentVal}" 
            oninput="updateOverrideValue('${name.replace(/'/g, "\\'")}', this.value)" />
          <input type="number" class="pct-box" min="0" max="100" value="${currentVal}" 
            oninput="updateOverrideValue('${name.replace(/'/g, "\\'")}', this.value)" />
          <button class="btn-trash" type="button" onclick="deleteOverride('${name.replace(/'/g, "\\'")}')">
            <svg class="icon" viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>
          </button>
        </div>
      </div>
    `;
    })
    .join("");
}

window.updateOverrideValue = async (name, val) => {
  let num = parseInt(val);
  if (isNaN(num)) num = 0;
  if (num > 100) num = 100;
  if (num < 0) num = 0;

  overrides[name] = num;
  renderOverrides();
  await autoSaveWeights();
};

window.deleteOverride = async (name) => {
  delete overrides[name];
  renderOverrides();
  await autoSaveWeights();
};

async function autoSaveWeights() {
  if (!invoke) return;

  const hasOverrides = Object.keys(overrides).length > 0;

  const weightsByName = candidates.map((c) => {
    let weight;
    if (hasOverrides) {
      weight = overrides[c.name] !== undefined ? overrides[c.name] : 0;
    } else {
      weight = 10;
    }
    return [c.name, weight];
  });

  try {
    await invoke("set_weights_by_name", { weights: weightsByName });
  } catch (err) {
    try {
      const weightsById = candidates.map((c) => {
        let weight = hasOverrides
          ? overrides[c.name] !== undefined
            ? overrides[c.name]
            : 0
          : 10;
        return [c.id, weight];
      });
      await invoke("set_all_weights", { weights: weightsById });
    } catch (e) {
      console.error(e);
    }
  }
}

saveWeightsBtn.onclick = async () => {
  await autoSaveWeights();
  drawerStatusMsg.classList.add("show");
  setTimeout(() => drawerStatusMsg.classList.remove("show"), 2000);
};

/* ====================================================
   SHORTCUTS
==================================================== */
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.key === "Enter") spin();

  if (e.ctrlKey && (e.key === "q" || e.key === "Q")) {
    e.preventDefault();
    openDrawer();
  }

  if (e.key === "Escape" && configDrawer.classList.contains("open")) {
    closeDrawer();
  }
});

wheelTrigger.onclick = spin;

document.getElementById("tabEntriesBtn").onclick = () => {
  document.getElementById("tabEntriesBtn").classList.add("active");
  document.getElementById("tabResultsBtn").classList.remove("active");
  document.getElementById("entriesPanel").classList.add("active");
  document.getElementById("resultsPanel").classList.remove("active");
};

document.getElementById("tabResultsBtn").onclick = () => {
  document.getElementById("tabResultsBtn").classList.add("active");
  document.getElementById("tabEntriesBtn").classList.remove("active");
  document.getElementById("resultsPanel").classList.add("active");
  document.getElementById("entriesPanel").classList.remove("active");
};

document.getElementById("shuffleBtn").onclick = () => {
  const names = entriesArea.value
    .split("\n")
    .filter((n) => n.trim().length > 0);
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  entriesArea.value = names.join("\n");
  entriesArea.dispatchEvent(new Event("input"));
};

let isAscending = true;
document.getElementById("sortBtn").onclick = () => {
  const names = entriesArea.value
    .split("\n")
    .filter((n) => n.trim().length > 0);
  if (names.length === 0) return;

  if (isAscending) {
    names.sort((a, b) => a.localeCompare(b));
  } else {
    names.sort((a, b) => b.localeCompare(a));
  }
  isAscending = !isAscending;

  entriesArea.value = names.join("\n");
  entriesArea.dispatchEvent(new Event("input"));
};

loadData();
