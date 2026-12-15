import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
const app = new URL(process.env.TRAIN_E_SITE_URL || "http://localhost:3000");
if (app.protocol !== "https:" && !(app.protocol === "http:" && loopback.has(app.hostname))) {
  throw new Error("TRAIN_E_SITE_URL must use HTTPS outside local development.");
}

function mountLesson(appOrigin, nonce) {
  function receive(event) {
    if (
      event.origin !== appOrigin ||
      event.source !== window.parent ||
      window.parent === window ||
      event.data?.type !== "train-e:render-lesson" ||
      !event.ports[0]
    )
      return;
    const { html, css, js } = event.data.files ?? {};
    if ([html, css, js].some((file) => typeof file !== "string" || file.length > 40_000)) return;
    window.removeEventListener("message", receive);

    const styles = document.createElement("style");
    styles.textContent = css;
    document.head.append(styles);
    document.getElementById("lesson").innerHTML = html;
    const port = event.ports[0];
    window.trainE = Object.freeze({
      openExercise: (activityId) => {
        if (typeof activityId === "string") port.postMessage({ type: "open-exercise", activityId });
      },
      finish: () => port.postMessage({ type: "finish" }),
    });
    port.postMessage("rendered");

    if (js) {
      const script = document.createElement("script");
      script.nonce = nonce;
      script.textContent = js;
      document.body.append(script);
    }
  }
  window.addEventListener("message", receive);
}

const server = createServer((request, response) => {
  const path = request.url?.split("?", 1)[0];
  if (!["GET", "HEAD"].includes(request.method) || !["/lesson", "/health"].includes(path)) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
    return;
  }
  if (path === "/health") {
    response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end("ok");
    return;
  }

  const nonce = randomBytes(18).toString("base64");
  response.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Content-Security-Policy": [
      "sandbox allow-scripts",
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      "style-src 'unsafe-inline'",
      "img-src data: blob:",
      "font-src data:",
      "base-uri 'none'",
      "form-action 'none'",
      `frame-ancestors ${app.origin}`,
    ].join("; "),
  });
  response.end(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Interactive lesson</title><style>:root{color-scheme:light dark}body{margin:0;padding:1rem;font:16px/1.55 system-ui,sans-serif}img,video{max-width:100%}</style>
</head><body><main id="lesson"></main><script nonce="${nonce}">(${mountLesson.toString()})(${JSON.stringify(app.origin)},${JSON.stringify(nonce)});</script></body></html>`);
});

const port = Number(process.env.LESSON_FRAME_PORT || 3001);
server.listen(port, process.env.LESSON_FRAME_HOST || "127.0.0.1", () => {
  console.log(`Train-e lesson frame listening on port ${port}`);
});
