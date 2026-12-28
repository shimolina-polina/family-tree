import React, { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Link2,
  LogOut,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { createEmptyTree } from '../data/demo';
import { api, RoomState, RoomSummary, ServerUser } from '../utils/api';
import { colorForId } from '../types';
import { initialsOf } from '../utils/relationships';
import { ModalShell } from './ModalShell';

interface RoomModalProps {
  room: RoomState;
  rooms: RoomSummary[];
  user: ServerUser;
  onClose: () => void;
  onSwitchRoom: (roomId: string) => void;
  onRoomCreated: (room: RoomState) => void;
  onRoomUpdated: (room: RoomState) => void;
  onLogout: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

function inviteUrl(token: string): string {
  return `${window.location.origin}/invite/${token}`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function RoomModal({
  room,
  rooms,
  user,
  onClose,
  onSwitchRoom,
  onRoomCreated,
  onRoomUpdated,
  onLogout,
  onToast,
}: RoomModalProps) {
  const [newRoomName, setNewRoomName] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (!ok) {
      onToast('Не удалось скопировать ссылку', 'error');
      return;
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    onToast('Ссылка скопирована', 'success');
  };

  const handleCreateInvite = async () => {
    if (busy) return;
    setBusy('invite');
    try {
      const res = await api.createInvite(room.id);
      onRoomUpdated(res.room);
      onToast('Ссылка-приглашение создана', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Не удалось создать приглашение', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleRevokeInvite = async (token: string) => {
    if (busy) return;
    setBusy(`revoke:${token}`);
    try {
      const res = await api.revokeInvite(room.id, token);
      onRoomUpdated(res.room);
      onToast('Приглашение отозвано', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Не удалось отозвать приглашение', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingRoom) return;
    const name = newRoomName.trim() || 'Новое семейное древо';
    setCreatingRoom(true);
    try {
      const initialTree = { ...createEmptyTree(), name };
      const res = await api.createRoom({ name, tree: initialTree });
      setNewRoomName('');
      onRoomCreated(res.room);
      onToast(`Комната «${res.room.name}» создана`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Не удалось создать комнату', 'error');
    } finally {
      setCreatingRoom(false);
    }
  };

  return (
    <ModalShell
      title="Комната и совместная работа"
      subtitle="Приглашайте родных по ссылке — все изменения синхронизируются между участниками."
      icon={<Users size={19} />}
      width={720}
      onClose={onClose}
      footer={
        <div className="modal-footer-inner">
          <div className="room-user-chip">
            <span className="room-avatar" style={{ background: user.color || colorForId(user.id) }}>
              {user.avatar ? <img src={user.avatar} alt="" /> : initialsOf({ firstName: user.displayName, lastName: '' })}
            </span>
            <span>
              <strong>{user.displayName}</strong>
              <small>
                {user.login} · {user.provider === 'yandex' ? 'Яндекс ID' : 'вход по паролю'}
              </small>
            </span>
          </div>
          <div className="footer-buttons">
            <button type="button" className="btn btn-secondary" onClick={onLogout}>
              <LogOut size={15} /> Выйти из аккаунта
            </button>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Готово
            </button>
          </div>
        </div>
      }
    >
      <div className="room-section">
        <div className="room-section-head">
          <div>
            <div className="form-section-title">Текущая комната</div>
            <div className="room-current-name">{room.name}</div>
          </div>
          <span className="room-version-badge">версия {room.version}</span>
        </div>

        <div className="room-members">
          {room.members.map((member) => (
            <div className="room-member" key={member.id}>
              <span className="room-avatar sm" style={{ background: member.color || colorForId(member.id) }}>
                {member.avatar ? (
                  <img src={member.avatar} alt="" />
                ) : (
                  initialsOf({ firstName: member.displayName, lastName: '' })
                )}
              </span>
              <span className="room-member-name">
                {member.displayName}
                {member.id === user.id ? ' (вы)' : ''}
              </span>
              {member.id === room.ownerId && (
                <span className="room-badge owner" title="Создатель комнаты">
                  <Crown size={11} /> владелец
                </span>
              )}
              {member.provider === 'yandex' && <span className="room-badge">Яндекс ID</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="room-section">
        <div className="room-section-head">
          <div>
            <div className="form-section-title">Приглашение по ссылке</div>
            <p className="room-hint">
              Любой, кто перейдёт по ссылке и войдёт в аккаунт, станет участником комнаты и сможет редактировать древо.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleCreateInvite}
            disabled={busy === 'invite'}
          >
            <UserPlus size={15} /> {busy === 'invite' ? 'Создаём…' : 'Создать ссылку'}
          </button>
        </div>

        {room.invites.length === 0 ? (
          <div className="room-empty">Пока нет активных ссылок-приглашений.</div>
        ) : (
          <div className="room-invite-list">
            {room.invites.map((invite) => {
              const url = inviteUrl(invite.token);
              const key = `invite:${invite.token}`;
              return (
                <div className="room-invite-row" key={invite.token}>
                  <Link2 size={15} className="room-invite-icon" />
                  <div className="room-invite-main">
                    <code className="room-invite-url">{url}</code>
                    <small>
                      создал(а) {invite.createdByName} · {formatDate(invite.createdAt)}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Скопировать ссылку"
                    aria-label="Скопировать ссылку"
                    onClick={() => void handleCopy(key, url)}
                  >
                    {copiedKey === key ? <Check size={16} /> : <Copy size={16} />}
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger-ghost"
                    title="Отозвать приглашение"
                    aria-label="Отозвать приглашение"
                    disabled={busy === `revoke:${invite.token}`}
                    onClick={() => void handleRevokeInvite(invite.token)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="room-section">
        <div className="form-section-title">Мои комнаты</div>
        <div className="room-list">
          {rooms.map((summary) => {
            const active = summary.id === room.id;
            return (
              <div className={`room-list-row ${active ? 'active' : ''}`} key={summary.id}>
                <div className="room-list-main">
                  <strong>{summary.name}</strong>
                  <small>
                    {summary.memberCount} участн. · изм. {formatDate(summary.updatedAt)}
                    {summary.updatedByName ? ` · ${summary.updatedByName}` : ''}
                  </small>
                </div>
                {active ? (
                  <span className="room-badge current">
                    <Check size={11} /> открыта
                  </span>
                ) : (
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => onSwitchRoom(summary.id)}>
                    Открыть
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <form className="room-create-form" onSubmit={handleCreateRoom}>
          <input
            className="input"
            value={newRoomName}
            onChange={(e) => setNewRoomName(e.target.value)}
            placeholder="Название новой комнаты"
            aria-label="Название новой комнаты"
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={creatingRoom}>
            <Plus size={15} /> {creatingRoom ? 'Создаём…' : 'Новая комната'}
          </button>
        </form>
      </div>
    </ModalShell>
  );
}
