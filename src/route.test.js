const assert = require("assert");
const { judgeTurn, looksLikeChat, looksLikeHelp, looksLikeNonsense } = require("./route");

assert.strictEqual(looksLikeChat("qué haces"), true);
assert.strictEqual(looksLikeChat("cómo estás"), true);
assert.strictEqual(looksLikeChat("y tú qué opinas"), true);
assert.strictEqual(looksLikeChat("qué es Honda"), false);

assert.strictEqual(looksLikeHelp("qué es Honda"), true);
assert.strictEqual(looksLikeHelp("busca el clima"), true);
assert.strictEqual(looksLikeHelp("abre chrome"), true);
assert.strictEqual(looksLikeHelp("qué hora es"), true);
assert.strictEqual(looksLikeHelp("cómo estás"), false);

assert.strictEqual(looksLikeNonsense("k"), true);
assert.strictEqual(looksLikeNonsense("the the the a"), true);
assert.strictEqual(looksLikeNonsense("qué es Honda"), false);
assert.strictEqual(looksLikeNonsense("hola"), false);
assert.strictEqual(looksLikeNonsense("hello"), false);
assert.strictEqual(looksLikeNonsense("hi"), false);
assert.strictEqual(judgeTurn("hola").kind, "chat");
assert.strictEqual(judgeTurn("hello").kind, "chat");

assert.strictEqual(judgeTurn("qué haces").kind, "chat");
assert.strictEqual(judgeTurn("qué haces").need_web, false);
assert.strictEqual(judgeTurn("cómo estás").kind, "chat");
assert.strictEqual(judgeTurn("y eso qué opinas").need_web, false);
assert.strictEqual(judgeTurn("qué es Honda").kind, "help");
assert.strictEqual(judgeTurn("qué es Honda").need_web, true);
assert.strictEqual(judgeTurn("busca noticias de hoy").need_web, true);
assert.strictEqual(judgeTurn("busca el clima").kind, "help");
assert.strictEqual(judgeTurn("busca el clima").need_web, true);
assert.strictEqual(judgeTurn("abre chrome").kind, "help");
assert.strictEqual(judgeTurn("abre chrome").need_web, false);
assert.strictEqual(judgeTurn("asdf qwer").kind, "chat");
assert.strictEqual(judgeTurn("how are you").kind, "chat");
assert.strictEqual(judgeTurn("how are you").need_web, false);
assert.strictEqual(judgeTurn("asdf qwer").need_web, false);
assert.strictEqual(judgeTurn("k").kind, "junk");

console.log("route ok");
