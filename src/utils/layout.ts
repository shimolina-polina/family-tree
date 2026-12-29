import { FamilyTreeData } from '../types';
import { computeGenerations, getChildren, getPerson, getSiblings, getSpouses } from './relationships';

export const CARD_W = 214;
export const CARD_H = 122;
export const COUPLE_GAP = 30;
export const SIBLING_UNIT_GAP = 36;
export const UNIT_GAP = 104;
export const ROW_PITCH = CARD_H + 128;

export interface PositionedPerson {
  id: string;
  x: number; // left
  y: number; // top
  gen: number;
  unitId: string;
}

export interface UnitBox {
  id: string;
  memberIds: string[];
  gen: number;
  x: number;
  y: number;
  width: number;
  centerX: number;
}

export interface FamilyConnector {
  id: string;
  parentIds: string[];
  childIds: string[];
  anchorX: number;
  anchorY: number;
  busY: number;
  minChildX: number;
  maxChildX: number;
  targets: Array<{ id: string; x: number; y: number; bridges?: number[] }>;
  relatedIds: string[];
}

export interface SpouseConnector {
  id: string;
  fromId: string;
  toId: string;
  x1: number;
  x2: number;
  y: number;
  midX: number;
  kind: 'spouse' | 'coparent';
  bridges?: number[];
  /** Non-adjacent partners in a multi-spouse unit are connected by an arc above the cards. */
  arcLift?: number;
}

export const CORNER_RADIUS = 14;
export const BRIDGE_RADIUS = 9;
const BRIDGE_X_MARGIN = CORNER_RADIUS + BRIDGE_RADIUS + 4;
const BRIDGE_Y_MARGIN = CORNER_RADIUS + 2;
const BRIDGE_MIN_GAP = BRIDGE_RADIUS * 2 + 4;

// Horizontal buses of different families that overlap in x are separated into lanes.
const LANE_MAX_SPACING = 30;
const LANE_MIN_SPACING = 15;
const LANE_EDGE_PAD = 10;
const LANE_VERTICAL_CLEARANCE = 16;

interface LaneItem {
  fc: FamilyConnector;
  left: number;
  right: number;
}

/**
 * Distributes overlapping horizontal family buses into vertical lanes so different families
 * never share the same line. Near-touching buses are treated as overlapping too.
 */
function applyConnectorLanes(familyConnectors: FamilyConnector[]): void {
  const groups = new Map<string, LaneItem[]>();
  familyConnectors.forEach((fc) => {
    const xs = [fc.anchorX, ...fc.targets.map((t) => t.x)];
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    // A straight vertical connector has no meaningful horizontal bus.
    if (right - left < 1) return;
    const key = fc.busY.toFixed(1);
    const list = groups.get(key);
    const item: LaneItem = { fc, left, right };
    if (list) list.push(item);
    else groups.set(key, [item]);
  });

  groups.forEach((items) => {
    const sorted = [...items].sort((a, b) => a.left - b.left || a.right - b.right);

    // Split into chains of overlapping/touching intervals; separate chains can keep centered lanes.
    const components: LaneItem[][] = [];
    let current: LaneItem[] = [];
    let currentRight = -Infinity;
    sorted.forEach((item) => {
      if (!current.length || item.left < currentRight + LANE_EDGE_PAD) {
        current.push(item);
        currentRight = Math.max(currentRight, item.right);
      } else {
        components.push(current);
        current = [item];
        currentRight = item.right;
      }
    });
    if (current.length) components.push(current);

    const groupAnchorY = Math.min(...items.map((i) => i.fc.anchorY));
    const groupChildTopY = Math.min(...items.flatMap((i) => i.fc.targets.map((t) => t.y)));

    components.forEach((component) => {
      if (component.length < 2) return;

      // Greedy interval coloring: overlapping buses get different lanes.
      const laneEnds: number[] = [];
      const lanes: number[] = [];
      component.forEach((item) => {
        let lane = -1;
        for (let i = 0; i < laneEnds.length; i += 1) {
          if (laneEnds[i] + LANE_EDGE_PAD <= item.left) {
            lane = i;
            laneEnds[i] = item.right;
            break;
          }
        }
        if (lane === -1) {
          lane = laneEnds.length;
          laneEnds.push(item.right);
        }
        lanes.push(lane);
      });

      const laneCount = laneEnds.length;
      const minY = groupAnchorY + LANE_VERTICAL_CLEARANCE;
      const maxY = groupChildTopY - LANE_VERTICAL_CLEARANCE;
      const centerY = (minY + maxY) / 2;
      const usable = Math.max(0, maxY - minY);
      const spacing = Math.max(
        LANE_MIN_SPACING,
        Math.min(LANE_MAX_SPACING, usable / Math.max(1, laneCount - 1)),
      );

      component.forEach((item, index) => {
        const lane = lanes[index];
        item.fc.busY = centerY + (lane - (laneCount - 1) / 2) * spacing;
      });
    });
  });
}

export interface TreeLayout {
  positions: Map<string, PositionedPerson>;
  units: UnitBox[];
  familyConnectors: FamilyConnector[];
  spouseConnectors: SpouseConnector[];
  generationRows: Array<{ gen: number; y: number; centerY: number }>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
}

interface InternalUnit {
  id: string;
  memberIds: string[];
  gen: number;
  parentUnitIds: Set<string>;
  childUnitIds: Set<string>;
  relatedUnitIds: Set<string>;
  distanceToRoot: number;
  order: number;
  x: number;
  width: number;
  y: number;
}

