const logEl = document.getElementById("log");
const form = document.getElementById("form");
const input = document.getElementById("input");
const sendBtn = document.getElementById("send");
const attachBtn = document.getElementById("attach");
const attachPreview = document.getElementById("attach-preview");
const attachThumb = document.getElementById("attach-thumb");
const attachLabel = document.getElementById("attach-label");
const attachClear = document.getElementById("attach-clear");
const pill = document.getElementById("status-pill");
const ear = document.getElementById("ear");
const alwaysBtn = document.getElementById("mic-always");
const pttBtn = document.getElementById("mic-ptt");
const caption = document.getElementById("caption");
const voicePick = document.getElementById("voice-pick");
const micHint = document.getElementById("mic-hint");
const micHintTitle = document.getElementById("mic-hint-title");
const micHintBody = document.getElementById("mic-hint-body");
const micHintRetry = document.getElementById("mic-hint-retry");
const micPick = document.getElementById("mic-pick");
const gearBtn = document.getElementById("gear");
const keyPanel = document.getElementById("key-panel");
const apiKeyInput = document.getElementById("api-key");
const apiKeySave = document.getElementById("api-key-save");
const apiKeyState = document.getElementById("api-key-state");

const history = [];
let speaking = false;
let awaitCommand = false;
let voiceMode = "off";
let listener = null;
let pendingAttach = null;
let onlineLabel = "EN LÍNEA";
let retrySpeak = "";
let earWanted = true;
let earBusy = false;
let skipEarToggle = 0;
let turnBusy = false;
let needWake = true;
let unmuteTimer = 0;
const EAR_RESUME_MS = 1200;
let toldNoKey = false;
let lastEarSpeak = 0;
const sendQueue = [];

function showAttach(info) {
  pendingAttach = info;
  attachPreview.hidden = false;
  attachLabel.textContent =
    info.kind === "image" ? "Foto lista: " + info.name : "Archivo: " + info.name;
  if (info.preview) {
    attachThumb.src = info.preview;
    attachThumb.classList.add("show");
  } else {
    attachThumb.removeAttribute("src");
    attachThumb.classList.remove("show");
  }
  input.placeholder = "«mira esto» o pregunta sobre el archivo…";
}

function hideAttach() {
  pendingAttach = null;
  attachPreview.hidden = true;
  attachThumb.removeAttribute("src");
  attachThumb.classList.remove("show");
  input.placeholder = "«Jarvis» o escribe…";
}

function mode() {
  if (speaking) return "speak";
  if (awaitCommand || voiceMode === "ptt" || voiceMode === "always") return "listen";
  return "idle";
}

function showMicHint(title, body) {
  if (!micHint) return;
  if (micHintTitle) micHintTitle.textContent = title;
  if (micHintBody) micHintBody.textContent = body;
  micHint.hidden = false;
}

function hideMicHint() {
  if (micHint) micHint.hidden = true;
}

function applyOrb() {
  if (window.orbSetState) window.orbSetState(mode());
  if (mode() !== "speak" && window.orbSetLevel) window.orbSetLevel(0);
}

function addMsg(role, text) {
  const el = document.createElement("div");
  el.className = `msg ${role}`;
  const who = document.createElement("span");
  who.className = "who";
  who.textContent = role === "jarvis" ? "JARVIS" : "SEÑOR";
  el.appendChild(who);
  el.appendChild(document.createTextNode(text));
  logEl.appendChild(el);
  while (logEl.children.length > 8) logEl.removeChild(logEl.firstChild);
  logEl.scrollTop = logEl.scrollHeight;
  if (role === "jarvis" && caption) caption.textContent = text.split("\n")[0];
}

function setTalking(on) {
  speaking = on;
  if (pill) {
    pill.textContent = on ? "HABLANDO" : onlineLabel;
    pill.classList.toggle("hablando", on);
  }
  applyOrb();
}

function setThinking(on) {
  if (!pill) return;
  if (on) {
    pill.textContent = "PENSANDO…";
    pill.classList.add("hablando");
  } else if (!speaking) {
    pill.textContent = onlineLabel;
    pill.classList.remove("hablando");
  }
}

