import { FamilyTreeData } from '../types';

export const API_CLIENT_ID: string =
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `client_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;

export interface ServerUser {
  id: string;
  login: string;
  displayName: string;
  provider: 'password' | 'yandex';
  color: string;
  avatar?: string;
}

export type RoomRole = 'owner' | 'editor' | 'textEditor' | 'viewer';
export type InviteRole = 'editor' | 'textEditor' | 'viewer';

export interface RoomSummary {
  id: string;
  name: string;
  ownerId: string;
  role: RoomRole;
  memberCount: number;
  version: number;
  updatedAt: string;
  updatedByName: string;
}

export interface RoomMember extends ServerUser {
  role: RoomRole;
}

export interface RoomInvite {
  token: string;
  role: InviteRole;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface AttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
  uploadedByName: string;
}

export interface RoomState {
  id: string;
  name: string;
  ownerId: string;
  version: number;
  currentHistoryId: string;
  tree: FamilyTreeData;
  attachments: Record<string, AttachmentMeta[]>;
  members: RoomMember[];
  invites: RoomInvite[];
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  updatedByName: string;
}

export interface HistoryEntry {
  id: string;
  version: number;
  authorId: string;
  authorName: string;
  action: string;
  createdAt: string;
  isCurrent?: boolean;
}

export interface AuthMeResponse {
  user: ServerUser | null;
  yandexEnabled: boolean;
}

type ApiRequestOptions = Omit<RequestInit, 'body'> & { body?: unknown };

async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  let body: BodyInit | undefined;
  if (options.body instanceof FormData || options.body instanceof Blob || typeof options.body === 'string') {
    body = options.body;
  } else if (options.body !== undefined && options.body !== null) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      ...options,
      headers,
      body,
    });
  } catch {
    throw new Error('Нет соединения с сервером. Проверьте, что сервер запущен.');
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message =
      data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Ошибка сервера (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export const api = {
  me: () => apiFetch<AuthMeResponse>('/api/auth/me'),
  register: (payload: { login: string; displayName: string; password: string }) =>
    apiFetch<AuthMeResponse>('/api/auth/register', { method: 'POST', body: payload }),
  login: (payload: { login: string; password: string }) =>
    apiFetch<AuthMeResponse>('/api/auth/login', { method: 'POST', body: payload }),
  logout: () => apiFetch<{ ok: true }>('/api/auth/logout', { method: 'POST' }),
  yandexStartUrl: (returnTo: string) =>
    `/api/auth/yandex/start?returnTo=${encodeURIComponent(returnTo || '/')}`,

  listRooms: () => apiFetch<{ rooms: RoomSummary[] }>('/api/rooms'),
  createRoom: (payload: { name: string; tree: FamilyTreeData }) =>
    apiFetch<{ room: RoomState; summary: RoomSummary }>('/api/rooms', { method: 'POST', body: payload }),
  getRoom: (roomId: string) => apiFetch<{ room: RoomState }>(`/api/rooms/${encodeURIComponent(roomId)}`),
  saveRoomTree: (roomId: string, payload: { tree: FamilyTreeData; action: string; clientId: string }) =>
    apiFetch<{ room: RoomState }>(`/api/rooms/${encodeURIComponent(roomId)}/tree`, {
      method: 'PUT',
      body: payload,
    }),
  getRoomHistory: (roomId: string) =>
    apiFetch<{ entries: HistoryEntry[]; currentVersion: number }>(
      `/api/rooms/${encodeURIComponent(roomId)}/history`,
    ),
  restoreRoomHistory: (roomId: string, historyId: string, clientId: string) =>
    apiFetch<{ room: RoomState; restoredFrom: number }>(
      `/api/rooms/${encodeURIComponent(roomId)}/history/${encodeURIComponent(historyId)}/restore`,
      { method: 'POST', body: { clientId } },
    ),

  createInvite: (roomId: string, role: InviteRole = 'editor') =>
    apiFetch<{ invite: RoomInvite; room: RoomState }>(`/api/rooms/${encodeURIComponent(roomId)}/invites`, {
      method: 'POST',
      body: { role },
    }),
  updateMemberRole: (roomId: string, userId: string, role: InviteRole) =>
    apiFetch<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(userId)}`,
      { method: 'PATCH', body: { role } },
    ),
  removeMember: (roomId: string, userId: string) =>
    apiFetch<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    ),
  revokeInvite: (roomId: string, token: string) =>
    apiFetch<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(roomId)}/invites/${encodeURIComponent(token)}`,
      { method: 'DELETE' },
    ),
  getInviteInfo: (token: string) =>
    apiFetch<{ valid: true; roomName: string; role?: InviteRole }>(
      `/api/invites/${encodeURIComponent(token)}`,
    ),
  // (role is one of editor / textEditor / viewer)
  acceptInvite: (token: string) =>
    apiFetch<{ room: RoomState }>(`/api/invites/${encodeURIComponent(token)}/accept`, { method: 'POST' }),

  uploadAttachment: (roomId: string, personId: string, file: File) =>
    apiFetch<{ attachment: AttachmentMeta; room: RoomState }>(
      `/api/rooms/${encodeURIComponent(roomId)}/people/${encodeURIComponent(personId)}/attachments?name=${encodeURIComponent(file.name)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-Client-Id': API_CLIENT_ID,
        },
        body: file,
      },
    ),
  deleteAttachment: (roomId: string, personId: string, attachmentId: string) =>
    apiFetch<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(roomId)}/people/${encodeURIComponent(personId)}/attachments/${encodeURIComponent(attachmentId)}`,
      {
        method: 'DELETE',
        headers: { 'X-Client-Id': API_CLIENT_ID },
      },
    ),
  attachmentUrl: (roomId: string, attachmentId: string, download = false) =>
    `/api/rooms/${encodeURIComponent(roomId)}/attachments/${encodeURIComponent(attachmentId)}${download ? '?download=1' : ''}`,

  roomEventsUrl: (roomId: string) => `/api/rooms/${encodeURIComponent(roomId)}/events`,
};
