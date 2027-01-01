// エージェントの動作確認用の簡易Ollama。実際のOllamaなしでAPIの流れを確認できます。
// 使い方: node test/mock-ollama.mjs  (127.0.0.1:11999 で待ち受け)
import http from "node:http";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};

  if (req.url === "/api/version") {
    res.end(JSON.stringify({ version: "0.0.0-mock" }));
  } else if (req.url === "/api/tags") {
    res.end(
      JSON.stringify({
        models: [
          {
            name: "mock:1b",
            size: 1234,
            digest: "abc",
            modified_at: new Date().toISOString(),
            details: {},
          },
        ],
      }),
    );
  } else if (req.url === "/api/ps") {
    res.end(JSON.stringify({ models: [] }));
  } else if (req.url === "/api/show") {
    res.end(JSON.stringify({ details: { family: "mock" }, model_info: {} }));
  } else if (req.url === "/api/chat") {
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    const words = ["こんにちは、", "これは", "模擬", "応答です。", `(model=${body.model}, msgs=${body.messages.length})`];
    for (const word of words) {
      res.write(JSON.stringify({ message: { role: "assistant", content: word }, done: false }) + "\n");
      await sleep(150);
    }
    res.end(
      JSON.stringify({
        message: { role: "assistant", content: "" },
        done: true,
        eval_count: 20,
        eval_duration: 1_000_000_000,
      }) + "\n",
    );
  } else if (req.url === "/api/pull") {
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    for (const completed of [10, 50, 100]) {
      res.write(JSON.stringify({ status: "pulling", total: 100, completed }) + "\n");
      await sleep(100);
    }
    res.end(JSON.stringify({ status: "success" }) + "\n");
  } else {
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "not found" }));
  }
});

server.listen(11999, "127.0.0.1", () => console.log("mock ollama on 127.0.0.1:11999"));
