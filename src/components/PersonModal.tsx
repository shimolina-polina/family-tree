import React, { useMemo, useRef, useState } from 'react';
import {
  UserPlus,
  Pencil,
  Baby,
  Heart,
  Users,
  ArrowUp,
  Link2Off,
  Upload,
  Trash2,
  Search,
  Check,
  Link2,
} from 'lucide-react';
import { AVATAR_COLORS, FamilyTreeData, Gender, Person, PersonDraft, RelationKind, emptyDraft } from '../types';
import { displayName, formatLifeYears, fullName, getSiblings, getSpouses } from '../utils/relationships';
import { ModalShell } from './ModalShell';
import { Avatar } from './Avatar';

export interface PersonModalSubmit {
  draft: PersonDraft;
  relation: RelationKind;
  anchorId?: string;
  coParentId?: string;
  partnerParentOfAnchor?: boolean;
  existingPersonId?: string;
}

interface PersonModalProps {
  mode: 'add' | 'edit';
  tree: FamilyTreeData;
  anchorId?: string;
  initialRelation?: RelationKind;
  person?: Person;
  limitedProfile?: boolean;
  onClose: () => void;
  onSave: (payload: PersonModalSubmit) => void;
}

const RELATION_OPTIONS: Array<{ value: RelationKind; label: string; hint: string; icon: React.ReactNode }> = [
  { value: 'child', label: 'Ребёнок', hint: 'ниже на одно поколение', icon: <Baby size={17} /> },
  { value: 'parent', label: 'Родитель', hint: 'выше на одно поколение', icon: <ArrowUp size={17} /> },
  { value: 'spouse', label: 'Партнёр', hint: 'супруг или супруга', icon: <Heart size={17} /> },
  { value: 'sibling', label: 'Брат / сестра', hint: 'то же поколение', icon: <Users size={17} /> },
  { value: 'none', label: 'Отдельно', hint: 'без связи пока', icon: <Link2Off size={17} /> },
];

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

function initialDraftFor(anchor: Person | undefined, relation: RelationKind, color: string): PersonDraft {
  const d = emptyDraft(color);
  if (anchor) {
    if (relation === 'child' || relation === 'parent' || relation === 'sibling') {
      d.lastName = anchor.maidenName && relation === 'sibling' && anchor.gender === 'female' ? anchor.maidenName : anchor.lastName;
    }
    if (relation === 'spouse') {
      d.gender = anchor.gender === 'male' ? 'female' : anchor.gender === 'female' ? 'male' : 'unknown';
    }
    if (relation === 'sibling' && anchor.gender !== 'unknown') {
      // Leave gender neutral so siblings can be brothers or sisters.
    }
  }
  return d;
}

async function resizePhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Выберите файл изображения (JPG, PNG, WebP)');
  if (file.size > 12 * 1024 * 1024) throw new Error('Файл слишком большой. Максимальный размер — 12 МБ.');
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Формат изображения не поддерживается'));
    el.src = dataUrl;
  });
  const size = 240;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#EFE9DD';
  ctx.fillRect(0, 0, size, size);
  const side = Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = (img.height - side) / 2;
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.84);
}