function rootDistances(tree: FamilyTreeData): Map<string, number> {
  const dist = new Map<string, number>();
  if (!tree.rootId) return dist;
  dist.set(tree.rootId, 0);
  const q = [tree.rootId];
  while (q.length) {
    const cur = q.shift()!;
    const p = getPerson(tree.people, cur);
    if (!p) continue;
    const next = [
      ...p.parents,
      ...getChildren(tree.people, cur).map((c) => c.id),
      ...getSpouses(tree.people, cur).map((s) => s.id),
      ...getSiblings(tree.people, cur).map((s) => s.id),
    ];
    for (const n of next) {
      if (!dist.has(n)) {
        dist.set(n, (dist.get(cur) || 0) + 1);
        q.push(n);
      }
    }
  }
  return dist;
}

const MAX_NODE_X_OFFSET = 4000;

// Optimized unit orders depend only on the tree snapshot and layout variant, not on drag offsets.
const orderingCache = new WeakMap<FamilyTreeData, Map<number, Map<number, string[]>>>();

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function slotCenterFraction(unit: InternalUnit, memberId: string): number {
  const index = unit.memberIds.indexOf(memberId);
  if (index < 0) return 0.5;
  const width = unit.width || 1;
  return (index * (CARD_W + COUPLE_GAP) + CARD_W / 2) / width;
}

interface OrderLink {
  parentUnitId: string;
  childUnitId: string;
  parentGen: number;
  childGen: number;
  parentFraction: number;
  childFraction: number;
}

interface OrderCost {
  crossings: number;
  span: number;
}

function isBetterCost(a: OrderCost, b: OrderCost): boolean {
  if (a.crossings !== b.crossings) return a.crossings < b.crossings;
  return a.span < b.span - 1e-6;
}

function cloneOrderMap(orders: Map<number, string[]>): Map<number, string[]> {
  const copy = new Map<number, string[]>();
  orders.forEach((row, gen) => copy.set(gen, [...row]));
  return copy;
}

function isotonicRegression(values: number[], weights: number[]): number[] {
  interface Block {
    sumWeight: number;
    sumWeighted: number;
    mean: number;
    start: number;
    end: number;
  }
  const blocks: Block[] = [];
  for (let i = 0; i < values.length; i += 1) {
    const w = Math.max(weights[i] || 0, 1e-6);
    blocks.push({
      sumWeight: w,
      sumWeighted: w * values[i],
      mean: values[i],
      start: i,
      end: i,
    });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1];
      const prev = blocks[blocks.length - 2];
      if (prev.mean <= last.mean + 1e-9) break;
      const merged: Block = {
        sumWeight: prev.sumWeight + last.sumWeight,
        sumWeighted: prev.sumWeighted + last.sumWeighted,
        mean: 0,
        start: prev.start,
        end: last.end,
      };
      merged.mean = merged.sumWeighted / merged.sumWeight;
      blocks.splice(blocks.length - 2, 2, merged);
    }
  }
  const result = new Array<number>(values.length).fill(0);
  blocks.forEach((block) => {
    for (let i = block.start; i <= block.end; i += 1) result[i] = block.mean;
  });
  return result;
}

/**
 * Manual horizontal offset for a card relative to the automatic layout.
 * `overrides` (used for live drag preview) take precedence over saved offsets.
 */
function manualXOffset(
  id: string,
  tree: FamilyTreeData,
  overrides?: Record<string, number>,
): number {
  const raw =
    overrides && Object.prototype.hasOwnProperty.call(overrides, id)
      ? overrides[id]
      : tree.xOffsets?.[id];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(-MAX_NODE_X_OFFSET, Math.min(MAX_NODE_X_OFFSET, raw));
}

/**
 * Finds proper perpendicular crossings between connector lines and marks the horizontal
 * line with a small "bridge" hop so the two lines read as passing over/under each other.
 */
function applyConnectorBridges(familyConnectors: FamilyConnector[], spouseConnectors: SpouseConnector[]): void {
  interface VerticalSegment {
    x: number;
    top: number;
    bottom: number;
    owner: string;
  }

  const verticals: VerticalSegment[] = [];
  familyConnectors.forEach((fc) => {
    const owner = `fam:${fc.id}`;
    const anchorTop = Math.min(fc.anchorY, fc.busY);
    const anchorBottom = Math.max(fc.anchorY, fc.busY);
    if (anchorBottom - anchorTop > 1) {
      verticals.push({ x: fc.anchorX, top: anchorTop, bottom: anchorBottom, owner });
    }
    fc.targets.forEach((t) => {
      const top = Math.min(fc.busY, t.y);
      const bottom = Math.max(fc.busY, t.y);
      if (bottom - top > 1) {
        verticals.push({ x: t.x, top, bottom, owner });
      }
    });
  });

  const crossingsFor = (x1: number, x2: number, y: number, owner: string): number[] => {
    const left = Math.min(x1, x2);
    const right = Math.max(x1, x2);
    if (right - left < BRIDGE_X_MARGIN * 2) return [];
    const xs: number[] = [];
    verticals.forEach((v) => {
      if (v.owner === owner) return;
      // Keep bridges away from rounded corners at the ends of the horizontal run.
      if (v.x <= left + BRIDGE_X_MARGIN || v.x >= right - BRIDGE_X_MARGIN) return;
      // Only proper crossings: the vertical line must continue above and below the horizontal.
      if (y <= v.top + BRIDGE_Y_MARGIN || y >= v.bottom - BRIDGE_Y_MARGIN) return;
      xs.push(v.x);
    });
    xs.sort((a, b) => a - b);
    const spaced: number[] = [];
    xs.forEach((x) => {
      if (!spaced.length || x - spaced[spaced.length - 1] >= BRIDGE_MIN_GAP) spaced.push(x);
    });
    return spaced;
  };

  familyConnectors.forEach((fc) => {
    const owner = `fam:${fc.id}`;
    fc.targets.forEach((t) => {
      const xs = crossingsFor(fc.anchorX, t.x, fc.busY, owner);
      if (xs.length) t.bridges = xs;
      else delete t.bridges;
    });
  });

  spouseConnectors.forEach((sc) => {
    if (sc.arcLift) return;
    const xs = crossingsFor(sc.x1, sc.x2, sc.y, `sc:${sc.id}`);
    if (xs.length) sc.bridges = xs;
    else delete sc.bridges;
  });
}