function muteEar() {
  window.__jarvisMuteEar = true;
  clearTimeout(unmuteTimer);
  const earOpen = Boolean(listener && listener.isRunning && listener.isRunning());
  window.__jarvisBargeIn = earOpen;
  if (!earOpen && listener && listener.pause) listener.pause();
}

function scheduleUnmute() {
  clearTimeout(unmuteTimer);
  unmuteTimer = setTimeout(() => {
    window.__jarvisBargeIn = false;
    window.__jarvisMuteEar = false;
    if (listener && listener.resume) listener.resume();
  }, EAR_RESUME_MS);
}

function squashHeard(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function hushAndListen(heard) {
  talkGen += 1;
  lastTalkLine = "";
  lastTalkAt = 0;
  clearTimeout(unmuteTimer);
  if (window.stopSpeaking) await window.stopSpeaking();
  setTalking(false);
  window.__jarvisBargeIn = false;
  window.__jarvisMuteEar = false;
  if (listener && listener.resume) listener.resume();
  needWake = false;
  awaitCommand = true;
  if (heard) {
    const live = document.getElementById("live-words");
    if (live) live.textContent = "Te oí: " + heard;
  }
  if (ear) ear.textContent = "ESCUCHANDO";
  applyOrb();
}

async function cutInOnJarvis(finalText) {
  const heard = String(finalText || "").trim();
  if (!heard) return;
  let parsed = { woke: false, rest: "" };
  try {
    parsed = (await window.jarvis.parseWake(heard)) || parsed;
  } catch {
    parsed = { woke: false, rest: "" };
  }
  if (!parsed.woke) return;
  const h = squashHeard(heard);
  const p = squashHeard(window.__jarvisLastSpoken || "");
  if (h && p && h !== "jarvis" && (h === p || (h.length >= 8 && p.includes(h)))) return;
  await hushAndListen(heard);
  const rest = String(parsed.rest || "").trim();
  if (rest) enqueueSend(rest);
}

async function speakEarIssue(line) {
  const now = Date.now();
  if (now - lastEarSpeak < 4000) return;
  lastEarSpeak = now;
  addMsg("jarvis", line);
  await talk(line);
}

let talkGen = 0;
let lastTalkLine = "";
let lastTalkAt = 0;

async function talk(text, opts) {
  const line = String(text || "").trim();
  if (!line) return;
  if (line === lastTalkLine && Date.now() - lastTalkAt < 2500) return;
  const my = ++talkGen;
  lastTalkLine = line;
  lastTalkAt = Date.now();
  muteEar();
  window.__jarvisLastSpoken = line;
  if (window.stopSpeaking) await window.stopSpeaking();
  if (my !== talkGen) return;
  if (window.unlockAudio) await window.unlockAudio();
  setTalking(true);
  try {
    const result = await Promise.race([
      window.speakOut(line, (amp, freq) => window.orbSetLevel && window.orbSetLevel(amp, freq), opts),
      new Promise((r) => setTimeout(() => r({ ok: false, error: "tts-timeout" }), 28000)),
    ]);
    if (result && result.error === "tts-timeout" && window.stopSpeaking) {
      await window.stopSpeaking();
    }
    if (my !== talkGen) return;
    if (result && result.spoken) window.__jarvisLastSpoken = result.spoken;
    const ok = result && (result.ok === true || typeof result === "string" && result !== "none");
    if (!ok && result && result.error !== "stopped") {
      const reason = (result && result.error) || "sin motor de voz";
      addMsg("jarvis", "no pude hablar: " + reason);
    }
    retrySpeak = "";
  } finally {
    if (my === talkGen) {
      setTalking(false);
      if (!(opts && opts.keepArmed) && voiceMode !== "always") {
        needWake = true;
        awaitCommand = false;
      }
      if (voiceMode === "always") {
        needWake = false;
      }
      scheduleUnmute();
      applyOrb();
    }
  }
}

async function onUserUnlock(ev) {
  const t = ev && ev.target;
  if (t && (t.id === "input" || t.id === "send" || (t.closest && t.closest("#form")))) {
    return;
  }
  if (window.unlockAudio) window.unlockAudio().catch(() => {});
  if (earWanted) enableEar().catch(() => {});
}

function enqueueSend(text, opts) {
  const trimmed = (text || "").trim();
  const withFile = Boolean(pendingAttach);
  if (!trimmed && !withFile) return;
  const spoken = trimmed || "mira esto";
  const useAttach = withFile;
  const attachName = withFile && pendingAttach ? pendingAttach.name : "";
  if (useAttach) hideAttach();
  if (input) {
    input.value = "";
    input.disabled = false;
  }
  if (sendBtn) sendBtn.disabled = false;
  sendQueue.push({
    spoken,
    useAttach,
    attachName,
    lowConfidence: Boolean(opts && opts.lowConfidence),
  });
  pumpTurns();
}

async function pumpTurns() {
  if (turnBusy) return;
  turnBusy = true;
  setThinking(true);
  try {
    while (sendQueue.length) {
      const job = sendQueue.shift();
      await runTurn(job);
    }
  } finally {
    turnBusy = false;
    setThinking(false);
    if (input) {
      input.disabled = false;
      input.focus();
    }
    if (sendBtn) sendBtn.disabled = false;
  }
}

async function runTurn(job) {
  const spoken = job.spoken;
  addMsg("user", job.useAttach && job.attachName ? spoken + "  ·  " + job.attachName : spoken);
  history.push({ role: "user", content: spoken });
  const hung = { reply: "Tardé de más, Señor. Prueba otra vez o escribe." };
  let res = hung;
  try {
    res =
      (await Promise.race([
        window.jarvis.chat(spoken, history.slice(0, -1), {
          useAttach: job.useAttach,
          lowConfidence: Boolean(job.lowConfidence),
        }),
        new Promise((r) => setTimeout(() => r(hung), 25000)),
      ])) || hung;
  } catch (err) {
    res = { reply: "Fallo de enlace, Señor: " + ((err && err.message) || "error") };
  }
  const reply = (res && res.reply) || hung.reply;
  addMsg("jarvis", reply);
  history.push({ role: "assistant", content: reply });
  const toSay = (res && res.speak) || reply;
  window.__jarvisSttLang = "es-MX";
  if (res && res.voice) fillVoices().catch(() => {});
  await talk(toSay, {
    code: Boolean(res && (res.intent === "craft" || res.intent === "save_code")),
    search: Boolean(res && (res.searched || res.intent === "tv")),
    keepArmed: Boolean(res && res.awaitConfirm),
  });
  if (res && res.awaitConfirm) {
    needWake = false;
    awaitCommand = true;
    if (ear) ear.textContent = "ESCUCHANDO";
    applyOrb();
  }
}

async function sayRepeat() {
  const line = "¿Puedes repetir en español, Señor?";
  addMsg("jarvis", line);
  history.push({ role: "assistant", content: line });
  await talk(line);
}

async function onHeard(finalText, meta) {
  if (speaking || window.__jarvisBargeIn) {
    await cutInOnJarvis(finalText);
    return;
  }
  if (window.__jarvisMuteEar) return;
  const heard = String(finalText || "").trim();
  if (!heard) {
    if (meta && meta.empty) await speakEarIssue("¿Me lo repite en español, Señor?");
    return;
  }
  const live = document.getElementById("live-words");
  if (live) live.textContent = "Te oí: " + heard;
  if (looksLikeEnglishTranscript(heard)) {
    await speakEarIssue("Te oí en otro idioma, Señor. ¿Puedes repetirlo en español?");
    return;
  }
  const low = Boolean(meta && meta.low);
  let echo = false;
  let junk = false;
  let hearing = false;
  let hello = false;
  try {
    const gate = await window.jarvis.earCheck({
      text: heard,
      last: window.__jarvisLastSpoken || "",
    });
    echo = Boolean(gate && gate.echo);
    junk = Boolean(gate && gate.junk);
    hearing = Boolean(gate && gate.hearing);
    hello = Boolean(gate && gate.hello);
  } catch {
    echo = false;
  }
  if (echo) return;
  const parsed = await window.jarvis.parseWake(heard);
  const taking = voiceMode === "ptt" || voiceMode === "always" || awaitCommand || !needWake;
  let restJunk = false;
  if (parsed.woke && parsed.rest) {
    try {
      const restGate = await window.jarvis.earCheck({ text: parsed.rest, last: "" });
      restJunk = Boolean(restGate && restGate.junk);
      if (restGate && restGate.hearing) hearing = true;
      if (restGate && restGate.hello) hello = true;
    } catch {
      restJunk = false;
    }
  }
  if (hello) {
    needWake = false;
    awaitCommand = false;
    enqueueSend(parsed.woke && parsed.rest ? parsed.rest : heard, { lowConfidence: low });
    return;
  }
  if (hearing && !low) {
    needWake = false;
    awaitCommand = false;
    enqueueSend(parsed.woke && parsed.rest ? parsed.rest : heard, { lowConfidence: low });
    return;
  }
  if (low || junk || restJunk) {
    if (parsed.woke || taking) await sayRepeat();
    return;
  }
  if (parsed.woke) {
    const line = await window.jarvis.wakeLine();
    addMsg("jarvis", line);
    history.push({ role: "assistant", content: line });
    if (parsed.rest) {
      await talk(line, { keepArmed: true });
      needWake = false;
      awaitCommand = false;
      applyOrb();
      enqueueSend(parsed.rest, { lowConfidence: low });
    } else {
      await talk(line, { keepArmed: true });
      awaitCommand = true;
      needWake = false;
      if (ear) ear.textContent = "ESCUCHANDO";
      applyOrb();
    }
    return;
  }
  if (taking) {
    awaitCommand = false;
    needWake = false;
    applyOrb();
    enqueueSend(heard, { lowConfidence: low });
  }
}

function looksLikeEnglishTranscript(text) {
  const t = String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim();
  if (!t) return false;
  if (/^(hola|hello|hi|hey)(\s+jarvis)?$/.test(t) || /^(jarvis\s+)?(hola|hello|hi)$/.test(t)) return false;
  const tokens = t.split(/[^a-z]+/).filter((w) => w.length > 1);
  if (tokens.length < 2) return false;
  const en = new Set(["the", "and", "you", "what", "is", "are", "this", "that", "have", "for", "with", "please", "open", "close", "time", "who", "how", "why", "can", "will", "just", "about", "from", "they", "your"]);
  const es = new Set(["que", "los", "las", "una", "por", "para", "con", "este", "esta", "abre", "cierra", "hora", "quien", "como", "estas", "hola", "busca", "manda"]);
  let enHits = 0;
  let esHits = 0;
  for (const w of tokens) {
    if (en.has(w)) enHits += 1;
    if (es.has(w)) esHits += 1;
  }
  return enHits >= 2 && enHits > esHits;
}

window.__jarvisHeard = onHeard;

function onListenError(err) {
  const why = String(err || "stt");
  if (ear) ear.textContent = "MIC " + why;
  if (why === "not-allowed" || why === "service-not-allowed") {
    showMicHint(
      "Windows bloqueó el micrófono",
      "Configuración → Privacidad y seguridad → Micrófono → permitir apps de escritorio. Luego Reintentar."
    );
    speakEarIssue("No pude oír: Windows bloqueó el micrófono, Señor.").catch(() => {});
  } else if (why === "sin-audio" || why === "no-audio") {
    showMicHint(
      "No llega audio",
      "El micrófono no está mandando sonido. Elige otro en Micrófono y pulsa Reintentar."
    );
    speakEarIssue("No llega audio del micrófono, Señor.").catch(() => {});
  } else if (why === "sin-clave" || why === "no-key") {
    speakEarIssue("Sin clave OpenAI sigo oyéndolo en español, Señor.").catch(() => {});
  } else if (why !== "no-speech") {
    showMicHint(
      "Jarvis no está oyendo",
      "Fallo del oído: " + why + ". Pulsa Reintentar. Mientras tanto, escribe."
    );
    speakEarIssue("No pude oír, Señor. " + why + ".").catch(() => {});
  }
}

async function armMic() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showMicHint(
      "Este PC no da micrófono",
      "No hay getUserMedia. Escribe abajo; el teclado sigue."
    );
    addMsg("jarvis", "no pude oír: este motor no pide micrófono. Escribe, Señor.");
    return false;
  }
  try {
    const audio = window.jarvisAudioConstraint ? window.jarvisAudioConstraint() : true;
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    stream.getTracks().forEach((t) => t.stop());
    hideMicHint();
    fillMics().catch(() => {});
    return true;
  } catch (err) {
    const name = (err && err.name) || "";
    const msg = (err && err.message) || String(err);
    if (name === "NotAllowedError" || name === "PermissionDeniedError" || /denied|notallowed/i.test(msg)) {
      showMicHint(
        "Windows bloqueó el micrófono",
        "Configuración → Privacidad y seguridad → Micrófono → Permitir que las aplicaciones de escritorio accedan al micrófono. Acepta el aviso de Jarvis y pulsa Reintentar."
      );
      addMsg("jarvis", "no pude oír: permiso denegado. " + msg);
    } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      showMicHint(
        "No hay micrófono en este PC",
        "En esta máquina no hay micro (o no está enchufado). Escribe abajo; el chat sigue."
      );
      addMsg("jarvis", "no pude oír: no hay micrófono. Escribe, Señor.");
    } else {
      showMicHint("Jarvis no está oyendo", "No pude abrir el micrófono: " + msg + ". Escribe abajo o Reintentar.");
      addMsg("jarvis", "no pude oír: " + msg);
    }
    return false;
  }
}

