const fs = require("fs");
const path = require("path");

let api = null;
let modelPtr = null;
let loadError = "";

function candidateRoots() {
  const roots = [];
  if (process.resourcesPath) roots.push(path.join(process.resourcesPath, "vosk"));
  roots.push(path.join(__dirname, "..", "vendor", "vosk"));
  return roots;
}

function findRoot() {
  for (const root of candidateRoots()) {
    const model = path.join(root, "vosk-model-small-es-0.42");
    const lib =
      process.platform === "win32"
        ? path.join(root, "win", "libvosk.dll")
        : path.join(root, "linux", "libvosk.so");
    if (fs.existsSync(model) && fs.existsSync(lib)) return { root, model, lib };
  }
  return null;
}

function loadApi() {
  if (api && modelPtr) return api;
  const found = findRoot();
  if (!found) {
    loadError = "vosk-missing";
    return null;
  }
  try {
    if (process.platform === "win32") {
      const dir = path.join(found.root, "win");
      process.env.PATH = dir + path.delimiter + (process.env.PATH || "");
    }
    const koffi = require("koffi");
    const lib = koffi.load(found.lib);
    const fns = {
      setLog: lib.func("void vosk_set_log_level(int level)"),
      modelNew: lib.func("void *vosk_model_new(const char *path)"),
      recNew: lib.func("void *vosk_recognizer_new(void *model, float sample_rate)"),
      recNewGrm: lib.func("void *vosk_recognizer_new_grm(void *model, float sample_rate, const char *grammar)"),
      recAccept: lib.func("int vosk_recognizer_accept_waveform(void *rec, const uint8_t *data, int length)"),
      recFinal: lib.func("const char *vosk_recognizer_final_result(void *rec)"),
      recFree: lib.func("void vosk_recognizer_free(void *rec)"),
    };
    fns.setLog(-1);
    modelPtr = fns.modelNew(found.model);
    if (!modelPtr) {
      loadError = "vosk-model";
      return null;
    }
    api = fns;
    loadError = "";
    return api;
  } catch (err) {
    loadError = (err && err.message) || "vosk-load";
    api = null;
    modelPtr = null;
    return null;
  }
}

function voskReady() {
  return Boolean(loadApi());
}

function voskStatus() {
  const ready = voskReady();
  return { ready, reason: ready ? "vosk" : loadError || "vosk-missing" };
}

function pcmFromWav(buf) {
  if (!buf || buf.length < 44) return null;
  if (buf.slice(0, 4).toString("ascii") !== "RIFF") return null;
  let offset = 12;
  let sampleRate = 16000;
  let bits = 16;
  let channels = 1;
  let data = null;
  while (offset + 8 <= buf.length) {
    const id = buf.slice(offset, offset + 4).toString("ascii");
    const size = buf.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === "fmt ") {
      channels = buf.readUInt16LE(start + 2);
      sampleRate = buf.readUInt32LE(start + 4);
      bits = buf.readUInt16LE(start + 14);
    } else if (id === "data") {
      data = buf.slice(start, Math.min(buf.length, start + size));
      break;
    }
    offset = start + size + (size % 2);
  }
  if (!data || bits !== 16) return null;
  if (channels === 1) return { pcm: data, sampleRate };
  const frames = Math.floor(data.length / (2 * channels));
  const mono = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += data.readInt16LE((i * channels + c) * 2);
    mono.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sum / channels))), i * 2);
  }
  return { pcm: mono, sampleRate };
}

function resamplePcm16(pcm, fromRate, toRate) {
  if (fromRate === toRate) return pcm;
  const srcSamples = Math.floor(pcm.length / 2);
  const ratio = fromRate / toRate;
  const n = Math.max(1, Math.floor(srcSamples / ratio));
  const out = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const src = Math.min(srcSamples - 1, Math.floor(i * ratio));
    out.writeInt16LE(pcm.readInt16LE(src * 2), i * 2);
  }
  return out;
}

function runRecognizer(fns, rec, pcm) {
  const chunk = 4000;
  for (let i = 0; i < pcm.length; i += chunk) {
    fns.recAccept(rec, pcm.slice(i, Math.min(pcm.length, i + chunk)), Math.min(chunk, pcm.length - i));
  }
  const raw = fns.recFinal(rec) || "{}";
  try {
    return String(JSON.parse(raw).text || "")
      .replace(/\[unk\]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    return "";
  }
}

function maybeHello(fns, pcm, text) {
  const seconds = pcm.length / 2 / 16000;
  const short = seconds > 0.18 && seconds < 1.8;
  const bare = String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim();
  if (!short) return text;
  if (/^(hola|hello|ola|sola|ora|jola)$/.test(bare) || !bare) {
    const rec = fns.recNewGrm(
      modelPtr,
      16000,
      JSON.stringify(["hola", "hola señor", "hello", "ola", "[unk]"])
    );
    if (!rec) return text || "hola";
    try {
      const heard = runRecognizer(fns, rec, pcm);
      if (/\bhola\b/.test(heard) || heard === "hello" || heard === "ola") return heard.includes("señor") ? "hola señor" : "hola";
    } finally {
      try {
        fns.recFree(rec);
      } catch {
        /* ignore */
      }
    }
  }
  return text;
}

function voskTranscribeWav(input) {
  const fns = loadApi();
  if (!fns || !modelPtr) return { ok: false, reason: loadError || "vosk-missing", text: "" };
  const buf = Buffer.isBuffer(input) ? input : fs.readFileSync(input);
  const parsed = pcmFromWav(buf);
  if (!parsed) return { ok: false, reason: "bad-audio", text: "" };
  const pcm = resamplePcm16(parsed.pcm, parsed.sampleRate, 16000);
  const rec = fns.recNew(modelPtr, 16000);
  if (!rec) return { ok: false, reason: "vosk-rec", text: "" };
  try {
    let text = runRecognizer(fns, rec, pcm);
    text = maybeHello(fns, pcm, text);
    return { ok: Boolean(text), text, language: "es", reason: text ? "vosk" : "empty" };
  } finally {
    try {
      fns.recFree(rec);
    } catch {
      /* ignore */
    }
  }
}

module.exports = { voskReady, voskStatus, voskTranscribeWav, pcmFromWav };
