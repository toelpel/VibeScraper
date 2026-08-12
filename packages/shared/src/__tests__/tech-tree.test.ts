import { describe, expect, it } from "vitest";
import { ROOM_SPECS, type RoomKind } from "../rooms.js";
import {
  ROOM_CATEGORY,
  STARTER_ROOM_KINDS,
  STARTING_TECH_POINTS,
  TECH_NODES,
  computeTechModifiers,
  getTechNode,
  isRoomUnlocked,
  questTechReward,
  rentMulFor,
  researchNode,
  starTechReward,
} from "../tech-tree.js";

const NODE_IDS = new Set(TECH_NODES.map((n) => n.id));

describe("tech-tree structure", () => {
  it("has unique node ids", () => {
    expect(NODE_IDS.size).toBe(TECH_NODES.length);
  });

  it("references only existing prerequisites", () => {
    for (const node of TECH_NODES) {
      for (const prereq of node.prereqs) {
        expect(NODE_IDS.has(prereq), `${node.id} → unknown prereq ${prereq}`).toBe(true);
      }
    }
  });

  it("is acyclic and fully reachable from the roots", () => {
    // Kahn's algorithm: if every node drains, there is no cycle.
    const remaining = new Map(TECH_NODES.map((n) => [n.id, [...n.prereqs]]));
    const resolved = new Set<string>();
    let progress = true;
    while (progress) {
      progress = false;
      for (const [id, prereqs] of remaining) {
        if (prereqs.every((p) => resolved.has(p))) {
          resolved.add(id);
          remaining.delete(id);
          progress = true;
        }
      }
    }
    expect([...remaining.keys()], "nodes trapped in a prereq cycle").toEqual([]);
    expect(resolved.size).toBe(TECH_NODES.length);
  });

  it("has at least one root node per branch", () => {
    const branches = new Set(TECH_NODES.map((n) => n.branch));
    for (const branch of branches) {
      const roots = TECH_NODES.filter((n) => n.branch === branch && n.prereqs.length === 0);
      expect(roots.length, `branch ${branch} has no root`).toBeGreaterThan(0);
    }
  });

  it("prices every node positively", () => {
    for (const node of TECH_NODES) {
      expect(node.cost, `${node.id} cost`).toBeGreaterThan(0);
    }
  });

  it("lets the starting budget afford at least one root node", () => {
    const cheapestRoot = Math.min(
      ...TECH_NODES.filter((n) => n.prereqs.length === 0).map((n) => n.cost),
    );
    expect(STARTING_TECH_POINTS).toBeGreaterThanOrEqual(cheapestRoot);
  });

  it("categorises every room kind", () => {
    for (const kind of Object.keys(ROOM_SPECS) as RoomKind[]) {
      expect(ROOM_CATEGORY[kind], `missing category for ${kind}`).toBeDefined();
    }
  });

  it("makes every non-starter room reachable through some unlock node", () => {
    const unlockable = new Set<string>();
    for (const node of TECH_NODES) {
      for (const e of node.effects) {
        if (e.kind === "unlock-room") unlockable.add(e.room);
      }
    }
    for (const kind of Object.keys(ROOM_SPECS) as RoomKind[]) {
      if (STARTER_ROOM_KINDS.has(kind)) continue;
      expect(unlockable.has(kind), `${kind} can never be unlocked`).toBe(true);
    }
  });

  it("never unlocks the same room from two different nodes", () => {
    const seen = new Map<string, string>();
    for (const node of TECH_NODES) {
      for (const e of node.effects) {
        if (e.kind !== "unlock-room") continue;
        const previous = seen.get(e.room);
        expect(previous, `${e.room} unlocked by both ${previous} and ${node.id}`).toBeUndefined();
        seen.set(e.room, node.id);
      }
    }
  });
});

describe("researchNode", () => {
  const root = TECH_NODES.find((n) => n.prereqs.length === 0)!;

  it("rejects an unknown node", () => {
    expect(researchNode("does-not-exist", [], 999)).toMatchObject({
      ok: false,
      error: "unknown-node",
    });
  });

  it("rejects a node already researched", () => {
    expect(researchNode(root.id, [root.id], 999)).toMatchObject({
      ok: false,
      error: "already-researched",
    });
  });

  it("rejects a node whose prereqs are missing", () => {
    const gated = TECH_NODES.find((n) => n.prereqs.length > 0)!;
    expect(researchNode(gated.id, [], 999)).toMatchObject({
      ok: false,
      error: "missing-prereq",
    });
  });

  it("rejects a node the player cannot afford", () => {
    expect(researchNode(root.id, [], root.cost - 1)).toMatchObject({
      ok: false,
      error: "insufficient-points",
    });
  });

  it("succeeds and deducts the cost when everything lines up", () => {
    const result = researchNode(root.id, [], root.cost + 3);
    expect(result.ok).toBe(true);
    expect(result.newPoints).toBe(3);
    expect(result.newUnlocked).toContain(root.id);
  });

  it("does not mutate the caller's unlocked list", () => {
    const unlocked: string[] = [];
    researchNode(root.id, unlocked, 999);
    expect(unlocked).toEqual([]);
  });
});

