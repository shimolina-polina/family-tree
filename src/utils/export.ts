import { FamilyTreeData, Gender, Person, createId } from '../types';
import { CARD_H, CARD_W, TreeLayout, childConnectorPath, horizontalConnectorPath } from './layout';
import {
  displayName,
  extractYear,
  fullName,
  generationLabel,
  getChildren,
  initialsOf,
  normalizeTree,
} from './relationships';

export type ExportFormat = 'gedcom' | 'json' | 'csv' | 'svg' | 'png';

export interface ExportOptions {
  includePhotos: boolean;
  baseFileName: string;
}

export interface ExportArtifact {
  blob: Blob;
  fileName: string;
  textPreview?: string;
}

const GED_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTH_NAMES: Record<string, number> = {
  января: 1,
  январь: 1,
  янв: 1,
  февраля: 2,
  февраль: 2,
  фев: 2,
  марта: 3,
  март: 3,
  мар: 3,
  апреля: 4,
  апрель: 4,
  апр: 4,
  мая: 5,
  май: 5,
  маи: 5,
  июня: 6,
  июнь: 6,
  июн: 6,
  июля: 7,
  июль: 7,
  июл: 7,
  августа: 8,
  август: 8,
  авг: 8,
  сентября: 9,
  сентябрь: 9,
  сен: 9,
  октября: 10,
  октябрь: 10,
  окт: 10,
  ноября: 11,
  ноябрь: 11,
  ноя: 11,
  декабря: 12,
  декабрь: 12,
  дек: 12,
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toGedcomDate(input: string): string {
  const raw = input.trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  let prefix = '';
  if (/^(abt|about|ок\.?|около|прим\.?|~)/.test(lower)) prefix = 'ABT ';
  else if (/^(bef|до)\b/.test(lower)) prefix = 'BEF ';
  else if (/^(aft|после)\b/.test(lower)) prefix = 'AFT ';

  // ISO 1990-05-14 or 1990-05
  const iso = raw.match(/(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/);
  if (iso) {
    const y = iso[1];
    const m = Number(iso[2]);
    const d = iso[3] ? Number(iso[3]) : null;
    if (m >= 1 && m <= 12) {
      return `${prefix}${d ? `${pad2(d)} ` : ''}${GED_MONTHS[m - 1]} ${y}`.trim();
    }
  }

  // 14.05.1988 or 14/05/1988
  const dotted = raw.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (dotted) {
    const m = Number(dotted[2]);
    if (m >= 1 && m <= 12) {
      return `${prefix}${pad2(Number(dotted[1]))} ${GED_MONTHS[m - 1]} ${dotted[3]}`.trim();
    }
  }

  // 05.1988
  const monthYear = raw.match(/(?:^|\s)(\d{1,2})[./](\d{4})(?:\s|$)/);
  if (monthYear) {
    const m = Number(monthYear[1]);
    if (m >= 1 && m <= 12) return `${prefix}${GED_MONTHS[m - 1]} ${monthYear[2]}`.trim();
  }

  // Month name (Russian or English)
  for (const [name, num] of Object.entries(MONTH_NAMES)) {
    const re = new RegExp(`(^|[^а-яa-z])${name}([^а-яa-z]|$)`, 'i');
    const found = re.exec(lower);
    if (found) {
      const yearMatch = raw.match(/\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/);
      if (yearMatch) {
        const monthStart = found.index + found[1].length;
        const beforeMonth = lower.slice(0, monthStart);
        const dayMatch = beforeMonth.match(/(\d{1,2})(?!.*\d)/);
        const d = dayMatch ? Number(dayMatch[1]) : null;
        return `${prefix}${d ? `${pad2(d)} ` : ''}${GED_MONTHS[num - 1]} ${yearMatch[1]}`.trim();
      }
    }
  }

  const yearMatch = raw.match(/\b(\d{4})\b/);
  if (yearMatch) return `${prefix}${yearMatch[1]}`;

  return raw;
}

export function fromGedcomDate(input: string): string {
  const raw = input.trim();
  if (!raw) return '';
  const upper = raw.toUpperCase();
  let prefix = '';
  if (upper.startsWith('ABT') || upper.startsWith('CAL') || upper.startsWith('EST')) prefix = 'ок. ';
  else if (upper.startsWith('BEF')) prefix = 'до ';
  else if (upper.startsWith('AFT')) prefix = 'после ';
  else if (upper.startsWith('BET')) prefix = 'между ';

  const monthIdx = GED_MONTHS.findIndex((m) => new RegExp(`\\b${m}\\b`).test(upper));
  const yearMatch = upper.match(/\b(1[0-9]\d{2}|20\d{2}|21\d{2})\b/);
  const year = yearMatch ? yearMatch[1] : '';

  if (monthIdx >= 0 && year) {
    const before = upper.slice(0, upper.indexOf(GED_MONTHS[monthIdx])).replace(/\b(ABT|BEF|AFT|CAL|EST)\b/g, '');
    const dayMatch = before.match(/(\d{1,2})\s*$/);
    if (dayMatch) return `${prefix}${pad2(Number(dayMatch[1]))}.${pad2(monthIdx + 1)}.${year}`;
    return `${prefix}${pad2(monthIdx + 1)}.${year}`;
  }
  if (year) return `${prefix}${year}`;
  return raw;
}

function gedEscape(text: string): string {
  return text.replace(/@/g, '@@');
}

function gedUnescape(text: string): string {
  return text.replace(/@@/g, '@');
}

function splitUtf8(text: string, maxBytes = 190): string[] {
  const encoder = new TextEncoder();
  if (encoder.encode(text).length <= maxBytes) return [text];
  const chunks: string[] = [];
  let current = '';
  for (const ch of text) {
    if (encoder.encode(current + ch).length > maxBytes && current) {
      chunks.push(current);
      current = ch;
    } else {
      current += ch;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function pushNote(lines: string[], level: number, text: string) {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  paragraphs.forEach((para, idx) => {
    const clean = para || ' ';
    const chunks = splitUtf8(clean, 180);
    chunks.forEach((chunk, cIdx) => {
      const tag = idx === 0 && cIdx === 0 ? 'NOTE' : 'CONT';
      lines.push(`${level + 1} ${tag} ${gedEscape(chunk)}`);
    });
  });
}

function formatGedDateNow(): string {
  const now = new Date();
  return `${pad2(now.getDate())} ${GED_MONTHS[now.getMonth()]} ${now.getFullYear()}`;
}

export function exportGEDCOM(tree: FamilyTreeData): string {
  const lines: string[] = [
    '0 HEAD',
    '1 SOUR KorniFamilyTree',
    '2 NAME Korni Family Tree',
    '1 GEDC',
    '2 VERS 5.5.1',
    '2 FORM LINEAGE-LINKED',
    '1 CHAR UTF-8',
    `1 DATE ${formatGedDateNow()}`,
    `1 NOTE ${gedEscape(tree.name)}`,
  ];

  const people = tree.people;
  const personXref = new Map<string, string>();
  people.forEach((p, i) => personXref.set(p.id, `@I${i + 1}@`));

  interface FamilyRecord {
    xref: string;
    partners: string[];
    children: string[];
  }
  const families: FamilyRecord[] = [];
  const coveredCouples = new Set<string>();

  // Child groups first (exact parent sets).
  const groups = new Map<string, { partners: string[]; children: string[] }>();
  people.forEach((child) => {
    const parents = child.parents.filter((id) => personXref.has(id)).sort();
    if (!parents.length) return;
    const key = parents.join('|');
    if (!groups.has(key)) groups.set(key, { partners: parents, children: [] });
    groups.get(key)!.children.push(child.id);
  });

  groups.forEach(({ partners, children }) => {
    const key = [...partners].sort().join('|');
    if (partners.length === 2) coveredCouples.add(key);
    families.push({ xref: `@F${families.length + 1}@`, partners, children });
  });

  // Spouse pairs without children (or not already a 2-parent group).
  const seenPairs = new Set<string>();
  people.forEach((p) => {
    p.spouses.forEach((sid) => {
      if (!personXref.has(sid) || sid === p.id) return;
      const key = [p.id, sid].sort().join('|');
      if (seenPairs.has(key) || coveredCouples.has(key)) return;
      seenPairs.add(key);
      families.push({ xref: `@F${families.length + 1}@`, partners: [p.id, sid], children: [] });
    });
  });

  // INDI records
  people.forEach((p) => {
    const xref = personXref.get(p.id)!;
    lines.push(`0 ${xref} INDI`);
    const given = [p.firstName, p.patronymic].filter(Boolean).join(' ').trim();
    const surname = p.lastName || p.maidenName || '';
    lines.push(`1 NAME ${gedEscape(given || 'Без имени')} /${gedEscape(surname)}/`);
    if (p.firstName) lines.push(`2 GIVN ${gedEscape(p.firstName)}`);
    if (p.patronymic) lines.push(`2 SPFX ${gedEscape(p.patronymic)}`);
    if (surname) lines.push(`2 SURN ${gedEscape(surname)}`);

    if (p.maidenName && p.maidenName !== p.lastName) {
      lines.push(`1 NAME ${gedEscape(p.firstName)} /${gedEscape(p.maidenName)}/`);
      lines.push('2 TYPE BIRTH');
      lines.push(`2 SURN ${gedEscape(p.maidenName)}`);
    }

    lines.push(`1 SEX ${p.gender === 'male' ? 'M' : p.gender === 'female' ? 'F' : 'U'}`);

    if (p.birthDate || p.birthPlace) {
      lines.push('1 BIRT');
      if (p.birthDate) lines.push(`2 DATE ${gedEscape(toGedcomDate(p.birthDate))}`);
      if (p.birthPlace) lines.push(`2 PLAC ${gedEscape(p.birthPlace)}`);
    }
    if (p.deathDate) {
      lines.push('1 DEAT');
      lines.push(`2 DATE ${gedEscape(toGedcomDate(p.deathDate))}`);
    }
    if (p.occupation) lines.push(`1 OCCU ${gedEscape(p.occupation.replace(/\s+/g, ' '))}`);
    if (p.bio) pushNote(lines, 1, p.bio);

    const famcCandidates = families.filter((f) => f.children.includes(p.id));
    famcCandidates.sort((a, b) => {
      const aOverlap = a.partners.filter((id) => p.parents.includes(id)).length;
      const bOverlap = b.partners.filter((id) => p.parents.includes(id)).length;
      return bOverlap - aOverlap;
    });
    if (famcCandidates[0]) lines.push(`1 FAMC ${famcCandidates[0].xref}`);

    families.filter((f) => f.partners.includes(p.id)).forEach((f) => {
      lines.push(`1 FAMS ${f.xref}`);
    });
  });

  // FAM records
  families.forEach((f) => {
    lines.push(`0 ${f.xref} FAM`);
    const usedRoles = new Set<string>();
    f.partners.forEach((pid) => {
      const p = people.find((x) => x.id === pid)!;
      let role: string;
      if (p.gender === 'female' && !usedRoles.has('WIFE')) role = 'WIFE';
      else if (!usedRoles.has('HUSB')) role = 'HUSB';
      else role = 'WIFE';
      usedRoles.add(role);
      lines.push(`1 ${role} ${personXref.get(pid)}`);
    });
    f.children.forEach((cid) => {
      lines.push(`1 CHIL ${personXref.get(cid)}`);
    });
  });

  lines.push('0 TRLR');
  return lines.join('\r\n') + '\r\n';
}

const CSV_HEADERS = [
  'ID',
  'Имя',
  'Фамилия',
  'Отчество',
  'Девичья фамилия',
  'Пол',
  'Дата рождения',
  'Дата смерти',
  'Место рождения',
  'Род занятий',
  'Родители (ID)',
  'Родители',
  'Супруг(а)',
  'Дети',
  'О себе / семейная история',
];

function csvCell(value: string): string {
  return `"${value.replace(/\r?\n/g, ' ').replace(/"/g, '""')}"`;
}

export function exportCSV(tree: FamilyTreeData): string {
  const byId = new Map(tree.people.map((p) => [p.id, p]));
  const rows = tree.people.map((p) => {
    const parents = p.parents.map((id) => byId.get(id)).filter((x): x is Person => Boolean(x));
    const children = getChildren(tree.people, p.id);
    return [
      p.id,
      p.firstName,
      p.lastName,
      p.patronymic,
      p.maidenName,
      p.gender === 'male' ? 'М' : p.gender === 'female' ? 'Ж' : '',
      p.birthDate,
      p.deathDate,
      p.birthPlace,
      p.occupation,
      p.parents.join(' | '),
      parents.map((x) => fullName(x, true)).join(' | '),
      p.spouses.map((id) => byId.get(id)).filter(Boolean).map((x) => displayName(x!)).join(' | '),
      children.map((x) => displayName(x)).join(' | '),
      p.bio,
    ]
      .map(csvCell)
      .join(';');
  });
  return '\uFEFF' + [CSV_HEADERS.map(csvCell).join(';'), ...rows].join('\r\n');
}

export function exportJSON(tree: FamilyTreeData, includePhotos = true): string {
  const clone: FamilyTreeData = structuredCloneSafeLocal(tree);
  if (!includePhotos) {
    clone.people.forEach((p) => {
      delete p.avatar;
    });
  }
  return JSON.stringify(
    {
      ...clone,
      app: 'Корни · Семейное древо',
      exportedAt: new Date().toISOString(),
    },
    null,
    2,
  );
}

function structuredCloneSafeLocal<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

// ---------- SVG / PNG poster ----------

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

function wrapTwoLines(first: string, last: string): [string, string] {
  if (first && last) return [truncate(first, 16), truncate(last, 17)];
  const combined = (first + ' ' + last).trim();
  return [truncate(combined, 24), ''];
}

function heartSvgPath(cx: number, cy: number, size = 6): string {
  const s = size;
  return `M ${cx} ${cy + s * 0.75} C ${cx - s * 1.35} ${cy - s * 0.15} ${cx - s * 0.85} ${cy - s * 1.15} ${cx} ${cy - s * 0.45} C ${cx + s * 0.85} ${cy - s * 1.15} ${cx + s * 1.35} ${cy - s * 0.15} ${cx} ${cy + s * 0.75} Z`;
}

export function buildTreeSVG(tree: FamilyTreeData, layout: TreeLayout): string {
  const byId = new Map(tree.people.map((p) => [p.id, p]));
  const rootGen = layout.positions.get(tree.rootId)?.gen ?? 0;

  const padLeft = 210;
  const padRight = 90;
  const padTop = 168;
  const padBottom = 96;
  const minX = layout.bounds.minX - padLeft;
  const minY = layout.bounds.minY - padTop;
  const width = Math.max(900, layout.bounds.width + padLeft + padRight);
  const height = Math.max(600, layout.bounds.height + padTop + padBottom);
  const centerTitleX = layout.bounds.minX + layout.bounds.width / 2;

  const defs: string[] = [
    `<linearGradient id="rootGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2D5245"/><stop offset="100%" stop-color="#1F3B31"/></linearGradient>`,
    `<filter id="cardShadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="5" stdDeviation="7" flood-color="#23392E" flood-opacity="0.09"/></filter>`,
    `<pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#D8D0C1" fill-opacity="0.55"/></pattern>`,
  ];

  tree.people.forEach((p) => {
    if (p.avatar) {
      const pos = layout.positions.get(p.id);
      if (!pos) return;
      defs.push(`<clipPath id="clip-${p.id}"><circle cx="${pos.x + 34}" cy="${pos.y + 32}" r="20"/></clipPath>`);
    }
  });

  const parts: string[] = [];
  parts.push(`<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#F6F2E9"/>`);
  parts.push(`<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="url(#dots)"/>`);

  // Header
  parts.push(
    `<text x="${centerTitleX}" y="${layout.bounds.minY - 122}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="12" letter-spacing="4" fill="#8A7655">СЕМЕЙНОЕ ДРЕВО</text>`,
  );
  parts.push(
    `<text x="${centerTitleX}" y="${layout.bounds.minY - 80}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="38" font-weight="700" fill="#223B31">${escapeXml(tree.name)}</text>`,
  );
  const rootPerson = byId.get(tree.rootId);
  const subtitle = `${tree.people.length} ${pluralPeople(tree.people.length)} в древе${rootPerson ? ` · Центр: ${displayName(rootPerson)}` : ''}`;
  parts.push(
    `<text x="${centerTitleX}" y="${layout.bounds.minY - 48}" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#6E756D">${escapeXml(subtitle)}</text>`,
  );
  parts.push(
    `<line x1="${centerTitleX - 36}" y1="${layout.bounds.minY - 30}" x2="${centerTitleX + 36}" y2="${layout.bounds.minY - 30}" stroke="#C59A5B" stroke-width="2" stroke-linecap="round"/>`,
  );

  // Generation labels
  layout.generationRows.forEach((row) => {
    const label = generationLabel(row.gen - rootGen);
    parts.push(
      `<text x="${layout.bounds.minX - 28}" y="${row.centerY + 4}" text-anchor="end" font-family="Arial, sans-serif" font-size="11" fill="#857C6C">${escapeXml(label)}</text>`,
    );
  });

  // Family connectors
  layout.familyConnectors.forEach((fc) => {
    fc.targets.forEach((t) => {
      const d = childConnectorPath(fc.anchorX, fc.anchorY, fc.busY, t.x, t.y, t.bridges);
      parts.push(`<path d="${d}" fill="none" stroke="#BDB3A2" stroke-width="2.2" stroke-linecap="round"/>`);
    });
  });

  // Spouse connectors (with hearts) and co-parent strips (plain lines)
  layout.spouseConnectors.forEach((sc) => {
    const linePath = sc.arcLift
      ? `M ${sc.x1} ${sc.y} Q ${sc.midX} ${sc.y - sc.arcLift * 2} ${sc.x2} ${sc.y}`
      : horizontalConnectorPath(sc.x1, sc.x2, sc.y, sc.bridges);
    const heartY = sc.arcLift ? sc.y - sc.arcLift : sc.y;
    if (sc.kind === 'coparent') {
      parts.push(
        `<path d="${linePath}" fill="none" stroke="#9BAEA2" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
      return;
    }
    parts.push(
      `<path d="${linePath}" fill="none" stroke="#C98C70" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
    parts.push(`<circle cx="${sc.midX}" cy="${heartY}" r="10" fill="#F7ECE4" stroke="#E8CDBD" stroke-width="1"/>`);
    parts.push(`<path d="${heartSvgPath(sc.midX, heartY, 5.2)}" fill="#C26A4A"/>`);
  });

  // Cards
  tree.people.forEach((p) => {
    const pos = layout.positions.get(p.id);
    if (!pos) return;
    const isRoot = p.id === tree.rootId;
    const textPrimary = isRoot ? '#FFFDF7' : '#22352C';
    const textSecondary = isRoot ? '#C9D8CF' : '#6F766F';
    const yearsFill = isRoot ? '#E6C789' : '#8B6A4B';
    const [line1, line2] = wrapTwoLines(p.firstName, p.lastName);
    const patronymic = p.patronymic.trim();
    const years = yearsTextForSvg(p);
    const sub = p.birthPlace || p.occupation || '';

    parts.push(`<g>`);
    parts.push(
      `<rect x="${pos.x}" y="${pos.y}" width="${CARD_W}" height="${CARD_H}" rx="17" fill="${isRoot ? 'url(#rootGrad)' : '#FFFDF9'}" stroke="${isRoot ? '#C9A45C' : '#E4DDD0'}" stroke-width="${isRoot ? 2 : 1.2}" filter="url(#cardShadow)"/>`,
    );

    if (p.avatar) {
      parts.push(
        `<image href="${escapeXml(p.avatar)}" x="${pos.x + 14}" y="${pos.y + 12}" width="40" height="40" preserveAspectRatio="xMidYMid slice" clip-path="url(#clip-${p.id})"/>`,
      );
    } else {
      parts.push(`<circle cx="${pos.x + 34}" cy="${pos.y + 32}" r="20" fill="${escapeXml(p.color)}"/>`);
      parts.push(
        `<text x="${pos.x + 34}" y="${pos.y + 37}" text-anchor="middle" font-family="Georgia, serif" font-size="13" font-weight="700" fill="#FFFFFF">${escapeXml(initialsOf(p))}</text>`,
      );
    }

    parts.push(
      `<text x="${pos.x + 62}" y="${pos.y + 26}" font-family="Arial, sans-serif" font-size="13" font-weight="700" fill="${textPrimary}">${escapeXml(line1)}</text>`,
    );
    if (line2) {
      parts.push(
        `<text x="${pos.x + 62}" y="${pos.y + 41}" font-family="Arial, sans-serif" font-size="12" font-weight="600" fill="${textSecondary}">${escapeXml(line2)}</text>`,
      );
    }
    if (patronymic) {
      parts.push(
        `<text x="${pos.x + 62}" y="${pos.y + 55}" font-family="Arial, sans-serif" font-size="10.5" font-weight="600" fill="${textSecondary}">${escapeXml(truncate(patronymic, 20))}</text>`,
      );
    }

    parts.push(
      `<line x1="${pos.x + 14}" y1="${pos.y + 62}" x2="${pos.x + CARD_W - 14}" y2="${pos.y + 62}" stroke="${isRoot ? '#46695C' : '#EFEAE0'}" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${pos.x + 14}" y="${pos.y + 83}" font-family="Arial, sans-serif" font-size="11.5" font-weight="600" fill="${yearsFill}">${escapeXml(years)}</text>`,
    );
    if (sub) {
      parts.push(
        `<text x="${pos.x + 14}" y="${pos.y + 103}" font-family="Arial, sans-serif" font-size="10.5" fill="${textSecondary}">${escapeXml(truncate(sub, 31))}</text>`,
      );
    }
    if (isRoot) {
      parts.push(`<rect x="${pos.x + CARD_W - 74}" y="${pos.y + 9}" width="62" height="16" rx="8" fill="#C9A45C"/>`);
      parts.push(
        `<text x="${pos.x + CARD_W - 43}" y="${pos.y + 20}" text-anchor="middle" font-family="Arial, sans-serif" font-size="8.5" font-weight="700" fill="#203A2F">ЦЕНТР</text>`,
      );
    }
    parts.push('</g>');
  });

  const footerY = layout.bounds.maxY + 52;
  parts.push(
    `<text x="${centerTitleX}" y="${footerY}" text-anchor="middle" font-family="Georgia, serif" font-size="12" font-style="italic" fill="#8B8273">Корни — семейная история, сохранённая с любовью · ${new Date().toLocaleDateString('ru-RU')}</text>`,
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width)}" height="${Math.round(height)}" viewBox="${minX} ${minY} ${width} ${height}"><defs>${defs.join('')}</defs>${parts.join('')}</svg>`;
}

function yearsTextForSvg(p: Person): string {
  const b = extractYear(p.birthDate);
  const d = extractYear(p.deathDate);
  if (b && d) return `${b} — ${d}`;
  if (b) return `род. ${b}`;
  if (d) return `— ${d}`;
  return 'Годы не указаны';
}

export function pluralPeople(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'человек';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'человека';
  return 'человек';
}

export async function svgToPngBlob(svg: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Не удалось отрисовать изображение древа'));
      img.src = url;
    });
    const scale = Math.max(1, Math.min(2.5, 7200 / Math.max(img.width, img.height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Не поддерживается экспорт PNG');
    ctx.fillStyle = '#F6F2E9';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png', 0.95));
    if (!blob) throw new Error('Не удалось создать PNG-файл');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const CYRILLIC_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function slugifyFileName(name: string): string {
  const latin = name
    .toLowerCase()
    .split('')
    .map((ch) => (CYRILLIC_MAP[ch] !== undefined ? CYRILLIC_MAP[ch] : ch))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
  return latin || 'family-tree';
}

export async function createExportArtifact(
  format: ExportFormat,
  tree: FamilyTreeData,
  layout: TreeLayout,
  options: ExportOptions,
): Promise<ExportArtifact> {
  const base = slugifyFileName(options.baseFileName || tree.name);
  if (format === 'json') {
    const text = exportJSON(tree, options.includePhotos);
    return {
      blob: new Blob([text], { type: 'application/json;charset=utf-8' }),
      fileName: `${base}.json`,
      textPreview: text,
    };
  }
  if (format === 'gedcom') {
    const text = exportGEDCOM(tree);
    return {
      blob: new Blob([text], { type: 'text/plain;charset=utf-8' }),
      fileName: `${base}.ged`,
      textPreview: text,
    };
  }
  if (format === 'csv') {
    const text = exportCSV(tree);
    return {
      blob: new Blob([text], { type: 'text/csv;charset=utf-8' }),
      fileName: `${base}.csv`,
      textPreview: text.replace(/^\uFEFF/, ''),
    };
  }
  const svg = buildTreeSVG(tree, layout);
  if (format === 'svg') {
    return {
      blob: new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
      fileName: `${base}.svg`,
    };
  }
  const png = await svgToPngBlob(svg);
  return {
    blob: png,
    fileName: `${base}.png`,
  };
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// ---------- Import ----------

export function parseJSONBackup(text: string): FamilyTreeData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Файл не является корректным JSON');
  }
  if (Array.isArray(parsed)) {
    return normalizeTree({ people: parsed, name: 'Импортированное древо' });
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.people)) return normalizeTree(obj as unknown as FamilyTreeData);
    if (obj.tree && typeof obj.tree === 'object') return normalizeTree(obj.tree as FamilyTreeData);
  }
  throw new Error('В JSON не найден массив people с людьми древа');
}

interface GedNode {
  level: number;
  tag: string;
  value: string;
  xref?: string;
  children: GedNode[];
}

function parseGedcomNodes(text: string): GedNode[] {
  const roots: GedNode[] = [];
  const stack: GedNode[] = [];
  const rawLines = text.replace(/^\uFEFF/, '').split(/\r?\n/);

  for (const rawLine of rawLines) {
    if (!rawLine.trim()) continue;
    const match = rawLine.match(/^\s*(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?:\s+(.*))?$/);
    if (!match) continue;
    const level = Number(match[1]);
    let tag = match[3].toUpperCase();
    let value = (match[4] || '').trim();
    // Handle "0 INDI" without xref and "0 @I1@ INDI"
    const node: GedNode = { level, tag, value: gedUnescape(value), xref: match[2], children: [] };
    void tag;

    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    if (level === 0) {
      roots.push(node);
    } else if (stack.length) {
      const parent = stack[stack.length - 1];
      if (node.tag === 'CONC') {
        parent.value += node.value;
        stack.push(node);
        continue;
      }
      if (node.tag === 'CONT') {
        parent.value += `\n${node.value}`;
        stack.push(node);
        continue;
      }
      parent.children.push(node);
    }
    stack.push(node);
  }
  return roots;
}

function childOf(node: GedNode, tag: string): GedNode | undefined {
  return node.children.find((c) => c.tag === tag);
}

function childrenOfTag(node: GedNode, tag: string): GedNode[] {
  return node.children.filter((c) => c.tag === tag);
}

function descendantTag(node: GedNode, parentTag: string, childTag: string): string {
  const p = childOf(node, parentTag);
  if (!p) return '';
  return childOf(p, childTag)?.value || '';
}

export function parseGEDCOM(text: string): FamilyTreeData {
  const roots = parseGedcomNodes(text);
  const indiNodes = roots.filter((n) => n.tag === 'INDI');
  const famNodes = roots.filter((n) => n.tag === 'FAM');
  if (!indiNodes.length) {
    throw new Error('В GEDCOM-файле не найдено записей об индивидуумах (INDI)');
  }

  const xrefToId = new Map<string, string>();
  indiNodes.forEach((node, idx) => {
    const xref = node.xref || `@I${idx + 1}@`;
    xrefToId.set(xref, createId());
  });

  const rawPeople = new Map<string, Partial<Person>>();
  indiNodes.forEach((node, idx) => {
    const xref = node.xref || `@I${idx + 1}@`;
    const id = xrefToId.get(xref)!;
    const nameNodes = childrenOfTag(node, 'NAME');
    const primaryName =
      nameNodes.find((n) => {
        const type = childOf(n, 'TYPE')?.value.toUpperCase();
        return !type || type !== 'BIRTH';
      }) || nameNodes[0];
    let firstName = '';
    let lastName = '';
    let maidenName = '';

    if (primaryName) {
      const parts = primaryName.value.split('/');
      firstName = (parts[0] || '').trim();
      if (parts.length > 1) lastName = parts[1].trim();
    }
    const givn = childOf(primaryName || node, 'GIVN')?.value;
    const surn = childOf(primaryName || node, 'SURN')?.value || childOf(node, 'SURN')?.value;
    if (givn) firstName = givn.trim();
    if (surn) lastName = surn.trim();

    const birthNameNode = nameNodes.find((n) => childOf(n, 'TYPE')?.value.toUpperCase() === 'BIRTH');
    if (birthNameNode) {
      const s = childOf(birthNameNode, 'SURN')?.value || birthNameNode.value.split('/')[1]?.trim() || '';
      if (s && s !== lastName) maidenName = s;
    }

    let patronymic = childOf(node, 'SPFX')?.value || childOf(primaryName || node, 'SPFX')?.value || '';
    const notes = childrenOfTag(node, 'NOTE').map((n) => n.value);
    const filteredNotes: string[] = [];
    notes.forEach((note) => {
      if (note.startsWith('Отчество:')) patronymic = note.replace('Отчество:', '').trim();
      else filteredNotes.push(note);
    });

    const sexRaw = (childOf(node, 'SEX')?.value || '').toUpperCase();
    const gender: Gender = sexRaw === 'M' ? 'male' : sexRaw === 'F' ? 'female' : 'unknown';

    const birthDate = fromGedcomDate(descendantTag(node, 'BIRT', 'DATE') || childOf(node, 'BIRT')?.value || '');
    const birthPlace = descendantTag(node, 'BIRT', 'PLAC');
    const deathDate = fromGedcomDate(descendantTag(node, 'DEAT', 'DATE') || childOf(node, 'DEAT')?.value || '');
    const occupation = childOf(node, 'OCCU')?.value || '';

    rawPeople.set(id, {
      id,
      firstName: firstName || 'Без имени',
      lastName,
      patronymic,
      maidenName,
      gender,
      birthDate,
      deathDate,
      birthPlace,
      occupation,
      bio: filteredNotes.join('\n'),
      parents: [],
      spouses: [],
      siblings: [],
      color: undefined,
    });
  });

  famNodes.forEach((fam) => {
    const partnerXrefs = [...childrenOfTag(fam, 'HUSB'), ...childrenOfTag(fam, 'WIFE'), ...childrenOfTag(fam, 'SPOU')]
      .map((n) => n.value.trim())
      .filter((x) => xrefToId.has(x));
    const childIds = childrenOfTag(fam, 'CHIL')
      .map((n) => n.value.trim())
      .filter((x) => xrefToId.has(x))
      .map((x) => xrefToId.get(x)!);

    for (let i = 0; i < partnerXrefs.length; i += 1) {
      const aId = xrefToId.get(partnerXrefs[i])!;
      for (let j = i + 1; j < partnerXrefs.length; j += 1) {
        const bId = xrefToId.get(partnerXrefs[j])!;
        rawPeople.get(aId)!.spouses = Array.from(new Set([...(rawPeople.get(aId)!.spouses || []), bId]));
        rawPeople.get(bId)!.spouses = Array.from(new Set([...(rawPeople.get(bId)!.spouses || []), aId]));
      }
    }

    childIds.forEach((cid) => {
      const p = rawPeople.get(cid)!;
      p.parents = Array.from(new Set([...(p.parents || []), ...partnerXrefs.map((x) => xrefToId.get(x)!)]));
    });
  });

  const people = Array.from(rawPeople.values()) as Person[];
  // Focal root: prefer a middle-generation person with parents and children, otherwise person with most links.
  const withLinks = people.map((p) => {
    const childCount = people.filter((c) => c.parents.includes(p.id)).length;
    const score = (p.parents.length ? 4 : 0) + (childCount ? 4 : 0) + p.spouses.length;
    return { id: p.id, score };
  });
  withLinks.sort((a, b) => b.score - a.score);

  const head = roots.find((n) => n.tag === 'HEAD');
  const headNote = head ? childOf(head, 'NOTE')?.value : '';

  return normalizeTree({
    version: 1,
    name: headNote || 'Импортированное древо (GEDCOM)',
    rootId: withLinks[0]?.id || people[0].id,
    people,
    updatedAt: new Date().toISOString(),
  });
}

export function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  // Detect delimiter from first logical line outside quotes.
  let delimiter = ';';
  let semi = 0;
  let comma = 0;
  let inQuotes = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '"') inQuotes = !inQuotes;
    if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    if (!inQuotes && ch === ';') semi += 1;
    if (!inQuotes && ch === ',') comma += 1;
  }
  delimiter = comma > semi ? ',' : ';';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

export function parseCSV(text: string): FamilyTreeData {
  const rows = parseCsvRows(text);
  if (rows.length < 1) throw new Error('CSV-файл пуст');
  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, ' '));

  const findCol = (...names: string[]) => headers.findIndex((h) => names.some((n) => h === n || h.startsWith(`${n} `)));
  const cols = {
    id: findCol('id', 'ид', 'идентификатор'),
    firstName: findCol('имя', 'firstname', 'first name'),
    lastName: findCol('фамилия', 'lastname', 'last name'),
    patronymic: findCol('отчество', 'patronymic'),
    maidenName: findCol('девичья фамилия', 'maidenname'),
    gender: findCol('пол', 'gender', 'sex'),
    birthDate: findCol('дата рождения', 'birthdate', 'год рождения', 'birth'),
    deathDate: findCol('дата смерти', 'deathdate', 'death'),
    birthPlace: findCol('место рождения', 'birthplace'),
    occupation: findCol('род занятий', 'профессия', 'occupation'),
    bio: findCol('о себе / семейная история', 'биография', 'заметки', 'bio', 'notes'),
    parentsIds: findCol('родители (id)', 'parents ids', 'parent ids'),
  };

  if (cols.firstName < 0 && cols.lastName < 0) {
    throw new Error('В CSV не найдены столбцы «Имя» или «Фамилия»');
  }

  const idByOriginal = new Map<string, string>();
  const parsed = rows.slice(1).map((cells) => {
    const originalId = cols.id >= 0 ? (cells[cols.id] || '').trim() : '';
    const isDuplicateId = Boolean(originalId) && idByOriginal.has(originalId);
    const id = originalId && !isDuplicateId ? originalId : createId();
    if (originalId && !isDuplicateId) idByOriginal.set(originalId, id);
    const genderRaw = (cols.gender >= 0 ? cells[cols.gender] || '' : '').trim().toLowerCase();
    const gender: Gender = /^(м|м\.|муж|male|m)$/.test(genderRaw) ? 'male' : /^(ж|ж\.|жен|female|f)$/.test(genderRaw) ? 'female' : 'unknown';
    const get = (idx: number) => (idx >= 0 ? (cells[idx] || '').trim() : '');
    return {
      id,
      _parentIdsRaw: get(cols.parentsIds),
      person: {
        id,
        firstName: get(cols.firstName) || 'Без имени',
        lastName: get(cols.lastName),
        patronymic: get(cols.patronymic),
        maidenName: get(cols.maidenName),
        gender,
        birthDate: get(cols.birthDate),
        deathDate: get(cols.deathDate),
        birthPlace: get(cols.birthPlace),
        occupation: get(cols.occupation),
        bio: get(cols.bio),
        parents: [] as string[],
        spouses: [] as string[],
        siblings: [] as string[],
        color: '#6E8B74',
      },
    };
  });

  parsed.forEach(({ _parentIdsRaw, person }) => {
    if (!_parentIdsRaw) return;
    _parentIdsRaw.split(/[|,;]/).map((s) => s.trim()).filter(Boolean).forEach((pid) => {
      const mapped = idByOriginal.get(pid);
      if (mapped && mapped !== person.id) person.parents.push(mapped);
    });
  });

  return normalizeTree({
    version: 1,
    name: 'Импортированное древо (CSV)',
    rootId: parsed[0]?.id || '',
    people: parsed.map((p) => p.person),
    updatedAt: new Date().toISOString(),
  });
}

export function parseImportFile(fileName: string, text: string): FamilyTreeData {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.json')) return parseJSONBackup(text);
  if (lower.endsWith('.ged') || lower.endsWith('.gedcom')) return parseGEDCOM(text);
  if (lower.endsWith('.csv')) return parseCSV(text);
  // Try to guess by content.
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return parseJSONBackup(text);
  if (trimmed.startsWith('0 ')) return parseGEDCOM(text);
  return parseCSV(text);
}

export function mergeTrees(current: FamilyTreeData, imported: FamilyTreeData, skipDuplicates = true): FamilyTreeData {
  const next: FamilyTreeData = structuredCloneSafeLocal(current);
  const remap = new Map<string, string>();
  const usedIds = new Set(next.people.map((p) => p.id));
  const signatureOf = (p: { firstName: string; lastName: string; birthDate: string }) =>
    `${p.firstName.trim().toLowerCase()}|${p.lastName.trim().toLowerCase()}|${extractYear(p.birthDate) || ''}`;
  const existingBySig = new Map<string, string>();
  next.people.forEach((p) => {
    const sig = signatureOf(p);
    if (!existingBySig.has(sig)) existingBySig.set(sig, p.id);
  });

  // First pass: assign every imported ID to an existing or brand-new person ID.
  imported.people.forEach((src) => {
    const sig = signatureOf(src);
    const existingId = skipDuplicates && sig !== '||' ? existingBySig.get(sig) : undefined;
    if (existingId) {
      remap.set(src.id, existingId);
      return;
    }
    let newId = src.id && !usedIds.has(src.id) ? src.id : createId();
    while (usedIds.has(newId)) newId = createId();
    usedIds.add(newId);
    remap.set(src.id, newId);
    existingBySig.set(sig, newId);
  });

  // Second pass: push new records with fully remapped relations.
  imported.people.forEach((src) => {
    const newId = remap.get(src.id)!;
    if (usedIds.has(newId) && next.people.some((p) => p.id === newId)) return; // matched existing
    const copy = structuredCloneSafeLocal(src);
    copy.id = newId;
    copy.parents = src.parents.map((id) => remap.get(id) || id).filter((id) => id !== newId);
    copy.spouses = src.spouses.map((id) => remap.get(id) || id).filter((id) => id !== newId);
    copy.siblings = src.siblings.map((id) => remap.get(id) || id).filter((id) => id !== newId);
    next.people.push(copy);
  });

  // Merge relations into pre-existing matched people as well.
  imported.people.forEach((src) => {
    const mappedId = remap.get(src.id);
    const target = next.people.find((p) => p.id === mappedId);
    if (!target) return;
    src.parents.forEach((pid) => {
      const mp = remap.get(pid);
      if (mp && mp !== target.id && !target.parents.includes(mp)) target.parents.push(mp);
    });
    src.spouses.forEach((sid) => {
      const ms = remap.get(sid);
      if (ms && ms !== target.id && !target.spouses.includes(ms)) target.spouses.push(ms);
    });
    src.siblings.forEach((sid) => {
      const ms = remap.get(sid);
      if (ms && ms !== target.id && !target.siblings.includes(ms)) target.siblings.push(ms);
    });
  });

  if (!next.rootId && imported.rootId && remap.get(imported.rootId)) {
    next.rootId = remap.get(imported.rootId)!;
  }
  return normalizeTree(next);
}
