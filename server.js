import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

const hasExplicitPort = process.env.PORT !== undefined;
const defaultPort = 4173;
const port = hasExplicitPort ? Number(process.env.PORT) : defaultPort;
const host = "0.0.0.0";
const distDir = resolve("dist");

if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(`Invalid PORT value: ${process.env.PORT}`);
  process.exit(1);
}

const mimeTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".svg", "image/svg+xml"],
  [".ico", "image/x-icon"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
]);

function resolveFile(urlPath) {
  const decodedPath = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  const normalizedPath = normalize(decodedPath).replace(/^(\.\.[/\\])+/, "");
  const candidate = join(distDir, normalizedPath);

  if (!candidate.startsWith(distDir)) {
    return join(distDir, "index.html");
  }

  if (existsSync(candidate) && statSync(candidate).isFile()) {
    return candidate;
  }

  return join(distDir, "index.html");
}

function createStaticServer() {
  return createServer((request, response) => {
    if (!existsSync(distDir)) {
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("dist directory not found. Run npm run build first.");
      return;
    }

    const filePath = resolveFile(request.url ?? "/");
    const contentType = mimeTypes.get(extname(filePath)) ?? "application/octet-stream";

    response.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": filePath.endsWith("index.html")
        ? "no-cache"
        : "public, max-age=31536000, immutable",
    });
    createReadStream(filePath).pipe(response);
  });
}

function listen(nextPort) {
  const server = createStaticServer();

  server.once("error", (error) => {
    if (
      error.code === "EADDRINUSE" &&
      !hasExplicitPort &&
      nextPort < defaultPort + 20
    ) {
      console.warn(`Port ${nextPort} is busy, trying ${nextPort + 1}...`);
      listen(nextPort + 1);
      return;
    }

    console.error(`Failed to start server on ${host}:${nextPort}`);
    console.error(error);
    process.exit(1);
  });

  server.listen(nextPort, host, () => {
    console.log(`Static server listening on http://localhost:${nextPort}`);
  });
}

listen(port);
