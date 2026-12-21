const https = require("https");
const { URL } = require("url");

const DEFAULT_MODEL = "gpt-4o-mini";
const DEFAULT_BASE = "https://api.openai.com/v1";

function postChat({ apiKey, baseUrl, model, messages, timeout = 45000, json = false, temperature }) {
  if (!apiKey) return Promise.resolve(null);
  const root = (baseUrl || DEFAULT_BASE).replace(/\/$/, "");
  const url = new URL(`${root}/chat/completions`);
  const body = JSON.stringify({
    model: model || DEFAULT_MODEL,
    temperature: temperature != null ? temperature : json ? 0.2 : 0.8,
    messages,
    ...(json ? { response_format: { type: "json_object" } } : {}),
  });

  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            resolve(parsed.choices?.[0]?.message?.content || null);
          } catch {
            resolve(null);
          }
        });
      }
    );
    req.on("error", () => resolve(null));
    req.setTimeout(timeout, () => {
      req.destroy();
      resolve(null);
    });
    req.write(body);
    req.end();
  });
}

function chatWithLlm({ apiKey, baseUrl, model, messages, timeout, json, temperature }) {
  return postChat({
    apiKey,
    baseUrl,
    model: model || DEFAULT_MODEL,
    messages,
    timeout: timeout || 16000,
    json,
    temperature: temperature != null ? temperature : json ? 0.2 : 0.8,
  });
}

function visionRead({ apiKey, baseUrl, model, dataUrl, prompt }) {
  if (!apiKey || !dataUrl) return Promise.resolve(null);
  return postChat({
    apiKey,
    baseUrl,
    model: model || DEFAULT_MODEL,
    timeout: 12000,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ],
  });
}

module.exports = { chatWithLlm, visionRead, DEFAULT_MODEL, DEFAULT_BASE };
