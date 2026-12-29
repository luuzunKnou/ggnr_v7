'use client';

/**
 * 나의지도 레이어 설정 — 필드·위치·스타일을 한 창에서 바꾼다.
 * 각 탭은 예전 개별 창(MyMapFieldsModal·MyMapLocationModal·MyMapStyleModal)을 그대로 쓰고(embedded),
 * 탭을 옮겨도 입력 중인 내용이 사라지지 않게 모두 그려 두고 보이는 것만 바꾼다.
 */
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/app/shadcnComponents/ui/dialog';
import { MyMapFieldsModal } from './MyMapFieldsModal';
import { MyMapLocationModal } from './MyMapLocationModal';
import { MyMapStyleModal } from './MyMapStyleModal';

export type MyMapSettingsTab = 'fields' | 'location' | 'style';

const TAB_LABELS: Record<MyMapSettingsTab, string> = {
  fields: '레이어·필드',
  location: '위치',
  style: '스타일',
};

type Props = {
  open: boolean;
  tableName: string | null;
  layerTitle?: string;
  /** 위치 탭은 주소·X·Y 방식으로 올린 Excel 레이어에만 있다 */
  canRelocate: boolean;
  initialTab?: MyMapSettingsTab;
  onOpenChange: (open: boolean) => void;
  /** 탭별 저장 후 (목록·지도·상세 패널 새로고침용) */
  onFieldsChanged?: () => void;
  onLocationChanged?: () => void;
  onStyleChanged?: () => void;
};

export function MyMapSettingsModal({
  open,
  tableName,
  layerTitle,
  canRelocate,
  initialTab = 'fields',
  onOpenChange,
  onFieldsChanged,
  onLocationChanged,
  onStyleChanged,
}: Props) {
  // 요청한 탭에서 시작한다 (위치 탭이 없는 레이어는 필드 탭). 열 때마다 새로 그려지도록 부모가 열려 있을 때만 그린다
  const [tab, setTab] = useState<MyMapSettingsTab>(initialTab === 'location' && !canRelocate ? 'fields' : initialTab);

  const tabs: MyMapSettingsTab[] = canRelocate ? ['fields', 'location', 'style'] : ['fields', 'style'];
  const show = (t: MyMapSettingsTab) => cn('flex min-h-0 flex-1 flex-col', tab !== t && 'hidden');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* 높이는 탭과 무관하게 고정한다 (클래스 우선순위에 밀리지 않게 인라인으로 지정). 내용은 탭 안에서 스크롤 */}
      <DialogContent
        className="gap-0 overflow-hidden p-0 sm:max-w-xl"
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: 'min(82vh, 760px)',
          maxHeight: 'min(82vh, 760px)',
        }}
      >
        <DialogHeader className="shrink-0 space-y-2 border-b border-border px-4 pt-3 text-left">
          <DialogTitle className="text-sm font-semibold">
            레이어 설정{layerTitle?.trim() ? ` · ${layerTitle.trim()}` : ''}
          </DialogTitle>
          <div className="-mb-px flex gap-1">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={cn(
                  'rounded-t-md border border-b-0 px-3 py-1.5 text-[12px] transition-colors',
                  tab === t
                    ? 'border-border bg-background font-medium text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                {TAB_LABELS[t]}
              </button>
            ))}
          </div>
        </DialogHeader>
        {open && tableName && (
          <>
            <div className={show('fields')}>
              <MyMapFieldsModal
                embedded
                open={open}
                tableName={tableName}
                layerTitle={layerTitle}
                onOpenChange={onOpenChange}
                onChanged={onFieldsChanged}
              />
            </div>
            {canRelocate && (
              <div className={show('location')}>
                <MyMapLocationModal
                  embedded
                  open={open}
                  tableName={tableName}
                  layerTitle={layerTitle}
                  onOpenChange={onOpenChange}
                  onChanged={onLocationChanged}
                />
              </div>
            )}
            <div className={show('style')}>
              <MyMapStyleModal
                embedded
                open={open}
                tableName={tableName}
                layerTitle={layerTitle}
                onOpenChange={onOpenChange}
                onChanged={onStyleChanged}
              />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