export function computeTreeLayout(
  tree: FamilyTreeData,
  variant = 0,
  xOverrides?: Record<string, number>,
): TreeLayout {
  const normalizedVariant = ((variant % 4) + 4) % 4;
  const mirror = normalizedVariant % 2 === 1;
  const reverseTies = normalizedVariant >= 2;
  const emptyBounds = { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 };
  if (!tree.people.length) {
    return {
      positions: new Map(),
      units: [],
      familyConnectors: [],
      spouseConnectors: [],
      generationRows: [],
      bounds: emptyBounds,
    };
  }

  const genMap = computeGenerations(tree);
  const rootPerson = getPerson(tree.people, tree.rootId) || tree.people[0];
  const distances = rootDistances(tree);
  const byId = new Map(tree.people.map((p) => [p.id, p]));

  const gens = Array.from(new Set(Array.from(genMap.values()))).sort((a, b) => a - b);
  const minGen = gens[0];
  const maxGen = gens[gens.length - 1];

  // People who should stand next to each other: spouses and co-parents (even if not married).
  const partnerIdsOf = new Map<string, Set<string>>();
  const coParentPairs = new Set<string>();
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const addPartner = (rawA: string, rawB: string) => {
    const a = String(rawA);
    const b = String(rawB);
    if (a === b || !byId.has(a) || !byId.has(b)) return;
    if (!partnerIdsOf.has(a)) partnerIdsOf.set(a, new Set());
    if (!partnerIdsOf.has(b)) partnerIdsOf.set(b, new Set());
    partnerIdsOf.get(a)!.add(b);
    partnerIdsOf.get(b)!.add(a);
  };
  tree.people.forEach((p) => {
    p.spouses.forEach((sid) => addPartner(p.id, sid));
  });
  tree.people.forEach((child) => {
    const parents = child.parents.filter((pid) => byId.has(pid));
    for (let i = 0; i < parents.length; i += 1) {
      for (let j = i + 1; j < parents.length; j += 1) {
        addPartner(parents[i], parents[j]);
        coParentPairs.add(pairKey(parents[i], parents[j]));
      }
    }
  });

  // Build partner-based units per generation.
  const allUnits: InternalUnit[] = [];
  const unitOfPerson = new Map<string, string>();

  gens.forEach((gen) => {
    const members = tree.people.filter((p) => (genMap.get(p.id) ?? 0) === gen);
    const assigned = new Set<string>();

    members.forEach((person) => {
      if (assigned.has(person.id)) return;
      // Connected component of spouses / co-parents inside this generation.
      const group: string[] = [person.id];
      assigned.add(person.id);
      const q = [person.id];
      while (q.length) {
        const cur = q.shift()!;
        for (const sId of partnerIdsOf.get(cur) || []) {
          if (assigned.has(sId)) continue;
          if ((genMap.get(sId) ?? 0) !== gen) continue;
          assigned.add(sId);
          group.push(sId);
          q.push(sId);
        }
      }

      const baseSorted = [...group].sort((aId, bId) => {
        const a = byId.get(aId)!;
        const b = byId.get(bId)!;
        const aHasParentsInPrev = a.parents.some((pid) => (genMap.get(pid) ?? -999) === gen - 1) ? 0 : 1;
        const bHasParentsInPrev = b.parents.some((pid) => (genMap.get(pid) ?? -999) === gen - 1) ? 0 : 1;
        if (aHasParentsInPrev !== bHasParentsInPrev) return aHasParentsInPrev - bHasParentsInPrev;
        const genderRank = (g: string) => (g === 'male' ? 0 : g === 'female' ? 1 : 2);
        if (genderRank(a.gender) !== genderRank(b.gender)) return genderRank(a.gender) - genderRank(b.gender);
        return reverseTies ? b.id.localeCompare(a.id) : a.id.localeCompare(b.id);
      });

      // In multi-partner units keep the common person in the middle, put partners with
      // the most shared children right next to them, and balance the rest left/right.
      const orderedGroup: string[] = [];
      if (baseSorted.length > 2) {
        const remaining = [...baseSorted];
        const degreeInGroup = (id: string) => group.filter((other) => partnerIdsOf.get(id)?.has(other)).length;
        remaining.sort((a, b) => degreeInGroup(b) - degreeInGroup(a));
        const mainId = remaining.shift()!;
        const sharedChildren = (otherId: string) =>
          tree.people.reduce(
            (count, child) =>
              child.parents.includes(mainId) && child.parents.includes(otherId) ? count + 1 : count,
            0,
          );
        remaining.sort((a, b) => sharedChildren(b) - sharedChildren(a));
        const leftPartners: string[] = [];
        const rightPartners: string[] = [];
        remaining.forEach((partnerId, idx) => {
          if (leftPartners.length <= rightPartners.length) leftPartners.unshift(partnerId);
          else rightPartners.push(partnerId);
          void idx;
        });
        orderedGroup.push(...leftPartners, mainId, ...rightPartners);
      } else {
        orderedGroup.push(...baseSorted);
      }
      group.splice(0, group.length, ...orderedGroup);

      const id = `unit-${gen}-${group[0]}`;
      group.forEach((pid) => unitOfPerson.set(pid, id));
      allUnits.push({
        id,
        memberIds: group,
        gen,
        parentUnitIds: new Set(),
        childUnitIds: new Set(),
        relatedUnitIds: new Set(),
        distanceToRoot: Math.min(...group.map((pid) => distances.get(pid) ?? 99)),
        order: 0,
        x: 0,
        width: group.length * CARD_W + (group.length - 1) * COUPLE_GAP,
        y: (gen - minGen) * ROW_PITCH,
      });
    });
  });

  const unitById = new Map(allUnits.map((u) => [u.id, u]));
  const unitsInGen = new Map<number, InternalUnit[]>();
  gens.forEach((g) => unitsInGen.set(g, allUnits.filter((u) => u.gen === g)));

  // Link units to parent / child / sibling units for ordering.
  allUnits.forEach((u) => {
    u.memberIds.forEach((pid) => {
      const p = byId.get(pid)!;
      p.parents.forEach((parId) => {
        const parUnit = unitOfPerson.get(parId);
        if (parUnit && parUnit !== u.id) u.parentUnitIds.add(parUnit);
      });
      getChildren(tree.people, pid).forEach((c) => {
        const cUnit = unitOfPerson.get(c.id);
        if (cUnit && cUnit !== u.id) u.childUnitIds.add(cUnit);
      });
      getSiblings(tree.people, pid).forEach((s) => {
        const sUnit = unitOfPerson.get(s.id);
        if (sUnit && sUnit !== u.id) u.relatedUnitIds.add(sUnit);
      });
    });
  });

  // ---------- Crossing-minimizing ordering ----------

  // Links represent family anchors -> exact child slots. Using slot fractions inside units
  // makes couples orient correctly (maternal parents above the wife, paternal above the husband).
  const linkGroups = new Map<string, OrderLink[]>();
  const addOrderLink = (link: OrderLink) => {
    const key = `${link.parentGen}->${link.childGen}`;
    const list = linkGroups.get(key);
    if (list) list.push(link);
    else linkGroups.set(key, [link]);
  };
  tree.people.forEach((child) => {
    const parentIds = child.parents.filter((pid) => byId.has(pid)).slice().sort();
    if (!parentIds.length) return;
    const childUnitId = unitOfPerson.get(child.id);
    const childUnit = childUnitId ? unitById.get(childUnitId) : undefined;
    if (!childUnit) return;
    const parentUnits = parentIds.map((pid) => {
      const unitId = unitOfPerson.get(pid);
      return unitId ? unitById.get(unitId) : undefined;
    });
    const firstParentUnit = parentUnits[0];
    if (!firstParentUnit || parentUnits.some((u) => !u || u.gen !== firstParentUnit.gen)) return;
    const parentGen = firstParentUnit.gen;
    if (childUnit.gen <= parentGen) return;
    const parentFraction =
      parentIds.reduce((sum, pid) => sum + slotCenterFraction(firstParentUnit, pid), 0) / parentIds.length;
    addOrderLink({
      parentUnitId: firstParentUnit.id,
      childUnitId: childUnit.id,
      parentGen,
      childGen: childUnit.gen,
      parentFraction,
      childFraction: slotCenterFraction(childUnit, child.id),
    });
  });
  const linkGroupList = Array.from(linkGroups.values());

  const initialComparator = (a: InternalUnit, b: InternalUnit) => {
    if (a.distanceToRoot !== b.distanceToRoot) return a.distanceToRoot - b.distanceToRoot;
    return reverseTies ? b.memberIds[0].localeCompare(a.memberIds[0]) : a.memberIds[0].localeCompare(b.memberIds[0]);
  };
  const baseOrder = new Map<number, string[]>();
  gens.forEach((gen) => {
    const list = [...(unitsInGen.get(gen) || [])].sort(initialComparator);
    baseOrder.set(gen, list.map((u) => u.id));
  });

  const buildIndexMaps = (orders: Map<number, string[]>): Map<number, Map<string, number>> => {
    const indexMaps = new Map<number, Map<string, number>>();
    orders.forEach((row, gen) => {
      const map = new Map<string, number>();
      row.forEach((id, idx) => map.set(id, idx));
      indexMaps.set(gen, map);
    });
    return indexMaps;
  };

  const evaluateOrders = (orders: Map<number, string[]>): OrderCost => {
    const indexMaps = buildIndexMaps(orders);
    let crossings = 0;
    let span = 0;
    linkGroupList.forEach((links) => {
      const coords: Array<{ p: number; c: number }> = [];
      for (let i = 0; i < links.length; i += 1) {
        const link = links[i];
        const pIdx = indexMaps.get(link.parentGen)?.get(link.parentUnitId);
        const cIdx = indexMaps.get(link.childGen)?.get(link.childUnitId);
        if (pIdx === undefined || cIdx === undefined) continue;
        const p = pIdx + link.parentFraction;
        const c = cIdx + link.childFraction;
        span += Math.abs(p - c);
        coords.push({ p, c });
      }
      for (let i = 0; i < coords.length; i += 1) {
        for (let j = i + 1; j < coords.length; j += 1) {
          const dp = coords[i].p - coords[j].p;
          if (Math.abs(dp) < 1e-6) continue;
          const dc = coords[i].c - coords[j].c;
          if (Math.abs(dc) < 1e-6) continue;
          if (dp * dc < 0) crossings += 1;
        }
      }
    });
    return { crossings, span };
  };

  // Move each unit toward the average position of its already-placed relatives.
  const sweepRow = (
    orders: Map<number, string[]>,
    indexMaps: Map<number, Map<string, number>>,
    gen: number,
    direction: 'fromParents' | 'fromChildren',
  ) => {
    const row = orders.get(gen) || [];
    if (row.length < 2) return;
    const desired = new Map<string, { sum: number; count: number }>();
    const addDesired = (unitId: string, value: number) => {
      const entry = desired.get(unitId);
      if (entry) {
        entry.sum += value;
        entry.count += 1;
      } else {
        desired.set(unitId, { sum: value, count: 1 });
      }
    };
    linkGroupList.forEach((links) => {
      links.forEach((link) => {
        if (direction === 'fromParents') {
          if (link.childGen !== gen || link.parentGen >= gen) return;
          const parentIdx = indexMaps.get(link.parentGen)?.get(link.parentUnitId);
          if (parentIdx === undefined) return;
          addDesired(link.childUnitId, parentIdx + link.parentFraction - link.childFraction);
        } else {
          if (link.parentGen !== gen || link.childGen <= gen) return;
          const childIdx = indexMaps.get(link.childGen)?.get(link.childUnitId);
          if (childIdx === undefined) return;
          addDesired(link.parentUnitId, childIdx + link.childFraction - link.parentFraction);
        }
      });
    });
    const original = new Map(row.map((id, idx) => [id, idx]));
    row.sort((a, b) => {
      const da = desired.get(a);
      const db = desired.get(b);
      const va = da && da.count ? da.sum / da.count : original.get(a) ?? 0;
      const vb = db && db.count ? db.sum / db.count : original.get(b) ?? 0;
      if (Math.abs(va - vb) > 1e-6) return va - vb;
      return (original.get(a) ?? 0) - (original.get(b) ?? 0);
    });
    const map = new Map<string, number>();
    row.forEach((id, idx) => map.set(id, idx));
    indexMaps.set(gen, map);
  };

  const optimizeOrders = (): Map<number, string[]> => {
    const heavy =
      allUnits.length > 180 || linkGroupList.reduce((sum, group) => sum + group.length, 0) > 350;
    const starts: Map<number, string[]>[] = [cloneOrderMap(baseOrder)];
    const reversed = new Map<number, string[]>();
    baseOrder.forEach((row, gen) => reversed.set(gen, [...row].reverse()));
    starts.push(reversed);
    const randomStarts = heavy ? 2 : 4;
    for (let s = 0; s < randomStarts; s += 1) {
      const rng = mulberry32((normalizedVariant + 1) * 7919 + tree.people.length * 131 + s * 977 + 13);
      const shuffled = new Map<number, string[]>();
      baseOrder.forEach((row, gen) => {
        const copy = [...row];
        for (let i = copy.length - 1; i > 0; i -= 1) {
          const j = Math.floor(rng() * (i + 1));
          [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        shuffled.set(gen, copy);
      });
      starts.push(shuffled);
    }

    let bestOrders = cloneOrderMap(baseOrder);
    let bestCost = evaluateOrders(bestOrders);
    const maxPasses = heavy ? 5 : 8;
    const swapRounds = heavy ? 2 : 6;

    starts.forEach((start) => {
      const orders = cloneOrderMap(start);
      let localBestOrders = cloneOrderMap(orders);
      let localBestCost = evaluateOrders(orders);
      let stalePasses = 0;

      for (let pass = 0; pass < maxPasses; pass += 1) {
        const indexMaps = buildIndexMaps(orders);
        for (let g = minGen; g <= maxGen; g += 1) sweepRow(orders, indexMaps, g, 'fromParents');
        let cost = evaluateOrders(orders);
        if (isBetterCost(cost, localBestCost)) {
          localBestCost = cost;
          localBestOrders = cloneOrderMap(orders);
          stalePasses = 0;
        } else {
          stalePasses += 1;
        }
        for (let g = maxGen; g >= minGen; g -= 1) sweepRow(orders, indexMaps, g, 'fromChildren');
        cost = evaluateOrders(orders);
        if (isBetterCost(cost, localBestCost)) {
          localBestCost = cost;
          localBestOrders = cloneOrderMap(orders);
          stalePasses = 0;
        } else {
          stalePasses += 1;
        }
        if (stalePasses >= 3) break;
      }

      // Adjacent-swap local search catches inversions that barycenter sweeps leave behind.
      const localOrders = cloneOrderMap(localBestOrders);
      let localCost = localBestCost;
      for (let round = 0; round < swapRounds; round += 1) {
        let improved = false;
        for (let g = minGen; g <= maxGen; g += 1) {
          const row = localOrders.get(g);
          if (!row || row.length < 2) continue;
          for (let i = 0; i < row.length - 1; i += 1) {
            [row[i], row[i + 1]] = [row[i + 1], row[i]];
            const candidate = evaluateOrders(localOrders);
            if (isBetterCost(candidate, localCost)) {
              localCost = candidate;
              improved = true;
            } else {
              [row[i], row[i + 1]] = [row[i + 1], row[i]];
            }
          }
        }
        if (!improved) break;
      }

      if (isBetterCost(localCost, bestCost)) {
        bestCost = localCost;
        bestOrders = cloneOrderMap(localOrders);
      }
    });

    return bestOrders;
  };

  const cachedForTree = orderingCache.get(tree);
  const cachedOrders = cachedForTree?.get(normalizedVariant);
  let orders: Map<number, string[]>;
  if (cachedOrders) {
    orders = cloneOrderMap(cachedOrders);
  } else {
    orders = linkGroupList.length ? optimizeOrders() : cloneOrderMap(baseOrder);
    const cacheEntry = cachedForTree || new Map<number, Map<number, string[]>>();
    cacheEntry.set(normalizedVariant, cloneOrderMap(orders));
    if (!cachedForTree) orderingCache.set(tree, cacheEntry);
  }

  gens.forEach((gen) => {
    const row = orders.get(gen) || [];
    row.forEach((unitId, idx) => {
      const unit = unitById.get(unitId);
      if (unit) unit.order = idx;
    });
  });

  const gapBetween = (a: InternalUnit, b: InternalUnit): number => {
    const sharesParent = Array.from(a.parentUnitIds).some((id) => b.parentUnitIds.has(id));
    const areRelated = a.relatedUnitIds.has(b.id) || b.relatedUnitIds.has(a.id);
    return sharesParent || areRelated ? SIBLING_UNIT_GAP : UNIT_GAP;
  };

  // Initial left-to-right packing (satisfies minimum gaps and order constraints).
  unitsInGen.forEach((list) => {
    list.sort((a, b) => a.order - b.order);
    let cursor = 0;
    list.forEach((u, idx) => {
      u.x = cursor;
      cursor += u.width;
      const next = list[idx + 1];
      if (next) cursor += gapBetween(u, next);
    });
  });

  // Coordinate refinement: pull units toward their parents/children while keeping order and gaps.
  const relaxRow = (gen: number, direction: 'down' | 'up') => {
    const list = unitsInGen.get(gen);
    if (!list || !list.length) return;
    const sums = new Map<string, number>();
    const weights = new Map<string, number>();
    linkGroupList.forEach((links) => {
      links.forEach((link) => {
        if (direction === 'down') {
          if (link.childGen !== gen || link.parentGen >= gen) return;
          const parentUnit = unitById.get(link.parentUnitId);
          const childUnit = unitById.get(link.childUnitId);
          if (!parentUnit || !childUnit) return;
          const desiredLeft = parentUnit.x + link.parentFraction * parentUnit.width - link.childFraction * childUnit.width;
          sums.set(childUnit.id, (sums.get(childUnit.id) || 0) + desiredLeft);
          weights.set(childUnit.id, (weights.get(childUnit.id) || 0) + 1);
        } else {
          if (link.parentGen !== gen || link.childGen <= gen) return;
          const parentUnit = unitById.get(link.parentUnitId);
          const childUnit = unitById.get(link.childUnitId);
          if (!parentUnit || !childUnit) return;
          const desiredLeft = childUnit.x + link.childFraction * childUnit.width - link.parentFraction * parentUnit.width;
          sums.set(parentUnit.id, (sums.get(parentUnit.id) || 0) + desiredLeft);
          weights.set(parentUnit.id, (weights.get(parentUnit.id) || 0) + 1);
        }
      });
    });
    if (!sums.size) return;

    const cumulative: number[] = [];
    let offset = 0;
    list.forEach((u, idx) => {
      if (idx > 0) {
        const prev = list[idx - 1];
        offset += prev.width + gapBetween(prev, u);
      }
      cumulative[idx] = offset;
    });
    const values: number[] = [];
    const isoWeights: number[] = [];
    list.forEach((u, idx) => {
      const weight = weights.get(u.id) || 0;
      const desiredLeft = weight > 0 ? (sums.get(u.id) || 0) / weight : u.x;
      values.push(desiredLeft - cumulative[idx]);
      isoWeights.push(weight > 0 ? weight : 0.25);
    });
    const solved = isotonicRegression(values, isoWeights);
    list.forEach((u, idx) => {
      u.x = solved[idx] + cumulative[idx];
    });
  };

  for (let pass = 0; pass < 8; pass += 1) {
    for (let g = minGen; g <= maxGen; g += 1) relaxRow(g, 'down');
    for (let g = maxGen; g >= minGen; g -= 1) relaxRow(g, 'up');
  }

  // Align horizontally so the focal root's unit sits at x-center = 0.
  const rootUnitId = unitOfPerson.get(rootPerson.id);
  const rootUnit = rootUnitId ? unitById.get(rootUnitId) : undefined;
  const anchorCenter = rootUnit ? rootUnit.x + rootUnit.width / 2 : 0;
  const offsetX = -anchorCenter;

  const positions = new Map<string, PositionedPerson>();
  const unitBoxes: UnitBox[] = [];
  const generationRows: Array<{ gen: number; y: number; centerY: number }> = [];

  gens.forEach((gen) => {
    const list = (unitsInGen.get(gen) || []).slice().sort((a, b) => a.order - b.order);
    const y = (gen - minGen) * ROW_PITCH;
    generationRows.push({ gen, y, centerY: y + CARD_H / 2 });

    list.forEach((u) => {
      // Offsets are stored in final screen/world coordinates. The mirror pass negates x,
      // so pre-mirror positions receive the opposite offset to keep drag direction natural.
      const memberPositions = u.memberIds.map((pid, indexInUnit) => {
        const dx = manualXOffset(pid, tree, xOverrides);
        return {
          id: pid,
          x: u.x + offsetX + indexInUnit * (CARD_W + COUPLE_GAP) + (mirror ? -dx : dx),
          y,
          gen,
          unitId: u.id,
        };
      });
      const boxMinX = Math.min(...memberPositions.map((p) => p.x));
      const boxMaxX = Math.max(...memberPositions.map((p) => p.x + CARD_W));
      const width = boxMaxX - boxMinX;
      unitBoxes.push({
        id: u.id,
        memberIds: u.memberIds,
        gen,
        x: boxMinX,
        y,
        width,
        centerX: boxMinX + width / 2,
      });
      memberPositions.forEach((pos) => {
        positions.set(pos.id, pos);
      });
    });
  });

  // Family connectors grouped by exact set of parents.
  const childGroups = new Map<string, { parentIds: string[]; childIds: string[] }>();
  tree.people.forEach((child) => {
    const validParents = child.parents.filter((pid) => positions.has(pid)).sort();
    if (!validParents.length) return;
    const key = validParents.join('|');
    if (!childGroups.has(key)) childGroups.set(key, { parentIds: validParents, childIds: [] });
    childGroups.get(key)!.childIds.push(child.id);
  });

  const familyConnectors: FamilyConnector[] = [];
  childGroups.forEach(({ parentIds, childIds }, key) => {
    const parentPositions = parentIds.map((id) => positions.get(id)!).filter(Boolean);
    const targets = childIds
      .map((id) => positions.get(id))
      .filter((p): p is PositionedPerson => Boolean(p))
      .sort((a, b) => a.x - b.x)
      .map((p) => ({ id: p.id, x: p.x + CARD_W / 2, y: p.y }));

    if (!parentPositions.length || !targets.length) return;

    let anchorX = parentPositions.reduce((sum, p) => sum + p.x + CARD_W / 2, 0) / parentPositions.length;
    // If two parents are not next to each other inside a multi-spouse unit (another card sits
    // between them), attach the family stem to the parent closer to the unit center instead of
    // averaging across the unrelated card in between.
    if (parentIds.length === 2 && parentPositions.length === 2) {
      const parentUnitId = unitOfPerson.get(parentIds[0]);
      const parentUnit = parentUnitId ? unitById.get(parentUnitId) : undefined;
      if (parentUnit && parentUnitId === unitOfPerson.get(parentIds[1])) {
        const slotA = parentUnit.memberIds.indexOf(parentIds[0]);
        const slotB = parentUnit.memberIds.indexOf(parentIds[1]);
        if (slotA >= 0 && slotB >= 0 && Math.abs(slotA - slotB) > 1) {
          const unitCenter = (parentUnit.memberIds.length - 1) / 2;
          const pick = Math.abs(slotA - unitCenter) <= Math.abs(slotB - unitCenter) ? 0 : 1;
          anchorX = parentPositions[pick].x + CARD_W / 2;
        }
      }
    }
    const anchorY = Math.max(...parentPositions.map((p) => p.y + CARD_H));
    const minChildY = Math.min(...targets.map((t) => t.y));
    const busY = anchorY + Math.max(28, (minChildY - anchorY) * 0.46);

    familyConnectors.push({
      id: `fam-${key}`,
      parentIds,
      childIds: childIds.filter((id) => positions.has(id)),
      anchorX,
      anchorY,
      busY,
      minChildX: Math.min(...targets.map((t) => t.x)),
      maxChildX: Math.max(...targets.map((t) => t.x)),
      targets,
      relatedIds: Array.from(new Set([...parentIds, ...childIds])),
    });
  });

  // Connectors between adjacent cards inside a unit: hearts for spouses, plain strips for co-parents.
  const spouseConnectors: SpouseConnector[] = [];
  unitsInGen.forEach((list) => {
    list.forEach((u) => {
      for (let i = 0; i < u.memberIds.length; i += 1) {
        for (let j = i + 1; j < u.memberIds.length; j += 1) {
          const a = positions.get(u.memberIds[i]);
          const b = positions.get(u.memberIds[j]);
          if (!a || !b) continue;
          const pA = byId.get(a.id);
          const pB = byId.get(b.id);
          const areSpouses = Boolean(pA?.spouses.includes(b.id) || pB?.spouses.includes(a.id));
          const areCoParents = coParentPairs.has(pairKey(a.id, b.id));
          if (!areSpouses && !areCoParents) continue;
          const kind: SpouseConnector['kind'] = areSpouses ? 'spouse' : 'coparent';
          if (j === i + 1) {
            const x1 = a.x + CARD_W;
            const x2 = b.x;
            spouseConnectors.push({
              id: `${kind === 'spouse' ? 'sp' : 'cp'}-${a.id}-${b.id}`,
              fromId: a.id,
              toId: b.id,
              x1,
              x2,
              y: a.y + CARD_H * 0.42,
              midX: (x1 + x2) / 2,
              kind,
            });
          } else {
            // Partners separated by other cards: draw an arc above the cards so the link stays visible.
            const x1 = a.x + CARD_W / 2;
            const x2 = b.x + CARD_W / 2;
            spouseConnectors.push({
              id: `${kind === 'spouse' ? 'sp' : 'cp'}-${a.id}-${b.id}`,
              fromId: a.id,
              toId: b.id,
              x1,
              x2,
              y: a.y,
              midX: (x1 + x2) / 2,
              kind,
              arcLift: 26 + Math.max(0, j - i - 2) * 9,
            });
          }
        }
      }
    });
  });

  applyConnectorLanes(familyConnectors);

  if (mirror) {
    positions.forEach((p) => {
      p.x = -p.x - CARD_W;
    });
    unitBoxes.forEach((u) => {
      u.x = -(u.x + u.width);
      u.centerX = -u.centerX;
    });
    familyConnectors.forEach((fc) => {
      fc.anchorX = -fc.anchorX;
      const oldMin = fc.minChildX;
      const oldMax = fc.maxChildX;
      fc.minChildX = -oldMax;
      fc.maxChildX = -oldMin;
      fc.targets.forEach((t) => {
        t.x = -t.x;
      });
    });
    spouseConnectors.forEach((sc) => {
      const nextX1 = -sc.x2;
      const nextX2 = -sc.x1;
      sc.x1 = nextX1;
      sc.x2 = nextX2;
      sc.midX = (sc.x1 + sc.x2) / 2;
    });
  }

  applyConnectorBridges(familyConnectors, spouseConnectors);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  positions.forEach((p) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + CARD_W);
    maxY = Math.max(maxY, p.y + CARD_H);
  });

  return {
    positions,
    units: unitBoxes,
    familyConnectors,
    spouseConnectors,
    generationRows,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY },
  };
}

