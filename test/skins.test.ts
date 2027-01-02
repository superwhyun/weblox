import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ColyseusTestServer } from "@colyseus/testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { accounts } from "../src/server/accounts/store.ts";
import appConfig from "../src/server/app.config.ts";
import type { DuelRoom } from "../src/server/DuelRoom.ts";
import { walletSkins } from "../src/server/skins/store.ts";
import { SkinShop } from "../src/server/skins/SkinShop.ts";
import { WalletSkins } from "../src/server/skins/WalletSkins.ts";
import { ROOM_NAME } from "../src/shared/constants.ts";
import { startMatch } from "../src/shared/match.ts";
import { cleanWantedSkin, ownedKinds, skinCode, skinFor, skinIn, SKINNABLE, wornSkin, type OwnedSkins } from "../src/shared/skins.ts";
import { Arm, Slot, WEAPONS } from "../src/shared/weapons.ts";

const WALLET = `0x${"ab".repeat(20)}`;

test("the words written into NFTs never change", () => {
  expect(Object.keys(SKINNABLE)).toEqual(["rifle", "shotgun", "sniper", "launcher", "pistol", "smg", "knife", "hammer", "katana"]);
  expect(["lava", "gold", "ice"].map((s) => skinCode(s as never))).toEqual([1, 2, 3]);
  expect(Object.values(SKINNABLE).every((arm) => WEAPONS[arm]!.slot !== Slot.UTILITY)).toBe(true);
});

test("one pick dresses every weapon it is owned for", () => {
  const owned: OwnedSkins = { [Arm.RIFLE]: ["gold", "ice"], [Arm.PISTOL]: ["ice"] };
  expect(ownedKinds(owned)).toEqual(["gold", "ice"]);
  expect([Arm.RIFLE, Arm.PISTOL, Arm.KNIFE].map((arm) => skinFor(arm, owned, "ice"))).toEqual(["ice", "ice", null]);
  expect([Arm.RIFLE, Arm.PISTOL].map((arm) => skinFor(arm, owned, "gold"))).toEqual(["gold", null]);
  expect(skinFor(Arm.RIFLE, owned, null)).toBeNull();
});

test("an owned skin shows by itself, and a pick counts only while it is owned", () => {
  const owned: OwnedSkins = { [Arm.KNIFE]: ["ice"] };
  expect([undefined, "gold", "ice", null].map((pick) => wornSkin(owned, pick as never))).toEqual(["ice", "ice", "ice", null]);
  expect(wornSkin({}, "gold")).toBeNull();
});

test("a pick is cleaned, and tools have no skin", () => {
  expect([cleanWantedSkin("gold"), cleanWantedSkin(null)]).toEqual(["gold", null]);
  for (const junk of [undefined, 5, "pink", [], { 0: "gold" }]) { expect(cleanWantedSkin(junk)).toBeUndefined(); }
  const worn = { primarySkin: 1, secondarySkin: 0, meleeSkin: 3 };
  expect([0, 1, 2, 3].map((slot) => skinIn(slot, worn))).toEqual(["lava", null, "ice", null]);
});

