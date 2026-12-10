'use client';

import React, { useRef, useCallback, useEffect } from 'react';
import { GripVertical } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SerWriteAccessProvider } from '@/hooks/useSerWriteAccess';
import { MAP_SIDEBAR_WIDTH as SIDEBAR_WIDTH } from '@/lib/mapSidebarLayout';

export type MapSideListPanelProps = {
  width: number;
  minWidth: number;
  maxWidth: number;
  /** 이 패널의 왼쪽 끝 X(px). 드래그 시 새 너비 = clientX - leftOffsetPx. 미지정 시 SIDEBAR_WIDTH 사용(첫 번째 패널) */
  leftOffsetPx?: number;
  onWidthChange: (width: number) => void;
  children: React.ReactNode;
  className?: string;
  /** 본문 래퍼(flex-1)에 추가 클래스. 예: `overflow-y-auto`로 패널 전체 스크롤 */
  contentClassName?: string;
  /** 있으면 읽기 권한일 때 추가·수정·삭제 버튼 숨김 */
  serEng?: string;
  /** false면 우측 너비 조절 핸들 숨김 (고정폭 패널) */
  resizable?: boolean;
};

export function MapSideListPanel({
  width,
  minWidth,
  maxWidth,
  leftOffsetPx = SIDEBAR_WIDTH,
  onWidthChange,
  children,
  className,
  contentClassName,
  serEng,
  resizable = true,
}: MapSideListPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const onWidthChangeRef = useRef(onWidthChange);
  onWidthChangeRef.current = onWidthChange;

  const handleResize = useCallback(
    (e: MouseEvent) => {
      const next = Math.min(maxWidth, Math.max(minWidth, e.clientX - leftOffsetPx));
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        onWidthChangeRef.current(next);
      });
    },
    [minWidth, maxWidth, leftOffsetPx]
  );

  const handleResizeEnd = useCallback(() => {
    window.removeEventListener('mousemove', handleResize);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, [handleResize]);

  const handleResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('mousemove', handleResize);
      // once: 드래그 종료 시 브라우저가 해제 → 종료 핸들러가 자기 자신을 참조하지 않는다
      window.addEventListener('mouseup', handleResizeEnd, { once: true });
    },
    [handleResize, handleResizeEnd]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      window.removeEventListener('mousemove', handleResize);
      window.removeEventListener('mouseup', handleResizeEnd);
    };
  }, [handleResize, handleResizeEnd]);

  /** 빈 목록·헤더 버튼 등 내용 min-content가 패널을 밀어 넓히지 않도록 클램프 */
  const clampedWidth = Math.min(maxWidth, Math.max(minWidth, width));

  useEffect(() => {
    if (clampedWidth !== width) onWidthChangeRef.current(clampedWidth);
  }, [clampedWidth, width]);

  const panel = (
    <div
      ref={panelRef}
      className={cn(
        'relative flex h-full min-w-0 shrink-0 flex-col overflow-hidden border-r border-border bg-background shadow-lg',
        className
      )}
      style={{
        width: `${clampedWidth}px`,
        maxWidth: `${clampedWidth}px`,
        minWidth: 0,
      }}
    >
      {resizable ? (
        <div
          role="separator"
          aria-label="패널 너비 조절"
          onMouseDown={handleResizeStart}
          // 얇은 히트영역만 — 목록 스크롤바를 거의 가리지 않음
          className="group absolute right-0 top-0 bottom-0 z-20 flex w-1 cursor-col-resize items-center justify-center"
          title="너비 조절"
        >
          <span className="pointer-events-none -ml-1.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
            <GripVertical className="h-4 w-4" />
          </span>
        </div>
      ) : null}

      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col',
          // 목록 스크롤바는 패널 오른끝에 붙임. 상세 본문은 MapSideDetailScroll 자체 처리.
          '[&_.standard-list-scroll]:mr-0',
          '[&_.scrollbar-thin:not(.map-side-detail-scroll)]:mr-0',
          contentClassName ?? 'overflow-hidden',
        )}
      >
        {children}
      </div>
    </div>
  );

  const eng = serEng?.trim();
  if (eng) {
    return <SerWriteAccessProvider serEng={eng}>{panel}</SerWriteAccessProvider>;
  }
  return panel;
}
