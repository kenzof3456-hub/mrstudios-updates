const assert = require("assert");
const os = require("os");
const path = require("path");
const fs = require("fs");
const { createMemory } = require("./memory");
const { createMessenger } = require("./messenger");
const { handleTurn } = require("./brain");
const { loadProfile } = require("./profile");
const { detectIntent } = require("./intents");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-msg-"));
const memory = createMemory(path.join(dir, "memory.json"));
const messenger = createMessenger({ memory });
const profile = loadProfile(dir);
const llm = { apiKey: "", baseUrl: "", model: "" };

(async () => {
  const ask = await messenger.handleTurnText(
    "dile a Pedro que llegué",
    detectIntent("dile a Pedro que llegué")
  );
  assert.match(ask, /WhatsApp|Discord|Telegram|SMS|correo/i);
  assert.ok(!/Hecho/i.test(ask));

  const remembered = await messenger.handleTurnText("WhatsApp", detectIntent("WhatsApp"));
  assert.match(remembered, /Señor, ¿quiere que se lo envíe por WhatsApp/i);
  assert.match(remembered, /Pedro/i);
  assert.ok(!/Hecho/i.test(remembered));
  assert.ok(memory.list().some((f) => /whatsapp/i.test(f.text) && /pedro/i.test(f.text)));
  const sentPedro = await messenger.handleTurnText("sí", detectIntent("sí"));
  assert.match(sentPedro, /Pedro/i);
  assert.match(sentPedro, /lleg/i);

  memory.add("usa WhatsApp para mamá");
  const m2 = createMessenger({ memory });
  const direct = await m2.handleTurnText(
    "manda un mensaje a mamá por WhatsApp que ya voy",
    detectIntent("manda un mensaje a mamá por WhatsApp que ya voy")
  );
  assert.match(direct, /Señor, ¿quiere que se lo envíe por WhatsApp/i);
  assert.ok(!/Hecho/i.test(direct));
  const noSend = await m2.handleTurnText("no", detectIntent("no"));
  assert.match(noSend, /Cancelado|No envié/i);

  const refuse = await m2.handleTurnText(
    "manda un mensaje a",
    detectIntent("manda un mensaje a")
  );
  assert.match(refuse, /destinatario|quién|quien/i);

  const turn = await handleTurn({
    text: "Jarvis, dile a Ana que llegué por Discord",
    history: [],
    profile,
    llm,
    memory,
    messenger: createMessenger({ memory }),
  });
  assert.strictEqual(turn.intent, "send_message");
  assert.match(turn.reply, /Señor, ¿quiere que se lo envíe por Discord/i);
  assert.match(turn.reply, /Ana/i);
  assert.ok(turn.awaitConfirm);

  console.log("messenger ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
