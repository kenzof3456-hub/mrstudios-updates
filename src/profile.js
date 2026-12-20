const fs = require("fs");
const path = require("path");

const DEFAULT_PROFILE = {
  realName: "Luis",
  nickname: "Señor",
  os: "Windows",
  language: "es",
  locale: "es-MX",
  voice: {
    engine: "edge",
    id: "es-ES-AlvaroNeural",
    label: "Álvaro · es-ES",
    lang: "es-ES",
    gender: "male",
  },
};

function profilePath(userDataDir) {
  return path.join(userDataDir, "profile.json");
}

function address(profile) {
  return (profile && profile.nickname) || "Señor";
}

function migrate(profile) {
  const next = { ...DEFAULT_PROFILE, ...profile };
  if (!next.nickname || /^rabbit$/i.test(String(next.nickname))) {
    next.nickname = "Señor";
  }
  next.language = "es";
  next.locale = "es-MX";
  const voiceLang = String((next.voice && (next.voice.lang || next.voice.id)) || "");
  if (next.voice && next.voice.engine !== "openai" && !/^es/i.test(voiceLang) && !/spanish|español/i.test(voiceLang)) {
    next.voice = { ...DEFAULT_PROFILE.voice };
  }
  return next;
}

function loadProfile(userDataDir) {
  const file = profilePath(userDataDir);
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      const next = migrate(parsed);
      if (
        !parsed.nickname ||
        /^rabbit$/i.test(String(parsed.nickname)) ||
        parsed.language !== "es" ||
        parsed.locale !== "es-MX" ||
        JSON.stringify(parsed.voice || {}) !== JSON.stringify(next.voice || {})
      ) {
        saveProfile(userDataDir, next);
      }
      return next;
    }
  } catch {
    // fall through
  }
  saveProfile(userDataDir, DEFAULT_PROFILE);
  return { ...DEFAULT_PROFILE };
}

function saveProfile(userDataDir, profile) {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(
    profilePath(userDataDir),
    JSON.stringify(migrate(profile), null, 2),
    "utf8"
  );
}

function describeProfile(profile, _lang = "es") {
  const who = address(profile);
  return [
    `Eres ${profile.realName}.`,
    `Te llamo ${who}. Siempre.`,
    `Sistema: ${profile.os}.`,
  ].join("\n");
}

module.exports = {
  DEFAULT_PROFILE,
  loadProfile,
  saveProfile,
  describeProfile,
  address,
  migrate,
};
