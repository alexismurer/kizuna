import { describe, expect, it } from "vitest";
import {
  buy,
  checkTeam,
  choose,
  enterChapter,
  expView,
  giveUp,
  go,
  leave,
  needsChapter,
  rankOf,
  startExpedition,
  swap,
  useItem,
  type ExpState,
} from "@/lib/arcade/expedition/engine";
import type { BCard } from "@/lib/arcade/battle/stats";
import type { Rarity } from "@/lib/game/types";

const card = (id: number, rarity: Rarity, seriesId = id): BCard => ({ id, name: `C${id}`, rarity, imageUrl: null, series: `S${seriesId}`, seriesId, genre: "battle", pow: 50 });
const strong = [card(1, "epic"), card(2, "epic"), card(3, "rare"), card(4, "rare"), card(5, "common")]; // 5+5+3+3+1 = 17
const weakPool = Array.from({ length: 30 }, (_, i) => card(100 + i, "common", 900));
const DAY = "2026-11-25";

const ready = (s: ExpState) => (needsChapter(s) ? enterChapter(s, weakPool, { id: 900, title: "S900" }) : s);
const begin = () => ready(startExpedition(strong, {}, 7, DAY, 0));

describe("Expedition", () => {
  it("checks the team: five different cards within a budget of 30", () => {
    expect(() => checkTeam(strong)).not.toThrow();
    expect(() => checkTeam(strong.slice(0, 4))).toThrow("invalid_action");
    expect(() => checkTeam([...strong.slice(0, 4), strong[0]])).toThrow("invalid_action");
    expect(() => checkTeam([card(1, "mythic"), card(2, "mythic"), card(3, "legendary"), card(4, "common"), card(5, "common")])).toThrow("over_budget");
  });

  it("shows only the next two cases and no pool or seed", () => {
    const v = expView(begin());
    expect(v.ahead).toEqual(["fight", "treasure"]);
    expect(v.chapter).toMatchObject({ n: 1, series: "S900" });
    expect(JSON.stringify(v)).not.toContain('"seed"');
    expect(JSON.stringify(v)).not.toContain('"pool"');
  });

  it("pays a won fight with shards, experience and tickets, then offers a bonus", () => {
    const s = go(begin(), DAY);
    expect(s.last).toMatchObject({ kind: "fight", won: true, shards: 30, xp: 22, tickets: 6 });
    expect(s.last!.kind === "fight" && s.last!.waves).toHaveLength(3);
    expect(s.shards).toBe(30);
    expect(s.xp[1]).toBe(22);
    expect(s.phase).toBe("bonus");
    expect(s.fightsToday).toBe(1);
    const n = choose(s, 0);
    expect(n.phase).toBe("route");
    expect(n.caseNo).toBe(1);
    expect(n.cleared).toBe(1);
  });

  it("opens a treasure: shards, tickets and a bag item", () => {
    const s = go(choose(go(begin(), DAY), 0), DAY);
    expect(s.last).toMatchObject({ kind: "treasure", shards: 40, tickets: 3 });
    expect(s.bag).toHaveLength(1);
    expect(s.shards).toBe(70);
    expect(s.caseNo).toBe(2);
  });

  it("allows ten fights a day, then waits for the next day", () => {
    const s = { ...begin(), fightsToday: 10 };
    expect(() => go(s, DAY)).toThrow("come_back_tomorrow");
    expect(go(s, "2026-11-26").fightsToday).toBe(1);
  });

  it("sells shop offers once each, for shards", () => {
    let s: ExpState = { ...begin(), caseNo: 3, shards: 200 };
    s = go(s, DAY);
    expect(s.phase).toBe("shop");
    expect(s.offers).toHaveLength(3);
    const price = s.offers![0].price;
    s = buy(s, 0);
    expect(s.shards).toBe(200 - price);
    expect(() => buy(s, 0)).toThrow("invalid_action");
    expect(() => buy({ ...s, shards: 0 }, 1)).toThrow("not_enough_shards");
    s = leave(s);
    expect(s.phase).toBe("route");
    expect(s.caseNo).toBe(4);
  });

  it("uses a bag item once", () => {
    const s: ExpState = { ...begin(), bag: ["potion"], team: begin().team.map((m) => ({ ...m, hp: 0.3 })) };
    const n = useItem(s, 0);
    expect(n.bag).toHaveLength(0);
    expect(n.team[0].hp).toBeCloseTo(0.8);
    expect(() => useItem(n, 0)).toThrow("invalid_action");
  });

  it("swaps one card between cases, within the budget", () => {
    const s = begin();
    const rich = { ...s, team: s.team.map((m, k) => (k === 0 ? { ...m, card: card(1, "mythic") } : m)) }; // 24
    expect(() => swap(rich, 4, card(9, "mythic"), 0)).toThrow("over_budget");
    expect(() => swap(s, 4, card(2, "epic"), 0)).toThrow("invalid_action");
    const n = swap(s, 4, card(9, "rare"), 95);
    expect(n.team[4].card.id).toBe(9);
    expect(n.xp[9]).toBe(95);
    expect(() => swap(n, 3, card(10, "common"), 0)).toThrow("invalid_action");
  });

  it("offers an evolution first once both of its bonuses are owned", () => {
    const s = go({ ...begin(), perks: { adrenaline: 1, training: 1 } }, DAY);
    expect(s.choice).toHaveLength(3);
    expect(s.choice![0]).toBe("evo_frenzy");
    const n = choose(s, 0);
    expect(n.perks.evo_frenzy).toBe(1);
    expect(go(begin(), DAY).choice!.some((c) => c.startsWith("evo_"))).toBe(false);
  });

  it("gives Underdogs (no Legendary or Mythic) +15% attack and health", () => {
    const fought = go(begin(), DAY);
    expect(fought.last!.kind === "fight" && fought.last!.waves[0].start[0].boost).toBeCloseTo(1.15);
    const star = [card(1, "legendary"), ...strong.slice(1)];
    const s = go(ready(startExpedition(star, {}, 7, DAY, 0)), DAY);
    expect(s.last!.kind === "fight" && s.last!.waves[0].start[0].boost).toBeCloseTo(1);
  });

  it("ranks cards from their experience", () => {
    expect([0, 29, 30, 90, 200, 400, 700, 5000].map(rankOf)).toEqual([0, 0, 1, 2, 3, 4, 5, 5]);
  });

  it("starts a new chapter after the second boss, with its bonuses reset", () => {
    const s: ExpState = { ...begin(), caseNo: 10, perks: { training: 2 } };
    expect(needsChapter(s)).toBe(true);
    const n = enterChapter(s, weakPool, { id: 901, title: "Other" });
    expect(n.perks).toEqual({});
    expect(expView(n).chapter).toMatchObject({ n: 2, series: "Other" });
  });

  it("ends the run when a case is lost, or when given up", () => {
    const mythics = Array.from({ length: 10 }, (_, i) => card(200 + i, "mythic", 901));
    const weak = startExpedition([card(1, "common"), card(2, "common"), card(3, "common"), card(4, "common"), card(5, "common")], {}, 3, DAY, 0);
    const s = go({ ...enterChapter(weak, mythics, { id: 901, title: "X" }), caseNo: 40, chapter: 4 }, DAY);
    expect(s.over).toBe(true);
    expect(s.phase).toBe("over");
    expect(giveUp(begin()).over).toBe(true);
  });

  it("can't heal by swapping: no same card, and the newcomer takes the slot's health", () => {
    const hurt: ExpState = { ...begin(), team: begin().team.map((m, i) => (i === 4 ? { ...m, hp: 0, alive: false } : i === 3 ? { ...m, hp: 0.2 } : m)) };
    expect(() => swap(hurt, 3, card(4, "rare"), 0)).toThrow("invalid_action");
    expect(swap(hurt, 3, card(9, "rare"), 0).team[3]).toMatchObject({ hp: 0.2, alive: true });
    expect(swap(hurt, 4, card(9, "common"), 0).team[4]).toMatchObject({ alive: false });
  });

  it("entering a shop leaves no fight to replay", () => {
    const s = go({ ...begin(), caseNo: 3, last: { kind: "treasure", caseNo: 1, shards: 40, tickets: 3, item: "potion" } }, DAY);
    expect(s.last).toBeNull();
  });

  it("maps the chapter: done, here, the next case and the boss are known, the rest is fog", () => {
    const m = expView({ ...begin(), caseNo: 2 }).map;
    expect(m).toHaveLength(10);
    expect(m.map((t) => t.status)).toEqual(["done", "done", "here", "ahead", "ahead", "fog", "fog", "fog", "fog", "ahead"]);
    expect(m[3]).toMatchObject({ kind: "shop", tickets: 0 });
    expect(m[5]).toEqual({ caseNo: 5, kind: "fight", status: "fog", tickets: 0 });
    expect(m[4]).toMatchObject({ kind: "boss", tickets: 6 });
  });

  it("shows on a fight tile the enemy it starts with, and on a boss tile the boss fought", () => {
    const s = begin();
    const face = expView(s).map[0].face!;
    const fought = go(s, DAY);
    expect(fought.last!.kind === "fight" && fought.last!.waves[0].enemies[0].card.name).toBe(face.name);
    const atBoss: ExpState = { ...s, caseNo: 4 };
    const bossFace = expView(atBoss).map[4].face!;
    const b = go(atBoss, DAY);
    const waves = b.last!.kind === "fight" ? b.last!.waves : [];
    expect(waves).toHaveLength(3);
    expect(waves[2].enemies[0]).toMatchObject({ card: { name: bossFace.name } });
    expect(waves[2].enemies[0].boss).toBeTruthy();
  });

  it("puts a different boss at the end of the chapter than in its middle", () => {
    const m = expView(begin()).map;
    expect(m[4].face?.name).toBeTruthy();
    expect(m[9].face?.name).toBeTruthy();
    expect(m[9].face!.name).not.toBe(m[4].face!.name);
  });
});
