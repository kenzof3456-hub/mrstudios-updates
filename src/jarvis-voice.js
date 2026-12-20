/** Legal style-match for Iron Man J.A.R.V.I.S. — no actor cloning. */

const CLIP = {
  url: "https://www.youtube.com/watch?v=uneoc9zZan0",
  title: "Audio de Jarvis(despertador de cada) mañana parte 3",
  channel: "THExMISIOxYT",
  note:
    "Fan Spanish morning-alarm in the J.A.R.V.I.S. character (Iron Man). Not a license to clone Paul Bettany or the film mix.",
};

/**
 * Default stack (first that works):
 * 1. Microsoft Edge neural es-ES-AlvaroNeural — refined Castilian male (Spanish analogue of the butler).
 * 2. Other Spanish Edge voices (Jorge, Pablo).
 * 3. OpenAI fable speaking Spanish text.
 * 4. Windows SAPI Spanish male (Álvaro / Jorge / Pablo).
 * 5. Chromium speechSynthesis Spanish male.
 */
const JARVIS_TTS = {
  edgeVoices: ["es-ES-AlvaroNeural", "es-MX-JorgeNeural", "es-ES-PabloNeural"],
  edgeRate: "-8%",
  edgePitch: "-6%",
  openaiVoice: "fable",
  openaiModel: "tts-1",
  openaiSpeed: 0.97,
  browserLang: "es-ES",
  browserRate: 0.96,
  browserPitch: 0.9,
};

const BROWSER_VOICE_PREFER = [
  /alvaro/i,
  /jorge/i,
  /pablo/i,
  /diego/i,
  /raul/i,
  /sabina/i,
];

const BROWSER_VOICE_SKIP = [
  /helena|sabina|elvira|monica|laura|pilar|paulina|zira|hazel|susan|sabina|nova|shimmer/i,
];

function rankBrowserVoice(voices) {
  const list = Array.isArray(voices) ? voices : [];
  const scored = list
    .filter((v) => !BROWSER_VOICE_SKIP.some((re) => re.test(v.name || "")))
    .map((v) => {
      let score = 0;
      const blob = `${v.name || ""} ${v.lang || ""}`;
      if (/^es(-|_)ES/i.test(v.lang)) score += 12;
      if (/^es/i.test(v.lang)) score += 10;
      if (/^en/i.test(v.lang)) score -= 20;
      if (BROWSER_VOICE_PREFER.some((re) => re.test(blob))) score += 10;
      if (/male/i.test(v.name)) score += 2;
      return { v, score };
    })
    .sort((a, b) => b.score - a.score);
  return scored[0] ? scored[0].v : list[0] || null;
}

module.exports = {
  CLIP,
  JARVIS_TTS,
  BROWSER_VOICE_PREFER,
  rankBrowserVoice,
};
