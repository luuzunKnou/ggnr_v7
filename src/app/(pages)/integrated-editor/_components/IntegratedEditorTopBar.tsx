'use client';

import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Circle,
  Hexagon,
  MousePointer2,
  Pencil,
  Redo2,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { BackgroundMapGroup } from '../../map/_mapComponents/mapControlPanel/backgroundMapSelector';
import { useIntegratedEditorContext } from '../IntegratedEditorContext';
import { shpTypeLabel } from '../_lib/geomUtils';
import {
  INTEGRATED_EDITOR_OVERLAY_CONTROLS,
  type IntegratedEditorOverlayControls,
} from '../_hooks/useIntegratedEditorOverlayControls';

type IntegratedEditorTopBarProps = {
  overlayControls: IntegratedEditorOverlayControls;
  backgroundMapId: string;
  onBackgroundMapChange: (id: string) => void;
  backgroundGroups: BackgroundMapGroup[];
};

export function IntegratedEditorTopBar({
  overlayControls,
  backgroundMapId,
  onBackgroundMapChange,
  backgroundGroups,
}: IntegratedEditorTopBarProps) {
  const {
    activeEditLayer,
    editMode,
    toolMode,
    setToolMode,
    draft,
    dirtySaveItems,
    bulkSavePending,
    bulkSaving,
    bulkSaveMessage,
    hasUnsavedWork,
    undo,
    redo,
    canUndo,
    canRedo,
    deleteCurrentGeometry,
  } = useIntegratedEditorContext();

  const [bgOpen, setBgOpen] = useState(false);
  const [bgPos, setBgPos] = useState<{ top: number; left: number } | null>(null);
  const bgBtnRef = useRef<HTMLButtonElement | null>(null);
  const bgPanelRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!bgOpen) {
      setBgPos(null);
      return;
    }
    const btn = bgBtnRef.current;
    if (!btn) return;
    const update = () => {
      const r = btn.getBoundingClientRect();
      setBgPos({ top: r.bottom + 4, left: r.left });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [bgOpen]);

  useEffect(() => {
    if (!bgOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (bgBtnRef.current?.contains(t)) return;
      if (bgPanelRef.current?.contains(t)) return;
      setBgOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBgOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [bgOpen]);

  const toolsDisabled = !activeEditLayer;
  const drawDisabled = toolsDisabled || editMode === 'edit';
  const shpLabel = activeEditLayer ? shpTypeLabel(activeEditLayer.shpType) : '면';

  const handleClose = () => {
    if (hasUnsavedWork && !window.confirm('저장하지 않은 작업이 있습니다. 창을 닫을까요?')) {
      return;
    }
    window.close();
  };

  const DrawIcon =
    shpLabel === '점' ? Circle : shpLabel === '선' ? Pencil : Hexagon;

  const { toggleControl, isActive } = overlayControls;

  const statusMessage = bulkSaveMessage ?? draft.saveMessage;
  const selectedBgLabel =
    backgroundGroups.flatMap((g) => g.options).find((o) => o.id === backgroundMapId)?.label ??
    '배경지도';

  return (
    <header className="relative z-20 flex h-11 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border bg-background px-2">
      <ToolbarButton
        title="선택·수정"
        active={toolMode === 'select'}
        disabled={toolsDisabled}
        onClick={() => setToolMode('select')}
      >
        <MousePointer2 className="h-3.5 w-3.5" />
        선택
      </ToolbarButton>
      <ToolbarButton
        title={`${shpLabel} 그리기`}
        active={toolMode === 'draw'}
        disabled={drawDisabled}
        onClick={() => setToolMode('draw')}
      >
        <DrawIcon className="h-3.5 w-3.5" />
        그리기
      </ToolbarButton>
      <ToolbarButton
        title="도형 지우기"
        disabled={toolsDisabled || !draft.hasGeometry}
        onClick={() => deleteCurrentGeometry()}
      >
        <Trash2 className="h-3.5 w-3.5" />
        삭제
      </ToolbarButton>

      <div className="mx-1 h-5 w-px bg-muted" />

      <ToolbarButton title="실행 취소" disabled={!canUndo || bulkSaving} onClick={() => undo()}>
        <RotateCcw className="h-3.5 w-3.5" />
        Undo
      </ToolbarButton>
      <ToolbarButton title="다시 실행" disabled={!canRedo || bulkSaving} onClick={() => redo()}>
        <Redo2 className="h-3.5 w-3.5" />
        Redo
      </ToolbarButton>

      <div className="mx-1 h-5 w-px shrink-0 bg-muted" />

      <ToolbarButton
        ref={bgBtnRef}
        title={`배경지도 (${selectedBgLabel})`}
        active={bgOpen}
        onClick={() => setBgOpen((v) => !v)}
      >
        배경지도
      </ToolbarButton>
      {bgOpen &&
        bgPos &&
        createPortal(
          <div
            ref={bgPanelRef}
            className="fixed z-[2000] max-h-72 w-56 overflow-y-auto rounded-md border border-border bg-background py-1 text-xs shadow-lg"
            style={{ top: bgPos.top, left: bgPos.left }}
          >
            {backgroundGroups.map((group) => (
              <div key={group.id}>
                <div className="px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {group.title}
                </div>
                {group.options.length === 0 ? (
                  <div className="px-4 py-1 text-[10px] text-muted-foreground">항목 없음</div>
                ) : (
                  group.options.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onBackgroundMapChange(opt.id);
                        setBgOpen(false);
                      }}
                      className={cn(
                        'flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted/50',
                        backgroundMapId === opt.id && 'bg-blue-50 font-medium text-blue-800'
                      )}
                    >
                      <span
                        className={cn(
                          'h-2 w-2 shrink-0 rounded-full border',
                          backgroundMapId === opt.id
                            ? 'border-blue-600 bg-blue-600'
                            : 'border-border'
                        )}
                      />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  ))
                )}
              </div>
            ))}
          </div>,
          document.body
        )}

      {INTEGRATED_EDITOR_OVERLAY_CONTROLS.map(({ id, label }) => (
        <ToolbarButton
          key={id}
          title={label}
          active={isActive(id)}
          onClick={() => toggleControl(id)}
        >
          {label}
        </ToolbarButton>
      ))}

      {statusMessage ? (
        <span className="ml-2 min-w-0 flex-1 truncate text-xs text-muted-foreground">{statusMessage}</span>
      ) : (
        <span className="min-w-0 flex-1" />
      )}

      <ToolbarButton
        title="변경된 도형 일괄 저장"
        disabled={dirtySaveItems.length === 0 || bulkSaving}
        onClick={() => void bulkSavePending()}
      >
        <Save className="h-3.5 w-3.5" />
        {bulkSaving
          ? '저장 중…'
          : `일괄저장${dirtySaveItems.length > 0 ? ` (${dirtySaveItems.length})` : ''}`}
      </ToolbarButton>

      <ToolbarButton title="닫기" onClick={handleClose}>
        <X className="h-3.5 w-3.5" />
        닫기
      </ToolbarButton>
    </header>
  );
}

const ToolbarButton = forwardRef<
  HTMLButtonElement,
  {
    children: ReactNode;
    title: string;
    active?: boolean;
    disabled?: boolean;
    onClick?: () => void;
  }
>(function ToolbarButton({ children, title, active, disabled, onClick }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs text-foreground transition-colors',
        'hover:bg-muted/50 disabled:opacity-40',
        active && 'bg-blue-50 text-blue-700 ring-1 ring-blue-200'
      )}
    >
      {children}
    </button>
  );
});
