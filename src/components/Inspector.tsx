import React from 'react';
import {
  X,
  Pencil,
  Baby,
  UserRound,
  Heart,
  Users,
  MapPin,
  Calendar,
  Briefcase,
  Trash2,
  Crosshair,
  Focus,
  BookOpen,
  PanelRightClose,
  Quote,
  ArrowUp,
} from 'lucide-react';
import { FamilyTreeData, Person, RelationKind } from '../types';
import { extractYear, fullName, formatLifeYears, genderLabel, getChildren, getSiblings, getSpouses, kinshipToRoot } from '../utils/relationships';
import { Avatar } from './Avatar';

interface InspectorProps {
  person: Person | null;
  tree: FamilyTreeData;
  onClose: () => void;
  onEdit: (id: string) => void;
  onAddRelative: (anchorId: string, relation: RelationKind) => void;
  onDelete: (id: string) => void;
  onSelectRelative: (id: string) => void;
  onUnlinkSpouse: (personId: string, spouseId: string) => void;
  onSetRoot: (id: string) => void;
  onFocus: (id: string) => void;
}

function pluralYears(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  const word = m10 === 1 && m100 !== 11 ? 'год' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'года' : 'лет';
  return `${n} ${word}`;
}

export function Inspector({
  person,
  tree,
  onClose,
  onEdit,
  onAddRelative,
  onDelete,
  onSelectRelative,
  onUnlinkSpouse,
  onSetRoot,
  onFocus,
}: InspectorProps) {
  if (!person) {
    return (
      <aside className="inspector-panel inspector-empty">
        <div className="inspector-top-bar">
          <span className="inspector-kicker">Карточка человека</span>
          <button type="button" className="icon-btn tiny" onClick={onClose} aria-label="Скрыть карточку" title="Скрыть карточку">
            <PanelRightClose size={16} />
          </button>
        </div>
        <div className="inspector-empty-body">
          <div className="inspector-empty-icon">
            <BookOpen size={26} strokeWidth={1.6} />
          </div>
          <h3>Выберите человека</h3>
          <p>Нажмите на карточку в древе, чтобы увидеть биографию, родственников и быстрые действия.</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => tree.rootId && onSelectRelative(tree.rootId)} disabled={!tree.rootId}>
            <Focus size={14} /> Выбрать центр древа
          </button>
        </div>
      </aside>
    );
  }

  const parents = person.parents.map((id) => tree.people.find((p) => p.id === id)).filter((x): x is Person => Boolean(x));
  const spouses = getSpouses(tree.people, person.id);
  const children = getChildren(tree.people, person.id);
  const uniqueSiblings = getSiblings(tree.people, person.id);

  const b = extractYear(person.birthDate);
  const d = extractYear(person.deathDate);
  const nowYear = new Date().getFullYear();
  const ageText = b ? (!d && nowYear >= b ? `Возраст: ${pluralYears(nowYear - b)}` : d && d >= b ? `Прожито ${pluralYears(d - b)}` : '') : '';
  const kinship = kinshipToRoot(tree, person.id);
  const isRoot = person.id === tree.rootId;

  return (
    <aside className="inspector-panel">
      <div className="inspector-top-bar">
        <span className="kinship-pill">{kinship}</span>
        <div className="inspector-top-actions">
          <button type="button" className="icon-btn tiny" onClick={() => onFocus(person.id)} title="Показать в центре экрана" aria-label="Показать в центре экрана">
            <Focus size={15} />
          </button>
          <button type="button" className="icon-btn tiny" onClick={onClose} title="Скрыть карточку" aria-label="Скрыть карточку">
            <X size={17} />
          </button>
        </div>
      </div>

      <div className="inspector-scroll">
        <div className="profile-hero">
          <div className="profile-avatar-wrap" style={{ boxShadow: `0 0 0 4px ${person.color}22` }}>
            <Avatar person={person} size={78} />
          </div>
          <h2 className="profile-name">{fullName(person, true)}</h2>
          {person.maidenName && person.maidenName !== person.lastName && (
            <p className="profile-maiden">дев. {person.maidenName}</p>
          )}
          <div className="profile-badges">
            <span className="life-badge">{formatLifeYears(person)}</span>
            {ageText && <span className="age-badge">{ageText}</span>}
          </div>
        </div>

        <div className="inspector-actions-block">
          <div className="row-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onEdit(person.id)}>
              <Pencil size={14} /> Изменить
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onFocus(person.id)}
            >
              <Crosshair size={14} /> Показать
            </button>
          </div>

          <div className="quick-relatives-label">Добавить родственника к выбранному человеку:</div>
          <div className="quick-relatives-grid">
            <button type="button" className="quick-rel-btn" onClick={() => onAddRelative(person.id, 'child')}>
              <span className="quick-rel-icon green"><Baby size={16} /></span>
              <span>Ребёнок</span>
            </button>
            <button type="button" className="quick-rel-btn" onClick={() => onAddRelative(person.id, 'parent')}>
              <span className="quick-rel-icon ochre"><ArrowUp size={16} /></span>
              <span>Родитель</span>
            </button>
            <button type="button" className="quick-rel-btn" onClick={() => onAddRelative(person.id, 'spouse')}>
              <span className="quick-rel-icon terracotta"><Heart size={16} /></span>
              <span>Партнёр</span>
            </button>
            <button type="button" className="quick-rel-btn" onClick={() => onAddRelative(person.id, 'sibling')}>
              <span className="quick-rel-icon blue"><Users size={16} /></span>
              <span>Брат / сестра</span>
            </button>
          </div>
        </div>

        <div className="inspector-section">
          <h4 className="section-caption">Сведения</h4>
          <div className="details-list">
            {person.birthDate && (
              <div className="detail-row">
                <Calendar size={15} />
                <div>
                  <span className="detail-label">Дата рождения</span>
                  <span className="detail-value">{person.birthDate}</span>
                </div>
              </div>
            )}
            {person.birthPlace && (
              <div className="detail-row">
                <MapPin size={15} />
                <div>
                  <span className="detail-label">Место рождения</span>
                  <span className="detail-value">{person.birthPlace}</span>
                </div>
              </div>
            )}
            {person.deathDate && (
              <div className="detail-row">
                <UserRound size={15} />
                <div>
                  <span className="detail-label">Дата смерти</span>
                  <span className="detail-value">{person.deathDate}</span>
                </div>
              </div>
            )}
            {person.occupation && (
              <div className="detail-row">
                <Briefcase size={15} />
                <div>
                  <span className="detail-label">Род занятий</span>
                  <span className="detail-value">{person.occupation}</span>
                </div>
              </div>
            )}
            {!person.birthDate && !person.birthPlace && !person.occupation && (
              <p className="muted-note">Даты, место рождения и род занятий пока не заполнены.</p>
            )}
            {genderLabel(person.gender) !== 'Не указан' && (
              <div className="detail-inline-muted">Пол: {genderLabel(person.gender).toLowerCase()}</div>
            )}
          </div>
        </div>

        {person.bio && (
          <div className="inspector-section">
            <h4 className="section-caption">Семейная история</h4>
            <div className="bio-card">
              <Quote size={15} className="bio-quote-icon" />
              <p>{person.bio}</p>
            </div>
          </div>
        )}

        <div className="inspector-section">
          <h4 className="section-caption">Родственные связи</h4>
          <RelationGroup title="Родители" people={parents} onSelect={onSelectRelative} emptyText="Не указаны" />
          <RelationGroup
            title="Партнёры / супруги"
            people={spouses}
            onSelect={onSelectRelative}
            emptyText="Не указаны"
            onRemove={(spouseId) => onUnlinkSpouse(person.id, spouseId)}
            removeTitle="Убрать супружество"
          />
          <RelationGroup title="Дети" people={children} onSelect={onSelectRelative} emptyText="Нет в древе" />
          <RelationGroup title="Братья и сёстры" people={uniqueSiblings} onSelect={onSelectRelative} emptyText="Не указаны" />
        </div>

        {!isRoot && (
          <div className="inspector-section">
            <button type="button" className="btn btn-soft full-width" onClick={() => onSetRoot(person.id)}>
              <Crosshair size={15} /> Сделать центром древа
            </button>
            <p className="hint-under-button">Поколения и степень родства будут пересчитаны от нового центра древа.</p>
          </div>
        )}

        <div className="inspector-danger-zone">
          <button type="button" className="danger-text-btn" onClick={() => onDelete(person.id)}>
            <Trash2 size={14} /> Удалить из древа
          </button>
          <span className="delete-note">Остальные родственники сохранятся</span>
        </div>
      </div>
    </aside>
  );
}

interface RelationGroupProps {
  title: string;
  people: Person[];
  onSelect: (id: string) => void;
  emptyText: string;
  onRemove?: (id: string) => void;
  removeTitle?: string;
}

function RelationGroup({ title, people, onSelect, emptyText, onRemove, removeTitle = 'Убрать связь' }: RelationGroupProps) {
  return (
    <div className="relation-group">
      <div className="relation-group-title">
        <span>{title}</span>
        {people.length > 0 && <span className="relation-count">{people.length}</span>}
      </div>
      {people.length === 0 ? (
        <div className="relation-empty">{emptyText}</div>
      ) : (
        <div className="relation-chips">
          {people.map((p) => (
            <div key={p.id} className="relation-chip">
              <button type="button" className="relation-chip-main" onClick={() => onSelect(p.id)} title={`Открыть: ${fullName(p)}`}>
                <Avatar person={p} size={24} />
                <span className="relation-chip-name">{p.firstName || p.lastName || '?'}</span>
              </button>
              {onRemove && (
                <button
                  type="button"
                  className="relation-chip-remove"
                  onClick={() => onRemove(p.id)}
                  title={removeTitle}
                  aria-label={`${removeTitle}: ${fullName(p)}`}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