export function PersonModal({ mode, tree, anchorId, initialRelation, person, limitedProfile = false, onClose, onSave }: PersonModalProps) {
  const initialAnchor = tree.people.find((p) => p.id === (anchorId || tree.rootId));
  const defaultRelation: RelationKind =
    mode === 'edit' ? 'none' : initialRelation || (tree.people.length ? 'child' : 'none');
  const defaultColor = AVATAR_COLORS[tree.people.length % AVATAR_COLORS.length];

  const [draft, setDraft] = useState<PersonDraft>(() =>
    mode === 'edit' && person ? draftFromPerson(person) : initialDraftFor(initialAnchor, defaultRelation, defaultColor),
  );
  const [relation, setRelation] = useState<RelationKind>(defaultRelation);
  const [currentAnchorId, setCurrentAnchorId] = useState<string>(initialAnchor?.id || '');
  const [linkMode, setLinkMode] = useState<'new' | 'existing'>('new');
  const [existingId, setExistingId] = useState('');
  const [existingSearch, setExistingSearch] = useState('');
  const [coParentId, setCoParentId] = useState<string>(() => initialAnchor?.spouses[0] || '');
  const [includeCoParent, setIncludeCoParent] = useState(true);
  const [partnerParentOfAnchor, setPartnerParentOfAnchor] = useState(true);
  const [error, setError] = useState('');
  const [nameError, setNameError] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const firstNameRef = useRef<HTMLInputElement>(null);

  const anchor = tree.people.find((p) => p.id === currentAnchorId);
  const anchorSpouses = anchor ? getSpouses(tree.people, anchor.id) : [];

  const setField = <K extends keyof PersonDraft>(key: K, value: PersonDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (key === 'firstName' || key === 'lastName') setNameError(false);
    setError('');
  };

  const handleAnchorChange = (nextAnchorId: string) => {
    setCurrentAnchorId(nextAnchorId);
    const nextAnchor = tree.people.find((p) => p.id === nextAnchorId);
    setCoParentId(nextAnchor?.spouses[0] || '');
    setIncludeCoParent(true);
    setPartnerParentOfAnchor(true);
    if (linkMode === 'existing' && existingId === nextAnchorId) setExistingId('');
    if (mode === 'add') {
      setDraft((prev) => {
        // Auto-update surname only if user hasn't customized it away from previous anchor default.
        const prevAnchor = tree.people.find((p) => p.id === currentAnchorId);
        const autoBefore = prevAnchor?.lastName || '';
        const next = { ...prev };
        if (relation === 'child' || relation === 'parent' || relation === 'sibling') {
          if (!prev.lastName || prev.lastName === autoBefore) next.lastName = nextAnchor?.lastName || '';
        }
        if (relation === 'spouse') {
          next.gender = nextAnchor?.gender === 'male' ? 'female' : nextAnchor?.gender === 'female' ? 'male' : 'unknown';
        }
        return next;
      });
    }
  };

  const handleRelationChange = (nextRel: RelationKind) => {
    setRelation(nextRel);
    setError('');
    if (!anchor) return;
    setCoParentId(anchor.spouses[0] || '');
    setIncludeCoParent(true);
    setPartnerParentOfAnchor(true);
    if (mode === 'add' && linkMode === 'new') {
      setDraft((prev) => {
        const next = { ...prev };
        const prevAutoLast = anchor.lastName;
        if (nextRel === 'child' || nextRel === 'parent' || nextRel === 'sibling') {
          if (!next.lastName || next.lastName === prevAutoLast) next.lastName = anchor.lastName;
        }
        if (nextRel === 'spouse') {
          next.gender = anchor.gender === 'male' ? 'female' : anchor.gender === 'female' ? 'male' : 'unknown';
          if (!next.lastName) next.lastName = anchor.lastName;
        }
        return next;
      });
    }
  };

  const existingCandidates = useMemo(() => {
    const q = existingSearch.trim().toLowerCase();
    return tree.people
      .filter((p) => p.id !== currentAnchorId)
      .filter((p) => !q || `${p.firstName} ${p.lastName} ${p.patronymic} ${p.birthDate}`.toLowerCase().includes(q))
      .map((p) => {
        let already = false;
        if (anchor) {
          if (relation === 'child') already = p.parents.includes(anchor.id);
          if (relation === 'parent') already = anchor.parents.includes(p.id);
          if (relation === 'spouse') already = getSpouses(tree.people, anchor.id).some((s) => s.id === p.id);
          if (relation === 'sibling') already = getSiblings(tree.people, anchor.id).some((s) => s.id === p.id);
        }
        return { person: p, already };
      });
  }, [tree.people, existingSearch, currentAnchorId, relation, anchor]);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setError('');
    try {
      const dataUrl = await resizePhoto(file);
      setField('avatar', dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки фото');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'add' && linkMode === 'existing') {
      if (!existingId) {
        setError('Выберите человека из списка, которого хотите связать.');
        return;
      }
      onSave({
        draft,
        relation,
        anchorId: relation === 'none' ? undefined : currentAnchorId || undefined,
        coParentId: relation === 'child' && includeCoParent ? coParentId || undefined : undefined,
        partnerParentOfAnchor: relation === 'parent' && partnerParentOfAnchor,
        existingPersonId: existingId,
      });
      return;
    }

    if (!draft.firstName.trim() && !draft.lastName.trim()) {
      setNameError(true);
      setError('Пожалуйста, укажите хотя бы имя или фамилию.');
      firstNameRef.current?.focus();
      return;
    }

    onSave({
      draft,
      relation: mode === 'edit' ? 'none' : relation,
      anchorId: mode === 'edit' || relation === 'none' ? undefined : currentAnchorId || undefined,
      coParentId: relation === 'child' && includeCoParent ? coParentId || undefined : undefined,
      partnerParentOfAnchor: relation === 'parent' && partnerParentOfAnchor,
    });
  };

  const previewPerson: Person = {
    ...draft,
    id: person?.id || 'preview',
    parents: [],
    spouses: [],
    siblings: [],
  };

  const anchorSelectBlock = mode === 'add' && tree.people.length > 0 && (
    <div className="form-section">
      <div className="form-section-title">
        <Link2 size={15} /> Место в древе
      </div>
      <div className="field">
        <label className="field-label" htmlFor="rel-anchor">Чей родственник</label>
        <select id="rel-anchor" className="input" value={currentAnchorId} onChange={(e) => handleAnchorChange(e.target.value)}>
          {tree.people.map((p) => (
            <option key={p.id} value={p.id}>
              {fullName(p, true)} · {formatLifeYears(p)}
            </option>
          ))}
        </select>
      </div>
      <div className="relation-options-grid" role="radiogroup" aria-label="Тип родства">
        {RELATION_OPTIONS.map((opt) => (
          <button
            type="button"
            key={opt.value}
            className={`relation-option ${relation === opt.value ? 'active' : ''}`}
            onClick={() => handleRelationChange(opt.value)}
            role="radio"
            aria-checked={relation === opt.value}
          >
            <span className="relation-option-icon">{opt.icon}</span>
            <span className="relation-option-label">{opt.label}</span>
            <span className="relation-option-hint">{opt.hint}</span>
          </button>
        ))}
      </div>

      {relation === 'child' && anchorSpouses.length > 0 && (
        <div className="context-option-box">
          <label className="checkbox-row">
            <input type="checkbox" checked={includeCoParent} onChange={(e) => setIncludeCoParent(e.target.checked)} />
            <span>Указать второго родителя</span>
          </label>
          {includeCoParent && (
            <select className="input input-sm" value={coParentId} onChange={(e) => setCoParentId(e.target.value)} aria-label="Второй родитель">
              {anchorSpouses.map((s) => (
                <option key={s.id} value={s.id}>
                  {fullName(s)}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {relation === 'parent' && anchor && anchor.parents.length === 1 && (
        <div className="context-option-box">
          <label className="checkbox-row">
            <input type="checkbox" checked={partnerParentOfAnchor} onChange={(e) => setPartnerParentOfAnchor(e.target.checked)} />
            <span>
              Супруг(а) второго родителя (
              {displayName(tree.people.find((p) => p.id === anchor.parents[0]) || anchor)})
            </span>
          </label>
        </div>
      )}

      <div className="link-mode-switch">
        <button type="button" className={`segment-btn ${linkMode === 'new' ? 'active' : ''}`} onClick={() => { setLinkMode('new'); setError(''); }}>
          <UserPlus size={14} /> Новый человек
        </button>
        <button type="button" className={`segment-btn ${linkMode === 'existing' ? 'active' : ''}`} onClick={() => { setLinkMode('existing'); setError(''); }}>
          <Link2 size={14} /> Связать существующего
        </button>
      </div>
    </div>
  );

  return (
    <ModalShell
      title={mode === 'edit' ? 'Редактировать человека' : relation === 'none' || !tree.people.length ? 'Новый человек в древе' : 'Добавить родственника'}
      subtitle={
        mode === 'edit' && person
          ? fullName(person)
          : relation !== 'none' && anchor
            ? `Связь с: ${fullName(anchor)}`
            : 'Заполните основные сведения — их можно изменить в любой момент'
      }
      icon={mode === 'edit' ? <Pencil size={19} /> : <UserPlus size={19} />}
      width={700}
      onClose={onClose}
      footer={
        <div className="modal-footer-inner">
          <div className="footer-error-slot">
            {error && <span className="form-error-inline">{error}</span>}
          </div>
          <div className="footer-buttons">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Отмена
            </button>
            <button type="submit" form="person-form" className="btn btn-primary">
              {mode === 'edit' ? 'Сохранить изменения' : linkMode === 'existing' ? 'Связать' : 'Добавить в древо'}
            </button>
          </div>
        </div>
      }
    >
      <form id="person-form" onSubmit={handleSubmit} noValidate>
        {anchorSelectBlock}

        {mode === 'add' && !tree.people.length && (
          <div className="info-banner">
            Этот человек станет центром вашего древа. Позже вы сможете сделать центром любого другого родственника.
          </div>
        )}

        {mode === 'add' && linkMode === 'existing' && tree.people.length > 0 ? (
          <div className="form-section">
            <div className="form-section-title">Выберите существующую запись</div>
            <div className="search-box modal-search">
              <Search size={14} className="search-icon" />
              <input
                type="text"
                value={existingSearch}
                onChange={(e) => setExistingSearch(e.target.value)}
                placeholder="Поиск по имени…"
                aria-label="Поиск существующего человека"
              />
            </div>
            <div className="existing-people-list">
              {existingCandidates.length === 0 ? (
                <p className="muted-note center">Подходящих людей не найдено.</p>
              ) : (
                existingCandidates.map(({ person: p, already }) => (
                  <button
                    type="button"
                    key={p.id}
                    disabled={already}
                    className={`existing-person-option ${existingId === p.id ? 'selected' : ''} ${already ? 'disabled' : ''}`}
                    onClick={() => setExistingId(p.id)}
                  >
                    <Avatar person={p} size={34} />
                    <span className="existing-person-info">
                      <span className="existing-person-name">{fullName(p)}</span>
                      <span className="existing-person-sub">{formatLifeYears(p)}</span>
                    </span>
                    {already ? (
                      <span className="already-tag">Уже связаны</span>
                    ) : (
                      existingId === p.id && <Check size={16} className="check-mark" />
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="form-section">
              {!limitedProfile && (
              <div className="avatar-edit-row">
                <Avatar person={previewPerson} size={68} />
                <div className="avatar-edit-controls">
                  <div className="avatar-buttons">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={handlePhotoChange}
                    />
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileInputRef.current?.click()} disabled={photoBusy}>
                      <Upload size={14} /> {photoBusy ? 'Обработка…' : draft.avatar ? 'Заменить фото' : 'Загрузить фото'}
                    </button>
                    {draft.avatar && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setField('avatar', undefined)}>
                        <Trash2 size={14} /> Убрать
                      </button>
                    )}
                  </div>
                  <div className="color-swatches" role="group" aria-label="Цвет медальона">
                    {AVATAR_COLORS.map((c) => (
                      <button
                        type="button"
                        key={c}
                        className={`color-swatch ${draft.color === c && !draft.avatar ? 'active' : ''}`}
                        style={{ backgroundColor: c }}
                        onClick={() => setField('color', c)}
                        aria-label={`Выбрать цвет ${c}`}
                        title="Цвет карточки и медальона"
                      />
                    ))}
                  </div>
                </div>
              </div>
              )}

              {limitedProfile && (
                <div className="info-banner" style={{ marginBottom: 12 }}>
                  Режим правки сведений: можно изменять имя, даты, места и биографию. Фото, цвет, связи и структура древа
                  недоступны.
                </div>
              )}

              <div className="form-grid cols-3">
                <div className="field">
                  <label className="field-label" htmlFor="pf-first">
                    Имя <span className="req-star">*</span>
                  </label>
                  <input
                    id="pf-first"
                    ref={firstNameRef}
                    className={`input ${nameError ? 'input-error' : ''}`}
                    value={draft.firstName}
                    onChange={(e) => setField('firstName', e.target.value)}
                    placeholder="Михаил"
                    autoFocus
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="pf-last">Фамилия</label>
                  <input
                    id="pf-last"
                    className={`input ${nameError ? 'input-error' : ''}`}
                    value={draft.lastName}
                    onChange={(e) => setField('lastName', e.target.value)}
                    placeholder="Соколов"
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="pf-pat">Отчество</label>
                  <input
                    id="pf-pat"
                    className="input"
                    value={draft.patronymic}
                    onChange={(e) => setField('patronymic', e.target.value)}
                    placeholder="Викторович"
                  />
                </div>
              </div>

              <div className="form-grid cols-2">
                <div className="field">
                  <label className="field-label" htmlFor="pf-maiden">Девичья фамилия</label>
                  <input
                    id="pf-maiden"
                    className="input"
                    value={draft.maidenName}
                    onChange={(e) => setField('maidenName', e.target.value)}
                    placeholder="Необязательно"
                  />
                </div>
                <div className="field">
                  <span className="field-label">Пол</span>
                  <div className="gender-segment" role="group" aria-label="Пол">
                    {([
                      ['male', 'Мужской'],
                      ['female', 'Женский'],
                      ['unknown', 'Не указан'],
                    ] as Array<[Gender, string]>).map(([g, label]) => (
                      <button
                        type="button"
                        key={g}
                        className={`segment-btn ${draft.gender === g ? 'active' : ''}`}
                        onClick={() => setField('gender', g)}
                        aria-pressed={draft.gender === g}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="form-grid cols-2">
                <div className="field">
                  <label className="field-label" htmlFor="pf-birth">Дата рождения</label>
                  <input
                    id="pf-birth"
                    className="input"
                    value={draft.birthDate}
                    onChange={(e) => setField('birthDate', e.target.value)}
                    placeholder="14.05.1988 или 1988"
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="pf-death">Дата смерти</label>
                  <input
                    id="pf-death"
                    className="input"
                    value={draft.deathDate}
                    onChange={(e) => setField('deathDate', e.target.value)}
                    placeholder="Оставьте пустым, если жив(а)"
                  />
                </div>
              </div>
              <p className="field-hint">Можно указать только год (например, 1932) или полную дату: «14 мая 1932».</p>

              <div className="form-grid cols-2">
                <div className="field">
                  <label className="field-label" htmlFor="pf-place">Место рождения</label>
                  <input
                    id="pf-place"
                    className="input"
                    value={draft.birthPlace}
                    onChange={(e) => setField('birthPlace', e.target.value)}
                    placeholder="Город, деревня, регион"
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="pf-job">Род занятий / профессия</label>
                  <input
                    id="pf-job"
                    className="input"
                    value={draft.occupation}
                    onChange={(e) => setField('occupation', e.target.value)}
                    placeholder="Учитель, фермер, врач…"
                  />
                </div>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="pf-bio">О себе / семейная история</label>
                <textarea
                  id="pf-bio"
                  className="input textarea"
                  rows={3}
                  value={draft.bio}
                  onChange={(e) => setField('bio', e.target.value)}
                  placeholder="Важные события, характер, семейные предания, любимые дела…"
                />
              </div>
            </div>
          </>
        )}
      </form>
    </ModalShell>
  );
}
