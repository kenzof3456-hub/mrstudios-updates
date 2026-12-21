const fs = require("fs");
const path = require("path");
const https = require("https");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const vendor = path.join(root, "vendor", "vosk");
const modelDir = path.join(vendor, "vosk-model-small-es-0.42");

function download(url, dest) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const file = fs.createWriteStream(dest);
    const go = (href, hops) => {
      https
        .get(href, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) {
            res.resume();
            go(res.headers.location, hops + 1);
            return;
          }
          if (res.statusCode !== 200) {
            reject(new Error("download " + res.statusCode + " " + href));
            return;
          }
          res.pipe(file);
          file.on("finish", () => file.close(resolve));
        })
        .on("error", reject);
    };
    go(url, 0);
  });
}

function unzip(zip, dest) {
  fs.mkdirSync(dest, { recursive: true });
  execFileSync("unzip", ["-qo", zip, "-d", dest], { stdio: "inherit" });
}

async function ensure() {
  const winDll = path.join(vendor, "win", "libvosk.dll");
  const linuxSo = path.join(vendor, "linux", "libvosk.so");
  const modelOk = fs.existsSync(path.join(modelDir, "am"));
  if (winDll && fs.existsSync(winDll) && fs.existsSync(linuxSo) && modelOk) {
    return vendor;
  }
  const tmp = path.join(root, "vendor", ".download");
  fs.mkdirSync(tmp, { recursive: true });
  if (!modelOk) {
    const zip = path.join(tmp, "model-es.zip");
    await download("https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip", zip);
    unzip(zip, vendor);
  }
  if (!fs.existsSync(winDll)) {
    const zip = path.join(tmp, "vosk-win.zip");
    await download("https://github.com/alphacep/vosk-api/releases/download/v0.3.45/vosk-win64-0.3.45.zip", zip);
    const unpack = path.join(tmp, "win");
    unzip(zip, unpack);
    const src = path.join(unpack, "vosk-win64-0.3.45");
    fs.mkdirSync(path.join(vendor, "win"), { recursive: true });
    for (const name of ["libvosk.dll", "libstdc++-6.dll", "libgcc_s_seh-1.dll", "libwinpthread-1.dll"]) {
      fs.copyFileSync(path.join(src, name), path.join(vendor, "win", name));
    }
  }
  if (!fs.existsSync(linuxSo)) {
    const zip = path.join(tmp, "vosk-linux.zip");
    await download("https://github.com/alphacep/vosk-api/releases/download/v0.3.45/vosk-linux-x86_64-0.3.45.zip", zip);
    const unpack = path.join(tmp, "linux");
    unzip(zip, unpack);
    fs.mkdirSync(path.join(vendor, "linux"), { recursive: true });
    fs.copyFileSync(
      path.join(unpack, "vosk-linux-x86_64-0.3.45", "libvosk.so"),
      linuxSo
    );
  }
  return vendor;
}

if (require.main === module) {
  ensure()
    .then((dir) => {
      console.log("stt vendor ready", dir);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { ensure, vendorRoot: vendor };
