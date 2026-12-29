import React, { useMemo, useState } from 'react';
import { Plus, Search, Pencil, Trash2, Crosshair, ArrowUpDown } from 'lucide-react';
import { FamilyTreeData } from '../types';
import {
  computeGenerations,
  displayName,
  extractYear,
  formatLifeYears,
  getChildren,
  getSpouses,
  kinshipToRoot,
} from '../utils/relationships';
import { Avatar } from './Avatar';

interface ListViewProps {
  tree: FamilyTreeData;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onShowInTree: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onAdd: () => void;
  readOnly?: boolean;
  structureLocked?: boolean;
}

type SortMode = 'generation' | 'surname' | 'birth';

export function ListView({
  tree,
  selectedId,
  onSelect,
  onShowInTree,
  onEdit,
  onDelete,
  onAdd,
  readOnly = false,
  structureLocked = false,
}: ListViewProps) {
  const noStructure = readOnly || structureLocked;
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortMode>('generation');
  const generations = useMemo(() => computeGenerations(tree), [tree]);
  const byId = useMemo(() => new Map(tree.people.map((p) => [p.id, p])), [tree.people]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = tree.people.filter((p) => {
      if (!q) return true;
      return `${p.firstName} ${p.lastName} ${p.patronymic} ${p.maidenName} ${p.birthPlace} ${p.occupation}`.toLowerCase().includes(q);
    });
    return list.sort((a, b) => {
      if (sort === 'generation') {
        const diff = (generations.get(a.id) ?? 0) - (generations.get(b.id) ?? 0);
        if (diff !== 0) return diff;
        return a.lastName.localeCompare(b.lastName, 'ru') || a.firstName.localeCompare(b.firstName, 'ru');
      }
      if (sort === 'surname') {
        return a.lastName.localeCompare(b.lastName, 'ru') || a.firstName.localeCompare(b.firstName, 'ru');
      }
      const ya = extractYear(a.birthDate) ?? 9999;
      const yb = extractYear(b.birthDate) ?? 9999;
      return ya - yb;
    });
  }, [tree.people, query, sort, generations]);

  return (
    <div className="list-view">
      <div className="list-view-header">
        <div>
          <h2 className="list-view-title">Список людей</h2>
          <p className="list-view-subtitle">Все записи древа «{tree.name}» — удобно для проверки дат и связей.</p>
        </div>
        {!noStructure && (
          <button type="button" className="btn btn-primary" onClick={onAdd}>
            <Plus size={16} /> Добавить человека
          </button>
        )}
      </div>

      <div className="list-controls">
        <div className="search-box list-search">
          <Search size={15} className="search-icon" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Быстрый поиск по списку…"
            aria-label="Поиск по списку людей"
          />
        </div>
        <label className="sort-select-wrap">
          <ArrowUpDown size={14} />
          <select value={sort} onChange={(e) => setSort(e.target.value as SortMode)} aria-label="Сортировка списка">
            <option value="generation">По поколениям</option>
            <option value="surname">По фамилии</option>
            <option value="birth">По году рождения</option>
          </select>
        </label>
      </div>

      {rows.length === 0 ? (
        <div className="list-empty">
          <p>{tree.people.length === 0 ? 'В древе пока нет людей.' : 'Никого не нашли по этому запросу.'}</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="people-table">
            <thead>
              <tr>
                <th>Человек</th>
                <th>Родство с центром</th>
                <th>Годы жизни</th>
                <th>Родители</th>
                <th>Супруг(а)</th>
                <th>Дети</th>
                <th className="actions-col">Действия</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const parents = p.parents.map((id) => byId.get(id)).filter(Boolean);
                const spouses = getSpouses(tree.people, p.id);
                const children = getChildren(tree.people, p.id);
                return (
                  <tr
                    key={p.id}
                    className={p.id === selectedId ? 'selected' : ''}
                    onClick={() => onSelect(p.id)}
                  >
                    <td>
                      <div className="table-person">
                        <Avatar person={p} size={36} />
                        <div>
                          <div className="table-person-name">
                            {displayName(p)}
                            {p.id === tree.rootId && <span className="mini-root-tag">центр</span>}
                          </div>
                          <div className="table-person-sub">{p.birthPlace || p.occupation || p.patronymic || '—'}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="table-kinship">{kinshipToRoot(tree, p.id)}</span>
                    </td>
                    <td className="nowrap">{formatLifeYears(p)}</td>
                    <td className="rel-cell">{parents.length ? parents.map((x) => x!.firstName).join(', ') : '—'}</td>
                    <td className="rel-cell">{spouses.length ? spouses.map((x) => x.firstName).join(', ') : '—'}</td>
                    <td className="rel-cell">
                      {children.length
                        ? `${children.length} · ${children.map((c) => c.firstName).join(', ')}`
                        : '—'}
                    </td>
                    <td>
                      <div className="table-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="icon-btn tiny"
                          onClick={() => onShowInTree(p.id)}
                          title="Показать в древе"
                          aria-label={`Показать ${displayName(p)} в древе`}
                        >
                          <Crosshair size={15} />
                        </button>
                        {!readOnly && (
                          <button
                            type="button"
                            className="icon-btn tiny"
                            onClick={() => onEdit(p.id)}
                            title="Редактировать сведения"
                            aria-label={`Редактировать ${displayName(p)}`}
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                        {!noStructure && (
                          <button
                            type="button"
                            className="icon-btn tiny danger-hover"
                            onClick={() => onDelete(p.id)}
                            title="Удалить"
                            aria-label={`Удалить ${displayName(p)}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
