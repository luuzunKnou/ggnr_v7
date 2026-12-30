/**
 * 나의지도 Excel 레이어의 «위치 지정» 설정 — 올릴 때 저장해 두고, 올린 뒤 «위치 설정»에서 다시 읽어 고친다.
 * 컬럼 이름은 DB 컬럼명(영문)이다. 클라이언트(위치 설정 창)와 서버(myMapService)가 함께 쓴다.
 */
import type { SplitAddressConfig } from '@/lib/addressSplitColumns';

export type MyMapAddrLocation =
  | {
      kind: 'ADDR';
      mode: 'single';
      /** 주소 열 */
      addrCol: string;
      /** 주소 열 뒤에 이어 붙일 지번 열 (선택) */
      jibunCol?: string;
      /** 모호한 지번(«9 2», «180~1»)을 부번(9-2, 180-1)으로 볼지 */
      ambiguousAsBubun?: boolean;
    }
  | {
      kind: 'ADDR';
      mode: 'split';
      split: SplitAddressConfig;
      ambiguousAsBubun?: boolean;
    };

export type MyMapXyLocation = {
  kind: 'XY';
  xCol: string;
  yCol: string;
  sourceEpsg: number;
  /** 경위도에서 경도·위도 순서가 바뀐 행을 자동으로 맞바꿀지 */
  autoSwap?: boolean;
};

export type MyMapLocationConfig = MyMapAddrLocation | MyMapXyLocation;

const COL_RE = /^[a-z][a-z0-9_]{0,62}$/;
const col = (v: unknown): string => {
  const s = String(v ?? '').trim().toLowerCase();
  return COL_RE.test(s) ? s : '';
};

/** 외부에서 받은 값을 안전한 설정으로 정리한다. 형식이 맞지 않으면 null */
export function parseMyMapLocationConfig(raw: unknown): MyMapLocationConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.kind === 'XY') {
    const xCol = col(o.xCol);
    const yCol = col(o.yCol);
    const sourceEpsg = Number(o.sourceEpsg);
    if (!xCol || !yCol || !Number.isInteger(sourceEpsg) || sourceEpsg <= 0) return null;
    return { kind: 'XY', xCol, yCol, sourceEpsg, autoSwap: o.autoSwap !== false };
  }
  if (o.kind === 'ADDR') {
    const ambiguousAsBubun = o.ambiguousAsBubun === true;
    if (o.mode === 'split') {
      const s = (o.split ?? {}) as Record<string, unknown>;
      const split: SplitAddressConfig = {
        sidoCol: col(s.sidoCol),
        sidoFixed: String(s.sidoFixed ?? '').trim().slice(0, 30),
        sigunguCol: col(s.sigunguCol),
        sigunguFixed: String(s.sigunguFixed ?? '').trim().slice(0, 30),
        emdCol: col(s.emdCol),
        riCol: col(s.riCol),
        jibunCol: col(s.jibunCol),
        bubunCol: col(s.bubunCol),
        sanCol: col(s.sanCol),
      };
      if (!split.emdCol || !split.jibunCol) return null;
      return { kind: 'ADDR', mode: 'split', split, ambiguousAsBubun };
    }
    const addrCol = col(o.addrCol);
    if (!addrCol) return null;
    const jibunCol = col(o.jibunCol);
    return { kind: 'ADDR', mode: 'single', addrCol, ...(jibunCol ? { jibunCol } : {}), ambiguousAsBubun };
  }
  return null;
}
