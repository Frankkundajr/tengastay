"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const E = require("./engine"), PUB = path.join(__dirname, "public"), PORT = process.env.PORT || 3000;
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".jpg": "image/jpeg" };
http.createServer((req, res) => {
  const send = (c, o) => { res.writeHead(c, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
  const url = req.url.split("?")[0];
  if (url === "/api/state") return send(200, E.view());
  if (req.method === "POST" && url.startsWith("/api/")) {
    let b = ""; req.on("data", d => b += d);
    req.on("end", () => { try { const name = url.slice(5);
      if (!E.has(name)) return send(404, { error: "Unknown action" });
      const notice = E.run(name, b ? JSON.parse(b) : {}); send(200, { ...E.view(), notice });
    } catch (e) { send(409, { error: e.message }); } });
    return;
  }
  const p = path.join(PUB, path.normalize(url === "/" ? "/index.html" : url));
  if (!p.startsWith(PUB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) return send(404, { error: "Not found" });
  res.writeHead(200, { "Content-Type": types[path.extname(p)] || "text/plain" }); fs.createReadStream(p).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log("TengaStay running at http://localhost:" + PORT));
