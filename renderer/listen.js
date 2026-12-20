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

function SpeechEngine() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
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

function rmsOf(analyser) {
  const buf = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(buf);
  let s = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128;
    s += v * v;
  }
  return Math.sqrt(s / buf.length);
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

function resampleMono(audio, targetRate) {
  const ch0 = audio.getChannelData(0);
  const ch1 = audio.numberOfChannels > 1 ? audio.getChannelData(1) : null;
  const ratio = audio.sampleRate / targetRate;
  const n = Math.max(1, Math.floor(ch0.length / ratio));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const src = Math.min(ch0.length - 1, Math.floor(i * ratio));
    const a = ch0[src] || 0;
    const b = ch1 ? ch1[src] || 0 : a;
    out[i] = (a + b) / 2;
  }
  return out;
}

async function blobToWavBlob(blob) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  try {
    if (ctx.state === "suspended") await ctx.resume();
    const raw = await blob.arrayBuffer();
    const audio = await ctx.decodeAudioData(raw.slice(0));
    const samples = resampleMono(audio, 16000);
    const pad = Math.round(16000 * 0.28);
    const padded = new Float32Array(pad + samples.length + pad);
    padded.set(samples, pad);
    return new Blob([encodeWav(padded, 16000)], { type: "audio/wav" });
  } finally {
    try {
      await ctx.close();
    } catch {
      /* ignore */
    }
  }
}

