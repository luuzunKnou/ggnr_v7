"use client";

import { cn } from "@/lib/utils";
import { bikeFormFieldClass } from "./bikeRoadFormUi";

/** 저장된 @ 는 편집 칸에서 줄바꿈으로 보여 준다. */
export function bikeRoadEditorText(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/@/g, "\n");
}

/** 편집 칸의 줄바꿈은 저장 값에서 @ 로 남긴다. */
export function bikeRoadStoredText(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\n/g, "@");
}

export function BikeRoadMarkedInput({
  value,
  onChange,
  className,
  center,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  center?: boolean;
  placeholder?: string;
}) {
  const shown = bikeRoadEditorText(value);
  return (
    <textarea
      rows={Math.max(1, shown.split("\n").length)}
      className={cn(
        bikeFormFieldClass,
        "h-auto min-h-[20px] resize-none overflow-hidden py-0.5 leading-snug",
        center && "text-center",
        className
      )}
      value={shown}
      placeholder={placeholder}
      onChange={(e) => onChange(bikeRoadStoredText(e.target.value))}
    />
  );
}
