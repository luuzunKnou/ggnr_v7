'use client';

import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PanelBoxListPanel } from '../panelBox/PanelBoxListPanel';
import { SecurityLightListPanel } from '../securityLight/SecurityLightListPanel';
import { StreetLightListPanel } from '../streetLight/StreetLightListPanel';
import { RoadLightingCompanionMapLayers } from './RoadLightingCompanionMapLayers';

export type RoadLightingTab = 'security' | 'street' | 'panel';

const TABS: { key: RoadLightingTab; label: string }[] = [
  { key: 'security', label: '보안등' },
  { key: 'street', label: '가로등' },
  { key: 'panel', label: '분전함' },
];

type Props = {
  tab: RoadLightingTab;
  onTabChange: (tab: RoadLightingTab) => void;
  onClose: () => void;
  securitySelectedKey: string | null;
  onSecuritySelectKey: (key: string | null) => void;
  streetSelectedKey: string | null;
  onStreetSelectKey: (key: string | null) => void;
  panelSelectedKey: string | null;
  onPanelSelectKey: (key: string | null) => void;
  onOpenStreetLight?: (key: string | null) => void;
  onOpenPanelBox?: (key: string | null) => void;
};

export function RoadLightingListPanel({
  tab,
  onTabChange,
  onClose,
  securitySelectedKey,
  onSecuritySelectKey,
  streetSelectedKey,
  onStreetSelectKey,
  panelSelectedKey,
  onPanelSelectKey,
  onOpenStreetLight,
  onOpenPanelBox,
}: Props) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <span className="text-sm font-semibold text-foreground">도로조명</span>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title="닫기"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        className="flex shrink-0 gap-0.5 border-b border-border px-2.5 py-2"
        role="tablist"
        aria-label="도로조명"
      >
        {TABS.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(item.key)}
              className={cn(
                'flex-1 whitespace-nowrap rounded border px-1 py-1 text-center text-[11px] font-medium leading-tight transition-colors',
                active
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-background text-muted-foreground hover:bg-muted/50'
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {(tab === 'street' || tab === 'panel') && (
        <RoadLightingCompanionMapLayers
          tab={tab}
          streetSelectedKey={streetSelectedKey}
          panelSelectedKey={panelSelectedKey}
          onOpenStreetLight={onOpenStreetLight}
          onOpenPanelBox={onOpenPanelBox}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {tab === 'security' ? (
          <SecurityLightListPanel
            embedded
            onClose={onClose}
            selectedKey={securitySelectedKey}
            onSelectKey={onSecuritySelectKey}
          />
        ) : tab === 'street' ? (
          <StreetLightListPanel
            embedded
            onClose={onClose}
            selectedKey={streetSelectedKey}
            onSelectKey={onStreetSelectKey}
            onOpenPanelBox={onOpenPanelBox}
          />
        ) : (
          <PanelBoxListPanel
            embedded
            onClose={onClose}
            selectedKey={panelSelectedKey}
            onSelectKey={onPanelSelectKey}
            onOpenStreetLight={onOpenStreetLight}
          />
        )}
      </div>
    </div>
  );
}