function fmtCoord(value: number): string {
  return value.toFixed(1);
}

/**
 * Emits path commands for a horizontal run, replacing a short stretch around each
 * bridge x with a raised semicircular hop (a "bridge" over the crossing vertical line).
 */
function horizontalRunCommands(
  startX: number,
  endX: number,
  y: number,
  bridges: number[],
  bridgeRadius: number,
): string {
  const dir = endX >= startX ? 1 : -1;
  const usable = bridges
    .filter((bx) =>
      dir > 0
        ? bx - bridgeRadius > startX + 0.5 && bx + bridgeRadius < endX - 0.5
        : bx + bridgeRadius < startX - 0.5 && bx - bridgeRadius > endX + 0.5,
    )
    .sort((a, b) => (dir > 0 ? a - b : b - a));

  let d = '';
  usable.forEach((bx) => {
    const nearX = bx - dir * bridgeRadius;
    const farX = bx + dir * bridgeRadius;
    const c1x = bx - dir * bridgeRadius * 0.55;
    const c2x = bx + dir * bridgeRadius * 0.55;
    const humpY = y - bridgeRadius * 1.33;
    d += ` L ${fmtCoord(nearX)} ${fmtCoord(y)}`;
    d += ` C ${fmtCoord(c1x)} ${fmtCoord(humpY)} ${fmtCoord(c2x)} ${fmtCoord(humpY)} ${fmtCoord(farX)} ${fmtCoord(y)}`;
  });
  d += ` L ${fmtCoord(endX)} ${fmtCoord(y)}`;
  return d;
}

