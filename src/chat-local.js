const { normalize } = require("./intents");

const JOKES = [
  "Va uno corto, Señor: ¿qué le dice un cable a otro? No pierdas la conexión. ¿Se lo cuento a alguien más o seguimos?",
  "Ahí le va, Señor: un programador entra a un bar y pide uno, luego cero, luego uno otra vez. ¿Quiere otro o cambiamos de tema?",
  "Uno suave, Señor: el Wi-Fi y yo tenemos algo en común, a veces fallamos, pero aquí sigo. ¿Le late otro chiste o platicamos de otra cosa?",
];

const STORIES = [
  "Le cuento una breve, Señor. Un hombre cruzaba el pueblo cada mañana saludando a todos, y un día alguien le contestó de verdad. Desde entonces el saludo ya no era trámite: era conversación. ¿Quiere que la alargue o prefiere otra?",
  "Va una historia corta, Señor. Había un faro que no gritaba; solo se quedaba encendido. Los barcos no le aplaudían, pero llegaban. A veces con estar, alcanza. ¿Seguimos por ahí?",
];

function lastAssistant(history) {
  return [...(history || [])].reverse().find((m) => m && m.role === "assistant");
}

function topicBits(text) {
  return String(text || "")
    .replace(/[¿?¡!.,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function localChat(text, history, who) {
  const name = who || "Señor";
  const raw = String(text || "").trim();
  const t = normalize(raw)
    .replace(/[¿?¡!.,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const prev = lastAssistant(history);
  const prevText = prev && prev.content ? String(prev.content) : "";

  if (/^(como estas|como te va|que tal|como andas|como va todo|how are you|how's it going|whats up|what's up)$/.test(t)) {
    return `Estoy bien, ${name}, aquí con usted y de buenas. ¿Cómo le fue hoy?`;
  }
  if (/^(que haces|what are you doing|que andas haciendo)$/.test(t)) {
    return `Aquí, platicando con usted, ${name}. Lo escucho. ¿Qué trae en mente?`;
  }
  if (/(chiste|broma|hazme reir|cuentame un chiste|joke)/.test(t)) {
    return JOKES[Math.floor(Math.random() * JOKES.length)];
  }
  if (/(cuento|historia|cuentame algo|relato|story)/.test(t)) {
    return STORIES[Math.floor(Math.random() * STORIES.length)];
  }
  if (/(que opinas|que piensas|te parece|tu opinion)/.test(t)) {
    return `Le soy franco, ${name}: me interesa lo que usted piensa primero. Yo lo veo con calma, sin prisa. ¿Qué es lo que más le pesa de eso?`;
  }
  if (/^(gracias|muchas gracias|thanks|thank you)$/.test(t)) {
    return `Con gusto, ${name}. Aquí sigo.`;
  }
  if (/^(estoy (bien|mal|cansado|aburrido|contento)|me aburro)$/.test(t)) {
    if (/cansado|mal|aburrido/.test(t)) {
      return `Lo siento, ${name}. Si quiere, lo platicamos sin prisa. ¿Qué fue lo que más le cansó?`;
    }
    return `Me da gusto oírlo, ${name}. ¿Qué le alegró el día?`;
  }
  if (/^(y tu|y eso|entonces|en serio|de verdad|jaja+|jeje+)$/.test(t) && prevText) {
    return `Sigo en la misma plática, ${name}. Lo que me dijo antes no se me olvidó. ¿Quiere que lo veamos por otro lado?`;
  }

  const bit = topicBits(raw);
  if (!bit) {
    return `Aquí estoy, ${name}. Dígame con calma, que lo escucho.`;
  }
  if (/\?$/.test(raw) || /^(que|como|cuando|donde|quien|por que|porque)\b/.test(t)) {
    return `Buena pregunta, ${name}. Lo pienso con usted: no le voy a soltar una frase hecha. ¿Me da un poco más de contexto para contestarle bien?`;
  }
  return `Lo escucho, ${name}. Eso que me cuenta importa, y no lo dejo en el aire. Siga, que aquí estoy para platicarlo.`;
}

function looksLikeEcho(reply, userText) {
  const a = normalize(reply).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const b = normalize(userText).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!a || !b) return false;
  if (a === b) return true;
  if (b.length >= 8 && a.includes(b) && a.length <= b.length + 24) return true;
  return false;
}

module.exports = { localChat, looksLikeEcho };
