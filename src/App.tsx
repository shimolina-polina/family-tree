import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Download,
  Upload,
  Undo2,
  Redo2,
  Network,
  List,
  PanelLeft,
  PanelRight,
  PanelLeftOpen,
  PanelRightOpen,
  MoreHorizontal,
  HelpCircle,
  Sparkles,
  Trash2,
  X,
  Check,
  Pencil,
  ShieldCheck,
  AlertCircle,
  Info,
  Users,
  History,
  Loader2,
  LogOut,
  Lock,
} from 'lucide-react';
import { FamilyTreeData, RelationKind } from './types';
import { createDemoTree, createEmptyTree } from './data/demo';
import {
  deletePersonFromTree,
  displayName,
  fullName,
  getPerson,
  normalizeTree,
  addPersonToTree,
  updatePersonInTree,
  removeSpouseLink,
  setRootInTree,
} from './utils/relationships';
import { computeTreeLayout } from './utils/layout';
import { downloadBlob, exportJSON, mergeTrees, pluralPeople, slugifyFileName } from './utils/export';
import {
  api,
  API_CLIENT_ID,
  AttachmentMeta,
  HistoryEntry,
  RoomMember,
  RoomState,
  RoomSummary,
  ServerUser,
} from './utils/api';
import { TreeCanvas } from './components/TreeCanvas';
import { LeftSidebar } from './components/LeftSidebar';
import { Inspector } from './components/Inspector';
import { ListView } from './components/ListView';
import { PersonModal, PersonModalSubmit } from './components/PersonModal';
import { ExportModal } from './components/ExportModal';
import { ImportModal } from './components/ImportModal';
import { ConfirmModal } from './components/ConfirmModal';
import { HelpModal } from './components/HelpModal';
import { BrandMark } from './components/BrandMark';
import { AuthScreen } from './components/AuthScreen';
import { RoomModal } from './components/RoomModal';
import { HistoryModal } from './components/HistoryModal';

const LEGACY_STORAGE_KEY = 'korni.familytree.v1';
const ACTIVE_ROOM_KEY = 'korni.activeRoom';

interface PersonModalState {
  mode: 'add' | 'edit';
  anchorId?: string;
  initialRelation?: RelationKind;
  personId?: string;
}

interface ConfirmState {
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

function loadLegacyTree(): FamilyTreeData | null {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.people) && parsed.people.length) {
        return normalizeTree(parsed);
      }
    }
  } catch {
    // Corrupted or unavailable legacy storage — ignore.
  }
  return null;
}

