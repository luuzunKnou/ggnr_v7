'use client';

import { AttributeQueryUI, type DataQueryLayerStyleTarget } from './AttributeQueryUI';

type StandardListProps = {
  activeTableName?: string;
  onOpenDataPanel?: (tableName: string) => void;
  onClearDataSelection?: () => void;
  stylePanelTableName?: string | null;
  onStylePanelChange?: (target: DataQueryLayerStyleTarget | null) => void;
};

export default function StandardList({
  activeTableName,
  onOpenDataPanel,
  onClearDataSelection,
  stylePanelTableName,
  onStylePanelChange,
}: StandardListProps) {
  return (
    <AttributeQueryUI
      activeTableName={activeTableName}
      onOpenDataPanel={onOpenDataPanel}
      onClearDataSelection={onClearDataSelection}
      stylePanelTableName={stylePanelTableName}
      onStylePanelChange={onStylePanelChange}
    />
  );
}
