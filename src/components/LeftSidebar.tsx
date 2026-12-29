import React, { useMemo, useState } from 'react';
import { Search, X, Plus, ShieldCheck, RotateCcw, Trash2, Users, PanelLeftClose } from 'lucide-react';
import { FamilyTreeData } from '../types';
import {
  computeGenerations,
  displayName,
  formatLifeYears,
  fullName,
  generationLabel,
  kinshipToRoot,
} from '../utils/relationships';
import { Avatar } from './Avatar';

interface LeftSidebarProps {
  tree: FamilyTreeData;
  selectedId: string | null;
  searchInputRef: React.MutableRefObject<HTMLInputElement | null>;
  onSelect: (id: string, focus: boolean) => void;
  onAddPerson: () => void;
  onLoadDemo: () => void;
  onClearTree: () => void;
  onClose: () => void;
  readOnly?: boolean;
  structureLocked?: boolean;
}

type FilterMode = 'all' | 'ancestors' | 'descendants';

export function LeftSidebar({
  tree,
  selectedId,
  searchInputRef,
  onSelect,
  onAddPerson,
  onLoadDemo,
  onClearTree,
  onClose,
  readOnly = false,
  structureLocked = false,
}: LeftSidebarProps) {
  const noStructure = readOnly || structureLocked;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');

  const generations = useMemo(() => computeGenerations(tree), [tree]);
  const rootGen = tree.rootId ? generations.get(tree.rootId) ?? 0 : 0;

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = tree.people.filter((p) => {
      const diff = (generations.get(p.id) ?? 0) - rootGen;
      if (filter === 'ancestors' && diff >= 0) return false;
      if (filter === 'descendants' && diff <= 0) return false;
      if (!q) return true;
      const haystack = [p.firstName, p.lastName, p.patronymic, p.maidenName, p.birthPlace, p.occupation, fullName(p, true)]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    const map = new Map<number, typeof filtered>();
    filtered.forEach((p) => {
      const g = generations.get(p.id) ?? 0;
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(p);
    });

    const groups: Array<{ gen: number; label: string; people: typeof filtered }> = [];
    Array.from(map.keys())
      .sort((a, b) => a - b)
      .forEach((g) => {
        const people = map.get(g)!.sort((a, b) => {
          const byLast = a.lastName.localeCompare(b.lastName, 'ru');
          return byLast || a.firstName.localeCompare(b.firstName, 'ru');
        });
        groups.push({ gen: g, label: generationLabel(g - rootGen), people });
      });
    return groups;
  }, [tree.people, query, filter, generations, rootGen]);

  const resultCount = grouped.reduce((sum, g) => sum + g.people.length, 0);

  return (
    <aside className="left-sidebar">
      <div className="sidebar-top">
        <div className="sidebar-title-row">
          <div className="sidebar-title">
            <Users size={16} />
            <span>Люди в древе</span>
            <span className="count-pill">{tree.people.length}</span>
          </div>
          <div className="sidebar-title-actions">
            {!noStructure && (
              <button type="button" className="icon-btn tiny" onClick={onAddPerson} title="Добавить человека" aria-label="Добавить человека">
                <Plus size={16} />
              </button>
            )}
            <button type="button" className="icon-btn tiny sidebar-close-btn" onClick={onClose} title="Скрыть панель" aria-label="Скрыть панель людей">
              <PanelLeftClose size={16} />
            </button>
          </div>
        </div>

        <div className="search-box">
          <Search size={15} className="search-icon" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Имя, город, профессия…"
            aria-label="Поиск людей в древе"
          />
          {query ? (
            <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Очистить поиск">
              <X size={13} />
            </button>
          ) : (
            <kbd className="search-kbd">/</kbd>
          )}
        </div>

        <div className="filter-chips" role="group" aria-label="Фильтр по поколениям">
          <button type="button" className={`filter-chip ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
            Все
          </button>
          <button
            type="button"
            className={`filter-chip ${filter === 'ancestors' ? 'active' : ''}`}
            onClick={() => setFilter('ancestors')}
          >
            Предки
          </button>
          <button
            type="button"
            className={`filter-chip ${filter === 'descendants' ? 'active' : ''}`}
            onClick={() => setFilter('descendants')}
          >
            Потомки
          </button>
        </div>
      </div>

      <div className="people-scroll">
        {grouped.length === 0 ? (
          <div className="people-empty">
            {tree.people.length === 0 ? (
              <>
                <p>{noStructure ? 'В древе пока нет людей.' : 'Пока здесь пусто.'}</p>
                {!noStructure && (
                  <button type="button" className="text-btn" onClick={onAddPerson}>
                    Добавить первого человека
                  </button>
                )}
              </>
            ) : (
              <>
                <p>Никого не нашли по запросу «{query}»</p>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => {
                    setQuery('');
                    setFilter('all');
                  }}
                >
                  Сбросить фильтры
                </button>
              </>
            )}
          </div>
        ) : (
          grouped.map((group) => (
            <div className="people-group" key={group.gen}>
              <div className="people-group-header">
                <span>{group.label}</span>
                <span className="people-group-count">{group.people.length}</span>
              </div>
              <div className="people-group-items">
                {group.people.map((p) => {
                  const isSelected = p.id === selectedId;
                  const kinship = kinshipToRoot(tree, p.id);
                  return (
                    <button
                      type="button"
                      key={p.id}
                      className={`person-list-item ${isSelected ? 'selected' : ''}`}
                      onClick={() => onSelect(p.id, true)}
                    >
                      <Avatar person={p} size={36} />
                      <div className="person-list-info">
                        <div className="person-list-name">{fullName(p) === 'Без имени' ? 'Без имени' : displayName(p)}</div>
                        <div className="person-list-sub">
                          <span>{kinship}</span>
                          <span className="dot-sep">·</span>
                          <span>{formatLifeYears(p)}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
        {query && resultCount > 0 && (
          <div className="search-summary">Найдено: {resultCount}</div>
        )}
      </div>

      <div className="sidebar-footer">
        <div className="privacy-note">
          <ShieldCheck size={17} />
          <p>
            <strong>{readOnly ? 'Только чтение.' : structureLocked ? 'Правка сведений.' : 'Общая комната.'}</strong>{' '}
            {readOnly
              ? 'Древо доступно для просмотра, но вносить изменения нельзя.'
              : structureLocked
                ? 'Можно редактировать сведения людей, но нельзя добавлять или удалять людей и менять связи.'
                : 'Древо хранится на сервере и доступно участникам комнаты.'}
          </p>
        </div>
        {!noStructure && (
          <div className="sidebar-footer-links">
            <button type="button" className="subtle-btn" onClick={onLoadDemo} title="Загрузить демонстрационное древо">
              <RotateCcw size={13} /> Пример
            </button>
            <button type="button" className="subtle-btn danger-hover" onClick={onClearTree} title="Удалить всех людей из древа">
              <Trash2 size={13} /> Очистить
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
