import React from 'react';
import { Plus, Crown, Paperclip } from 'lucide-react';
import { Person } from '../types';
import { formatLifeYears } from '../utils/relationships';
import { CARD_H, CARD_W } from '../utils/layout';
import { Avatar } from './Avatar';

interface PersonCardProps {
  person: Person;
  x: number;
  y: number;
  isRoot: boolean;
  isSelected: boolean;
  dimmed?: boolean;
  inLineage?: boolean;
  dragging?: boolean;
  attachmentCount?: number;
  readOnly?: boolean;
  structureLocked?: boolean;
  onSelect: (id: string) => void;
  onAdd: (anchorId: string) => void;
  onEdit: (id: string) => void;
  onDragPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
}

export const PersonCard = React.memo(function PersonCard({
  person,
  x,
  y,
  isRoot,
  isSelected,
  dimmed = false,
  inLineage = false,
  dragging = false,
  attachmentCount = 0,
  readOnly = false,
  structureLocked = false,
  onSelect,
  onAdd,
  onEdit,
  onDragPointerDown,
}: PersonCardProps) {
  const placeOrRole = person.birthPlace || person.occupation;
  const noStructure = readOnly || structureLocked;
  const patronymic = person.patronymic.trim();
  const fullCardName = [person.lastName, person.firstName, patronymic].filter(Boolean).join(' ');

  return (
    <div
      className={`person-node ${isRoot ? 'is-root' : ''} ${isSelected ? 'is-selected' : ''} ${dimmed ? 'is-dimmed' : ''} ${inLineage ? 'in-lineage' : ''} ${dragging ? 'is-dragging' : ''}`}
      style={{ left: x, top: y, width: CARD_W, height: CARD_H }}
      data-node-card
    >
      {isRoot && (
        <div className="root-badge">
          <Crown size={10} strokeWidth={2.4} />
          <span>Центр</span>
        </div>
      )}
      {attachmentCount > 0 && (
        <span className="card-attachment-badge" title={`Вложений: ${attachmentCount}`}>
          <Paperclip size={10} strokeWidth={2.3} />
          <span>{attachmentCount}</span>
        </span>
      )}
      {!noStructure && (
        <button
          type="button"
          className="card-quick-add"
          onClick={(e) => {
            e.stopPropagation();
            onAdd(person.id);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          title="Добавить родственника"
          aria-label={`Добавить родственника к ${person.firstName} ${person.lastName}`}
        >
          <Plus size={15} strokeWidth={2.5} />
        </button>
      )}
      <div
        className="person-card-body"
        role="button"
        tabIndex={0}
        aria-label={`${fullCardName}, ${formatLifeYears(person)}`}
        onPointerDown={noStructure ? undefined : onDragPointerDown}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(person.id);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (!readOnly) onEdit(person.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(person.id);
          }
        }}
      >
        <div className="card-top-row">
          <Avatar person={person} size={44} className="card-avatar" />
          <div className="card-name-block">
            <div className="card-first-name" title={person.firstName}>
              {person.firstName}
            </div>
            <div className="card-last-name" title={person.lastName}>
              {person.lastName || '\u00A0'}
            </div>
            {patronymic && (
              <div className="card-patronymic" title={patronymic}>
                {patronymic}
              </div>
            )}
          </div>
        </div>
        <div className="card-divider" />
        <div className="card-bottom-row">
          <span className="card-years">{formatLifeYears(person)}</span>
          {placeOrRole && (
            <span className="card-place" title={placeOrRole}>
              {placeOrRole}
            </span>
          )}
        </div>
      </div>
    </div>
  );
});
