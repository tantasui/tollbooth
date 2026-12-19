// Starts a mock server for manual runs: npx tsx test/fixtures/serve.ts x402|mpp [fault]
import { startMockMpp, type MppFault } from "./mock-mpp-server.js";
import { startMockX402, type X402Fault } from "./mock-x402-server.js";

const [kind = "x402", fault = "none"] = process.argv.slice(2);
const m = kind === "mpp" ? await startMockMpp(fault as MppFault) : await startMockX402(fault as X402Fault);
console.log(m.url);