async function enableEar() {
  if (voiceMode === "always" && listener && listener.isRunning && listener.isRunning()) return true;
  if (earBusy) return voiceMode === "always";
  earBusy = true;
  skipEarToggle = Date.now() + 500;
  try {
    if (!listener) {
      listener = window.createListener({
        onFinal: onHeard,
        onPartial: (t, done) => {
          const el = document.getElementById("live-words");
          if (el) el.textContent = done && t ? "Te oí: " + t : t || el.textContent;
        },
        onError: onListenError,
        onStatus: (line) => {
          if (line) addMsg("jarvis", line);
        },
      });
    }
    if (!(await armMic())) {
      alwaysBtn.classList.remove("on");
      voiceMode = "off";
      applyOrb();
      return false;
    }
    const started = await listener.startAlways();
    if (!started) {
      alwaysBtn.classList.remove("on");
      voiceMode = "off";
      applyOrb();
      return false;
    }
    voiceMode = "always";
    needWake = false;
    alwaysBtn.classList.add("on");
    alwaysBtn.disabled = false;
    skipEarToggle = Date.now() + 500;
    applyOrb();
    return true;
  } finally {
    earBusy = false;
  }
}

async function fillMics() {
  if (!micPick || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
  const current = window.__jarvisMicId || "";
  micPick.dataset.filling = "1";
  try {
    micPick.innerHTML = "";
    const def = document.createElement("option");
    def.value = "";
    def.textContent = "Predeterminado";
    micPick.appendChild(def);
    inputs.forEach((d, i) => {
      const o = document.createElement("option");
      o.value = d.deviceId;
      o.textContent = d.label || "Micrófono " + (i + 1);
      micPick.appendChild(o);
    });
    const has = [...micPick.options].some((o) => o.value === current);
    micPick.value = has ? current : "";
    if (!has && inputs.length && inputs.some((d) => d.deviceId && d.label)) {
      window.__jarvisMicId = "";
    }
  } finally {
    delete micPick.dataset.filling;
  }
}

async function useMic(deviceId) {
  window.__jarvisMicId = deviceId || "";
  if (window.jarvis.setMic) {
    try {
      await window.jarvis.setMic(window.__jarvisMicId);
    } catch {
      /* keep the choice in this window */
    }
  }
  if (voiceMode === "always") {
    if (listener) listener.stop();
    listener = null;
    voiceMode = "off";
    await enableEar();
  }
}

async function fillVoices() {
  if (!voicePick || !window.jarvis.voices) return;
  voicePick.dataset.filling = "1";
  try {
    if (window.waitVoices) await window.waitVoices();
    const syn = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
    if (window.jarvis.reportBrowserVoices) {
      await window.jarvis.reportBrowserVoices(syn.map((v) => ({ name: v.name, lang: v.lang })));
    }
    const data = await window.jarvis.voices();
    const groups = {};
    for (const v of data.list || []) {
      const g = v.engine || "otro";
      if (!groups[g]) groups[g] = [];
      groups[g].push(v);
    }
    voicePick.innerHTML = "";
    for (const eng of Object.keys(groups)) {
      const og = document.createElement("optgroup");
      og.label = eng;
      for (const v of groups[eng]) {
        const o = document.createElement("option");
        o.value = (v.engine || "") + "::" + v.id;
        o.textContent = v.label + (v.lang ? " · " + v.lang : "");
        o.dataset.engine = v.engine || "";
        o.dataset.id = v.id;
        o.dataset.label = v.label || v.id;
        o.dataset.lang = v.lang || "";
        o.dataset.gender = v.gender || "";
        og.appendChild(o);
      }
      voicePick.appendChild(og);
    }
    if (data.current && data.current.id) {
      voicePick.value = (data.current.engine || "") + "::" + data.current.id;
    }
  } finally {
    delete voicePick.dataset.filling;
  }
}

async function boot() {
  applyOrb();
  try {
    const s = await window.jarvis.status();
    onlineLabel = s.isWindows ? "EN LÍNEA" : "DEV";
    if (pill) pill.textContent = onlineLabel;
    window.__jarvisIsWindows = Boolean(s.isWindows);
    window.__jarvisSttLang = (s.profile && s.profile.locale) || "es-MX";
    window.__jarvisMicId = (s.profile && s.profile.micDeviceId) || "";
    if (apiKeyState) {
      apiKeyState.textContent = s.hasLlm
        ? "Modelo avanzado: " + (s.llmModel || "gpt-4o-mini") + "."
        : "Sin clave. El modelo avanzado gpt-4o-mini pide OPENAI_API_KEY.";
    }
    const hearBits = [];
    hearBits.push(s.hasLocalStt ? "Oído local en español listo." : "Oído local en español no está en este arranque.");
    hearBits.push(
      s.hasLlm
        ? "Conversación con gpt-4o-mini."
        : "Sin clave OpenAI. La conversación inteligente pide la clave en el panel del engrane. Sin ella no sigo la plática."
    );
    if (s.isWindows && !s.windowsSpanish) hearBits.push("Windows no tiene el reconocedor de español; Jarvis no depende de él.");
    addMsg("jarvis", hearBits.join(" "));
    if (window.waitVoices) await window.waitVoices();
    await fillVoices();
    await fillMics();
    addMsg("jarvis", s.greeting);
    talk(s.greeting).catch(() => {});
  } catch (err) {
    addMsg("jarvis", "No pude iniciar el núcleo: " + err.message);
  }

  listener = window.createListener({
    onFinal: onHeard,
    onPartial: (t, done) => {
      const el = document.getElementById("live-words");
      if (el) el.textContent = done && t ? "Te oí: " + t : t || "";
    },
    onError: onListenError,
    onStatus: (line) => {
      if (!toldNoKey && line) {
        toldNoKey = true;
        addMsg("jarvis", line);
      }
    },
  });
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  enqueueSend(input.value);
});

