const { normalize, isJunkStt, looksLikeHello, looksLikeHearing } = require("./intents");

function tokensOf(text) {
  return normalize(text)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function looksLikeChat(raw) {
  const t = normalize(raw)
    .replace(/[¿?¡!.,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return false;
  if (looksLikeHello(raw) || looksLikeHearing(raw)) return true;
  if (
    /^(que haces|como estas|como te va|que tal|como andas|como va todo|how are you|what are you doing|how's it going|whats up|what's up)$/.test(
      t
    )
  ) {
    return true;
  }
  if (
    /(que opinas|que piensas|te gusta|te parece|tu opinion|what do you think|do you like|what's your opinion)/.test(
      t
    )
  ) {
    return true;
  }
  if (
    /^(y (tu|eso|entonces)|entonces|en serio|de verdad|jaja+|jeje+|gracias|vale|ok|okay|me aburro|estoy (bien|mal|cansado|aburrido)|i'?m (bored|fine|tired)|thanks|thank you)\b/.test(
      t
    )
  ) {
    return true;
  }
  if (/^(hola como estas|hey como estas|buenas como estas)$/.test(t)) return true;
  return false;
}

function looksLikeHelp(raw) {
  const t = normalize(raw);
  if (!t) return false;
  if (/\b(busca|buscar|buscame|googlea|investiga|search|look up|google)\b/.test(t)) return true;
  if (/\b(abre|abrir|cierra|cerrar|manda|dile|open|close|send|lanza)\b/.test(t)) return true;
  if (/(que hora|hora es|que fecha|que dia|dime la hora|what time|what day|what date)/.test(t)) {
    return true;
  }
  if (
    /\b(codigo|script|programa|bot|blender|javascript|python|lua)\b/.test(t) &&
    /\b(haz|hazme|escribe|crea|make|write|build)\b/.test(t)
  ) {
    return true;
  }
  if (
    /^(que es|quien es|quien fue|donde (esta|queda)|cuando (es|fue|sale)|cuanto (cuesta|mide|vale)|what is|who is|where is|when is)\b/.test(
      t
    ) &&
    !/^(que es esto|quien es esta|quien es este)/.test(t)
  ) {
    return true;
  }
  if (/(que echan|en la tele|tv |television)/.test(t)) return true;
  return false;
}

function looksLikeNonsense(raw) {
  if (isJunkStt(raw)) return true;
  const tokens = tokensOf(raw);
  if (!tokens.length) return true;
  if (/^(si|no|yes)$/.test(tokens.join(" "))) return false;
  const letters = tokens.join("");
  if (letters.length <= 2) return true;
  const unique = new Set(tokens);
  if (tokens.length >= 4 && unique.size <= 2) return true;
  const englishBabble = new Set([
    "the",
    "a",
    "an",
    "and",
    "to",
    "of",
    "in",
    "on",
    "it",
    "is",
    "i",
    "you",
    "that",
    "this",
    "uh",
    "um",
  ]);
  if (tokens.length >= 3 && tokens.every((tok) => englishBabble.has(tok) || tok.length === 1)) {
    return true;
  }
  return false;
}

function judgeTurn(raw) {
  if (looksLikeNonsense(raw)) return { kind: "junk", need_web: false };
  if (looksLikeChat(raw)) return { kind: "chat", need_web: false };
  if (looksLikeHelp(raw)) {
    const t = normalize(raw);
    const needWeb =
      /\b(busca|buscar|buscame|googlea|investiga|search|look up)\b/.test(t) ||
      /^(que es|quien es|quien fue|donde |cuando |cuanto |what is|who is|where is)/.test(t) ||
      /(que echan|television|en la tele)/.test(t);
    return { kind: "help", need_web: needWeb };
  }
  return { kind: "unsure", need_web: false };
}

function chatFallback(kind, lang, who) {
  const name = who || "Señor";
  if (kind === "unsure") {
    return lang === "en"
      ? `I'm not sure if you want to chat or need help, ${name}. Can you say that again?`
      : `No estoy seguro si quieres charlar o que te ayude, ${name}. ¿Me lo dices otra vez?`;
  }
  if (kind === "chat") {
    return lang === "en" ? `I'm here, ${name}. Tell me more.` : `Aquí estoy, ${name}. Cuéntame más.`;
  }
  return lang === "en"
    ? `I'm here, ${name}. Say more, or type it.`
    : `Sigo aquí, ${name}. Dime más o escribe con calma.`;
}

module.exports = {
  judgeTurn,
  looksLikeChat,
  looksLikeHelp,
  looksLikeNonsense,
  chatFallback,
};
