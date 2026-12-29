import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, GitBranch, Minus, Plus, Maximize, Sprout, Sparkles, MousePointerClick, Shuffle } from 'lucide-react';
import { FamilyTreeData } from '../types';
import { CARD_H, CARD_W, TreeLayout, childConnectorPath, heartPathSvg, horizontalConnectorPath } from './canvasPaths';
import { generationLabel, getChildren, getPerson, getSpouses } from '../utils/relationships';
import { PersonCard } from './PersonCard';

interface TreeCanvasProps {
  tree: FamilyTreeData;
  layout: TreeLayout;
  selectedId: string | null;
  focusRequest: { id: string; nonce: number } | null;
  fitRequest: { nonce: number } | null;
  onSelect: (id: string | null) => void;
  onAddRelative: (anchorId: string) => void;
  onEdit: (id: string) => void;
  onAddFirst: () => void;
  onLoadDemo: () => void;
  onRelayout: () => void;
  onNodeDragPreview: (id: string, xOffset: number) => void;
  onNodeDragEnd: (id: string, xOffset: number) => void;
  onNodeDragCancel: () => void;
  attachmentCounts?: Record<string, number>;
  readOnly?: boolean;
  structureLocked?: boolean;
}

interface NodeDragState {
  id: string;
  pointerId: number;
  startClientX: number;
  startOffset: number;
  currentOffset: number;
  scale: number;
  moved: boolean;
}

interface Transform {
  x: number;
  y: number;
  scale: number;
}