attachBtn.addEventListener("click", async () => {
  try {
    const picked = await window.jarvis.pickFile();
    if (!picked || picked.cancelled) return;
    if (!picked.ok) {
      addMsg("jarvis", picked.error || "No pude adjuntar eso, Señor.");
      return;
    }
    showAttach(picked);
    addMsg("jarvis", "Adjunto listo: «" + picked.name + "». Envía vacío o di «mira esto».");
  } catch (err) {
    addMsg("jarvis", "No pude abrir el archivo: " + err.message);
  }
});

attachClear.addEventListener("click", () => hideAttach());

if (micPick) {
  micPick.addEventListener("change", async () => {
    if (micPick.dataset.filling) return;
    await useMic(micPick.value || "");
    await fillMics();
  });
}

if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  navigator.mediaDevices.addEventListener("devicechange", () => {
    fillMics().catch(() => {});
  });
}

if (gearBtn && keyPanel) {
  gearBtn.addEventListener("click", () => {
    keyPanel.hidden = !keyPanel.hidden;
    if (!keyPanel.hidden && apiKeyInput) apiKeyInput.focus();
  });
}

if (apiKeyInput && apiKeySave) {
  apiKeyInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      apiKeySave.click();
    }
  });
}

if (apiKeySave) {
  apiKeySave.addEventListener("click", async () => {
    const key = apiKeyInput ? apiKeyInput.value.trim() : "";
    try {
      const saved = await window.jarvis.setApiKey(key);
      if (apiKeyInput) apiKeyInput.value = "";
      if (apiKeyState) {
        apiKeyState.textContent =
          saved && saved.hasLlm ? "Clave guardada en este PC." : "Sin clave. Jarvis sigue en local.";
      }
    } catch (err) {
      if (apiKeyState) apiKeyState.textContent = "No pude guardar la clave.";
    }
  });
}

