import {
  AVATAR_COLORS,
  createId,
  FamilyTreeData,
  Gender,
  Person,
  PersonDraft,
  RelationKind,
  colorForId,
} from '../types';

export function fullName(p: Pick<Person, 'firstName' | 'lastName' | 'patronymic'>, includePatronymic = false): string {
  const parts = [p.lastName, p.firstName];
  if (includePatronymic && p.patronymic) parts.push(p.patronymic);
  return parts.filter(Boolean).join(' ').trim() || 'Без имени';
}

export function displayName(p: Pick<Person, 'firstName' | 'lastName'>): string {
  return `${p.firstName || ''} ${p.lastName || ''}`.trim() || 'Без имени';
}

export function initialsOf(p: Pick<Person, 'firstName' | 'lastName'>): string {
  const a = (p.firstName || '').trim()[0] || '';
  const b = (p.lastName || '').trim()[0] || '';
  return (a + b).toUpperCase() || '?';
}

export function extractYear(value?: string): number | null {
  if (!value) return null;
  const match = value.match(/(1[5-9]\d{2}|20\d{2}|21\d{2})/);
  return match ? Number(match[1]) : null;
}

export function formatLifeYears(p: Person): string {
  const b = extractYear(p.birthDate);
  const d = extractYear(p.deathDate);
  if (b && d) return `${b} — ${d}`;
  if (b && !d) return `род. ${b}`;
  if (!b && d) return `— ${d}`;
  if (p.birthDate) return `род. ${p.birthDate}`;
  return 'Годы не указаны';
}

export function genderLabel(g: Gender): string {
  if (g === 'male') return 'Мужской';
  if (g === 'female') return 'Женский';
  return 'Не указан';
}

export function getPerson(people: Person[], id?: string): Person | undefined {
  if (!id) return undefined;
  return people.find((p) => p.id === id);
}

export function getChildren(people: Person[], id: string): Person[] {
  return people.filter((p) => p.parents.includes(id));
}

export function getSiblings(people: Person[], id: string): Person[] {
  const me = getPerson(people, id);
  if (!me) return [];
  return people.filter((p) => {
    if (p.id === id) return false;
    if (me.siblings.includes(p.id) || p.siblings.includes(id)) return true;
    return me.parents.some((parentId) => p.parents.includes(parentId));
  });
}

export function getSpouses(people: Person[], id: string): Person[] {
  const me = getPerson(people, id);
  if (!me) return [];
  const ids = new Set(me.spouses);
  people.forEach((p) => {
    if (p.spouses.includes(id)) ids.add(p.id);
  });
  return people.filter((p) => ids.has(p.id));
}

export function uniqueStrings(items: string[]): string[] {
  return Array.from(new Set(items.filter(Boolean)));
}

export function normalizePerson(raw: Partial<Person> & { id?: string }, fallbackIndex = 0): Person {
  const id = typeof raw.id === 'string' && raw.id ? raw.id : createId();
  const gender: Gender = raw.gender === 'male' || raw.gender === 'female' ? raw.gender : 'unknown';
  return {
    id,
    firstName: typeof raw.firstName === 'string' ? raw.firstName : '',
    lastName: typeof raw.lastName === 'string' ? raw.lastName : '',
    patronymic: typeof raw.patronymic === 'string' ? raw.patronymic : '',
    maidenName: typeof raw.maidenName === 'string' ? raw.maidenName : '',
    gender,
    birthDate: typeof raw.birthDate === 'string' ? raw.birthDate : '',
    deathDate: typeof raw.deathDate === 'string' ? raw.deathDate : '',
    birthPlace: typeof raw.birthPlace === 'string' ? raw.birthPlace : '',
    occupation: typeof raw.occupation === 'string' ? raw.occupation : '',
    bio: typeof raw.bio === 'string' ? raw.bio : '',
    avatar: typeof raw.avatar === 'string' && raw.avatar.startsWith('data:') ? raw.avatar : undefined,
    color: typeof raw.color === 'string' && raw.color ? raw.color : AVATAR_COLORS[fallbackIndex % AVATAR_COLORS.length] || colorForId(id),
    parents: Array.isArray(raw.parents) ? raw.parents.filter((x): x is string => typeof x === 'string') : [],
    spouses: Array.isArray(raw.spouses) ? raw.spouses.filter((x): x is string => typeof x === 'string') : [],
    siblings: Array.isArray(raw.siblings) ? raw.siblings.filter((x): x is string => typeof x === 'string') : [],
  };
}

