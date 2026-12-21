function setEar(text) {
  const el = document.getElementById("ear");
  if (el) el.textContent = text;
}

function setLive(text) {
  const el = document.getElementById("live-words");
  if (el) el.textContent = text || "";
  const cap = document.getElementById("caption");
  if (cap && text) cap.textContent = text;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || "");
      const i = s.indexOf(",");
      resolve(i >= 0 ? s.slice(i + 1) : s);
    };
    reader.onerror = () => reject(new Error("read-audio"));
    reader.readAsDataURL(blob);
  });
}

function encodeWav(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let o = 44;
  for (let i = 0; i < samples.length; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

function resampleMono(input, fromRate, targetRate) {
  const ratio = fromRate / targetRate;
  const n = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const src = Math.min(input.length - 1, Math.floor(i * ratio));
    out[i] = input[src] || 0;
  }
  return out;
}

function mergeFloat(chunks) {
  let n = 0;
  for (const c of chunks) n += c.length;
  const out = new Float32Array(n);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

function rmsOf(buf) {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / Math.max(1, buf.length));
}

function createListener({ onFinal, onPartial, onError, onStatus }) {
  let want = false;
  let paused = false;
  let stream = null;
  let ctx = null;
  let proc = null;
  let engine = "";
  let running = false;
  let deviceLabel = "";

  function sayStatus(text) {
    if (onStatus) onStatus(text);
  }

  async function transcribeWav(blob) {
    if (!blob || blob.size < 800 || !window.jarvis.transcribe) {
      return { ok: false, reason: "no-audio" };
    }
    const b64 = await blobToBase64(blob);
    const res = await Promise.race([
      window.jarvis.transcribe(b64, "audio/wav", "es-MX"),
      new Promise((r) => setTimeout(() => r({ ok: false, reason: "timeout" }), 16000)),
    ]);
    return res || { ok: false, reason: "empty" };
  }

  function audioConstraint() {
    const id = window.__jarvisMicId || "";
    return id ? { deviceId: { exact: id } } : true;
  }

  async function openMic() {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: audioConstraint() });
    } catch (err) {
      const id = window.__jarvisMicId || "";
      if (id && err && (err.name === "OverconstrainedError" || err.name === "NotFoundError")) {
        return navigator.mediaDevices.getUserMedia({ audio: { deviceId: { ideal: id } } });
      }
      throw err;
    }
  }

  async function captureLoop() {
    if (!stream) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    proc = ctx.createScriptProcessor(4096, 1, 1);
    src.connect(proc);
    proc.connect(mute);
    mute.connect(ctx.destination);

    let speaking = false;
    let quietMs = 0;
    let voicedMs = 0;
    let peak = 0;
    let noise = 0.008;
    let chunks = [];
    let flushing = false;
    const started = Date.now();
    let heardVoice = false;
    let warnedSilent = false;

    function bargeOpen() {
      return Boolean(window.__jarvisBargeIn);
    }

    function earClosed() {
      if (bargeOpen()) return false;
      return Boolean(window.__jarvisMuteEar || paused);
    }

    async function flush() {
      if (flushing) return;
      flushing = true;
      speaking = false;
      const take = chunks;
      chunks = [];
      quietMs = 0;
      voicedMs = 0;
      const barging = bargeOpen();
      try {
        if (earClosed()) return;
        const merged = mergeFloat(take);
        if (merged.length < ctx.sampleRate * 0.18) return;
        const samples = resampleMono(merged, ctx.sampleRate, 16000);
        const pad = Math.round(16000 * 0.28);
        const padded = new Float32Array(pad + samples.length + pad);
        padded.set(samples, pad);
        const blob = new Blob([encodeWav(padded, 16000)], { type: "audio/wav" });
        if (!barging) setLive("transcribiendo…");
        const heard = await transcribeWav(blob);
        if (earClosed()) return;
        if (heard && heard.ok && heard.text) {
          if (!barging) {
            setLive("Te oí: " + heard.text);
            if (onPartial) onPartial(heard.text, true);
          }
          onFinal(heard.text, { low: Boolean(heard.low), barge: barging });
        } else if (!barging) {
          setLive("");
          const why = (heard && heard.reason) || "empty";
          if (why === "no-audio") onError("sin-audio");
          else if (why === "no-key") onError("sin-clave");
          else onFinal("", { empty: true, unclear: true, reason: why });
        }
      } catch (err) {
        if (!barging) onError((err && err.message) || "stt");
      } finally {
        flushing = false;
      }
    }

    proc.onaudioprocess = (ev) => {
      if (!want) return;
      const input = ev.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      if (earClosed()) {
        speaking = false;
        chunks = [];
        quietMs = 0;
        voicedMs = 0;
        return;
      }
      const barging = bargeOpen();
      const amp = rmsOf(copy);
      peak = Math.max(peak, amp);
      if (!speaking) noise = noise * 0.95 + amp * 0.05;
      const threshold = barging ? Math.max(0.03, noise * 3.4) : Math.max(0.012, noise * 2.3);
      const frameMs = (copy.length / ctx.sampleRate) * 1000;
      if (amp > threshold) {
        heardVoice = true;
        quietMs = 0;
        voicedMs += frameMs;
        if (!speaking && !flushing) {
          speaking = true;
          chunks = [];
          if (!barging) setLive("te oigo…");
        }
        if (speaking) chunks.push(copy);
      } else if (speaking) {
        chunks.push(copy);
        quietMs += frameMs;
        if (quietMs > (barging ? 420 : 900) && voicedMs > 160) flush();
        if (voicedMs > 12000) flush();
      }
      if (!heardVoice && !warnedSilent && Date.now() - started > 5500 && peak < 0.01) {
        warnedSilent = true;
        onError("sin-audio");
      }
    };
  }

  async function startAlways() {
    want = true;
    paused = false;
    running = false;
    try {
      stream = await openMic();
    } catch (err) {
      onError((err && err.name) || err.message || "mic");
      return false;
    }
    const track = stream.getAudioTracks()[0];
    deviceLabel = (track && track.label) || "micrófono";
    const st = (await window.jarvis.status().catch(() => ({}))) || {};
    engine = st.hasLlm ? "whisper" : st.hasLocalStt ? "español" : "windows";
    setEar("OÍDO ON · " + engine);
    const bits = [];
    bits.push("Micrófono abierto: " + deviceLabel + ".");
    if (st.hasLocalStt) bits.push("Oído en español listo, sin clave.");
    else if (st.windowsSpanish) bits.push("Uso el reconocimiento de voz en español de Windows.");
    else bits.push("No encontré el oído local en español.");
    if (st.hasLlm) bits.push("Modelo avanzado conectado.");
    else bits.push("Sin clave OpenAI. La conversación inteligente pide la clave en el panel del engrane. Sin ella no sigo la plática.");
    sayStatus(bits.join(" "));
    try {
      await captureLoop();
      running = true;
      return true;
    } catch (err) {
      onError((err && err.message) || "mic-loop");
      return false;
    }
  }

  function pause() {
    paused = true;
    window.__jarvisMuteEar = true;
  }

  function resume() {
    paused = false;
    window.__jarvisMuteEar = false;
  }

  function stop() {
    want = false;
    paused = false;
    running = false;
    if (proc) {
      try {
        proc.disconnect();
      } catch {
        /* ignore */
      }
      proc.onaudioprocess = null;
      proc = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    if (ctx) {
      try {
        ctx.close();
      } catch {
        /* ignore */
      }
      ctx = null;
    }
    setEar("OÍDO: OFF");
    setLive("");
  }

  function startPtt() {
    return startAlways();
  }

  function endPtt() {
    stop();
  }

  function isRunning() {
    return Boolean(want && running && stream);
  }

  return { supported: true, startAlways, stop, startPtt, endPtt, pause, resume, isRunning, deviceLabel: () => deviceLabel };
}

window.createListener = createListener;
window.speechSupported = () => true;
window.jarvisAudioConstraint = function jarvisAudioConstraint() {
  const id = window.__jarvisMicId || "";
  return id ? { deviceId: { exact: id } } : true;
};
