'use client';

import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog';
import { Button } from '@/app/shadcnComponents/ui/button';

export default function SunlightDateModal({
  open,
  dateYmd,
  onDateChange,
  onOpenChange,
  onStart,
}: {
  open: boolean;
  dateYmd: string;
  onDateChange: (ymd: string) => void;
  onOpenChange: (open: boolean) => void;
  onStart: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm gap-4" layerZIndex={90}>
        <DialogHeader>
          <DialogTitle>일조량 분석 날짜</DialogTitle>
        </DialogHeader>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-muted-foreground text-xs">분석 날짜</span>
          <input
            type="date"
            value={dateYmd}
            onChange={(e) => onDateChange(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          />
        </label>
        <p className="text-[11px] text-muted-foreground leading-snug">
          선택한 날짜의 4시(어두운 새벽)부터 21시(밤)까지, 해가 뜨며 밝아졌다가 저녁이 되는 과정을 약 10초 동안 재생합니다.
        </p>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button type="button" onClick={onStart} disabled={!dateYmd}>
            재생 시작
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
