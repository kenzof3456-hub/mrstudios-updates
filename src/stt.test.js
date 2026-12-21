const assert = require("assert");
const { whisperTranscribe, windowsDictation, windowsTranscribeFile, spanishFirstCultures, whisperLanguageIsSpanish } = require("./stt");
const { voskReady, voskTranscribeWav } = require("./vosk-stt");
const { looksLikeHello } = require("./intents");
const { handleTurn } = require("./brain");
const { loadProfile } = require("./profile");
const { createMemory } = require("./memory");
const os = require("os");
const fs = require("fs");
const path = require("path");
const { withTimeout } = require("./timeout");

assert.strictEqual(typeof whisperTranscribe, "function");
assert.strictEqual(typeof windowsDictation, "function");
assert.strictEqual(typeof windowsTranscribeFile, "function");
assert.deepStrictEqual(spanishFirstCultures("en"), ["es-MX", "es-ES"]);
assert.strictEqual(whisperLanguageIsSpanish({ language: "spanish" }), true);
assert.strictEqual(whisperLanguageIsSpanish({ language: "english" }), false);
const sttSrc = fs.readFileSync(path.join(__dirname, "stt.js"), "utf8");
assert.doesNotMatch(sttSrc, /en-US|greetingGrammarPs|hello jarvis/);
assert.match(sttSrc, /name="language"/);
assert.match(sttSrc, /const lang = "es"/);

(async () => {
  const empty = await whisperTranscribe({ apiKey: "", audio: "" });
  assert.strictEqual(empty.ok, false);
  const win = await windowsDictation(3);
  assert.strictEqual(win.ok, false);
  assert.strictEqual(win.reason, "not-windows");
  const wav = await windowsTranscribeFile("/tmp/none.wav", "es");
  assert.strictEqual(wav.ok, false);
  assert.strictEqual(wav.reason, "not-windows");
  const v = await withTimeout(new Promise(() => {}), 30, "to");
  assert.strictEqual(v, "to");
  assert.strictEqual(looksLikeHello("hola"), true);
  assert.strictEqual(looksLikeHello("sola"), true);
  if (voskReady() && fs.existsSync("/tmp/jarvis-vendor/nat/hola16.wav")) {
    const heard = voskTranscribeWav("/tmp/jarvis-vendor/nat/hola16.wav");
    assert.strictEqual(heard.ok, true);
    assert.match(heard.text, /hola/i);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-hola-"));
    const turn = await handleTurn({
      text: heard.text,
      history: [],
      profile: loadProfile(dir),
      llm: { apiKey: "" },
      memory: createMemory(path.join(dir, "memory.json")),
    });
    assert.strictEqual(turn.reply, "Hola, Señor.");
  }
  console.log("stt ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