describe("computeTechModifiers", () => {
  it("returns neutral modifiers for no research", () => {
    const mods = computeTechModifiers([]);
    expect(mods.happinessTower).toBe(0);
    expect(mods.petRateMul).toBe(1);
    expect(mods.unlockedRooms.size).toBe(0);
    expect(mods.cabSpeedMul).toBe(1);
  });

  it("ignores unknown node ids instead of throwing", () => {
    expect(() => computeTechModifiers(["nope"])).not.toThrow();
  });

  it("composes two rent multipliers on one category multiplicatively", () => {
    const rentNodes = TECH_NODES.filter((n) =>
      n.effects.some((e) => e.kind === "rent-mul"),
    );
    const byCategory = new Map<string, typeof rentNodes>();
    for (const node of rentNodes) {
      for (const e of node.effects) {
        if (e.kind !== "rent-mul") continue;
        const list = byCategory.get(e.category) ?? [];
        list.push(node);
        byCategory.set(e.category, list);
      }
    }
    const pair = [...byCategory.entries()].find(([, nodes]) => nodes.length >= 2);
    expect(pair, "expected some category with two rent-mul nodes").toBeDefined();
    const [category, nodes] = pair!;
    const a = nodes[0]!;
    const b = nodes[1]!;
    const mulOf = (node: (typeof nodes)[number]) => {
      const e = node.effects.find(
        (x) => x.kind === "rent-mul" && x.category === category,
      );
      return e && e.kind === "rent-mul" ? e.mul : 1;
    };
    const mods = computeTechModifiers([a.id, b.id]);
    expect(mods.rentMul.get(category as never)).toBeCloseTo(mulOf(a) * mulOf(b));
  });

  it("applies an unlock effect so the room becomes buildable", () => {
    const unlockNode = TECH_NODES.find((n) =>
      n.effects.some((e) => e.kind === "unlock-room"),
    )!;
    const effect = unlockNode.effects.find((e) => e.kind === "unlock-room")!;
    const room = effect.kind === "unlock-room" ? effect.room : ("office" as RoomKind);
    expect(isRoomUnlocked([], room)).toBe(STARTER_ROOM_KINDS.has(room));
    expect(isRoomUnlocked([unlockNode.id], room)).toBe(true);
  });

  it("treats starter rooms as always buildable", () => {
    for (const kind of STARTER_ROOM_KINDS) {
      expect(isRoomUnlocked([], kind), `${kind} should be a starter`).toBe(true);
    }
  });

  it("leaves rent neutral for a category with no researched modifier", () => {
    expect(rentMulFor(computeTechModifiers([]), "office")).toBe(1);
  });
});

describe("tech-point rewards", () => {
  it("pays quest rewards in ascending bands", () => {
    expect(questTechReward(50_000)).toBe(1);
    expect(questTechReward(150_000)).toBe(2);
    expect(questTechReward(250_000)).toBe(3);
    expect(questTechReward(400_000)).toBe(4);
  });

  it("never decreases as the cash reward grows", () => {
    let previous = 0;
    for (let cash = 0; cash <= 600_000; cash += 25_000) {
      const reward = questTechReward(cash);
      expect(reward).toBeGreaterThanOrEqual(previous);
      previous = reward;
    }
  });

  it("pays nothing for the first star and scales from there", () => {
    expect(starTechReward(1)).toBe(0);
    expect(starTechReward(2)).toBe(4);
    expect(starTechReward(5)).toBe(16);
  });

  it("never pays a negative star reward", () => {
    expect(starTechReward(0)).toBe(0);
  });
});

describe("getTechNode", () => {
  it("finds a known node and returns null otherwise", () => {
    const first = TECH_NODES[0]!;
    expect(getTechNode(first.id)?.id).toBe(first.id);
    expect(getTechNode("nope")).toBeNull();
  });
});