if (voicePick) {
  voicePick.addEventListener("change", async () => {
    if (voicePick.dataset.filling) return;
    const o = voicePick.selectedOptions[0];
    if (!o || !o.dataset.id) return;
    await window.jarvis.setVoice({
      engine: o.dataset.engine,
      id: o.dataset.id,
      label: o.dataset.label,
      lang: o.dataset.lang,
      gender: o.dataset.gender,
    });
    await talk("Así sueno ahora, Señor. " + o.dataset.label + ".");
  });
}

for (const btn of document.querySelectorAll(".chips button[data-q]")) {
  btn.addEventListener("click", () => enqueueSend(btn.dataset.q));
}

alwaysBtn.addEventListener("click", async () => {
  if (Date.now() < skipEarToggle) return;
  if (voiceMode === "always") {
    earWanted = false;
    voiceMode = "off";
    listener && listener.stop();
    alwaysBtn.classList.remove("on");
    applyOrb();
    return;
  }
  earWanted = true;
  await enableEar();
  try {
    const s = await window.jarvis.status();
    addMsg(
      "jarvis",
      (s.hasLocalStt ? "Oído en español listo. " : "No pude cargar el oído local. ") +
        (s.hasLlm
          ? "Modelo gpt-4o-mini conectado."
          : "Sin clave OpenAI. La conversación inteligente pide la clave en el panel del engrane.")
    );
  } catch {
    /* status is best-effort */
  }
});

