'use client';

import { useEffect } from 'react';
import { usePopulationChangeDetailOpen } from './PopulationChangeDetailPanel';

/** 목록 옆 상세 패널 폭을 layout에 알림 (사유지·점용과 동일) */
export function PopulationChangeDetailOpenSync({
  onOpenChange,
}: {
  onOpenChange: (open: boolean) => void;
}) {
  const open = usePopulationChangeDetailOpen();
  useEffect(() => {
    onOpenChange(open);
  }, [open, onOpenChange]);
  return null;
}