export function TreeCanvas({
  tree,
  layout,
  selectedId,
  focusRequest,
  fitRequest,
  onSelect,
  onAddRelative,
  onEdit,
  onAddFirst,
  onLoadDemo,
  onRelayout,
  onNodeDragPreview,
  onNodeDragEnd,
  onNodeDragCancel,
  attachmentCounts,
  readOnly = false,
  structureLocked = false,
}: TreeCanvasProps) {
  const noStructure = readOnly || structureLocked;
  const viewportRef = useRef<HTMLDivElement>(null);
  const [transform, setTransformState] = useState<Transform>({ x: 0, y: 0, scale: 0.9 });
  const transformRef = useRef<Transform>(transform);
  const [animate, setAnimate] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [lineOnly, setLineOnly] = useState(false);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const animTimer = useRef<number | null>(null);

  // Node drag state (cards move horizontally inside their own generation row).
  const nodeDragRef = useRef<NodeDragState | null>(null);
  const nodeDragCleanupRef = useRef<(() => void) | null>(null);
  const lastNodeDragEndRef = useRef(-Infinity);
  const treeRef = useRef(tree);
  treeRef.current = tree;

  useEffect(() => {
    return () => {
      if (!nodeDragRef.current) return;
      const wasMoved = nodeDragRef.current.moved;
      nodeDragCleanupRef.current?.();
      nodeDragRef.current = null;
      if (wasMoved) onNodeDragCancel();
    };
  }, [onNodeDragCancel]);

  const handleNodeDragPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, id: string) => {
      if (noStructure || e.button !== 0 || nodeDragRef.current) return;
      const target = e.target as HTMLElement;
      if (target.closest('button')) return;

      const scale = transformRef.current.scale || 1;
      const state: NodeDragState = {
        id,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startOffset: treeRef.current.xOffsets?.[id] ?? 0,
        currentOffset: treeRef.current.xOffsets?.[id] ?? 0,
        scale,
        moved: false,
      };
      nodeDragRef.current = state;

      const captureEl = e.currentTarget;
      try {
        captureEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('blur', onWindowBlur);
        try {
          if (captureEl.hasPointerCapture(state.pointerId)) {
            captureEl.releasePointerCapture(state.pointerId);
          }
        } catch {
          // ignore
        }
        nodeDragCleanupRef.current = null;
      };

      const finish = (cancelled: boolean) => {
        if (nodeDragRef.current !== state) return;
        cleanup();
        nodeDragRef.current = null;
        setDraggingNodeId(null);
        if (!state.moved) return;
        lastNodeDragEndRef.current = performance.now();
        if (cancelled) onNodeDragCancel();
        else onNodeDragEnd(state.id, state.currentOffset);
      };

      function onMove(ev: PointerEvent) {
        if (ev.pointerId !== state.pointerId) return;
        const screenDx = ev.clientX - state.startClientX;
        if (!state.moved) {
          if (Math.abs(screenDx) < 4) return;
          state.moved = true;
          setDraggingNodeId(state.id);
        }
        state.currentOffset = state.startOffset + screenDx / state.scale;
        onNodeDragPreview(state.id, state.currentOffset);
      }

      function onUp(ev: PointerEvent) {
        if (ev.pointerId === state.pointerId) finish(false);
      }

      function onCancel(ev: PointerEvent) {
        if (ev.pointerId === state.pointerId) finish(true);
      }

      function onWindowBlur() {
        finish(true);
      }

      nodeDragCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('blur', onWindowBlur);
    },
    [noStructure, onNodeDragPreview, onNodeDragEnd, onNodeDragCancel],
  );

  const handleCardSelect = useCallback(
    (id: string) => {
      if (performance.now() - lastNodeDragEndRef.current < 200) return;
      onSelect(id);
    },
    [onSelect],
  );

  const handleCardEdit = useCallback(
    (id: string) => {
      if (performance.now() - lastNodeDragEndRef.current < 200) return;
      onEdit(id);
    },
    [onEdit],
  );

  const activePointers = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<
    | { mode: 'pan'; startX: number; startY: number; origX: number; origY: number; moved: boolean }
    | { mode: 'pinch'; startDist: number; startScale: number; worldX: number; worldY: number }
    | null
  >(null);

  const setT = useCallback((next: Transform, smooth = false) => {
    transformRef.current = next;
    if (animTimer.current) window.clearTimeout(animTimer.current);
    setAnimate(smooth);
    setTransformState(next);
    if (smooth) {
      animTimer.current = window.setTimeout(() => setAnimate(false), 360);
    }
  }, []);

  const fitToView = useCallback(
    (smooth = true) => {
      const el = viewportRef.current;
      if (!el || !tree.people.length) return;
      const rect = el.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const b = layout.bounds;
      const left = b.minX - 185;
      const right = b.maxX + 55;
      const top = b.minY - 64;
      const bottom = b.maxY + 96;
      const contentW = right - left;
      const contentH = bottom - top;
      const scale = Math.max(0.18, Math.min((rect.width - 48) / contentW, (rect.height - 110) / contentH, 1.06));
      const x = (rect.width - contentW * scale) / 2 - left * scale;
      const y = (rect.height - contentH * scale) / 2 - top * scale + 6;
      setT({ x, y, scale }, smooth);
    },
    [layout, tree.people.length, setT],
  );

  const focusPerson = useCallback(
    (id: string, smooth = true) => {
      const el = viewportRef.current;
      const pos = layout.positions.get(id);
      if (!el || !pos) return;
      const rect = el.getBoundingClientRect();
      const current = transformRef.current;
      const scale = Math.min(1.15, Math.max(current.scale, 0.88));
      const cx = pos.x + CARD_W / 2;
      const cy = pos.y + CARD_H / 2;
      setT(
        {
          x: rect.width / 2 - cx * scale,
          y: rect.height * 0.46 - cy * scale,
          scale,
        },
        smooth,
      );
    },
    [layout, setT],
  );

  const focusRoot = useCallback(() => {
    if (tree.rootId) {
      onSelect(tree.rootId);
      focusPerson(tree.rootId);
    }
  }, [tree.rootId, onSelect, focusPerson]);

  // Initial fit when mounting (unless an explicit focus target was requested).
  const didMountFitRef = useRef(false);
  const prevCountRef = useRef(tree.people.length);
  const initialFitRafRef = useRef<number | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      didMountFitRef.current = true;
      initialFitRafRef.current = null;
      if (focusRequest?.id) focusPerson(focusRequest.id, false);
      else fitToView(false);
    });
    initialFitRafRef.current = raf;
    return () => cancelAnimationFrame(raf);
    // Run once on mount; later focus requests are handled by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const hadPeople = prevCountRef.current > 0;
    prevCountRef.current = tree.people.length;
    if (!hadPeople && tree.people.length && didMountFitRef.current) {
      const raf = requestAnimationFrame(() => fitToView(false));
      return () => cancelAnimationFrame(raf);
    }
  }, [tree.people.length, fitToView]);

  const lastFocusNonceRef = useRef<number | null>(focusRequest?.nonce ?? null);
  useEffect(() => {
    if (!focusRequest?.id || focusRequest.nonce === lastFocusNonceRef.current) return;
    lastFocusNonceRef.current = focusRequest.nonce;
    if (initialFitRafRef.current) {
      cancelAnimationFrame(initialFitRafRef.current);
      initialFitRafRef.current = null;
    }
    focusPerson(focusRequest.id);
  }, [focusRequest, focusPerson]);

  const lastFitNonceRef = useRef<number | null>(fitRequest?.nonce ?? null);
  useEffect(() => {
    if (!fitRequest?.nonce || fitRequest.nonce === lastFitNonceRef.current) return;
    lastFitNonceRef.current = fitRequest.nonce;
    const raf = requestAnimationFrame(() => fitToView(true));
    return () => cancelAnimationFrame(raf);
  }, [fitRequest, fitToView]);

  // Wheel zoom around cursor (native non-passive listener).
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const t = transformRef.current;
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0014));
      const scale = Math.max(0.2, Math.min(2.6, t.scale * factor));
      const ratio = scale / t.scale;
      setT(
        {
          scale,
          x: mx - (mx - t.x) * ratio,
          y: my - (my - t.y) * ratio,
        },
        false,
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setT]);

  const zoomBy = (factor: number) => {
    const el = viewportRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const t = transformRef.current;
    const scale = Math.max(0.2, Math.min(2.6, t.scale * factor));
    const ratio = scale / t.scale;
    const mx = rect.width / 2;
    const my = rect.height / 2;
    setT({ scale, x: mx - (mx - t.x) * ratio, y: my - (my - t.y) * ratio }, true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-node-card]') || target.closest('button')) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const t = transformRef.current;

    if (activePointers.current.size === 2) {
      const pts = Array.from(activePointers.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = (pts[0].x + pts[1].x) / 2 - rect.left;
      const my = (pts[0].y + pts[1].y) / 2 - rect.top;
      gestureRef.current = {
        mode: 'pinch',
        startDist: dist,
        startScale: t.scale,
        worldX: (mx - t.x) / t.scale,
        worldY: (my - t.y) / t.scale,
      };
    } else if (activePointers.current.size === 1) {
      gestureRef.current = {
        mode: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origX: t.x,
        origY: t.y,
        moved: false,
      };
    }
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointers.current.has(e.pointerId)) return;
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gestureRef.current;
    if (!g) return;

    if (g.mode === 'pinch' && activePointers.current.size >= 2) {
      const pts = Array.from(activePointers.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = (pts[0].x + pts[1].x) / 2 - rect.left;
      const my = (pts[0].y + pts[1].y) / 2 - rect.top;
      const scale = Math.max(0.2, Math.min(2.6, g.startScale * (dist / g.startDist)));
      setT({ scale, x: mx - g.worldX * scale, y: my - g.worldY * scale }, false);
      return;
    }

    if (g.mode === 'pan' && activePointers.current.size === 1) {
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      if (Math.hypot(dx, dy) > 4) g.moved = true;
      if (g.moved) {
        setT({ x: g.origX + dx, y: g.origY + dy, scale: transformRef.current.scale }, false);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    const wasClick = g?.mode === 'pan' && !g.moved;
    activePointers.current.delete(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (activePointers.current.size === 0) {
      gestureRef.current = null;
      setDragging(false);
      if (wasClick) onSelect(null);
    }
  };

  // Blood lineage of selected person for the "Родовая линия" toggle.
  const lineageIds = useMemo(() => {
    if (!selectedId || !lineOnly) return null;
    const set = new Set<string>([selectedId]);
    const q = [selectedId];
    while (q.length) {
      const cur = q.shift()!;
      const p = getPerson(tree.people, cur);
      const parents = p?.parents || [];
      const children = getChildren(tree.people, cur).map((c) => c.id);
      [...parents, ...children].forEach((next) => {
        if (!set.has(next)) {
          set.add(next);
          q.push(next);
        }
      });
    }
    getSpouses(tree.people, selectedId).forEach((s) => set.add(s.id));
    return set;
  }, [selectedId, lineOnly, tree.people]);

  const rootGen = layout.positions.get(tree.rootId)?.gen ?? 0;
  const boxX = layout.bounds.minX - 450;
  const boxY = layout.bounds.minY - 450;
  const boxW = Math.max(900, layout.bounds.width + 900);
  const boxH = Math.max(900, layout.bounds.height + 900);

  return (
    <div className="canvas-shell">
      <div
        ref={viewportRef}
        className={`tree-viewport ${dragging ? 'is-dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {tree.people.length > 0 ? (
          <div
            className={`canvas-stage ${animate ? 'is-animated' : ''}`}
            style={{ transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})` }}
          >
            <svg
              className="tree-connectors-svg"
              style={{ left: boxX, top: boxY, width: boxW, height: boxH }}
              viewBox={`${boxX} ${boxY} ${boxW} ${boxH}`}
            >
              {/* Family connectors */}
              {layout.familyConnectors.map((fc) => {
                const touchesSelected = selectedId ? fc.relatedIds.includes(selectedId) : false;
                const inLine = lineageIds ? fc.relatedIds.every((id) => lineageIds.has(id)) || fc.relatedIds.some((id) => lineageIds.has(id)) : true;
                const faded = lineageIds ? !inLine : false;
                const active = !lineOnly && touchesSelected;
                const stroke = active || (lineageIds && inLine) ? '#2F5D4B' : '#C4BAA9';
                return (
                  <g key={fc.id} opacity={faded ? 0.13 : 1}>
                    {fc.targets.map((t) => (
                      <path
                        key={t.id}
                        d={childConnectorPath(fc.anchorX, fc.anchorY, fc.busY, t.x, t.y, t.bridges)}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={active || (lineageIds && inLine) ? 2.8 : 2.1}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ))}
                  </g>
                );
              })}

              {/* Spouse and co-parent connectors */}
              {layout.spouseConnectors.map((sc) => {
                const isSpouse = sc.kind === 'spouse';
                const active = selectedId === sc.fromId || selectedId === sc.toId;
                const faded = lineageIds ? !lineageIds.has(sc.fromId) && !lineageIds.has(sc.toId) : false;
                return (
                  <g key={sc.id} opacity={faded ? 0.16 : 1}>
                    <path
                      d={horizontalConnectorPath(sc.x1, sc.x2, sc.y, sc.bridges)}
                      fill="none"
                      stroke={isSpouse ? (active ? '#B95B3C' : '#CE8D72') : active ? '#3F6B5A' : '#9BAEA2'}
                      strokeWidth={active ? 2.6 : 2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {isSpouse && (
                      <>
                        <circle cx={sc.midX} cy={sc.y} r={10.5} fill="#F8ECE4" stroke="#E9CDBD" strokeWidth={1} />
                        <path d={heartPathSvg(sc.midX, sc.y, 5.2)} fill="#C26A4A" />
                      </>
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Generation row labels */}
            {layout.generationRows.map((row) => {
              const label = generationLabel(row.gen - rootGen);
              return (
                <div
                  key={row.gen}
                  className="generation-label"
                  style={{ left: layout.bounds.minX - 26, top: row.centerY }}
                >
                  <span className="generation-label-text">{label}</span>
                </div>
              );
            })}

            {/* Person cards */}
            {tree.people.map((p) => {
              const pos = layout.positions.get(p.id);
              if (!pos) return null;
              const dimmed = lineageIds ? !lineageIds.has(p.id) : false;
              return (
                <PersonCard
                  key={p.id}
                  person={p}
                  x={pos.x}
                  y={pos.y}
                  isRoot={p.id === tree.rootId}
                  isSelected={p.id === selectedId}
                  dimmed={dimmed}
                  inLineage={Boolean(lineageIds?.has(p.id))}
                  dragging={p.id === draggingNodeId}
                  attachmentCount={attachmentCounts?.[p.id] ?? 0}
                  readOnly={readOnly}
                  structureLocked={structureLocked}
                  onSelect={handleCardSelect}
                  onAdd={onAddRelative}
                  onEdit={handleCardEdit}
                  onDragPointerDown={(e) => handleNodeDragPointerDown(e, p.id)}
                />
              );
            })}
          </div>
        ) : (
          <div className="empty-tree-state" onPointerDown={(e) => e.stopPropagation()}>
            <div className="empty-tree-art">
              <Sprout size={36} strokeWidth={1.6} />
            </div>
            <h2>Здесь вырастет ваше семейное древо</h2>
            <p>
              Начните с себя или любого близкого человека — затем добавляйте родителей, партнёров, детей, братьев и сестёр.
            </p>
            {noStructure ? (
              <p className="muted-note">В этой комнате пока нет людей. Добавлять записи в вашем режиме доступа нельзя.</p>
            ) : (
              <div className="empty-tree-actions">
                <button type="button" className="btn btn-primary" onClick={onAddFirst}>
                  <Plus size={17} /> Добавить первого человека
                </button>
                <button type="button" className="btn btn-secondary" onClick={onLoadDemo}>
                  <Sparkles size={16} /> Загрузить пример
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {tree.people.length > 0 && (
        <>
          <div className="canvas-hint">
            <MousePointerClick size={13} />
            <span>
              {readOnly
                ? 'Режим только для чтения · фон — панорама · колесо — масштаб'
                : structureLocked
                  ? 'Правка сведений · фон — панорама · колесо — масштаб · двойной клик — редактировать карточку'
                  : 'Перетаскивайте карточки в пределах поколения · фон — панорама · колесо — масштаб · двойной клик — редактировать'}
            </span>
          </div>
          <div className="canvas-toolbar" role="toolbar" aria-label="Управление древом">
            <button type="button" className="toolbar-btn" onClick={() => zoomBy(1 / 1.2)} title="Уменьшить" aria-label="Уменьшить масштаб">
              <Minus size={16} />
            </button>
            <button
              type="button"
              className="toolbar-zoom-value"
              onClick={() => {
                const el = viewportRef.current;
                if (!el) return;
                const rect = el.getBoundingClientRect();
                const t = transformRef.current;
                const scale = 1;
                const mx = rect.width / 2;
                const my = rect.height / 2;
                setT({ scale, x: mx - ((mx - t.x) / t.scale) * scale, y: my - ((my - t.y) / t.scale) * scale }, true);
              }}
              title="Масштаб 100%"
            >
              {Math.round(transform.scale * 100)}%
            </button>
            <button type="button" className="toolbar-btn" onClick={() => zoomBy(1.2)} title="Увеличить" aria-label="Увеличить масштаб">
              <Plus size={16} />
            </button>
            <span className="toolbar-sep" />
            <button type="button" className="toolbar-btn" onClick={() => fitToView(true)} title="Вписать древо в экран" aria-label="Вписать древо в экран">
              <Maximize size={16} />
            </button>
            <button type="button" className="toolbar-btn" onClick={focusRoot} title="Перейти к центру древа" aria-label="Перейти к центру древа">
              <Crosshair size={16} />
            </button>
            <span className="toolbar-sep" />
            <button
              type="button"
              className={`toolbar-btn toolbar-toggle ${lineOnly ? 'active' : ''}`}
              onClick={() => {
                if (!lineOnly && !selectedId && tree.rootId) onSelect(tree.rootId);
                setLineOnly((v) => !v);
              }}
              title={lineOnly ? 'Показать всё древо' : 'Подсветить родовую линию выбранного человека'}
              aria-pressed={lineOnly}
            >
              <GitBranch size={15} />
              <span className="toolbar-toggle-label">Линия рода</span>
            </button>
            <span className="toolbar-sep" />
            <button
              type="button"
              className="toolbar-btn toolbar-toggle"
              onClick={onRelayout}
              disabled={noStructure}
              title={noStructure ? 'Недоступно в вашем режиме доступа' : 'Перестроить расположение узлов'}
              aria-label="Перестроить расположение узлов"
            >
              <Shuffle size={15} />
              <span className="toolbar-toggle-label">Перестроить</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