describe("reading a wallet", () => {
  let server: Server;
  let url: string;
  let answer: { status: number; body: unknown };
  let asked: string[];
  beforeEach(async () => {
    asked = [];
    server = createServer((req, res) => { asked.push(req.url!); res.statusCode = answer.status; res.end(JSON.stringify(answer.body)); }).listen(0, "127.0.0.1");
    await new Promise((done) => server.once("listening", done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });
  afterEach(() => { server.close(); });
  const nft = (weapon: unknown, skin: unknown, over: object = {}) =>
    ({ gameId: "game-us", itemType: "cosmetic", balance: "1", attributes: { weapon, skin }, ...over });

  test("finds our skins and ignores everything else", async () => {
    answer = { status: 200, body: { nfts: [
      nft("rifle", "ice"), nft(" Rifle ", "LAVA", { itemType: "weapon" }), nft("rifle", "ice"), nft("all", "gold"),
      nft("pistol", "lava", { gameId: "game-them" }), nft("pistol", "lava", { balance: "0" }), nft("pistol", "lava", { itemType: "badge" }),
      nft("pistol", "pink"), nft("grenade", "lava"), nft("constructor", "lava"), nft(3, "lava"), { gameId: "game-us" }, null,
    ] } };
    const owned = await new WalletSkins(url, "game-us").of(WALLET);
    expect(owned[Arm.RIFLE]).toEqual(["lava", "gold", "ice"]);
    expect(owned[Arm.PISTOL]).toEqual(["gold"]);
    expect(Object.keys(owned)).toHaveLength(9);
    expect(asked).toEqual([`/v1/wallets/${WALLET}/nfts?gameId=game-us`]);
  });

  test("asks again after a while, and right away after a failure", async () => {
    const skins = new WalletSkins(url, "game-us");
    answer = { status: 500, body: {} };
    await expect(skins.of(WALLET, 0)).rejects.toThrow("500");
    answer = { status: 200, body: {} };
    await expect(skins.of(WALLET, 1)).rejects.toThrow("no list");
    answer = { status: 200, body: { nfts: [nft("knife", "gold")] } };
    expect(await skins.of(WALLET, 2)).toEqual({ [Arm.KNIFE]: ["gold"] });
    answer = { status: 200, body: { nfts: [] } };
    expect(await skins.of(WALLET, 10_000)).toEqual({ [Arm.KNIFE]: ["gold"] });
    expect(await skins.of(WALLET, 20_000)).toEqual({});
  });

  test("the shop lists what is for sale, cheapest first", async () => {
    const sale = (weapon: string, skin: string, salePriceCgc: unknown, over: object = {}) => nft(weapon, skin, { salePriceCgc, remainingSupply: null, ...over });
    answer = { status: 200, body: { nfts: [
      sale("all", "gold", "20.000000"), sale("knife", "ice", "5.000000", { remainingSupply: 0 }), sale("all", "lava", null), sale("all", "pink", "1"), sale("all", "lava", "1", { gameId: "game-them" }),
    ] } };
    const shop = new SkinShop(url, "game-us");
    const wanted = { url: `${new URL(url).origin}/#nfts`, offers: [
      { skin: "ice", arm: Arm.KNIFE, price: "5.000000", soldOut: true }, { skin: "gold", arm: null, price: "20.000000", soldOut: false },
    ] };
    expect(await shop.offers(0)).toEqual(wanted);
    answer = { status: 500, body: {} };
    expect(await shop.offers(59_000)).toEqual(wanted);
    await expect(shop.offers(61_000)).rejects.toThrow("500");
    expect(asked[0]).toBe("/v1/nfts?gameId=game-us&saleOnly=true");
    expect((await new SkinShop(url, null).offers()).offers).toEqual([]);
  });

  test("without a game ID nobody has skins", async () => {
    expect(await new WalletSkins(url, null).of(WALLET)).toEqual({});
    expect(asked).toEqual([]);
  });
});

describe("in a room", () => {
  const PORT = 2597;
  let colyseus: ColyseusTestServer<any>;
  let members = 0;
  let owned: OwnedSkins | null;
  beforeAll(async () => { await appConfig.listen(PORT); colyseus = new ColyseusTestServer(appConfig as any); });
  afterAll(async () => { await colyseus.shutdown(); });
  beforeEach(async () => {
    await colyseus.cleanup();
    owned = { [Arm.RIFLE]: ["lava", "gold"], [Arm.SNIPER]: ["ice"] };
    vi.spyOn(walletSkins, "of").mockImplementation(() => (owned ? Promise.resolve(owned) : Promise.reject(new Error("down"))));
  });
  afterEach(() => { vi.restoreAllMocks(); });

  async function until(what: string, check: () => boolean) {
    const end = Date.now() + 5000;
    while (!check()) { if (Date.now() > end) { throw new Error(`timed out: ${what}`); } await new Promise((r) => setTimeout(r, 10)); }
  }
  const member = (withWallet: boolean): string => {
    const { token } = accounts.signUp(`skinner${++members}`, "hash", "x")!;
    if (withWallet) { accounts.openWallet(`0x${String(members).padStart(40, "0")}`, token); }
    return token;
  };
  async function duel() {
    const room = (await colyseus.createRoom(ROOM_NAME, {})) as unknown as DuelRoom;
    const [a, b] = [await colyseus.connectTo(room as any, { token: member(true) }), await colyseus.connectTo(room as any, { token: member(false) })];
    const seen = () => (b.state as any).players.get(a.sessionId);
    await until("countdown", () => room.state.phase === "countdown");
    return { room, a, b, seen };
  }

  test("the opponent sees the skin, and only the owner of the NFT has one", async () => {
    const { room, a, b, seen } = await duel();
    await until("lava", () => seen()?.primarySkin === 1);
    b.send("skin", "gold");
    a.send("skin", "gold");
    await until("gold", () => seen().primarySkin === 2);
    expect(room.state.players.get(b.sessionId)!.primarySkin).toBe(0);
    a.send("loadout", [Arm.SNIPER, Arm.PISTOL, Arm.KNIFE, Arm.GRENADE, 0]);
    await until("nothing in gold", () => seen().primary === Arm.SNIPER && seen().primarySkin === 0);
    a.send("skin", "ice");
    await until("ice", () => seen().primarySkin === 3);
    expect([seen().secondarySkin, seen().meleeSkin]).toEqual([0, 0]);
  });

  test("a sold NFT loses its skin at the next match, but a fault does not", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { room, seen } = await duel();
    await until("lava", () => seen()?.primarySkin === 1);
    const again = () => { (room as any).setMatch({ ...startMatch(), phase: "matchEnd" }); (room as any).setMatch(startMatch()); };
    owned = null;
    again();
    await until("the fault", () => error.mock.calls.length > 0);
    expect(room.state.players.values().next().value!.primarySkin).toBe(1);
    owned = {};
    again();
    await until("no skin", () => seen().primarySkin === 0);
  });

  test("the menu learns what is owned, or that nobody could tell", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ask = (token: string) => fetch(`http://localhost:${PORT}/api/skins`, { headers: { Authorization: `Bearer ${token}` } });
    expect(await (await ask(member(true))).json()).toEqual({ owned });
    expect(await (await ask(member(false))).json()).toEqual({ owned: {} });
    expect(await (await ask("")).json()).toEqual({ owned: {} });
    owned = null;
    expect((await ask(member(true))).status).toBe(503);
  });
});