export function normalizeTree(raw: Partial<FamilyTreeData> | null | undefined): FamilyTreeData {
  const sourcePeople = Array.isArray(raw?.people) ? raw!.people : [];
  const idMap = new Map<string, string>();
  const seenIds = new Set<string>();
  const people: Person[] = sourcePeople.map((p, idx) => {
    const person = normalizePerson(p || {}, idx);
    const originalId = typeof p?.id === 'string' ? p.id : '';
    if (seenIds.has(person.id)) {
      person.id = createId();
    }
    seenIds.add(person.id);
    if (originalId && !idMap.has(originalId)) idMap.set(originalId, person.id);
    idMap.set(person.id, person.id);
    return person;
  });

  const byId = new Map(people.map((p) => [p.id, p]));
  people.forEach((p) => {
    p.parents = uniqueStrings(p.parents.map((id) => idMap.get(id) || id)).filter((id) => id !== p.id && byId.has(id));
    p.spouses = uniqueStrings(p.spouses.map((id) => idMap.get(id) || id)).filter((id) => id !== p.id && byId.has(id));
    p.siblings = uniqueStrings(p.siblings.map((id) => idMap.get(id) || id)).filter((id) => id !== p.id && byId.has(id));
  });

  // Make spouse and explicit sibling links symmetric.
  people.forEach((p) => {
    p.spouses.forEach((sid) => {
      const s = byId.get(sid);
      if (s && !s.spouses.includes(p.id)) s.spouses.push(p.id);
    });
    p.siblings.forEach((sid) => {
      const s = byId.get(sid);
      if (s && !s.siblings.includes(p.id)) s.siblings.push(p.id);
    });
  });

  const requestedRoot = typeof raw?.rootId === 'string' ? raw.rootId : '';
  const mappedRoot = idMap.get(requestedRoot) || requestedRoot;
  const rootId = byId.has(mappedRoot) ? mappedRoot : people[0]?.id || '';

  const xOffsets: Record<string, number> = {};
  if (raw?.xOffsets && typeof raw.xOffsets === 'object' && !Array.isArray(raw.xOffsets)) {
    Object.entries(raw.xOffsets).forEach(([originalId, value]) => {
      const mappedId = idMap.get(originalId) || originalId;
      if (!byId.has(mappedId)) return;
      if (typeof value !== 'number' || !Number.isFinite(value)) return;
      const rounded = Math.round(value);
      if (Math.abs(rounded) < 1) return;
      xOffsets[mappedId] = rounded;
    });
  }

  return {
    version: 1,
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name : 'Моё семейное древо',
    rootId,
    people,
    ...(Object.keys(xOffsets).length ? { xOffsets } : {}),
    updatedAt: new Date().toISOString(),
  };
}

export interface AddPersonOptions {
  draft: PersonDraft;
  relation: RelationKind;
  anchorId?: string;
  coParentId?: string;
  partnerParentOfAnchor?: boolean;
  existingPersonId?: string;
}

export function addPersonToTree(tree: FamilyTreeData, options: AddPersonOptions): { tree: FamilyTreeData; personId: string } {
  const next = structuredCloneSafe(tree);
  const anchor = getPerson(next.people, options.anchorId);

  let person: Person;
  if (options.existingPersonId) {
    const existing = getPerson(next.people, options.existingPersonId);
    if (!existing) throw new Error('Выбранный человек не найден');
    if (anchor && existing.id === anchor.id) throw new Error('Нельзя связать человека с самим собой');
    person = existing;
  } else {
    person = {
      ...options.draft,
      firstName: options.draft.firstName.trim(),
      lastName: options.draft.lastName.trim(),
      patronymic: options.draft.patronymic.trim(),
      maidenName: options.draft.maidenName.trim(),
      id: createId(),
      parents: [],
      spouses: [],
      siblings: [],
    };
    if (!person.firstName && !person.lastName) person.firstName = 'Без имени';
    next.people.push(person);
  }

  if (anchor && person.id !== anchor.id) {
    if (options.relation === 'parent') {
      anchor.parents = uniqueStrings([...anchor.parents, person.id]);
      if (options.partnerParentOfAnchor) {
        anchor.parents.forEach((pid) => {
          if (pid !== person.id) {
            const otherParent = getPerson(next.people, pid);
            if (otherParent) {
              person.spouses = uniqueStrings([...person.spouses, otherParent.id]);
              otherParent.spouses = uniqueStrings([...otherParent.spouses, person.id]);
            }
          }
        });
      }
    } else if (options.relation === 'child') {
      person.parents = uniqueStrings([...person.parents, anchor.id]);
      if (options.coParentId && options.coParentId !== person.id) {
        person.parents = uniqueStrings([...person.parents, options.coParentId]);
      }
    } else if (options.relation === 'spouse') {
      anchor.spouses = uniqueStrings([...anchor.spouses, person.id]);
      person.spouses = uniqueStrings([...person.spouses, anchor.id]);
    } else if (options.relation === 'sibling') {
      anchor.siblings = uniqueStrings([...anchor.siblings, person.id]);
      person.siblings = uniqueStrings([...person.siblings, anchor.id]);
      anchor.parents.forEach((pid) => {
        if (!person.parents.includes(pid)) person.parents.push(pid);
      });
    }
  }

  return { tree: normalizeTree(next), personId: person.id };
}

