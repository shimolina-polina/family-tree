import React, { useRef, useState } from 'react';
import { Upload, FileUp, AlertCircle, CheckCircle2, Merge, Replace } from 'lucide-react';
import { FamilyTreeData } from '../types';
import { parseImportFile, pluralPeople } from '../utils/export';
import { displayName } from '../utils/relationships';
import { ModalShell } from './ModalShell';

interface ImportModalProps {
  tree: FamilyTreeData;
  onClose: () => void;
  onImport: (imported: FamilyTreeData, mode: 'replace' | 'merge', skipDuplicates: boolean, sourceName: string) => void;
}

export function ImportModal({ tree, onClose, onImport }: ImportModalProps) {
  const [fileName, setFileName] = useState('');
  const [formatLabel, setFormatLabel] = useState('');
  const [imported, setImported] = useState<FamilyTreeData | null>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'replace' | 'merge'>('replace');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const readFile = async (file: File) => {
    setError('');
    setImported(null);
    try {
      const text = await file.text();
      const parsed = parseImportFile(file.name, text);
      setFileName(file.name);
      const lower = file.name.toLowerCase();
      setFormatLabel(
        lower.endsWith('.ged') || lower.endsWith('.gedcom')
          ? 'GEDCOM'
          : lower.endsWith('.csv')
            ? 'CSV-таблица'
            : 'JSON-бэкап',
      );
      setImported(parsed);
    } catch (err) {
      setFileName(file.name);
      setError(err instanceof Error ? err.message : 'Не удалось прочитать файл');
    }
  };

  return (
    <ModalShell
      title="Импорт древа"
      subtitle="Загрузите резервную копию JSON, генеалогический файл GEDCOM (.ged) или таблицу CSV."
      icon={<Upload size={19} />}
      width={650}
      onClose={onClose}
      footer={
        <div className="modal-footer-inner">
          <span className="import-hint-footer">Вся обработка происходит локально в браузере.</span>
          <div className="footer-buttons">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Отмена
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!imported}
              onClick={() => imported && onImport(imported, mode, skipDuplicates, fileName)}
            >
              <Upload size={16} /> Импортировать
            </button>
          </div>
        </div>
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept=".json,.ged,.gedcom,.csv,application/json,text/csv,text/plain"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void readFile(f);
        }}
      />

      <div
        className={`dropzone ${dragOver ? 'drag-over' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void readFile(f);
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
        }}
      >
        <div className="dropzone-icon">
          <FileUp size={26} />
        </div>
        <div className="dropzone-title">Перетащите файл сюда или нажмите, чтобы выбрать</div>
        <div className="dropzone-sub">Поддерживаются .ged, .json и .csv</div>
      </div>

      {error && (
        <div className="error-banner">
          <AlertCircle size={17} />
          <div>
            <strong>Не удалось импортировать «{fileName}»</strong>
            <p>{error}</p>
          </div>
        </div>
      )}

      {imported && (
        <div className="import-preview-card">
          <div className="import-preview-head">
            <CheckCircle2 size={20} className="success-icon" />
            <div>
              <div className="import-preview-title">{imported.name}</div>
              <div className="import-preview-sub">
                {formatLabel} · файл «{fileName}»
              </div>
            </div>
          </div>
          <div className="import-stats-row">
            <div className="import-stat">
              <strong>{imported.people.length}</strong>
              <span>{pluralPeople(imported.people.length)}</span>
            </div>
            <div className="import-stat">
              <strong>
                {imported.people.reduce((acc, p) => acc + p.spouses.length, 0) / 2}
              </strong>
              <span>пар / супружеств</span>
            </div>
            <div className="import-stat wide">
              <span>Центр после импорта</span>
              <strong className="import-root-name">
                {displayName(imported.people.find((p) => p.id === imported.rootId) || imported.people[0])}
              </strong>
            </div>
          </div>
        </div>
      )}

      {imported && tree.people.length > 0 && (
        <div className="form-section import-mode-section">
          <div className="form-section-title">Что сделать с текущим древом ({tree.people.length} чел.)?</div>
          <div className="import-mode-options">
            <label className={`import-mode-card ${mode === 'merge' ? 'active' : ''}`}>
              <input type="radio" name="import-mode" checked={mode === 'merge'} onChange={() => setMode('merge')} />
              <div className="import-mode-icon"><Merge size={18} /></div>
              <div>
                <div className="import-mode-title">Объединить</div>
                <p className="import-mode-desc">Добавить людей из файла к текущему древу. Центр древа не изменится.</p>
              </div>
            </label>
            <label className={`import-mode-card ${mode === 'replace' ? 'active' : ''}`}>
              <input type="radio" name="import-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} />
              <div className="import-mode-icon"><Replace size={18} /></div>
              <div>
                <div className="import-mode-title">Заменить текущее</div>
                <p className="import-mode-desc">Текущие люди будут заменены загруженными. Можно отменить кнопкой ↶.</p>
              </div>
            </label>
          </div>
          {mode === 'merge' && (
            <label className="checkbox-row merge-dedupe-check">
              <input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} />
              <span>Не дублировать совпадающих людей (совпадают имя, фамилия и год рождения)</span>
            </label>
          )}
        </div>
      )}

      {!imported && !error && (
        <div className="format-note-grid">
          <div className="format-note">
            <strong>GEDCOM (.ged)</strong>
            <p>Экспорт из MyHeritage, Gramps, FamilySearch и других генеалогических программ.</p>
          </div>
          <div className="format-note">
            <strong>JSON (.json)</strong>
            <p>Полный бэкап из «Корней» — со всеми фотографиями, цветами и заметками.</p>
          </div>
        </div>
      )}
    </ModalShell>
  );
}
