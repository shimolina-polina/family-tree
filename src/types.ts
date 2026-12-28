export type Gender = 'male' | 'female' | 'unknown';

export type RelationKind = 'child' | 'parent' | 'spouse' | 'sibling' | 'none';

export interface Person {
  id: string;
  firstName: string;
  lastName: string;
  patronymic: string;
  maidenName: string;
  gender: Gender;
  birthDate: string;
  deathDate: string;
  birthPlace: string;
  occupation: string;
  bio: string;
  avatar?: string;
  color: string;
  parents: string[];
  spouses: string[];
  siblings: string[];
}

export interface FamilyTreeData {
  version: 1;
  name: string;
  rootId: string;
  people: Person[];
  /** Horizontal offsets (in world px) from the automatic layout, keyed by person id. */
  xOffsets?: Record<string, number>;
  updatedAt: string;
}

export interface PersonDraft {
  firstName: string;
  lastName: string;
  patronymic: string;
  maidenName: string;
  gender: Gender;
  birthDate: string;
  deathDate: string;
  birthPlace: string;
  occupation: string;
  bio: string;
  avatar?: string;
  color: string;
}

export const AVATAR_COLORS = [
  '#C77B58', // terracotta
  '#6E8B74', // sage
  '#B58E4B', // ochre
  '#6C879B', // dusty blue
  '#9A6D78', // dusty plum
  '#7D8660', // olive
  '#4E7A72', // deep teal
  '#B0784F', // cinnamon
];

export function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function colorForId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function emptyDraft(color = AVATAR_COLORS[0]): PersonDraft {
  return {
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
    avatar: undefined,
    color,
  };
}