export function updatePersonInTree(tree: FamilyTreeData, id: string, draft: PersonDraft): FamilyTreeData {
  const next = structuredCloneSafe(tree);
  const person = getPerson(next.people, id);
  if (!person) return tree;
  const trimmedFirst = draft.firstName.trim();
  const trimmedLast = draft.lastName.trim();
  Object.assign(person, {
    ...draft,
    firstName: trimmedFirst || (trimmedLast ? '' : 'Без имени'),
    lastName: trimmedLast,
    patronymic: draft.patronymic.trim(),
    maidenName: draft.maidenName.trim(),
  });
  return normalizeTree(next);
}

export function removeSpouseLink(tree: FamilyTreeData, personId: string, spouseId: string): FamilyTreeData {
  const a = getPerson(tree.people, personId);
  const b = getPerson(tree.people, spouseId);
  if (!a || !b) return tree;
  if (!a.spouses.includes(spouseId) && !b.spouses.includes(personId)) return tree;
  const next = structuredCloneSafe(tree);
  const nextA = getPerson(next.people, personId);
  const nextB = getPerson(next.people, spouseId);
  if (nextA) nextA.spouses = nextA.spouses.filter((id) => id !== spouseId);
  if (nextB) nextB.spouses = nextB.spouses.filter((id) => id !== personId);
  return normalizeTree(next);
}

export function deletePersonFromTree(tree: FamilyTreeData, id: string): FamilyTreeData {
  const target = getPerson(tree.people, id);
  if (!target) return tree;
  const next = structuredCloneSafe(tree);
  next.people = next.people.filter((p) => p.id !== id);
  next.people.forEach((p) => {
    p.parents = p.parents.filter((pid) => pid !== id);
    p.spouses = p.spouses.filter((sid) => sid !== id);
    p.siblings = p.siblings.filter((sid) => sid !== id);
  });
  if (next.rootId === id) {
    next.rootId = target.spouses[0] || target.parents[0] || getChildren(next.people, id)[0]?.id || next.people[0]?.id || '';
  }
  return normalizeTree(next);
}

export function setRootInTree(tree: FamilyTreeData, id: string): FamilyTreeData {
  if (!getPerson(tree.people, id)) return tree;
  return { ...tree, rootId: id, updatedAt: new Date().toISOString() };
}

export function structuredCloneSafe<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Computes each person's generation relative to the focal root.
 * Root = 0, parents = -1, children = +1, spouses and siblings share level.
 */