if (micHintRetry) {
  micHintRetry.addEventListener("click", async () => {
    earWanted = true;
    hideMicHint();
    await enableEar();
  });
}

pttBtn.addEventListener("mousedown", async (e) => {
  e.preventDefault();
  if (!(await armMic())) return;
  voiceMode = "ptt";
  listener.startPtt();
  applyOrb();
});
pttBtn.addEventListener("mouseup", () => {
  if (voiceMode === "ptt") {
    listener.endPtt();
    voiceMode = "off";
    applyOrb();
  }
});
pttBtn.addEventListener("mouseleave", () => {
  if (voiceMode === "ptt") {
    listener.endPtt();
    voiceMode = "off";
    applyOrb();
  }
});

window.addEventListener("error", (e) => {
  try {
    addMsg("jarvis", "Error en pantalla, Señor: " + ((e && e.message) || "desconocido") + ". El teclado sigue.");
  } catch {
    /* ignore */
  }
});
window.addEventListener("unhandledrejection", (e) => {
  try {
    const r = e && e.reason;
    addMsg("jarvis", "Algo falló, Señor: " + ((r && r.message) || r || "promesa") + ". Escribe otra vez.");
  } catch {
    /* ignore */
  }
});
boot();
window.addEventListener("pointerdown", onUserUnlock, true);
window.addEventListener("keydown", onUserUnlock, true);
window.addEventListener("focus", onUserUnlock);
