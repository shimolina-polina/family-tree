import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, History, RotateCcw } from 'lucide-react';
import { api, HistoryEntry } from '../utils/api';
import { colorForId } from '../types';
import { ModalShell } from './ModalShell';

interface HistoryModalProps {
  roomId: string;
  version: number;
  readOnly?: boolean;
  onClose: () => void;
  onRestore: (entry: HistoryEntry) => void;
}

function initialsOfName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function HistoryModal({ roomId, version, readOnly = false, onClose, onRestore }: HistoryModalProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.getRoomHistory(roomId);
      setEntries(res.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить историю');
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load, version]);

  return (
    <ModalShell
      title="История изменений"
      subtitle="Каждая сохранённая правка фиксирует автора и время. Откат создаёт новую версию, не стирая прошлые."
      icon={<History size={19} />}
      width={720}
      onClose={onClose}
    >
      {readOnly && (
        <div className="info-banner history-readonly-banner">
          Откат версий недоступен для вашей роли доступа: историю можно только просматривать.
        </div>
      )}
      {loading ? (
        <div className="history-state">Загружаем историю…</div>
      ) : error ? (
        <div className="auth-error" role="alert">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      ) : entries.length === 0 ? (
        <div className="history-state">В истории пока нет записей.</div>
      ) : (
        <div className="history-list">
          {entries.map((entry) => (
            <div className={`history-row ${entry.isCurrent ? 'is-current' : ''}`} key={entry.id}>
              <span className="history-avatar" style={{ background: colorForId(entry.authorId) }}>
                {initialsOfName(entry.authorName)}
              </span>
              <div className="history-main">
                <div className="history-action">{entry.action}</div>
                <div className="history-meta">
                  <strong>{entry.authorName}</strong>
                  <span>{formatDateTime(entry.createdAt)}</span>
                  <span className="history-version">v{entry.version}</span>
                </div>
              </div>
              {entry.isCurrent ? (
                <span className="room-badge current">текущая</span>
              ) : readOnly ? (
                <span className="room-badge">просмотр</span>
              ) : (
                <button
                  type="button"
                  className="btn btn-outline btn-sm history-restore-btn"
                  onClick={() => onRestore(entry)}
                  title={`Откатиться к версии ${entry.version}`}
                >
                  <RotateCcw size={14} /> Откатиться
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  );
}