function parseInviteTokenFromLocation(): string | null {
  const match = window.location.pathname.match(/^\/invite\/([^/]+)\/?$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export default function App() {
  const [tree, setTree] = useState<FamilyTreeData>(() => createEmptyTree());
  const [past, setPast] = useState<FamilyTreeData[]>([]);
  const [future, setFuture] = useState<FamilyTreeData[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'tree' | 'list'>('tree');
  const [leftOpen, setLeftOpen] = useState(() => window.innerWidth >= 960);
  const [rightOpen, setRightOpen] = useState(() => window.innerWidth >= 1180);
  const [isNarrow, setIsNarrow] = useState(() => window.innerWidth < 1080);
  const [showDemoNotice, setShowDemoNotice] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [focusRequest, setFocusRequest] = useState<{ id: string; nonce: number } | null>(null);
  const [fitRequest, setFitRequest] = useState<{ nonce: number } | null>(null);
  const [layoutVariant, setLayoutVariant] = useState(0);
  const [dragPreview, setDragPreview] = useState<{ id: string; xOffset: number } | null>(null);

  const [personModal, setPersonModal] = useState<PersonModalState | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(tree.name);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Server, auth and collaboration state.
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<ServerUser | null>(null);
  const [yandexEnabled, setYandexEnabled] = useState(false);
  const [booting, setBooting] = useState(true);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [activeRoom, setActiveRoom] = useState<RoomState | null>(null);
  const [inviteToken, setInviteToken] = useState<string | null>(() => parseInviteTokenFromLocation());
  const [inviteInfo, setInviteInfo] = useState<{
    roomName: string;
    role?: 'editor' | 'textEditor' | 'viewer';
  } | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [initialAuthError, setInitialAuthError] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('auth_error'),
  );

  const treeRef = useRef(tree);
  treeRef.current = tree;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const userRef = useRef<ServerUser | null>(user);
  userRef.current = user;
  const activeRoomIdRef = useRef<string | null>(activeRoom?.id ?? null);
  activeRoomIdRef.current = activeRoom?.id ?? null;
  const serverVersionRef = useRef(0);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const bootstrappedForRef = useRef<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const toastIdRef = useRef(1);

  const myRole =
    activeRoom?.members.find((member) => member.id === user?.id)?.role ??
    (activeRoom && user && activeRoom.ownerId === user.id ? 'owner' : 'viewer');
  const canEditStructure = myRole === 'owner' || myRole === 'editor';
  const canEditText = canEditStructure || myRole === 'textEditor';
  const readOnly = !canEditText;
  const structureLocked = !canEditStructure;
  const canEditTextRef = useRef(canEditText);
  canEditTextRef.current = canEditText;
  const canEditStructureRef = useRef(canEditStructure);
  canEditStructureRef.current = canEditStructure;

  const layout = useMemo(
    () =>
      computeTreeLayout(
        tree,
        layoutVariant,
        dragPreview ? { [dragPreview.id]: dragPreview.xOffset } : undefined,
      ),
    [tree, layoutVariant, dragPreview],
  );
  const selectedPerson = selectedId ? getPerson(tree.people, selectedId) || null : null;
  const attachmentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    Object.entries(activeRoom?.attachments || {}).forEach(([personId, list]) => {
      if (Array.isArray(list) && list.length) counts[personId] = list.length;
    });
    return counts;
  }, [activeRoom?.attachments]);

  const pushToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const mergeRoomMeta = useCallback((room: RoomState) => {
    if (activeRoomIdRef.current !== room.id) return;
    if (room.version < serverVersionRef.current) return;
    serverVersionRef.current = room.version;
    setActiveRoom(room);
    setRooms((prev) =>
      prev.map((summary) =>
        summary.id === room.id
          ? {
              ...summary,
              name: room.name,
              version: room.version,
              updatedAt: room.updatedAt,
              updatedByName: room.updatedByName,
              memberCount: room.members.length,
              role:
                room.members.find((member) => member.id === userRef.current?.id)?.role ??
                (room.ownerId === userRef.current?.id ? 'owner' : 'viewer'),
            }
          : summary,
      ),
    );
  }, []);

  const applyRemoteRoom = useCallback(
    (room: RoomState, clientId: string | null) => {
      if (activeRoomIdRef.current !== room.id) return;
      if (room.version < serverVersionRef.current) return;
      const ownEcho = Boolean(clientId && clientId === API_CLIENT_ID);
      mergeRoomMeta(room);
      if (ownEcho) return;
      const sameTree = JSON.stringify(room.tree) === JSON.stringify(treeRef.current);
      if (!sameTree) {
        treeRef.current = room.tree;
        setTree(room.tree);
        setPast([]);
        setFuture([]);
        setDragPreview(null);
        if (selectedIdRef.current && !room.tree.people.some((p) => p.id === selectedIdRef.current)) {
          setSelectedId(room.tree.rootId || null);
        }
        if (room.updatedBy && room.updatedBy !== userRef.current?.id) {
          pushToast(`Древо обновил(а) ${room.updatedByName || 'участник'}`, 'info');
        }
      }
      setSaveStatus('saved');
    },
    [mergeRoomMeta, pushToast],
  );

  const persistTree = useCallback(
    (nextTree: FamilyTreeData, action: string) => {
      const roomId = activeRoomIdRef.current;
      if (!roomId || !canEditTextRef.current) return;
      setSaveStatus('saving');
      const payload = { tree: nextTree, action, clientId: API_CLIENT_ID };
      saveChainRef.current = saveChainRef.current
        .catch(() => undefined)
        .then(async () => {
          try {
            const res = await api.saveRoomTree(roomId, payload);
            if (activeRoomIdRef.current === roomId) {
              mergeRoomMeta(res.room);
              setSaveStatus('saved');
            }
          } catch (err) {
            if (activeRoomIdRef.current === roomId) {
              setSaveStatus('error');
              pushToast(
                err instanceof Error ? err.message : 'Не удалось сохранить изменения на сервере',
                'error',
              );
            }
          }
        });
    },
    [mergeRoomMeta, pushToast],
  );

  const commitTree = useCallback(
    (
      nextTree: FamilyTreeData,
      nextSelectedId?: string | null,
      hideDemoNotice = true,
      action = 'Изменение древа',
    ) => {
      if (!canEditTextRef.current) {
        pushToast('Режим только для чтения: изменения недоступны', 'info');
        return;
      }
      setPast((p) => [...p.slice(-59), treeRef.current]);
      setFuture([]);
      treeRef.current = nextTree;
      setTree(nextTree);
      if (nextSelectedId !== undefined) setSelectedId(nextSelectedId);
      else if (selectedIdRef.current && !nextTree.people.some((p) => p.id === selectedIdRef.current)) {
        setSelectedId(nextTree.rootId || null);
      }
      if (hideDemoNotice) setShowDemoNotice(false);
      persistTree(nextTree, action);
    },
    [persistTree, pushToast],
  );

  const undo = useCallback(() => {
    if (!canEditTextRef.current) return;
    if (!past.length) return;
    const prev = past[past.length - 1];
    setPast(past.slice(0, -1));
    setFuture([tree, ...future].slice(0, 60));
    treeRef.current = prev;
    setTree(prev);
    if (selectedIdRef.current && !prev.people.some((p) => p.id === selectedIdRef.current)) {
      setSelectedId(prev.rootId || null);
    }
    persistTree(prev, 'Отменить действие');
    pushToast('Действие отменено', 'info');
  }, [past, future, tree, pushToast, persistTree]);

  const redo = useCallback(() => {
    if (!canEditTextRef.current) return;
    if (!future.length) return;
    const next = future[0];
    setFuture(future.slice(1));
    setPast([...past, tree]);
    treeRef.current = next;
    setTree(next);
    if (selectedIdRef.current && !next.people.some((p) => p.id === selectedIdRef.current)) {
      setSelectedId(next.rootId || null);
    }
    persistTree(next, 'Повторить действие');
    pushToast('Действие повторено', 'info');
  }, [past, future, tree, pushToast, persistTree]);

  const clearInvite = useCallback(() => {
    setInviteToken(null);
    setInviteInfo(null);
    setInviteError(null);
    if (window.location.pathname.startsWith('/invite/')) {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const openRoom = useCallback(async (roomId: string, presetRoom?: RoomState) => {
    const room = presetRoom || (await api.getRoom(roomId)).room;
    activeRoomIdRef.current = room.id;
    serverVersionRef.current = room.version;
    setActiveRoom(room);
    treeRef.current = room.tree;
    setTree(room.tree);
    const initialSelected = room.tree.people.length ? room.tree.rootId || room.tree.people[0].id : null;
    setSelectedId(initialSelected);
    selectedIdRef.current = initialSelected;
    setPast([]);
    setFuture([]);
    setDragPreview(null);
    setSaveStatus('saved');
    setPersonModal(null);
    setExportOpen(false);
    setImportOpen(false);
    setConfirm(null);
    setHistoryOpen(false);
    setSettingsOpen(false);
    setRenaming(false);
    setLayoutVariant(0);
    localStorage.setItem(ACTIVE_ROOM_KEY, room.id);
  }, []);

  const bootstrapWorkspace = useCallback(
    async (currentUser: ServerUser) => {
      setBooting(true);
      try {
        let list = (await api.listRooms()).rooms;
        let preferredRoomId: string | null = null;
        let acceptedDemoNotice = false;

        if (inviteToken) {
          try {
            const accepted = await api.acceptInvite(inviteToken);
            preferredRoomId = accepted.room.id;
            list = (await api.listRooms()).rooms;
            clearInvite();
          } catch (err) {
            const message = err instanceof Error ? err.message : 'Приглашение недействительно';
            setInviteError(message);
            pushToast(`Не удалось принять приглашение: ${message}`, 'error');
            clearInvite();
          }
        }

        if (!list.length) {
          const legacy = loadLegacyTree();
          const initialTree = legacy || createDemoTree();
          const created = await api.createRoom({
            name: initialTree.name || 'Моё семейное древо',
            tree: initialTree,
          });
          if (legacy) localStorage.removeItem(LEGACY_STORAGE_KEY);
          else acceptedDemoNotice = true;
          list = [created.summary];
          preferredRoomId = created.room.id;
        }

        setRooms(list);
        const stored = localStorage.getItem(ACTIVE_ROOM_KEY);
        const pickedId =
          preferredRoomId && list.some((r) => r.id === preferredRoomId)
            ? preferredRoomId
            : stored && list.some((r) => r.id === stored)
              ? stored
              : list[0].id;
        await openRoom(pickedId);
        if (acceptedDemoNotice) setShowDemoNotice(true);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Не удалось загрузить комнаты', 'error');
      } finally {
        setBooting(false);
      }
    },
    [inviteToken, clearInvite, openRoom, pushToast],
  );

  // Initial auth check.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.me();
        if (cancelled) return;
        setYandexEnabled(res.yandexEnabled);
        if (res.user) setUser(res.user);
      } catch (err) {
        if (!cancelled) {
          setInitialAuthError(err instanceof Error ? err.message : 'Сервер недоступен');
        }
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    })();
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has('auth_error')) {
        params.delete('auth_error');
        const qs = params.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
      }
    } catch {
      // ignore URL cleanup issues
    }
    return () => {
      cancelled = true;
    };
  }, []);

  // Public invite info (shown on the login screen and used during bootstrap).
  useEffect(() => {
    if (!inviteToken) {
      setInviteInfo(null);
      setInviteError(null);
      return;
    }
    let cancelled = false;
    setInviteError(null);
    api
      .getInviteInfo(inviteToken)
      .then((res) => {
        if (!cancelled) setInviteInfo({ roomName: res.roomName, role: res.role });
      })
      .catch((err) => {
        if (!cancelled) {
          setInviteInfo(null);
          setInviteError(err instanceof Error ? err.message : 'Приглашение недействительно');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  // Bootstrap rooms once per signed-in user.
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      bootstrappedForRef.current = null;
      setBooting(false);
      return;
    }
    if (bootstrappedForRef.current === user.id) return;
    bootstrappedForRef.current = user.id;
    void bootstrapWorkspace(user);
  }, [authReady, user, bootstrapWorkspace]);

  // Live collaboration via Server-Sent Events for the active room.
  useEffect(() => {
    const roomId = activeRoom?.id;
    if (!roomId || !user) return;
    const es = new EventSource(api.roomEventsUrl(roomId));
    const onUpdate = (event: Event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          room?: RoomState;
          clientId?: string | null;
        };
        if (data?.room && data.room.id === roomId) {
          applyRemoteRoom(data.room, data.clientId ?? null);
        }
      } catch {
        // Ignore malformed events; EventSource will reconnect on errors.
      }
    };
    const onRemoved = (event: Event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { roomId?: string };
        if (data?.roomId !== roomId || activeRoomIdRef.current !== roomId) return;
        pushToast('Вас удалили из комнаты — доступ закрыт', 'error');
        setRoomModalOpen(false);
        setHistoryOpen(false);
        setPersonModal(null);
        setExportOpen(false);
        setImportOpen(false);
        setConfirm(null);
        setSettingsOpen(false);
        setActiveRoom(null);
        activeRoomIdRef.current = null;
        serverVersionRef.current = 0;
        setRooms((prev) => prev.filter((item) => item.id !== roomId));
        setBooting(true);
        void (async () => {
          try {
            let list = (await api.listRooms()).rooms;
            if (!list.length) {
              const initial = createDemoTree();
              const created = await api.createRoom({ name: initial.name, tree: initial });
              list = [created.summary];
            }
            setRooms(list);
            await openRoom(list[0].id);
          } catch (err) {
            pushToast(err instanceof Error ? err.message : 'Не удалось открыть другую комнату', 'error');
          } finally {
            setBooting(false);
          }
        })();
      } catch {
        // Ignore malformed events.
      }
    };
    es.addEventListener('room-update', onUpdate);
    es.addEventListener('member-removed', onRemoved);
    return () => {
      es.removeEventListener('room-update', onUpdate);
      es.removeEventListener('member-removed', onRemoved);
      es.close();
    };
  }, [activeRoom?.id, user, applyRemoteRoom, openRoom, pushToast]);

  // Close edit dialogs if this member loses edit rights (e.g. owner switched them to viewer).
  useEffect(() => {
    if (canEditText) return;
    setPersonModal(null);
    setImportOpen(false);
    setConfirm(null);
    setRenaming(false);
    setDragPreview(null);
  }, [canEditText]);

  // Track narrow viewport for drawer behavior.
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1079px)');
    const onChange = () => {
      setIsNarrow(mq.matches);
      if (!mq.matches) {
        setLeftOpen(true);
        setRightOpen(true);
      } else {
        setLeftOpen(false);
        setRightOpen(false);
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const handleAuthenticated = useCallback((nextUser: ServerUser) => {
    setUser(nextUser);
    userRef.current = nextUser;
    setInitialAuthError(null);
  }, []);

  const handleSelectRoom = useCallback(
    async (roomId: string) => {
      setRoomModalOpen(false);
      try {
        await openRoom(roomId);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Не удалось открыть комнату', 'error');
      }
    },
    [openRoom, pushToast],
  );

  const handleRoomUpdated = useCallback(
    (room: RoomState) => {
      mergeRoomMeta(room);
    },
    [mergeRoomMeta],
  );

  const handleRoomCreated = useCallback(
    async (room: RoomState) => {
      setRoomModalOpen(false);
      setRooms((prev) => {
        const summary: RoomSummary = {
          id: room.id,
          name: room.name,
          ownerId: room.ownerId,
          role: 'owner',
          memberCount: room.members.length,
          version: room.version,
          updatedAt: room.updatedAt,
          updatedByName: room.updatedByName,
        };
        return [summary, ...prev.filter((item) => item.id !== room.id)];
      });
      try {
        await openRoom(room.id, room);
        setShowDemoNotice(false);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Не удалось открыть комнату', 'error');
      }
    },
    [openRoom, pushToast],
  );

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Even if the request failed, clear local auth state.
    }
    setRoomModalOpen(false);
    setHistoryOpen(false);
    setSettingsOpen(false);
    setActiveRoom(null);
    activeRoomIdRef.current = null;
    serverVersionRef.current = 0;
    bootstrappedForRef.current = null;
    setUser(null);
    userRef.current = null;
    setRooms([]);
    const empty = createEmptyTree();
    treeRef.current = empty;
    setTree(empty);
    setPast([]);
    setFuture([]);
    setSelectedId(null);
    setSaveStatus('saved');
    setShowDemoNotice(false);
    setInviteToken(null);
    setInviteInfo(null);
    setInviteError(null);
    localStorage.removeItem(ACTIVE_ROOM_KEY);
    if (window.location.pathname.startsWith('/invite/')) {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const handleUploadAttachment = useCallback(
    async (personId: string, file: File) => {
      const roomId = activeRoomIdRef.current;
      if (!roomId) return;
      if (!canEditStructureRef.current) {
        pushToast('Вложения может изменять только участник с полным доступом к редактированию', 'info');
        return;
      }
      if (file.size > 25 * 1024 * 1024) {
        pushToast('Файл больше 25 МБ — уменьшите его размер и попробуйте снова', 'error');
        return;
      }
      try {
        const res = await api.uploadAttachment(roomId, personId, file);
        if (activeRoomIdRef.current === roomId) mergeRoomMeta(res.room);
        pushToast(`Файл «${file.name}» прикреплён`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Не удалось загрузить вложение', 'error');
      }
    },
    [mergeRoomMeta, pushToast],
  );

  const handleDeleteAttachment = useCallback(
    (personId: string, attachment: AttachmentMeta) => {
      const roomId = activeRoomIdRef.current;
      if (!roomId) return;
      if (!canEditStructureRef.current) {
        pushToast('Вложения может изменять только участник с полным доступом к редактированию', 'info');
        return;
      }
      setConfirm({
        title: `Удалить вложение «${attachment.name}»?`,
        description: (
          <div>
            <p>Файл будет удалён с сервера для всех участников комнаты.</p>
            <p className="confirm-subnote">Это действие нельзя отменить кнопкой «Отменить» — файл придётся прикрепить заново.</p>
          </div>
        ),
        confirmLabel: 'Удалить',
        danger: true,
        onConfirm: () => {
          void (async () => {
            try {
              const res = await api.deleteAttachment(roomId, personId, attachment.id);
              if (activeRoomIdRef.current === roomId) mergeRoomMeta(res.room);
              pushToast('Вложение удалено', 'info');
            } catch (err) {
              pushToast(err instanceof Error ? err.message : 'Не удалось удалить вложение', 'error');
            }
          })();
        },
      });
    },
    [mergeRoomMeta, pushToast],
  );

  const handleRemoveMember = useCallback(
    (roomId: string, member: RoomMember) => {
      setConfirm({
        title: `Удалить участника ${member.displayName}?`,
        description: (
          <div>
            <p>
              <strong>{member.displayName}</strong> потеряет доступ к комнате и больше не сможет просматривать и
              редактировать это древо.
            </p>
            <p className="confirm-subnote">
              Данные древа и вложения останутся на месте. Вернуть участника можно будет только новым приглашением.
            </p>
          </div>
        ),
        confirmLabel: 'Удалить участника',
        danger: true,
        onConfirm: () => {
          void (async () => {
            try {
              const res = await api.removeMember(roomId, member.id);
              if (activeRoomIdRef.current === roomId) mergeRoomMeta(res.room);
              pushToast(`Участник ${member.displayName} удалён из комнаты`, 'info');
            } catch (err) {
              pushToast(err instanceof Error ? err.message : 'Не удалось удалить участника', 'error');
            }
          })();
        },
      });
    },
    [mergeRoomMeta, pushToast],
  );

  const handleRestoreHistory = useCallback(
    (entry: HistoryEntry) => {
      const roomId = activeRoomIdRef.current;
      if (!roomId) return;
      if (!canEditStructureRef.current) {
        pushToast('Откат версий доступен только участнику с полным доступом к редактированию', 'info');
        return;
      }
      setConfirm({
        title: `Откатиться к версии ${entry.version}?`,
        description: (
          <div>
            <p>
              Древо вернётся к состоянию версии <strong>v{entry.version}</strong> («{entry.action}», автор{' '}
              <strong>{entry.authorName}</strong>).
            </p>
            <p className="confirm-subnote">
              Откат создаст новую запись в истории — прошлые версии не удаляются. Текущие ручные изменения будут
              заменены выбранным снимком.
            </p>
          </div>
        ),
        confirmLabel: 'Откатиться',
        danger: false,
        onConfirm: () => {
          void (async () => {
            try {
              const res = await api.restoreRoomHistory(roomId, entry.id, API_CLIENT_ID);
              applyRemoteRoom(res.room, null);
              setSaveStatus('saved');
              pushToast(`Восстановлена версия ${res.restoredFrom}`, 'success');
            } catch (err) {
              pushToast(err instanceof Error ? err.message : 'Не удалось откатиться к версии', 'error');
            }
          })();
        },
      });
    },
    [applyRemoteRoom, pushToast],
  );

  const requestFocus = useCallback(
    (id: string) => {
      setViewMode('tree');
      setFocusRequest({ id, nonce: Date.now() + Math.random() });
    },
    [],
  );

  const handleRelayout = useCallback(() => {
    if (!canEditStructureRef.current) return;
    const current = treeRef.current;
    if (current.xOffsets && Object.keys(current.xOffsets).length) {
      const { xOffsets: _cleared, ...rest } = current;
      commitTree({ ...rest, updatedAt: new Date().toISOString() }, undefined, false, 'Сброшены ручные сдвиги карточек');
    }
    setLayoutVariant((v) => (v + 1) % 4);
    setFitRequest({ nonce: Date.now() + Math.random() });
    pushToast('Древо перестроено', 'info');
  }, [commitTree, pushToast]);

  const handleNodeDragPreview = useCallback((id: string, xOffset: number) => {
    setDragPreview({ id, xOffset });
  }, []);

  const handleNodeDragCancel = useCallback(() => {
    setDragPreview(null);
  }, []);

  const handleNodeMove = useCallback(
    (id: string, xOffset: number) => {
      setDragPreview(null);
      if (!canEditStructureRef.current) return;
      const current = treeRef.current;
      if (!getPerson(current.people, id)) return;
      const previous = current.xOffsets?.[id] ?? 0;
      const rounded = Math.round(xOffset);
      if (Math.abs(rounded - previous) < 1) return;

      const nextOffsets: Record<string, number> = { ...(current.xOffsets || {}) };
      if (Math.abs(rounded) < 1) delete nextOffsets[id];
      else nextOffsets[id] = rounded;

      const next: FamilyTreeData = {
        ...current,
        updatedAt: new Date().toISOString(),
        ...(Object.keys(nextOffsets).length ? { xOffsets: nextOffsets } : {}),
      };
      if (!Object.keys(nextOffsets).length) delete next.xOffsets;
      const moved = getPerson(current.people, id);
      commitTree(next, undefined, true, `Перемещена карточка: ${moved ? displayName(moved) : 'участник'}`);
    },
    [commitTree],
  );

  const handleSelectFromCanvas = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      if (id && window.innerWidth < 1180) {
        setRightOpen(true);
      }
    },
    [],
  );

  const openAddModal = useCallback((anchorId?: string, relation?: RelationKind) => {
    if (!canEditStructureRef.current) {
      pushToast('Добавлять людей может только участник с полным доступом к редактированию', 'info');
      return;
    }
    const resolvedAnchor = anchorId || undefined;
    setPersonModal({
      mode: 'add',
      anchorId: resolvedAnchor,
      initialRelation: relation,
    });
  }, [pushToast]);

  const handlePersonSave = useCallback(
    (payload: PersonModalSubmit) => {
      if (!canEditTextRef.current) {
        pushToast('Режим только для чтения: изменения недоступны', 'info');
        return;
      }
      const current = treeRef.current;
      if (personModal?.mode === 'edit' && personModal.personId) {
        const next = updatePersonInTree(current, personModal.personId, payload.draft);
        const label = `${payload.draft.firstName} ${payload.draft.lastName}`.trim() || 'Без имени';
        commitTree(next, personModal.personId, true, `Обновлены сведения: ${label}`);
        setPersonModal(null);
        pushToast(`Сведения «${label}» обновлены`, 'success');
        return;
      }

      if (!canEditStructureRef.current) {
        pushToast('Добавлять людей может только участник с полным доступом к редактированию', 'info');
        return;
      }

      try {
        const { tree: next, personId } = addPersonToTree(current, payload);
        const added = getPerson(next.people, personId);
        commitTree(next, personId, true, `Добавлен(а) в древо: ${added ? displayName(added) : 'новый человек'}`);
        setPersonModal(null);
        pushToast(added ? `${displayName(added)} добавлен(а) в древо` : 'Человек добавлен в древо', 'success');
        window.setTimeout(() => requestFocus(personId), 60);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Не удалось добавить человека', 'error');
      }
    },
    [personModal, commitTree, pushToast, requestFocus],
  );

  const askDeletePerson = useCallback(
    (id: string) => {
      if (!canEditStructureRef.current) {
        pushToast('Удалять людей может только участник с полным доступом к редактированию', 'info');
        return;
      }
      const current = treeRef.current;
      const p = getPerson(current.people, id);
      if (!p) return;
      const childrenCount = current.people.filter((c) => c.parents.includes(id)).length;
      const linksCount = p.parents.length + p.spouses.length + childrenCount;
      setConfirm({
        title: `Удалить ${displayName(p)}?`,
        description: (
          <div>
            <p>
              Запись <strong>{fullName(p, true)}</strong> будет удалена из древа{linksCount > 0 ? ` вместе с ${linksCount} связями с родственниками` : ''}.
            </p>
            <p className="confirm-subnote">
              Остальные люди и их связи друг с другом останутся. Это действие можно отменить кнопкой «Отменить» в шапке.
            </p>
          </div>
        ),
        confirmLabel: 'Удалить',
        danger: true,
        onConfirm: () => {
          const next = deletePersonFromTree(treeRef.current, id);
          commitTree(next, next.rootId || null, true, `Удалён(а) из древа: ${displayName(p)}`);
          pushToast(`${displayName(p)} удалён(а) из древа`, 'info');
        },
      });
    },
    [commitTree, pushToast],
  );

  const askUnlinkSpouse = useCallback(
    (personId: string, spouseId: string) => {
      if (!canEditStructureRef.current) {
        pushToast('Менять связи может только участник с полным доступом к редактированию', 'info');
        return;
      }
      const current = treeRef.current;
      const a = getPerson(current.people, personId);
      const b = getPerson(current.people, spouseId);
      if (!a || !b) return;
      if (!a.spouses.includes(spouseId) && !b.spouses.includes(personId)) return;
      const sharedChildren = current.people.filter(
        (c) => c.parents.includes(personId) && c.parents.includes(spouseId),
      ).length;
      setConfirm({
        title: 'Убрать супружество?',
        description: (
          <div>
            <p>
              <strong>{displayName(a)}</strong> и <strong>{displayName(b)}</strong> больше не будут считаться супругами.
            </p>
            <p className="confirm-subnote">
              {sharedChildren > 0
                ? 'Общие дети и родительские связи сохранятся — в древе между ними останется линия как между родителями. '
                : ''}
              Записи людей не удаляются. Действие можно отменить кнопкой «Отменить» в шапке.
            </p>
          </div>
        ),
        confirmLabel: 'Убрать супружество',
        cancelLabel: 'Оставить как есть',
        danger: true,
        onConfirm: () => {
          const next = removeSpouseLink(treeRef.current, personId, spouseId);
          commitTree(next, undefined, true, `Убрано супружество: ${displayName(a)} и ${displayName(b)}`);
          pushToast('Супружество убрано', 'info');
        },
      });
    },
    [commitTree, pushToast],
  );

  const askClearTree = useCallback(
    (customTitle?: string) => {
      if (!canEditStructureRef.current) {
        pushToast('Очистить древо может только участник с полным доступом к редактированию', 'info');
        return;
      }
      const count = treeRef.current.people.length;
      if (!count) {
        setShowDemoNotice(false);
        return;
      }
      setConfirm({
        title: customTitle || 'Очистить всё древо?',
        description: (
          <div>
            <p>
              Из древа «{treeRef.current.name}» будут удалены все <strong>{count} {pluralPeople(count)}</strong> и связи между ними.
            </p>
            <p className="confirm-subnote">Скачайте JSON-бэкап перед очисткой, если данные понадобятся. Отменить очистку можно в течение текущей сессии.</p>
          </div>
        ),
        confirmLabel: 'Очистить древо',
        cancelLabel: 'Оставить как есть',
        danger: true,
        onConfirm: () => {
          const empty = { ...createEmptyTree(), name: treeRef.current.name };
          commitTree(empty, null, true, 'Древо очищено');
          setShowDemoNotice(false);
          pushToast('Древо очищено — можно начать заново', 'info');
        },
      });
    },
    [commitTree, pushToast],
  );

  const loadDemo = useCallback(() => {
    if (!canEditStructureRef.current) {
      pushToast('Загрузить демо-древо может только участник с полным доступом к редактированию', 'info');
      return;
    }
    const apply = () => {
      const demo = createDemoTree();
      commitTree(demo, demo.rootId, true, 'Загружено демо-древо');
      setShowDemoNotice(true);
      requestFocus(demo.rootId);
      pushToast('Загружено демонстрационное древо', 'success');
    };
    if (treeRef.current.people.length) {
      setConfirm({
        title: 'Загрузить демо-пример?',
        description: <p>Текущее древо будет заменено демонстрационной семьёй Соколовых. При необходимости изменения можно будет отменить.</p>,
        confirmLabel: 'Загрузить пример',
        danger: false,
        onConfirm: apply,
      });
    } else {
      apply();
    }
  }, [commitTree, requestFocus, pushToast]);

  const handleImport = useCallback(
    (imported: FamilyTreeData, mode: 'replace' | 'merge', skipDuplicates: boolean, sourceName: string) => {
      if (!canEditStructureRef.current) {
        pushToast('Импорт доступен только участнику с полным доступом к редактированию', 'info');
        return;
      }
      if (mode === 'replace') {
        commitTree(
          imported,
          imported.rootId || null,
          true,
          `Импортировано людей: ${imported.people.length}`,
        );
        setImportOpen(false);
        pushToast(`Импортировано ${imported.people.length} ${pluralPeople(imported.people.length)} из файла`, 'success');
        if (imported.rootId) requestFocus(imported.rootId);
      } else {
        const merged = mergeTrees(treeRef.current, imported, skipDuplicates);
        const addedCount = merged.people.length - treeRef.current.people.length;
        commitTree(merged, selectedIdRef.current, true, `Объединено с импортом: +${addedCount}`);
        setImportOpen(false);
        pushToast(`Древо объединено: добавлено ${addedCount} ${pluralPeople(addedCount)}`, 'success');
      }
      void sourceName;
    },
    [commitTree, pushToast, requestFocus],
  );

  const handleSetRoot = useCallback(
    (id: string) => {
      if (!canEditStructureRef.current) {
        pushToast('Менять центр древа может только участник с полным доступом к редактированию', 'info');
        return;
      }
      const next = setRootInTree(treeRef.current, id);
      const p = getPerson(next.people, id);
      commitTree(next, id, false, `Центр древа: ${p ? displayName(p) : 'выбранный человек'}`);
      pushToast(`${p ? displayName(p) : 'Выбранный человек'} теперь в центре древа`, 'success');
    },
    [commitTree, pushToast],
  );

  // Global keyboard shortcuts.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const anyModalOpen = Boolean(
        personModal || exportOpen || importOpen || helpOpen || confirm || roomModalOpen || historyOpen,
      );
      if (e.key === 'Escape' && !anyModalOpen) {
        setSettingsOpen(false);
        setRenaming(false);
        return;
      }
      if (anyModalOpen) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isTyping) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (isTyping) return;
        e.preventDefault();
        redo();
        return;
      }
      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        setLeftOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 60);
      } else if (!canEditStructureRef.current) {
        return;
      } else if (e.key.toLowerCase() === 'n' || e.key.toLowerCase() === 'т') {
        e.preventDefault();
        openAddModal(selectedIdRef.current || treeRef.current.rootId || undefined);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIdRef.current) {
        e.preventDefault();
        askDeletePerson(selectedIdRef.current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [personModal, exportOpen, importOpen, helpOpen, confirm, roomModalOpen, historyOpen, undo, redo, openAddModal, askDeletePerson]);

  const startRename = () => {
    setNameDraft(tree.name);
    setRenaming(true);
  };

  const finishRename = () => {
    const clean = nameDraft.trim();
    setRenaming(false);
    if (clean && clean !== tree.name) {
      commitTree(
        { ...tree, name: clean, updatedAt: new Date().toISOString() },
        undefined,
        false,
        `Древо переименовано: ${clean}`,
      );
    }
  };

  const quickDownloadJson = async () => {
    const text = exportJSON(tree, true);
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `${slugifyFileName(tree.name)}-backup.json`);
    pushToast('Резервная копия JSON скачана', 'success');
  };

  if (!authReady) {
    return (
      <div className="auth-screen">
        <div className="auth-loading">
          <BrandMark />
          <Loader2 size={20} className="spin" />
          <span>Проверяем вход…</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        yandexEnabled={yandexEnabled}
        inviteToken={inviteToken}
        inviteInfo={inviteInfo}
        inviteError={inviteError}
        initialError={initialAuthError}
        onAuthenticated={handleAuthenticated}
        onDismissInvite={clearInvite}
      />
    );
  }

  if (booting || !activeRoom) {
    return (
      <div className="auth-screen">
        <div className="auth-loading">
          <BrandMark />
          <Loader2 size={20} className="spin" />
          <span>Загружаем комнату…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="app-root">
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="icon-btn mobile-panel-btn"
            onClick={() => setLeftOpen((v) => !v)}
            title="Список людей"
            aria-label="Открыть или скрыть список людей"
          >
            <PanelLeft size={18} />
          </button>

          <div className="brand">
            <BrandMark />
            <div className="brand-text">
              <span className="brand-name">Корни</span>
              <span className="brand-tagline">семейное древо</span>
            </div>
          </div>

          <span className="topbar-divider" />

          <div className="tree-title-block">
            {renaming ? (
              <input
                className="tree-title-input"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={finishRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') finishRename();
                  if (e.key === 'Escape') setRenaming(false);
                }}
                autoFocus
                aria-label="Название семейного древа"
              />
            ) : (
              <button
                type="button"
                className="tree-title-btn"
                onClick={readOnly ? undefined : startRename}
                disabled={readOnly}
                title={readOnly ? 'Режим только для чтения' : 'Нажмите, чтобы переименовать древо'}
              >
                <span className="tree-title-text">{tree.name}</span>
                {!readOnly && <Pencil size={12} className="tree-title-pencil" />}
              </button>
            )}
            {readOnly ? (
              <div className="save-status readonly">
                <Lock size={11} /> Только чтение
              </div>
            ) : structureLocked ? (
              <div className="save-status limited" title="Можно редактировать сведения, но не структуру древа">
                <Pencil size={11} /> Правка сведений
              </div>
            ) : (
              <div className={`save-status ${saveStatus}`}>
                {saveStatus === 'error' ? (
                  <>
                    <AlertCircle size={11} /> Не удалось сохранить на сервере
                  </>
                ) : saveStatus === 'saving' ? (
                  <>
                    <span className="save-dot pulsing" /> Сохраняем…
                  </>
                ) : (
                  <>
                    <span className="save-dot" /> Сохранено на сервере
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="view-switcher" role="tablist" aria-label="Вид древа">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'tree'}
            className={`view-tab ${viewMode === 'tree' ? 'active' : ''}`}
            onClick={() => setViewMode('tree')}
          >
            <Network size={15} /> <span>Древо</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'list'}
            className={`view-tab ${viewMode === 'list' ? 'active' : ''}`}
            onClick={() => setViewMode('list')}
          >
            <List size={15} /> <span>Список</span>
          </button>
        </div>

        <div className="topbar-actions">
          <div className="undo-group">
            <button type="button" className="icon-btn" onClick={undo} disabled={readOnly || !past.length} title="Отменить (Ctrl/⌘+Z)" aria-label="Отменить действие">
              <Undo2 size={17} />
            </button>
            <button type="button" className="icon-btn" onClick={redo} disabled={readOnly || !future.length} title="Повторить (Ctrl/⌘+Shift+Z)" aria-label="Повторить действие">
              <Redo2 size={17} />
            </button>
          </div>

          {!structureLocked && (
            <button type="button" className="btn btn-outline btn-header" onClick={() => setImportOpen(true)} title="Импорт JSON, GEDCOM или CSV">
              <Upload size={15} /> <span className="btn-header-label">Импорт</span>
            </button>
          )}
          <button type="button" className="btn btn-cream btn-header" onClick={() => setExportOpen(true)} title="Экспорт в GEDCOM, JSON, CSV, PNG, SVG">
            <Download size={15} /> <span className="btn-header-label">Экспорт</span>
          </button>
          {!structureLocked && (
            <button
              type="button"
              className="btn btn-primary btn-header add-header-btn"
              onClick={() => openAddModal(selectedId || tree.rootId || undefined)}
              title="Добавить человека (N)"
            >
              <Plus size={17} strokeWidth={2.5} /> <span>Добавить</span>
            </button>
          )}

          <button
            type="button"
            className="icon-btn"
            onClick={() => setRoomModalOpen(true)}
            title="Комната и приглашения"
            aria-label="Комната и приглашения"
          >
            <Users size={17} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setHistoryOpen(true)}
            title="История изменений"
            aria-label="История изменений"
          >
            <History size={17} />
          </button>

          <div className="menu-anchor">
            <button
              type="button"
              className={`icon-btn ${settingsOpen ? 'active' : ''}`}
              onClick={() => setSettingsOpen((v) => !v)}
              title="Дополнительные действия"
              aria-label="Дополнительные действия"
              aria-expanded={settingsOpen}
            >
              <MoreHorizontal size={19} />
            </button>
            {settingsOpen && (
              <>
                <div className="menu-dismiss-overlay" onClick={() => setSettingsOpen(false)} />
                <div className="dropdown-menu" role="menu">
                  <button type="button" className="menu-item" role="menuitem" onClick={() => { setSettingsOpen(false); setHelpOpen(true); }}>
                    <HelpCircle size={15} /> Помощь и горячие клавиши
                  </button>
                  <button type="button" className="menu-item" role="menuitem" onClick={() => { setSettingsOpen(false); void quickDownloadJson(); }}>
                    <ShieldCheck size={15} /> Скачать быстрый JSON-бэкап
                  </button>
                  {!structureLocked && (
                    <>
                      <div className="menu-sep" />
                      <button type="button" className="menu-item" role="menuitem" onClick={() => { setSettingsOpen(false); loadDemo(); }}>
                        <Sparkles size={15} /> Загрузить демо-древо
                      </button>
                      <button type="button" className="menu-item danger" role="menuitem" onClick={() => { setSettingsOpen(false); askClearTree(); }}>
                        <Trash2 size={15} /> Очистить древо
                      </button>
                    </>
                  )}
                  <div className="menu-sep" />
                  <div className="menu-user-info">
                    <span className="menu-user-avatar" style={{ background: user.color }}>
                      {user.avatar ? <img src={user.avatar} alt="" /> : (user.displayName[0] || '?').toUpperCase()}
                    </span>
                    <span>
                      <strong>{user.displayName}</strong>
                      <small>{user.login}</small>
                    </span>
                  </div>
                  <button type="button" className="menu-item danger" role="menuitem" onClick={() => { setSettingsOpen(false); void handleLogout(); }}>
                    <LogOut size={15} /> Выйти из аккаунта
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            className="icon-btn mobile-panel-btn right-panel-toggle"
            onClick={() => {
              if (!selectedId && tree.rootId) setSelectedId(tree.rootId);
              setRightOpen((v) => !v);
            }}
            title="Карточка человека"
            aria-label="Открыть или скрыть карточку человека"
          >
            <PanelRight size={18} />
          </button>
        </div>
      </header>

      {saveStatus === 'error' && (
        <div className="storage-warning">
          Не удалось сохранить изменения на сервере. Проверьте соединение — скачайте JSON-бэкап, чтобы не потерять правки.
        </div>
      )}

      <div className="workspace">
        {isNarrow && (leftOpen || rightOpen) && (
          <div
            className="drawer-backdrop"
            onClick={() => {
              setLeftOpen(false);
              setRightOpen(false);
            }}
          />
        )}

        <div className={`drawer-wrap left-drawer-wrap ${leftOpen ? 'is-open' : 'is-closed'}`}>
          <LeftSidebar
            tree={tree}
            selectedId={selectedId}
            searchInputRef={searchInputRef}
            onSelect={(id) => {
              setSelectedId(id);
              requestFocus(id);
              if (isNarrow) {
                setLeftOpen(false);
                setRightOpen(true);
              }
            }}
            onAddPerson={() => {
              if (isNarrow) setLeftOpen(false);
              openAddModal(selectedId || tree.rootId || undefined);
            }}
            onLoadDemo={loadDemo}
            onClearTree={() => askClearTree()}
            onClose={() => setLeftOpen(false)}
            readOnly={readOnly}
            structureLocked={structureLocked}
          />
        </div>

        <main className="center-area">
          {viewMode === 'tree' ? (
            <TreeCanvas
              tree={tree}
              layout={layout}
              selectedId={selectedId}
              focusRequest={focusRequest}
              fitRequest={fitRequest}
              onSelect={handleSelectFromCanvas}
              onAddRelative={(anchorId) => openAddModal(anchorId)}
              onEdit={(id) => setPersonModal({ mode: 'edit', personId: id })}
              onAddFirst={() => openAddModal(undefined, 'none')}
              onLoadDemo={loadDemo}
              onRelayout={handleRelayout}
              onNodeDragPreview={handleNodeDragPreview}
              onNodeDragEnd={handleNodeMove}
              onNodeDragCancel={handleNodeDragCancel}
              attachmentCounts={attachmentCounts}
              readOnly={readOnly}
              structureLocked={structureLocked}
            />
          ) : (
            <ListView
              tree={tree}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                if (window.innerWidth < 1180) setRightOpen(true);
              }}
              onShowInTree={(id) => requestFocus(id)}
              onEdit={(id) => setPersonModal({ mode: 'edit', personId: id })}
              onDelete={askDeletePerson}
              onAdd={() => openAddModal(selectedId || tree.rootId || undefined)}
              readOnly={readOnly}
              structureLocked={structureLocked}
            />
          )}

          {!leftOpen && (
            <button
              type="button"
              className="floating-panel-btn left-float"
              onClick={() => setLeftOpen(true)}
              title="Показать список людей"
              aria-label="Показать список людей"
            >
              <PanelLeftOpen size={16} /> <span>Люди</span>
            </button>
          )}
          {!rightOpen && (
            <button
              type="button"
              className="floating-panel-btn right-float"
              onClick={() => {
                if (!selectedId && tree.rootId) setSelectedId(tree.rootId);
                setRightOpen(true);
              }}
              title={selectedPerson ? `Открыть карточку: ${displayName(selectedPerson)}` : 'Показать карточку человека'}
              aria-label="Показать карточку человека"
            >
              <span>{selectedPerson ? selectedPerson.firstName || 'Карточка' : 'Карточка'}</span> <PanelRightOpen size={16} />
            </button>
          )}

          {showDemoNotice && viewMode === 'tree' && tree.people.length > 0 && (
            <div className="demo-notice-card">
              <div className="demo-notice-head">
                <Sparkles size={15} />
                <strong>Это пример древа</strong>
                <button type="button" className="demo-close" onClick={() => setShowDemoNotice(false)} aria-label="Скрыть подсказку">
                  <X size={14} />
                </button>
              </div>
              <p>Здесь уже есть семья Соколовых — можно редактировать её, добавлять своих родных или начать с чистого листа.</p>
              <div className="demo-notice-actions">
                <button type="button" className="demo-link-btn" onClick={() => askClearTree('Начать с чистого листа?')}>
                  Начать своё древо
                </button>
                <button type="button" className="demo-link-muted" onClick={() => setShowDemoNotice(false)}>
                  Оставить пример
                </button>
              </div>
            </div>
          )}
        </main>

        <div className={`drawer-wrap right-drawer-wrap ${rightOpen ? 'is-open' : 'is-closed'}`}>
          <Inspector
            person={selectedPerson}
            tree={tree}
            onClose={() => setRightOpen(false)}
            onEdit={(id) => setPersonModal({ mode: 'edit', personId: id })}
            onAddRelative={(anchorId, relation) => openAddModal(anchorId, relation)}
            onDelete={askDeletePerson}
            onSelectRelative={(id) => {
              setSelectedId(id);
              requestFocus(id);
            }}
            onUnlinkSpouse={askUnlinkSpouse}
            onSetRoot={handleSetRoot}
            onFocus={(id) => {
              setSelectedId(id);
              requestFocus(id);
            }}
            roomId={activeRoom.id}
            attachments={selectedPerson ? activeRoom.attachments?.[selectedPerson.id] || [] : []}
            readOnly={readOnly}
            structureLocked={structureLocked}
            onUploadAttachment={
              selectedPerson && !structureLocked
                ? (file) => handleUploadAttachment(selectedPerson.id, file)
                : undefined
            }
            onDeleteAttachment={
              selectedPerson && !structureLocked
                ? (attachment) => handleDeleteAttachment(selectedPerson.id, attachment)
                : undefined
            }
          />
        </div>
      </div>

      {personModal && (
        <PersonModal
          mode={personModal.mode}
          tree={tree}
          anchorId={personModal.anchorId}
          initialRelation={personModal.initialRelation}
          person={personModal.personId ? getPerson(tree.people, personModal.personId) : undefined}
          limitedProfile={structureLocked}
          onClose={() => setPersonModal(null)}
          onSave={handlePersonSave}
        />
      )}

      {exportOpen && (
        <ExportModal
          tree={tree}
          layout={layout}
          onClose={() => setExportOpen(false)}
          onToast={pushToast}
        />
      )}

      {importOpen && (
        <ImportModal
          tree={tree}
          onClose={() => setImportOpen(false)}
          onImport={handleImport}
        />
      )}

      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}

      {roomModalOpen && activeRoom && (
        <RoomModal
          room={activeRoom}
          rooms={rooms}
          user={user}
          onClose={() => setRoomModalOpen(false)}
          onSwitchRoom={(id) => void handleSelectRoom(id)}
          onRoomCreated={(room) => void handleRoomCreated(room)}
          onRoomUpdated={handleRoomUpdated}
          onRemoveMember={(member) => handleRemoveMember(activeRoom.id, member)}
          onLogout={() => void handleLogout()}
          onToast={pushToast}
        />
      )}

      {historyOpen && (
        <HistoryModal
          roomId={activeRoom.id}
          version={activeRoom.version}
          readOnly={structureLocked}
          onClose={() => setHistoryOpen(false)}
          onRestore={handleRestoreHistory}
        />
      )}

      {confirm && (
        <ConfirmModal
          title={confirm.title}
          description={confirm.description}
          confirmLabel={confirm.confirmLabel}
          cancelLabel={confirm.cancelLabel}
          danger={confirm.danger}
          onConfirm={confirm.onConfirm}
          onClose={() => setConfirm(null)}
        />
      )}

      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.type}`}>
            {t.type === 'success' ? <Check size={16} /> : t.type === 'error' ? <AlertCircle size={16} /> : <Info size={16} />}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