export interface BridgeRun {
  y: number;
  xs: number[];
  radius?: number;
}

/**
 * Straight horizontal connector (e.g. spouse/co-parent link) with optional bridge hops.
 */
export function horizontalConnectorPath(x1: number, x2: number, y: number, bridges: number[] = []): string {
  let d = `M ${fmtCoord(x1)} ${fmtCoord(y)}`;
  d += horizontalRunCommands(x1, x2, y, bridges, BRIDGE_RADIUS);
  return d;
}

/**
 * Builds a rounded orthogonal connector path from a parent anchor to a child card.
 * `bridges` lists x positions of crossing lines on the horizontal bus where the path hops.
 */
export function childConnectorPath(
  anchorX: number,
  anchorY: number,
  busY: number,
  childX: number,
  childY: number,
  bridges: number[] = [],
): string {
  const points: Array<[number, number]> = [
    [anchorX, anchorY],
    [anchorX, busY],
  ];
  if (Math.abs(childX - anchorX) > 0.5) {
    points.push([childX, busY]);
  }
  points.push([childX, childY]);
  return roundedPolyline(
    points,
    CORNER_RADIUS,
    bridges.length ? { y: busY, xs: bridges, radius: BRIDGE_RADIUS } : undefined,
  );
}

export function roundedPolyline(
  points: Array<[number, number]>,
  radius: number,
  bridgeRun?: BridgeRun,
): string {
  if (points.length < 2) return '';

  const count = points.length;
  const trims = new Array<number>(count).fill(0);
  for (let i = 1; i < count - 1; i += 1) {
    const [px, py] = points[i - 1];
    const [cx, cy] = points[i];
    const [nx, ny] = points[i + 1];
    const lenIn = Math.hypot(cx - px, cy - py);
    const lenOut = Math.hypot(nx - cx, ny - cy);
    if (lenIn >= 0.01 && lenOut >= 0.01) {
      trims[i] = Math.min(radius, lenIn / 2, lenOut / 2);
    }
  }

  let d = `M ${fmtCoord(points[0][0])} ${fmtCoord(points[0][1])}`;

  for (let i = 0; i < count - 1; i += 1) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.01) continue;

    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    const startTrim = trims[i];
    const endTrim = trims[i + 1];
    const startX = ax + ux * startTrim;
    const startY = ay + uy * startTrim;
    const endX = bx - ux * endTrim;
    const endY = by - uy * endTrim;

    const isHorizontal = Math.abs(ay - by) < 0.01;
    if (isHorizontal && bridgeRun && Math.abs(ay - bridgeRun.y) < 0.5 && bridgeRun.xs.length) {
      d += horizontalRunCommands(startX, endX, ay, bridgeRun.xs, bridgeRun.radius ?? BRIDGE_RADIUS);
    } else {
      d += ` L ${fmtCoord(endX)} ${fmtCoord(endY)}`;
    }

    if (i + 1 < count - 1 && trims[i + 1] > 0) {
      const [nx, ny] = points[i + 2];
      const lenOut = Math.hypot(nx - bx, ny - by);
      const nux = (nx - bx) / lenOut;
      const nuy = (ny - by) / lenOut;
      const qx = bx + nux * trims[i + 1];
      const qy = by + nuy * trims[i + 1];
      d += ` Q ${fmtCoord(bx)} ${fmtCoord(by)} ${fmtCoord(qx)} ${fmtCoord(qy)}`;
    }
  }

  return d;
}
