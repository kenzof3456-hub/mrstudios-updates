const https = require("https");
const { URL } = require("url");
const { execFile } = require("child_process");

function whisperConfidence(json) {
  const segs = json && Array.isArray(json.segments) ? json.segments : [];
  let logsum = 0;
  let n = 0;
  for (const s of segs) {
    if (s && typeof s.avg_logprob === "number") {
      logsum += s.avg_logprob;
      n += 1;
    }
  }
  return n ? logsum / n : null;
}

function whisperLow(json) {
  const segs = json && Array.isArray(json.segments) ? json.segments : [];
  if (!segs.length) return false;
  let noSpeech = 0;
  for (const s of segs) {
    if (s && typeof s.no_speech_prob === "number") noSpeech = Math.max(noSpeech, s.no_speech_prob);
  }
  const avg = whisperConfidence(json);
  if (noSpeech >= 0.6) return true;
  if (avg != null && avg <= -1.05) return true;
  return false;
}

function whisperLanguageIsSpanish(json) {
  const lang = String((json && json.language) || "")
    .trim()
    .toLowerCase();
  if (!lang) return true;
  return lang === "es" || lang === "spanish" || lang.startsWith("es-");
}

function whisperTranscribe({ apiKey, baseUrl, audio, mime, filename }) {
  if (!apiKey || !audio || !audio.length) {
    return Promise.resolve({ ok: false, reason: "no-audio" });
  }
  const root = (baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
  const url = new URL(`${root}/audio/transcriptions`);
  const buf = Buffer.isBuffer(audio) ? audio : Buffer.from(audio, "base64");
  const name = filename || "speech.wav";
  const type = mime || "audio/wav";
  const boundary = "----jarvisStt" + Date.now().toString(16);
  const lang = "es";
  const prompt = "Transcripción literal en español. No traduzcas. No inventes palabras.";
  const head =
    `--${boundary}\r\nContent-Disposition: form-data; name="model"\r\n\r\nwhisper-1\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="language"\r\n\r\n${lang}\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="prompt"\r\n\r\n${prompt}\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="response_format"\r\n\r\nverbose_json\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;
  const body = Buffer.concat([Buffer.from(head, "utf8"), buf, Buffer.from(tail, "utf8")]);

  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Content-Length": body.length,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          if (!res.statusCode || res.statusCode >= 400) {
            resolve({ ok: false, reason: `whisper HTTP ${res.statusCode}` });
            return;
          }
          try {
            const json = JSON.parse(raw);
            const text = String(json.text || "").trim();
            if (!whisperLanguageIsSpanish(json)) {
              resolve({ ok: false, reason: "not-spanish", text: "" });
              return;
            }
            const low = whisperLow(json);
            resolve({
              ok: Boolean(text),
              text,
              low,
              language: "es",
              confidence: whisperConfidence(json),
              reason: text ? "whisper" : "empty",
            });
          } catch {
            resolve({ ok: false, reason: "whisper-parse" });
          }
        });
      }
    );
    req.on("error", (err) => resolve({ ok: false, reason: err.message }));
    req.setTimeout(12000, () => {
      req.destroy();
      resolve({ ok: false, reason: "whisper-timeout" });
    });
    req.write(body);
    req.end();
  });
}

function spanishFirstCultures(_language) {
  return ["es-MX", "es-ES"];
}

function runWindowsSpeech(script, timeoutMs) {
  if (process.platform !== "win32") {
    return Promise.resolve({ ok: false, reason: "not-windows" });
  }
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
      { windowsHide: true, timeout: timeoutMs },
      (err, stdout) => {
        if (err) {
          resolve({ ok: false, reason: err.message });
          return;
        }
        const text = String(stdout || "").trim();
        resolve({ ok: Boolean(text), text, language: "es", reason: text ? "windows" : "empty" });
      }
    );
  });
}

function windowsDictation(seconds = 8, _language = "es") {
  const wait = Math.max(3, Math.min(20, Number(seconds) || 8));
  const cultures = spanishFirstCultures()
    .map((c) => `'${c}'`)
    .join(",");
  const script = `
Add-Type -AssemblyName System.Speech
$eng = $null
foreach ($c in @(${cultures})) {
  try {
    $eng = New-Object System.Speech.Recognition.SpeechRecognitionEngine ([Globalization.CultureInfo]::GetCultureInfo($c))
    $eng.SetInputToDefaultAudioDevice()
    $eng.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
    break
  } catch { $eng = $null }
}
if (-not $eng) { '' ; exit 0 }
$r = $eng.Recognize([TimeSpan]::FromSeconds(${wait}))
if ($r -and $r.Text) { $r.Text } else { '' }
`;
  return runWindowsSpeech(script, (wait + 8) * 1000);
}

function windowsEngineOpenPs(safe, cultures) {
  return `
Add-Type -AssemblyName System.Speech
if (-not (Test-Path -LiteralPath '${safe}')) { '' ; exit 0 }
$eng = $null
foreach ($c in @(${cultures})) {
  try {
    $eng = New-Object System.Speech.Recognition.SpeechRecognitionEngine ([Globalization.CultureInfo]::GetCultureInfo($c))
    $eng.SetInputToWaveFile('${safe}')
    break
  } catch { $eng = $null }
}
if (-not $eng) { '' ; exit 0 }
`;
}

function windowsSpeechStatus() {
  if (process.platform !== "win32") {
    return Promise.resolve({ ok: false, spanish: false, cultures: [], reason: "not-windows" });
  }
  const script = `
Add-Type -AssemblyName System.Speech
$names = @()
try {
  foreach ($r in [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()) {
    $names += $r.Culture.Name
  }
} catch {}
($names -join ',')
`;
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
      { windowsHide: true, timeout: 8000 },
      (err, stdout) => {
        if (err) {
          resolve({ ok: false, spanish: false, cultures: [], reason: err.message });
          return;
        }
        const cultures = String(stdout || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const spanish = cultures.some((c) => /^es\b/i.test(c) || /^es-/i.test(c));
        resolve({ ok: true, spanish, cultures, reason: spanish ? "windows-es" : "no-spanish-speech" });
      }
    );
  });
}

function windowsTranscribeFile(filePath, _language = "es") {
  if (!filePath) return Promise.resolve({ ok: false, reason: "no-audio" });
  const safe = String(filePath).replace(/'/g, "''");
  const cultures = spanishFirstCultures()
    .map((c) => `'${c}'`)
    .join(",");
  const dictation = `
${windowsEngineOpenPs(safe, cultures)}
$eng.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
$parts = New-Object System.Collections.Generic.List[string]
while ($true) {
  $r = $eng.Recognize()
  if (-not $r) { break }
  if ($r.Text) { [void]$parts.Add($r.Text) }
}
($parts -join ' ').Trim()
`;
  return runWindowsSpeech(dictation, 16000);
}

module.exports = {
  whisperTranscribe,
  windowsDictation,
  windowsTranscribeFile,
  windowsSpeechStatus,
  whisperLow,
  whisperConfidence,
  whisperLanguageIsSpanish,
  spanishFirstCultures,
};
