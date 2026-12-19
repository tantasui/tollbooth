import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeFetch } from "../src/context.js";

let server: Server;
let base = "";
beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/slow") setTimeout(() => res.end("late"), 300);
    else res.end("ok");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("makeFetch", () => {
  it("times out when headers are late", async () => {
    await expect(makeFetch({ timeoutMs: 50 })(`${base}/slow`)).rejects.toThrow(/no response within 50 ms/);
  });

  it("does not abort an unread body after the deadline (no unhandled rejection)", async () => {
    const r = await makeFetch({ timeoutMs: 50 })(`${base}/fast`);
    await new Promise((res) => setTimeout(res, 150)); // well past the deadline, body still unread
    expect(await r.text()).toBe("ok");
  });
});