function createListener({ onFinal, onPartial, onError, onStatus }) {
  let want = false;
  let paused = false;
  let stream = null;
  let ctx = null;
  let rec = null;
  let flushing = false;
  let loop = 0;
  let heardVoice = false;
  let silenceWatch = 0;
  let engine = "";

  function sayStatus(text) {
    if (onStatus) onStatus(text);
  }

  async function transcribeBlob(blob) {
    if (!blob || blob.size < 800 || !window.jarvis.transcribe) {
      return { ok: false, reason: "no-audio" };
    }
    let wav = blob;
    try {
      wav = await blobToWavBlob(blob);
    } catch {
      wav = blob;
    }
    const b64 = await blobToBase64(wav);
    const lang = window.__jarvisSttLang || "es-MX";
    const res = await Promise.race([
      window.jarvis.transcribe(b64, wav.type || "audio/wav", lang),
      new Promise((r) => setTimeout(() => r({ ok: false, reason: "timeout" }), 14000)),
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
      if (!window.__jarvisMicId) throw err;
      return navigator.mediaDevices.getUserMedia({ audio: true });
    }
  }

  function pickMime() {
    const types = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
    for (const t of types) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) return t;
    }
    return "";
  }

  function stopWebkit() {
    try {
      rec && rec.stop();
    } catch {
      /* ignore */
    }
  }

  async function captureLoop() {
    if (!stream) return;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === "suspended") await ctx.resume();
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      let chunks = [];
      let recorder = null;
      let speaking = false;
      let quietSince = 0;
      let peak = 0;
      const mime = pickMime();
      const started = Date.now();

      function startRec() {
        chunks = [];
        recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size) chunks.push(e.data);
        };
        recorder.start(250);
      }

      async function flush() {
        if (flushing || !recorder) return;
        flushing = true;
        const r = recorder;
        recorder = null;
        speaking = false;
        try {
          await new Promise((resolve) => {
            r.onstop = resolve;
            try {
              r.stop();
            } catch {
              resolve();
            }
            setTimeout(resolve, 800);
          });
          const blob = new Blob(chunks, { type: r.mimeType || "audio/webm" });
          chunks = [];
          if (window.__jarvisMuteEar || paused) return;
          if (blob.size > 900) {
            setLive("transcribiendo…");
            const heard = await transcribeBlob(blob);
            if (window.__jarvisMuteEar || paused) return;
            if (heard && heard.ok && heard.text) {
              setLive("Te oí: " + heard.text);
              if (onPartial) onPartial(heard.text, true);
              onFinal(heard.text, { low: Boolean(heard.low) });
            } else {
              setLive("");
              const why = (heard && heard.reason) || "empty";
              if (why === "no-audio") onError("sin-audio");
              else if (why === "no-key") onError("sin-clave");
              else onFinal("", { empty: true, reason: why });
            }
          } else {
            onError("sin-audio");
          }
        } catch (err) {
          onError((err && err.message) || "stt");
        } finally {
          flushing = false;
        }
      }

      const tick = async () => {
        if (!want) return;
        if (window.__jarvisMuteEar || paused) {
          if (recorder) {
            const r = recorder;
            recorder = null;
            speaking = false;
            chunks = [];
            quietSince = 0;
            try {
              r.stop();
            } catch {
              /* drop the take that heard Jarvis */
            }
          }
          loop = setTimeout(tick, 80);
          return;
        }
        const amp = rmsOf(an);
        peak = Math.max(peak, amp);
        if (amp > 0.02) heardVoice = true;
        if (onPartial && speaking) onPartial("…", false);
        if (amp > 0.045) {
          quietSince = 0;
          if (!speaking && !flushing) {
            speaking = true;
            setLive("te oigo…");
            startRec();
          }
        } else if (speaking) {
          quietSince += 80;
          if (quietSince > 1100) await flush();
        }
        if (!heardVoice && Date.now() - started > 5500 && peak < 0.012) {
          heardVoice = true;
          onError("sin-audio");
        }
        loop = setTimeout(tick, 80);
      };
      tick();
    } catch (err) {
      onError((err && err.message) || "mic-loop");
    }
  }

  function startWebkit() {
    const Engine = SpeechEngine();
    if (!Engine) return false;
    rec = new Engine();
    rec.lang = /es/i.test(window.__jarvisSttLang || "") ? "es-MX" : window.__jarvisSttLang || "es-MX";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event) => {
      if (window.__jarvisMuteEar || paused) return;
      let final = "";
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0] && event.results[i][0].transcript;
        if (!piece) continue;
        if (event.results[i].isFinal) final += piece;
        else interim += piece;
      }
      const live = (final || interim).trim();
      if (live) {
        setLive(final ? "Te oí: " + live : live);
        if (onPartial) onPartial(live, Boolean(final));
      }
      if (final.trim()) onFinal(final.trim());
    };
    rec.onerror = (e) => {
      const err = e && e.error;
      if (err !== "no-speech" && err !== "aborted") onError(err || "stt");
    };
    rec.onend = () => {
      if (want && !paused && !window.__jarvisMuteEar) {
        try {
          rec.start();
        } catch {
          /* ignore */
        }
      }
    };
    try {
      rec.start();
      return true;
    } catch {
      return false;
    }
  }

  async function startAlways() {
    want = true;
    paused = false;
    heardVoice = false;
    try {
      stream = await openMic();
    } catch (err) {
      onError((err && err.name) || err.message || "mic");
      return;
    }
    const st = (await window.jarvis.status().catch(() => ({}))) || {};
    if (window.MediaRecorder) {
      engine = st.hasLlm ? "whisper" : "windows";
      setEar(st.hasLlm ? "OÍDO ON · whisper" : "OÍDO ON · windows");
      if (!st.hasLlm) sayStatus("Sin clave OpenAI. Te oigo con Windows, Señor.");
      captureLoop();
      return;
    }
    if (st.isWindows && window.jarvis.windowsListen) {
      engine = "windows-live";
      setEar("OÍDO ON · windows");
      windowsLiveLoop();
      return;
    }
    if (startWebkit()) {
      engine = "chrome";
      setEar("OÍDO ON · chrome");
      return;
    }
    setEar("OÍDO: SIN STT");
    onError("sin-stt");
  }

  async function windowsLiveLoop() {
    while (want && window.jarvis.windowsListen) {
      if (window.__jarvisMuteEar || paused) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
      setLive("te oigo…");
      const res = await Promise.race([
        window.jarvis.windowsListen(8),
        new Promise((r) => setTimeout(() => r({ ok: false, reason: "timeout" }), 12000)),
      ]);
      if (!want) return;
      if (window.__jarvisMuteEar || paused) continue;
      if (res && res.ok && res.text) {
        setLive("Te oí: " + res.text);
        onFinal(String(res.text).trim());
      } else if (res && res.reason && res.reason !== "empty" && res.reason !== "timeout") {
        onError(res.reason);
      }
    }
  }

  function pause() {
    paused = true;
    window.__jarvisMuteEar = true;
    stopWebkit();
  }

  function resume() {
    paused = false;
    window.__jarvisMuteEar = false;
    if (want && engine === "chrome") startWebkit();
  }

  function stop() {
    want = false;
    paused = false;
    clearTimeout(loop);
    clearTimeout(silenceWatch);
    stopWebkit();
    rec = null;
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
    startAlways();
  }

  function endPtt() {
    stop();
  }

  return { supported: true, startAlways, stop, startPtt, endPtt, pause, resume };
}

window.createListener = createListener;
window.speechSupported = () => true;
window.jarvisAudioConstraint = function jarvisAudioConstraint() {
  const id = window.__jarvisMicId || "";
  return id ? { deviceId: { exact: id } } : true;
};
