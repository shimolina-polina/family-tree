#!/usr/bin/env tsx
/**
 * CLI для доступа к продовому API «Корней» от имени AI-помощника.
 * Требует PROD_URL и ADMIN_TOKEN (читаются из .env.prod, .env или окружения).
 *
 * Примеры:
 *   npm run prod-admin -- rooms
 *   npm run prod-admin -- get --room "Семья Соколовых"
 *   npm run prod-admin -- find --query "Михаил"
 *   npm run prod-admin -- add-person --room "Семья Соколовых" --name "Мария Иванова" \
 *       --gender female --birth 1990 --relative "Михаил Соколов" --relation child
 *   npm run prod-admin -- update-person --room "Семья Соколовых" --id demo-mikhail --bio "Новая биография"
 *   npm run prod-admin -- replace-tree --room "Семья Соколовых" --file tree.json
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  addPersonToTree,
  deletePersonFromTree,
  displayName,
  fullName,
  getPerson,
  normalizeTree,
  setRootInTree,
  updatePersonInTree,
} from '../src/utils/relationships';
import { AVATAR_COLORS, FamilyTreeData, Gender, Person, PersonDraft } from '../src/types';

type Opts = Record<string, string | boolean>;

function parseDotEnv(filePath: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return result;
  const text = fs.readFileSync(filePath, 'utf8');
  text.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const idx = trimmed.indexOf('=');
    if (idx < 0) return;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  });
  return result;
}

const rootDir = fileURLToPath(new URL('..', import.meta.url));
for (const envFile of ['.env.prod', '.env']) {
  const parsed = parseDotEnv(path.join(rootDir, envFile));
  Object.entries(parsed).forEach(([key, value]) => {
    if (process.env[key] === undefined) process.env[key] = value;
  });
}

const PROD_URL = (process.env.PROD_URL || '').replace(/\/+$/, '');
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';

interface ParsedArgs {
  command: string;
  opts: Opts;
  positional: string[];
}

function parseArgs(argv: string[]): ParsedArgs {
  const command = argv[0] || 'help';
  const opts: Opts = {};
  const positional: string[] = [];
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 0) {
        opts[arg.slice(2, eq)] = arg.slice(eq + 1);
        continue;
      }
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        opts[key] = next;
        i += 1;
      } else {
        opts[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { command, opts, positional };
}

const parsed = parseArgs(process.argv.slice(2));
const { command, opts, positional } = parsed;
const asJson = Boolean(opts.json);

function opt(key: string): string | undefined {
  const value = opts[key];
  return typeof value === 'string' ? value : undefined;
}

function requiredOpt(key: string): string {
  const value = opt(key);
  if (!value) throw new Error(`Не указан обязательный параметр --${key}`);
  return value;
}

function print(data: unknown, human?: string): void {
  if (asJson) {
    console.log(JSON.stringify(data, null, 2));
  } else {
    console.log(human ?? JSON.stringify(data, null, 2));
  }
}

async function apiFetch<T>(apiPath: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${PROD_URL}${apiPath}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${ADMIN_TOKEN}`,
      Accept: 'application/json',
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message =
      data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `HTTP ${res.status}: ${text.slice(0, 200)}`;
    throw new Error(message);
  }
  return data as T;
}

interface AdminRoomSummary {
  id: string;
  name: string;
  ownerName: string;
  memberCount: number;
  peopleCount: number;
  version: number;
  updatedAt: string;
  updatedByName: string;
}

interface AdminRoomState {
  id: string;
  name: string;
  ownerId: string;
  version: number;
  tree: FamilyTreeData;
  members: Array<{ id: string; displayName: string; login: string; role?: string }>;
  invites: Array<{ token: string }>;
  updatedAt: string;
  updatedByName: string;
  history?: unknown[];
}

async function listRooms(): Promise<AdminRoomSummary[]> {
  const res = await apiFetch<{ rooms: AdminRoomSummary[] }>('/api/admin/rooms');
  return res.rooms;
}

function resolveFromList<T>(items: T[], labelOf: (item: T) => string, idOf: (item: T) => string, query: string, kind: string): T {
  const exactId = items.find((item) => idOf(item) === query);
  if (exactId) return exactId;
  const q = query.trim().toLowerCase();
  const exactName = items.filter((item) => labelOf(item).trim().toLowerCase() === q);
  if (exactName.length === 1) return exactName[0];
  const partial = items.filter((item) => labelOf(item).toLowerCase().includes(q));
  if (partial.length === 1) return partial[0];
  if (!partial.length) throw new Error(`${kind} «${query}» не найден(а)`);
  throw new Error(
    `${kind} «${query}» неоднозначен(на): ${partial
      .map((item) => `${labelOf(item)} [${idOf(item)}]`)
      .join(', ')}. Укажите точный id.`,
  );
}

async function resolveRoom(query?: string): Promise<AdminRoomState> {
  const rooms = await listRooms();
  if (!rooms.length) throw new Error('На сервере нет комнат');
  let summary: AdminRoomSummary;
  if (query) {
    summary = resolveFromList(rooms, (r) => r.name, (r) => r.id, query, 'Комната');
  } else if (rooms.length === 1) {
    summary = rooms[0];
  } else {
    throw new Error(
      `Укажите --room. Доступные комнаты: ${rooms.map((r) => `«${r.name}» [${r.id}]`).join(', ')}`,
    );
  }
  const res = await apiFetch<{ room: AdminRoomState }>(`/api/admin/rooms/${encodeURIComponent(summary.id)}`);
  return res.room;
}

function personSearchStrings(p: Person): string[] {
  const direct = `${p.firstName} ${p.lastName} ${p.patronymic}`.trim().toLowerCase();
  return [
    fullName(p, true).toLowerCase(),
    fullName(p).toLowerCase(),
    displayName(p).toLowerCase(),
    direct.replace(/\s+/g, ' '),
    `${p.lastName} ${p.firstName}`.trim().toLowerCase(),
  ];
}

function resolvePerson(tree: FamilyTreeData, query: string): Person {
  const byId = getPerson(tree.people, query);
  if (byId) return byId;
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  const scored = tree.people
    .map((p) => {
      const variants = personSearchStrings(p);
      return { p, variants, exact: variants.includes(q), partial: variants.some((v) => v.includes(q)) };
    })
    .filter((entry) => entry.partial);
  if (!scored.length) throw new Error(`Человек «${query}» не найден в древе`);
  const exact = scored.filter((entry) => entry.exact);
  if (exact.length === 1) return exact[0].p;
  if (scored.length === 1) return scored[0].p;
  const list = (exact.length ? exact : scored).map(({ p }) => `${fullName(p, true)} [${p.id}]`).join(', ');
  throw new Error(`Найдено несколько человек по «${query}»: ${list}. Укажите точный id.`);
}

function draftFromPerson(p: Person): PersonDraft {
  return {
    firstName: p.firstName,
    lastName: p.lastName,
    patronymic: p.patronymic,
    maidenName: p.maidenName,
    gender: p.gender,
    birthDate: p.birthDate,
    deathDate: p.deathDate,
    birthPlace: p.birthPlace,
    occupation: p.occupation,
    bio: p.bio,
    avatar: p.avatar,
    color: p.color,
  };
}

function parseGender(value: string | undefined, fallback: Gender): Gender {
  if (!value) return fallback;
  const v = value.trim().toLowerCase();
  if (['male', 'm', 'м', 'муж', 'мужской'].includes(v)) return 'male';
  if (['female', 'f', 'ж', 'жен', 'женский'].includes(v)) return 'female';
  if (['unknown', 'u', 'не указан', 'неизвестно'].includes(v)) return 'unknown';
  throw new Error(`Неизвестный пол «${value}». Используйте male / female / unknown.`);
}

function applyDraftFields(draft: PersonDraft, options: Opts): void {
  const name = opt('name');
  if (name) {
    const parts = name.trim().split(/\s+/);
    draft.firstName = parts[0] || '';
    draft.lastName = parts.slice(1).join(' ');
  }
  if (opt('first') !== undefined) draft.firstName = opt('first')!;
  if (opt('last') !== undefined) draft.lastName = opt('last')!;
  if (opt('patronymic') !== undefined) draft.patronymic = opt('patronymic')!;
  if (opt('maiden') !== undefined) draft.maidenName = opt('maiden')!;
  if (opt('gender') !== undefined) draft.gender = parseGender(opt('gender'), draft.gender);
  if (opt('birth') !== undefined) draft.birthDate = opt('birth')!;
  if (opt('death') !== undefined) draft.deathDate = opt('death')!;
  if (opt('birthplace') !== undefined) draft.birthPlace = opt('birthplace')!;
  if (opt('occupation') !== undefined) draft.occupation = opt('occupation')!;
  if (opt('bio') !== undefined) draft.bio = opt('bio')!;
  if (opt('color') !== undefined) draft.color = opt('color')!;
}

interface SaveResult {
  room: AdminRoomState;
  historyEntry: { id: string; version: number; authorName: string; action: string } | null;
}

async function saveTree(room: AdminRoomState, tree: FamilyTreeData, action: string): Promise<SaveResult> {
  return apiFetch<SaveResult>(`/api/admin/rooms/${encodeURIComponent(room.id)}/tree`, {
    method: 'PUT',
    body: { tree, action },
  });
}

function requireConfig(): void {
  if (!PROD_URL) {
    throw new Error('Не задан PROD_URL. Добавьте его в .env.prod или окружение.');
  }
  if (!ADMIN_TOKEN) {
    throw new Error('Не задан ADMIN_TOKEN. Добавьте его в .env.prod (и в Variables на сервере).');
  }
}

function helpText(): string {
  return `Управление продом «Корней» (автор изменений в истории — AI-помощник)

Команды:
  rooms
      Список комнат на проде.

  get [--room <id|название>]
      Показать комнату и список людей (id, ФИО, годы).

  find --query <текст> [--room <id|название>]
      Найти человека по имени/фамилии/части ФИО.

  add-person --room <...> --name "Имя Фамилия" [--relative <id|ФИО>] [--relation child|parent|spouse|sibling|none]
             [--first ...] [--last ...] [--patronymic ...] [--maiden ...] [--gender male|female|unknown]
             [--birth ...] [--death ...] [--birthplace ...] [--occupation ...] [--bio ...]
             [--coparent <id|ФИО>] [--partner-parent] [--action "текст"]
      Добавить человека (и при необходимости связь с родственником).

  update-person --room <...> (--id <id> | --match <ФИО>) [--first ...] [--last ...] [--patronymic ...]
             [--maiden ...] [--gender ...] [--birth ...] [--death ...] [--birthplace ...]
             [--occupation ...] [--bio ...] [--color ...] [--action "текст"]
      Обновить сведения человека.

  delete-person --room <...> (--id <id> | --match <ФИО>) [--action "текст"]
      Удалить человека из древа.

  set-root --room <...> (--id <id> | --match <ФИО>) [--action "текст"]
      Сделать человека центром древа.

  remove-member --room <...> --user <id|логин|имя>
      Удалить участника из комнаты (только владелец комнаты или админ-токен).

  replace-tree --room <...> --file <tree.json> [--action "текст"]
      Полностью заменить древо комнаты (JSON FamilyTreeData).

  --json — выводить результат в JSON.
`;
}

async function main(): Promise<void> {
  if (command === 'help' || opts.help) {
    console.log(helpText());
    return;
  }
  requireConfig();

  if (command === 'rooms') {
    const rooms = await listRooms();
    print(
      { rooms },
      rooms.length
        ? rooms
            .map(
              (r) =>
                `${r.name} [${r.id}] — людей: ${r.peopleCount}, участников: ${r.memberCount}, v${r.version}, изм. ${r.updatedAt} (${r.updatedByName || '—'})`,
            )
            .join('\n')
        : 'Комнат нет.',
    );
    return;
  }

  if (command === 'get') {
    const room = await resolveRoom(opt('room') || positional[0]);
    const people = room.tree.people.map((p) => ({
      id: p.id,
      name: fullName(p, true),
      gender: p.gender,
      birthDate: p.birthDate,
      deathDate: p.deathDate,
      birthPlace: p.birthPlace,
      occupation: p.occupation,
      parents: p.parents,
      spouses: p.spouses,
    }));
    print(
      {
        room: {
          id: room.id,
          name: room.name,
          version: room.version,
          updatedAt: room.updatedAt,
          updatedByName: room.updatedByName,
          members: room.members.map((m) => m.displayName),
        },
        people,
        tree: room.tree,
      },
      [
        `Комната: ${room.name} [${room.id}] · v${room.version} · людей: ${people.length}`,
        `Участники: ${room.members.map((m) => m.displayName).join(', ') || '—'}`,
        ...people.map((p) => `- ${p.name} [${p.id}]${p.birthDate ? ` · род. ${p.birthDate}` : ''}${p.deathDate ? ` — ${p.deathDate}` : ''}`),
      ].join('\n'),
    );
    return;
  }

  if (command === 'find') {
    const query = (requiredOpt('query') || requiredOpt('match') || positional.join(' ')).trim();
    if (!query) throw new Error('Укажите --query "текст"');
    const rooms = opt('room') ? [await resolveRoom(opt('room'))] : await Promise.all((await listRooms()).map(async (r) => (await apiFetch<{ room: AdminRoomState }>(`/api/admin/rooms/${encodeURIComponent(r.id)}`)).room));
    const q = query.toLowerCase();
    const matches: Array<Record<string, unknown>> = [];
    rooms.forEach((room) => {
      room.tree.people.forEach((p) => {
        const hay = `${personSearchStrings(p).join(' ')} ${p.maidenName} ${p.birthDate} ${p.birthPlace}`.toLowerCase();
        if (hay.includes(q) || p.id === query) {
          matches.push({
            roomId: room.id,
            roomName: room.name,
            id: p.id,
            name: fullName(p, true),
            birthDate: p.birthDate,
            deathDate: p.deathDate,
            bio: p.bio,
            parents: p.parents,
            spouses: p.spouses,
          });
        }
      });
    });
    print(
      { matches },
      matches.length
        ? matches
            .map(
              (m) =>
                `${m.name} [${m.id}] — комната «${m.roomName}»${m.birthDate ? `, род. ${m.birthDate}` : ''}${m.deathDate ? ` — ${m.deathDate}` : ''}`,
            )
            .join('\n')
        : 'Ничего не найдено.',
    );
    return;
  }

  if (command === 'add-person') {
    const room = await resolveRoom(opt('room'));
    const relation = (opt('relation') || 'none') as 'child' | 'parent' | 'spouse' | 'sibling' | 'none';
    if (!['child', 'parent', 'spouse', 'sibling', 'none'].includes(relation)) {
      throw new Error('relation должен быть child | parent | spouse | sibling | none');
    }
    let anchorId: string | undefined;
    if (relation !== 'none') {
      const relative = requiredOpt('relative');
      anchorId = resolvePerson(room.tree, relative).id;
    }
    const color = opt('color') || AVATAR_COLORS[room.tree.people.length % AVATAR_COLORS.length];
    const draft: PersonDraft = {
      firstName: '',
      lastName: '',
      patronymic: '',
      maidenName: '',
      gender: 'unknown',
      birthDate: '',
      deathDate: '',
      birthPlace: '',
      occupation: '',
      bio: '',
      color,
    };
    applyDraftFields(draft, opts);
    if (!draft.firstName.trim() && !draft.lastName.trim()) {
      throw new Error('Укажите имя/фамилию: --name "Имя Фамилия" или --first/--last');
    }
    let coParentId: string | undefined;
    if (opt('coparent')) {
      coParentId = resolvePerson(room.tree, requiredOpt('coparent')).id;
    }
    const { tree, personId } = addPersonToTree(room.tree, {
      draft,
      relation,
      anchorId,
      coParentId,
      partnerParentOfAnchor: Boolean(opts['partner-parent']),
    });
    const added = getPerson(tree.people, personId);
    const action =
      opt('action') || `Добавлен(а) в древо: ${added ? displayName(added) : 'новый человек'}`;
    const saved = await saveTree(room, tree, action);
    print(
      {
        ok: true,
        roomId: room.id,
        version: saved.room.version,
        personId,
        person: added || null,
        action,
        author: saved.historyEntry?.authorName || 'AI-помощник',
      },
      `Готово: ${added ? fullName(added, true) : 'человек'} [${personId}] добавлен(а) в «${room.name}» · v${saved.room.version} · автор: ${saved.historyEntry?.authorName || 'AI-помощник'}`,
    );
    return;
  }

  if (command === 'update-person') {
    const room = await resolveRoom(opt('room'));
    const targetQuery = opt('id') || opt('match');
    if (!targetQuery) throw new Error('Укажите --id <id> или --match "ФИО"');
    const person = resolvePerson(room.tree, targetQuery);
    const draft = draftFromPerson(person);
    applyDraftFields(draft, opts);
    const tree = updatePersonInTree(room.tree, person.id, draft);
    const updated = getPerson(tree.people, person.id);
    const action = opt('action') || `Обновлены сведения: ${updated ? displayName(updated) : displayName(person)}`;
    const saved = await saveTree(room, tree, action);
    print(
      {
        ok: true,
        roomId: room.id,
        version: saved.room.version,
        personId: person.id,
        person: updated || null,
        action,
        author: saved.historyEntry?.authorName || 'AI-помощник',
      },
      `Готово: сведения ${updated ? fullName(updated, true) : ''} [${person.id}] обновлены · v${saved.room.version}`,
    );
    return;
  }

  if (command === 'delete-person') {
    const room = await resolveRoom(opt('room'));
    const targetQuery = opt('id') || opt('match');
    if (!targetQuery) throw new Error('Укажите --id <id> или --match "ФИО"');
    const person = resolvePerson(room.tree, targetQuery);
    const tree = deletePersonFromTree(room.tree, person.id);
    const action = opt('action') || `Удалён(а) из древа: ${displayName(person)}`;
    const saved = await saveTree(room, tree, action);
    print(
      {
        ok: true,
        roomId: room.id,
        version: saved.room.version,
        deletedId: person.id,
        action,
        author: saved.historyEntry?.authorName || 'AI-помощник',
      },
      `Готово: ${fullName(person, true)} [${person.id}] удалён(а) из «${room.name}» · v${saved.room.version}`,
    );
    return;
  }

  if (command === 'set-root') {
    const room = await resolveRoom(opt('room'));
    const targetQuery = opt('id') || opt('match');
    if (!targetQuery) throw new Error('Укажите --id <id> или --match "ФИО"');
    const person = resolvePerson(room.tree, targetQuery);
    const tree = setRootInTree(room.tree, person.id);
    const action = opt('action') || `Центр древа: ${displayName(person)}`;
    const saved = await saveTree(room, tree, action);
    print(
      {
        ok: true,
        roomId: room.id,
        version: saved.room.version,
        rootId: person.id,
        action,
        author: saved.historyEntry?.authorName || 'AI-помощник',
      },
      `Готово: ${fullName(person, true)} [${person.id}] — центр древа · v${saved.room.version}`,
    );
    return;
  }

  if (command === 'remove-member') {
    const room = await resolveRoom(opt('room'));
    const query = requiredOpt('user') || requiredOpt('id') || requiredOpt('match');
    const member = resolveFromList(
      room.members,
      (m) => `${m.displayName} ${m.login}`,
      (m) => m.id,
      query,
      'Участник',
    );
    if (member.id === room.ownerId) throw new Error('Нельзя удалить владельца комнаты');
    const saved = await apiFetch<{ room: AdminRoomState }>(
      `/api/admin/rooms/${encodeURIComponent(room.id)}/members/${encodeURIComponent(member.id)}`,
      { method: 'DELETE' },
    );
    print(
      {
        ok: true,
        roomId: room.id,
        removedUserId: member.id,
        removedName: member.displayName,
        members: saved.room.members.map((m) => ({ id: m.id, name: m.displayName, login: m.login, role: m.role })),
      },
      `Готово: ${member.displayName} (${member.login}) удалён(а) из комнаты «${room.name}»`,
    );
    return;
  }

  if (command === 'replace-tree') {
    const room = await resolveRoom(opt('room'));
    const file = requiredOpt('file');
    const raw = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), file), 'utf8'));
    const tree = normalizeTree(raw);
    const action = opt('action') || 'Обновлено древо от AI-помощника';
    const saved = await saveTree(room, tree, action);
    print(
      {
        ok: true,
        roomId: room.id,
        version: saved.room.version,
        peopleCount: tree.people.length,
        action,
        author: saved.historyEntry?.authorName || 'AI-помощник',
      },
      `Готово: древо «${room.name}» заменено (${tree.people.length} чел.) · v${saved.room.version}`,
    );
    return;
  }

  throw new Error(`Неизвестная команда «${command}». Запустите с help.`);
}

main().catch((err) => {
  console.error(`Ошибка: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
