const { EDGE_VOICES } = require("./voices");

function nrm(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

const NAMES = {
  es: "Spanish",
  en: "English",
  pt: "Portuguese",
  fr: "French",
  de: "German",
  it: "Italian",
  ja: "Japanese",
  zh: "Chinese",
  ko: "Korean",
};

const LOCALES = {
  es: "es-MX",
  en: "en-GB",
  pt: "pt-BR",
  fr: "fr-FR",
  de: "de-DE",
  it: "it-IT",
  ja: "ja-JP",
  zh: "zh-CN",
  ko: "ko-KR",
};

const LEX = {
  en: "the and you what is are this that have for with please open close remember forget time who how why can will just about from they your where when does did was were",
  es: "que los las una por para con una este esta abre cierra recuerda olvida hora quien como estas estoy tambien pero porque haces hago estas buenos dias tardes noches",
  pt: "nao uma para voce com esta isso obrigado abrir fechar hora quem como",
  fr: "est une des les pas vous avec pour merci ouvre ferme heure qui comment",
  de: "und nicht ich das die der ist bitte öffnen schließen uhr wer wie",
  it: "che non una per con questo grazie apri chiudi ora chi come",
};

function lexSet(code) {
  return new Set(LEX[code].split(/\s+/));
}

const SETS = Object.fromEntries(Object.keys(LEX).map((k) => [k, lexSet(k)]));

function detectLanguage(text, fallback = "es") {
  const raw = String(text || "").trim();
  if (!raw) return fallback || "es";
  const greet = nrm(raw).replace(/[.!?]+$/g, "").trim();
  if (/^(jarvis\s+)?(hello|hi)(\s+jarvis)?$/.test(greet)) return "en";
  if (/^(jarvis\s+)?hola(\s+jarvis)?$/.test(greet)) return "es";
  if (/[\u3040-\u30ff]/.test(raw)) return "ja";
  if (/[\uac00-\ud7af]/.test(raw)) return "ko";
  if (/[\u4e00-\u9fff]/.test(raw)) return "zh";

  const tokens = nrm(raw)
    .split(/[^a-z]+/)
    .filter((w) => w.length > 1);
  const scores = { es: 0, en: 0, pt: 0, fr: 0, de: 0, it: 0 };
  if (/[áéíóúñ¿¡]/i.test(raw)) scores.es += 4;
  if (/[ãõç]/i.test(raw)) scores.pt += 4;
  if (/[àâêëïùœç]/i.test(raw)) scores.fr += 3;
  if (/[äöüß]/i.test(raw)) scores.de += 4;

  for (const w of tokens) {
    for (const code of Object.keys(SETS)) {
      if (SETS[code].has(w)) scores[code] += 2;
    }
  }

  let best = fallback || "es";
  let bestN = 0;
  for (const [code, n] of Object.entries(scores)) {
    if (n > bestN) {
      bestN = n;
      best = code;
    }
  }
  if (bestN < 2) return fallback || "es";
  const enFiller = new Set(["the", "a", "an", "and", "to", "of", "in", "on", "it", "is", "i", "you"]);
  if (best === "en" && tokens.length && tokens.every((w) => enFiller.has(w))) return fallback || "es";
  if (best === "en" && scores.en < 4 && scores.es >= 2) return "es";
  if (best === "en" && scores.en < 4 && (fallback || "es") === "es") return "es";
  return best;
}

function isClearUtterance(text) {
  const raw = String(text || "").trim();
  if (!raw) return false;
  const greet = nrm(raw).replace(/[.!?]+$/g, "").trim();
  if (/^(jarvis\s+)?(hello|hi|hola)(\s+jarvis)?$/.test(greet)) return true;
  if (/[áéíóúñ¿¡]/i.test(raw)) return true;
  const tokens = nrm(raw)
    .split(/[^a-z]+/)
    .filter((w) => w.length > 1);
  if (tokens.length < 2 && raw.length < 8) return false;
  let hits = 0;
  for (const w of tokens) {
    if (SETS.es.has(w) || SETS.en.has(w)) hits += 1;
  }
  return hits >= 1 || tokens.length >= 3;
}

function localeFor(code) {
  return LOCALES[code] || LOCALES.es;
}

function languageName(code) {
  return NAMES[code] || NAMES.es;
}

function voiceLangMatches(voice, lang) {
  if (!voice) return false;
  if (voice.engine === "openai") return true;
  const vl = String(voice.lang || voice.id || "").toLowerCase();
  return vl.startsWith(String(lang || "").toLowerCase());
}

function defaultVoiceForLang(_lang, gender) {
  const g = gender === "female" ? "female" : "male";
  const hit =
    EDGE_VOICES.find((v) => v.lang.toLowerCase().startsWith("es") && v.gender === g) ||
    EDGE_VOICES.find((v) => v.lang.toLowerCase().startsWith("es"));
  if (hit) return { ...hit };
  return {
    engine: "edge",
    id: "es-ES-AlvaroNeural",
    label: "Álvaro · es-ES",
    lang: "es-ES",
    gender: "male",
  };
}

function isSpanishVoice(voice) {
  if (!voice) return false;
  if (voice.engine === "openai") return true;
  const blob = `${voice.lang || ""} ${voice.id || ""} ${voice.label || ""}`.toLowerCase();
  if (/\ben(-|_)|english|en-gb|en-us/.test(blob) && !/\bes(-|_)|spanish|español/.test(blob)) return false;
  return /^es/i.test(String(voice.lang || voice.id || "")) || /spanish|español|alvaro|álvaro|jorge|pablo|helena|sabina|dalia|elena/.test(blob);
}

function ttsVoiceFor(profile) {
  const choice = (profile && profile.voice) || defaultVoiceForLang("es", "male");
  if (choice.engine === "openai") return choice;
  if (isSpanishVoice(choice)) return choice;
  return defaultVoiceForLang("es", choice.gender);
}

/** Canned copy is always Spanish. English matching is off. */
function tx(_lang, es, _en) {
  return es;
}

function lockedLanguage() {
  return "es";
}

module.exports = {
  detectLanguage,
  isClearUtterance,
  localeFor,
  languageName,
  voiceLangMatches,
  defaultVoiceForLang,
  ttsVoiceFor,
  isSpanishVoice,
  tx,
  lockedLanguage,
};
