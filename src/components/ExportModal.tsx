import React, { useMemo, useState } from 'react';
import { Download, FileJson, FileSpreadsheet, FileText, Image, Copy, Check, Sparkles } from 'lucide-react';
import { FamilyTreeData } from '../types';
import { TreeLayout } from '../utils/layout';
import {
  ExportFormat,
  buildTreeSVG,
  createExportArtifact,
  downloadBlob,
  exportCSV,
  exportGEDCOM,
  exportJSON,
  pluralPeople,
  slugifyFileName,
} from '../utils/export';
import { ModalShell } from './ModalShell';

interface ExportModalProps {
  tree: FamilyTreeData;
  layout: TreeLayout;
  onClose: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface FormatInfo {
  id: ExportFormat;
  ext: string;
  title: string;
  desc: string;
  badge?: string;
  icon: React.ReactNode;
}

const FORMATS: FormatInfo[] = [
  {
    id: 'gedcom',
    ext: '.ged',
    title: 'GEDCOM',
    desc: 'Стандарт генеалогии: открывается в Gramps, FamilySearch, MyHeritage и других программах.',
    badge: 'Рекомендуем',
    icon: <Sparkles size={19} />,
  },
  {
    id: 'json',
    ext: '.json',
    title: 'JSON — полный бэкап',
    desc: 'Все данные, связи, цвета и фотографии. Можно загрузить обратно в «Корни» без потерь.',
    icon: <FileJson size={19} />,
  },
  {
    id: 'csv',
    ext: '.csv',
    title: 'CSV — таблица',
    desc: 'Для Excel и Google Таблиц: ФИО, даты, места рождения и родственные связи в строках.',
    icon: <FileSpreadsheet size={19} />,
  },
  {
    id: 'png',
    ext: '.png',
    title: 'PNG — картинка',
    desc: 'Готовый постер высокого разрешения. Идеально для печати, рамки или отправки родным.',
    icon: <Image size={19} />,
  },
  {
    id: 'svg',
    ext: '.svg',
    title: 'SVG — вектор',
    desc: 'Масштабируемая векторная графика без потери чёткости — для дизайна и большой печати.',
    icon: <FileText size={19} />,
  },
];

export function ExportModal({ tree, layout, onClose, onToast }: ExportModalProps) {
  const [format, setFormat] = useState<ExportFormat>('gedcom');
  const [baseName, setBaseName] = useState(tree.name || 'family-tree');
  const [includePhotos, setIncludePhotos] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const currentFormat = FORMATS.find((f) => f.id === format)!;
  const slug = slugifyFileName(baseName || tree.name);

  const textContent = useMemo(() => {
    if (format === 'gedcom') return exportGEDCOM(tree);
    if (format === 'json') return exportJSON(tree, includePhotos);
    if (format === 'csv') return exportCSV(tree);
    return '';
  }, [format, tree, includePhotos]);

  const previewText = useMemo(() => {
    if (!textContent) return '';
    const lines = textContent.replace(/^\uFEFF/, '').split(/\r?\n/);
    if (expanded) return lines.slice(0, 220).join('\n');
    return lines.slice(0, 14).join('\n');
  }, [textContent, expanded]);

  const previewSvgUrl = useMemo(() => {
    if ((format !== 'svg' && format !== 'png') || !tree.people.length) return '';
    try {
      const svg = buildTreeSVG(tree, layout);
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    } catch {
      return '';
    }
  }, [format, tree, layout]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('Не удалось скопировать в буфер обмена', 'error');
    }
  };

  const handleDownload = async () => {
    setBusy(true);
    try {
      const artifact = await createExportArtifact(format, tree, layout, {
        includePhotos,
        baseFileName: baseName || tree.name,
      });
      downloadBlob(artifact.blob, artifact.fileName);
      onToast(`Файл ${artifact.fileName} сохранён`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Не удалось экспортировать файл', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title="Экспорт древа"
      subtitle="Сохраните семейную историю в удобном формате — данные никуда не отправляются."
      icon={<Download size={19} />}
      width={780}
      onClose={onClose}
      footer={
        <div className="modal-footer-inner">
          <span className="export-summary">
            {tree.people.length} {pluralPeople(tree.people.length)} · <strong>{currentFormat.ext}</strong>
          </span>
          <div className="footer-buttons">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Закрыть
            </button>
            <button type="button" className="btn btn-primary" onClick={handleDownload} disabled={busy || !tree.people.length}>
              <Download size={16} />
              {busy ? 'Подготовка…' : `Скачать ${currentFormat.ext}`}
            </button>
          </div>
        </div>
      }
    >
      {!tree.people.length ? (
        <div className="info-banner">Древо пусто — сначала добавьте хотя бы одного человека, затем экспортируйте его.</div>
      ) : null}

      <div className="export-format-grid">
        {FORMATS.map((f) => (
          <button
            type="button"
            key={f.id}
            className={`export-format-card ${format === f.id ? 'active' : ''} ${f.id === 'gedcom' ? 'featured' : ''}`}
            onClick={() => {
              setFormat(f.id);
              setExpanded(false);
            }}
          >
            <div className="export-format-top">
              <span className="export-format-icon">{f.icon}</span>
              <span className="export-ext-tag">{f.ext}</span>
              {f.badge && <span className="export-recommend-tag">{f.badge}</span>}
            </div>
            <div className="export-format-title">{f.title}</div>
            <p className="export-format-desc">{f.desc}</p>
          </button>
        ))}
      </div>

      <div className="export-options-row">
        <div className="field filename-field">
          <label className="field-label" htmlFor="export-filename">Имя файла</label>
          <div className="filename-input-wrap">
            <input
              id="export-filename"
              className="input"
              value={baseName}
              onChange={(e) => setBaseName(e.target.value)}
              placeholder="Название файла"
            />
            <span className="filename-ext">{slug}{currentFormat.ext}</span>
          </div>
        </div>
        {format === 'json' && (
          <label className="checkbox-row export-photo-check">
            <input type="checkbox" checked={includePhotos} onChange={(e) => setIncludePhotos(e.target.checked)} />
            <span>Включить фотографии в файл</span>
          </label>
        )}
      </div>

      {(format === 'gedcom' || format === 'json' || format === 'csv') && textContent && (
        <div className="code-preview-box">
          <div className="code-preview-header">
            <span>Предпросмотр файла</span>
            <div className="code-preview-actions">
              <button type="button" className="subtle-btn" onClick={() => setExpanded((v) => !v)}>
                {expanded ? 'Свернуть' : 'Больше строк'}
              </button>
              <button type="button" className="subtle-btn" onClick={handleCopy}>
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Скопировано' : 'Копировать'}
              </button>
            </div>
          </div>
          <pre>{previewText}{textContent.split(/\r?\n/).length > (expanded ? 220 : 14) ? '\n…' : ''}</pre>
        </div>
      )}

      {(format === 'png' || format === 'svg') && previewSvgUrl && (
        <div className="poster-preview-box">
          <img src={previewSvgUrl} alt="Предпросмотр древа" />
        </div>
      )}
    </ModalShell>
  );
}