export function computeGenerations(tree: FamilyTreeData): Map<string, number> {
  const { people, rootId } = tree;
  const gen = new Map<string, number>();
  if (!people.length) return gen;

  const byId = new Map(people.map((p) => [p.id, p]));
  const edges = new Map<string, Array<{ to: string; weight: number }>>();
  people.forEach((p) => edges.set(p.id, []));

  people.forEach((p) => {
    p.parents.forEach((pid) => {
      if (!byId.has(pid)) return;
      edges.get(p.id)!.push({ to: pid, weight: -1 });
      edges.get(pid)!.push({ to: p.id, weight: 1 });
    });
    getSpouses(people, p.id).forEach((s) => {
      edges.get(p.id)!.push({ to: s.id, weight: 0 });
    });
    getSiblings(people, p.id).forEach((s) => {
      edges.get(p.id)!.push({ to: s.id, weight: 0 });
    });
  });

  const startId = byId.has(rootId) ? rootId : people[0].id;
  const visited = new Set<string>([startId]);
  gen.set(startId, 0);
  const queue: string[] = [startId];

  while (queue.length) {
    const current = queue.shift()!;
    const base = gen.get(current) || 0;
    const neighbors = edges.get(current) || [];
    // Traverse zero-weight links (spouses/siblings) first so couples stay on one level.
    const ordered = [...neighbors].sort((a, b) => Math.abs(a.weight) - Math.abs(b.weight));
    for (const { to, weight } of ordered) {
      if (visited.has(to)) continue;
      visited.add(to);
      gen.set(to, base + weight);
      queue.push(to);
    }
  }

  // Relax parent -> child constraints a few times without unbounded cycles.
  const peopleSorted = [...people].sort((a, b) => (gen.get(a.id) ?? 0) - (gen.get(b.id) ?? 0));
  for (let pass = 0; pass < 8; pass += 1) {
    let changed = false;
    for (const p of peopleSorted) {
      if (!gen.has(p.id)) continue;
      for (const child of getChildren(people, p.id)) {
        if (!gen.has(child.id)) continue;
        const desired = (gen.get(p.id) || 0) + 1;
        if ((gen.get(child.id) || 0) < desired && desired < 30) {
          gen.set(child.id, desired);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  // Place disconnected components below the main tree.
  let maxConnectedGen = Math.max(0, ...Array.from(gen.values()));
  let offset = maxConnectedGen + 2;
  const unvisited = people.filter((p) => !gen.has(p.id));
  const seen = new Set<string>();
  for (const seed of unvisited) {
    if (seen.has(seed.id)) continue;
    const local = new Map<string, number>([[seed.id, 0]]);
    const q = [seed.id];
    seen.add(seed.id);
    while (q.length) {
      const cur = q.shift()!;
      for (const { to, weight } of edges.get(cur) || []) {
        if (seen.has(to)) continue;
        seen.add(to);
        local.set(to, (local.get(cur) || 0) + weight);
        q.push(to);
      }
    }
    const minLocal = Math.min(...Array.from(local.values()));
    const maxLocal = Math.max(...Array.from(local.values()));
    local.forEach((value, id) => gen.set(id, value - minLocal + offset));
    offset += maxLocal - minLocal + 2;
  }

  return gen;
}

export function generationLabel(diff: number): string {
  switch (diff) {
    case -1:
      return 'Поколение родителей';
    case -2:
      return 'Дедушки и бабушки';
    case -3:
      return 'Прадедушки и прабабушки';
    case -4:
      return 'Прапрадедушки и прапрабабушки';
    case 0:
      return 'Центральное поколение';
    case 1:
      return 'Поколение детей';
    case 2:
      return 'Поколение внуков';
    case 3:
      return 'Поколение правнуков';
    default:
      if (diff < -4) return `Предки · поколение ${diff}`;
      return `Потомки · поколение +${diff}`;
  }
}

type StepType = 'up' | 'down' | 'spouse' | 'sib';

interface KinshipStep {
  type: StepType;
  personId: string;
  fromId: string;
}

function keyOfSteps(steps: StepType[]): string {
  return steps.join(',');
}

export function kinshipToRoot(tree: FamilyTreeData, targetId: string): string {
  const { people, rootId } = tree;
  if (targetId === rootId) return 'Центр древа';
  const root = getPerson(people, rootId);
  const target = getPerson(people, targetId);
  if (!root || !target) return 'Родственник';

  // Dijkstra with slightly higher cost for spouse/sibling detours so direct blood paths win ties.
  const dist = new Map<string, number>([[rootId, 0]]);
  const prev = new Map<string, KinshipStep>();
  const visited = new Set<string>();

  while (true) {
    let current: string | null = null;
    let best = Infinity;
    for (const [id, d] of dist.entries()) {
      if (!visited.has(id) && d < best) {
        best = d;
        current = id;
      }
    }
    if (!current || current === targetId) break;
    visited.add(current);

    const links: Array<{ to: string; type: StepType; cost: number }> = [];
    const person = getPerson(people, current);
    if (!person) continue;
    person.parents.forEach((id) => links.push({ to: id, type: 'up', cost: 10 }));
    getChildren(people, person.id).forEach((c) => links.push({ to: c.id, type: 'down', cost: 10 }));
    getSiblings(people, person.id).forEach((s) => links.push({ to: s.id, type: 'sib', cost: 10.5 }));
    getSpouses(people, person.id).forEach((s) => links.push({ to: s.id, type: 'spouse', cost: 11 }));

    for (const link of links) {
      if (visited.has(link.to)) continue;
      const nextCost = best + link.cost;
      if (nextCost < (dist.get(link.to) ?? Infinity)) {
        dist.set(link.to, nextCost);
        prev.set(link.to, { type: link.type, personId: link.to, fromId: current });
      }
    }
  }

  if (!prev.has(targetId)) return 'Отдельная ветка';

  const ordered: KinshipStep[] = [];
  let node = targetId;
  const guard = new Set<string>();
  while (node !== rootId && !guard.has(node)) {
    guard.add(node);
    const st = prev.get(node);
    if (!st) return 'Родственник';
    ordered.unshift(st);
    node = st.fromId;
  }
  if (node !== rootId) return 'Родственник';

  return describeSteps(ordered, root, people);
}

function describeSteps(steps: KinshipStep[], root: Person, people: Person[]): string {
  const g = steps[steps.length - 1] ? getPerson(people, steps[steps.length - 1].personId)?.gender : 'unknown';
  const male = g !== 'female';
  const rootMale = root.gender !== 'female';
  const key = keyOfSteps(steps.map((s) => s.type));

  const table: Record<string, string> = {
    up: male ? 'Отец' : 'Мать',
    down: male ? 'Сын' : 'Дочь',
    spouse: male ? 'Муж' : 'Жена',
    sib: male ? 'Брат' : 'Сестра',
    'up,up': male ? 'Дедушка' : 'Бабушка',
    'down,down': male ? 'Внук' : 'Внучка',
    'up,up,up': male ? 'Прадедушка' : 'Прабабушка',
    'down,down,down': male ? 'Правнук' : 'Правнучка',
    'up,sib': male ? 'Дядя' : 'Тётя',
    'up,up,down': male ? 'Дядя' : 'Тётя',
    'sib,down': male ? 'Племянник' : 'Племянница',
    'up,sib,down': male ? 'Двоюродный брат' : 'Двоюродная сестра',
    'up,up,down,down': male ? 'Двоюродный брат' : 'Двоюродная сестра',
    'up,up,sib': male ? 'Двоюродный дедушка' : 'Двоюродная бабушка',
    'down,down,down,down': male ? 'Праправнук' : 'Праправнучка',
  };

  if (table[key]) return table[key];

  if (key === 'spouse,up') {
    if (male) return rootMale ? 'Тесть' : 'Свёкор';
    return rootMale ? 'Тёща' : 'Свекровь';
  }
  if (key === 'spouse,down') {
    return male ? 'Пасынок' : 'Падчерица';
  }
  if (key === 'down,spouse') {
    const child = getPerson(people, steps[0].personId);
    if (child?.gender === 'male') return 'Невестка';
    if (child?.gender === 'female') return 'Зять';
    return male ? 'Муж ребёнка' : 'Жена ребёнка';
  }
  if (key === 'sib,spouse') {
    const sib = getPerson(people, steps[0].personId);
    if (sib?.gender === 'male') return 'Жена брата';
    if (sib?.gender === 'female') return 'Муж сестры';
    return 'Супруг(а) брата / сестры';
  }
  if (key === 'spouse,sib') {
    if (male) return rootMale ? 'Шурин' : 'Деверь';
    return rootMale ? 'Свояченица' : 'Золовка';
  }
  if (key === 'up,sib,sib' || key === 'sib,sib') {
    return male ? 'Брат' : 'Сестра';
  }
  if (key === 'sib,down,down') return male ? 'Двоюродный племянник' : 'Двоюродная племянница';
  if (key === 'up,sib,down,down') return male ? 'Двоюродный племянник' : 'Двоюродная племянница';
  if (key === 'up,sib,sib,down' || key === 'up,up,sib,down') {
    return male ? 'Двоюродный брат' : 'Двоюродная сестра';
  }

  const types = steps.map((s) => s.type);
  if (types.every((t) => t === 'up')) return `Предок · ${types.length} пок.`;
  if (types.every((t) => t === 'down')) return `Потомок · ${types.length} пок.`;
  if (types.includes('spouse')) return 'Родственник супруга / супруги';
  return 'Родственник';
}
