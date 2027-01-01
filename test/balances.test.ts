import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, test } from "vitest";
import { Balances } from "../src/server/rewards/Balances.ts";

const WALLET = `0x${"ab".repeat(20)}`;
const TOKEN = `0x${"cd".repeat(20)}`;
const NOW = 1_000_000;
let server: Server;
let url: string;
let units: bigint | null;
let calls: string[];

/** Stands in for the reward server and for the blockchain. */
beforeEach(async () => {
  [units, calls] = [12_500_000n, []];
  server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) { body += part; }
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/assets") {
      calls.push("assets");
      const deployments = [{ id: "old", rpcUrl: "http://old.invalid", token: TOKEN }, { id: "new", rpcUrl: `${url}/rpc`, token: TOKEN }];
      res.end(JSON.stringify({ assets: [{ assetId: "coin", decimals: 6, activeDeploymentId: "new", deployments }] }));
      return;
    }
    const { id, params } = JSON.parse(body);
    calls.push(`${params[0].to} ${params[0].data.slice(-40)}`);
    if (units === null) { res.statusCode = 400; res.end("{}"); return; }
    res.end(JSON.stringify({ jsonrpc: "2.0", id, result: `0x${units.toString(16).padStart(64, "0")}` }));
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => { server.close(); });

test("reads the exact amount from the coin in use, and not again right away", async () => {
  const balances = new Balances(`${url}/v1`, "coin");
  expect(await balances.of(WALLET, NOW)).toBe("12.5");
  units = 1n;
  expect(await balances.of(WALLET, NOW + 1000)).toBe("12.5");
  expect(await balances.of(WALLET, NOW + 20_000)).toBe("0.000001");
  expect(calls).toEqual(["assets", `${TOKEN} ${WALLET.slice(2)}`, `${TOKEN} ${WALLET.slice(2)}`]);
});

test("an amount that cannot be read is an error, not zero", async () => {
  units = null;
  const balances = new Balances(`${url}/v1`, "coin");
  await expect(balances.of(WALLET, NOW)).rejects.toThrow();
  units = 0n;
  expect(await balances.of(WALLET, NOW + 20_000)).toBe("0");
  await expect(new Balances(`${url}/v1`, "other").of(WALLET, NOW)).rejects.toThrow("does not describe");
});
