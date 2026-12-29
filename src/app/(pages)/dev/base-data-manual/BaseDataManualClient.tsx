'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyTextToClipboard } from '@/lib/utils';
import { InlineCode } from '../install-manual/InlineCode';

const SECTIONS = [
  { id: 'setup', label: '개발 및 시연 세팅 준비' },
  { id: 'setup_boundary', label: '- 행정경계' },
  { id: 'setup_sheet', label: '- 도엽(색인도)' },
  { id: 'setup_kais', label: '- 도로·건물(KAIS)' },
  { id: 'setup_jijuk', label: '- 지적도' },
  { id: 'setup_contour', label: '- 고도(등고선)' },
  { id: 'setup_upload', label: '- 업로드' },
  { id: 'indexSlide', label: 'INDEX 슬라이드' },
  { id: 'indexSlide_text', label: '- 문구 수정' },
  { id: 'indexSlide_image', label: '- 이미지 수정' },
  { id: 'logo', label: '파비콘 및 로고' },
  { id: 'logo_favicon', label: '- 파비콘' },
  { id: 'logo_mark', label: '- 로고' },
] as const;

const SUB_LIST =
  'list-decimal space-y-6 pl-5 [&>li]:text-base [&>li]:font-semibold [&>li>*:not(h2)]:text-xs [&>li>*:not(h2)]:font-normal';
const STEP_LIST = 'list-decimal space-y-3 pl-5';
const SUB_HEADING = 'inline scroll-mt-4 text-base font-semibold';

function CodeBlock({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = useCallback(async () => {
    const ok = await copyTextToClipboard(children);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1500);
  }, [children]);

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title={copied ? '복사됨' : '클릭하여 복사'}
      className="flex w-full cursor-pointer items-start gap-2 rounded border border-border bg-muted/40 px-3 py-2 text-left text-[11px] leading-relaxed text-foreground transition-colors hover:border-primary/40 hover:bg-muted/60"
    >
      <pre className="m-0 min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-all font-mono">
        <code>{children}</code>
      </pre>
      <span
        className="mt-0.5 inline-flex shrink-0 items-center justify-center rounded p-0.5 text-muted-foreground"
        aria-hidden
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-primary" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </span>
    </button>
  );
}

export function BaseDataManualClient() {
  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="flex h-screen min-h-0 bg-background text-foreground border">
      <aside className="flex w-64 shrink-0 flex-col border-r bg-muted/80">
        <nav
          className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
          aria-label="목차"
          style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
        >
          {SECTIONS.map((sec) => {
            const isSub = sec.label.startsWith('- ');
            return (
              <button
                key={sec.id}
                type="button"
                title={sec.label}
                onClick={() => scrollToSection(sec.id)}
                className={`block w-full cursor-pointer rounded-sm py-1 pr-1 text-left text-xs leading-snug hover:bg-primary/5 hover:text-primary ${
                  isSub
                    ? 'pl-4 font-normal text-muted-foreground'
                    : 'pl-2.5 font-medium text-foreground'
                }`}
              >
                {sec.label}
              </button>
            );
          })}
        </nav>
      </aside>

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <article className="mx-auto max-w-3xl space-y-10 text-sm leading-relaxed">
            <section id="setup" className="scroll-mt-4 space-y-3">
              <h1 className="text-xl font-semibold">개발 및 시연 세팅 준비</h1>
              <p className="text-xs">
                새 지자체를 세팅할 때 필요한 기초 데이터를 준비하는 순서다. 도엽과 도로·건물은
                시군구 경계로 추출하므로 <strong>행정경계를 가장 먼저</strong> 준비한다.
              </p>
              <ul className={SUB_LIST}>
                <li className="space-y-3">
                  <h2 id="setup_boundary" className={SUB_HEADING}>
                    행정경계
                  </h2>
                  <p>전국 데이터에서 해당 지자체의 시도, 시군구, 읍면동, 리를 추출한다.</p>
                  <ul className={STEP_LIST}>
                    <li>
                      폴더 위치
                      <div className="mt-1">
                        <CodeBlock>{`\\\\192.168.120.15\\ftp_농관원\\2026년 수급자료\\01 행정경계\\20260623 행정경계 통합 12차 (GTMM50, ~20260325까지 보완)_시도_데이터_이슈`}</CodeBlock>
                      </div>
                    </li>
                    <li>
                      Qgis에 시도, 시군구, 읍면동, 리 레이어 추가. 좌표계 파일(prj)이 없으므로 레이어
                      좌표계를 <InlineCode>EPSG:5181</InlineCode>로 지정
                    </li>
                    <li>
                      공간처리 &gt; 툴박스 &gt; 벡터 선택 &gt; 속성으로 추출에서 레이어마다 아래 값으로
                      추출 (예: 창녕군 48740)
                      <ul className="mt-1 list-[lower-alpha] space-y-1 pl-5">
                        <li>
                          시도: <InlineCode>prov_label</InlineCode> = 경상남도 (시군구 코드가 없어 시도
                          이름으로 추출)
                        </li>
                        <li>
                          시군구: <InlineCode>BJCD</InlineCode> = 4874000000 (시군구 코드 5자리 + 00000)
                        </li>
                        <li>
                          읍면동, 리: <InlineCode>COL_ADM_SE</InlineCode> = 48740 (시군구 코드 5자리)
                        </li>
                      </ul>
                    </li>
                    <li>추출된 임시 레이어를 각각 SHP 파일로 저장</li>
                  </ul>
                </li>
                <li className="space-y-3">
                  <h2 id="setup_sheet" className={SUB_HEADING}>
                    도엽(색인도)
                  </h2>
                  <p>전국 도엽에서 해당 시군구와 겹치는 도엽만 추출한다.</p>
                  <ul className={STEP_LIST}>
                    <li>
                      폴더 위치
                      <div className="mt-1">
                        <CodeBlock>{`\\\\192.168.127.11\\사업수행_개발\\133 공간누리 세팅 자료\\11 도엽 지자체별 데이터\\00000000 도엽 전체`}</CodeBlock>
                      </div>
                    </li>
                    <li>
                      Qgis에 축척별 도엽 레이어 추가: <InlineCode>bml_i500</InlineCode>,{' '}
                      <InlineCode>bml_i1000</InlineCode>, <InlineCode>bml_i2500</InlineCode>,{' '}
                      <InlineCode>bml_i5000</InlineCode>
                    </li>
                    <li>
                      공간처리 &gt; 툴박스 &gt; 벡터 선택 &gt; 위치로 추출
                      <ul className="mt-1 list-[lower-alpha] space-y-1 pl-5">
                        <li>추출할 객체: 도엽 레이어</li>
                        <li>공간 조건: 교차</li>
                        <li>비교 대상: 위에서 추출한 시군구 레이어</li>
                      </ul>
                    </li>
                    <li>축척별로 반복한 뒤 원본과 같은 파일명으로 저장</li>
                  </ul>
                </li>
                <li className="space-y-3">
                  <h2 id="setup_kais" className={SUB_HEADING}>
                    도로·건물(KAIS)
                  </h2>
                  <p>도 전체 데이터에서 해당 시군구의 도로구간, 기초구간, 건물군, 건물을 추출한다.</p>
                  <ul className={STEP_LIST}>
                    <li>
                      폴더 위치
                      <div className="mt-1">
                        <CodeBlock>{`\\\\192.168.127.11\\사업수행_개발\\133 공간누리 세팅 자료\\11 KAIS 지자체별 데이터`}</CodeBlock>
                      </div>
                    </li>
                    <li>
                      해당 도의 전체 폴더(경북전체, 경남전체)에서 아래 레이어를 Qgis에 추가
                      <ul className="mt-1 list-[lower-alpha] space-y-1 pl-5">
                        <li>
                          도로구간: <InlineCode>tl_sprd_manage</InlineCode>
                        </li>
                        <li>
                          기초구간: <InlineCode>tl_sprd_intrvl</InlineCode>
                        </li>
                        <li>
                          건물군: <InlineCode>tl_sgco_rnadr_mst</InlineCode>
                        </li>
                        <li>
                          건물: <InlineCode>tl_sgco_rnadr_dong</InlineCode>
                        </li>
                      </ul>
                    </li>
                    <li>
                      좌표계 확인: 경북전체[중부50]은 <InlineCode>EPSG:5181</InlineCode>, 경남전체와
                      경북전체 gutmk는 좌표계 파일(prj)이 없으므로{' '}
                      <InlineCode>EPSG:5179</InlineCode>로 지정
                    </li>
                    <li>
                      공간처리 &gt; 툴박스 &gt; 벡터 도형 &gt; 도형 수정을 레이어마다 한 번씩 실행
                      <ul className="mt-1 list-[lower-alpha] space-y-1 pl-5">
                        <li>
                          원본에 잘못된 도형이 있어, 수정하지 않고 추출하면 아래 오류로 중단됨
                          <div className="mt-1">
                            <CodeBlock>{`“TL_SGCO_RNADR_DONG_건물”의 피처(83224)가 무결하지 않은 도형을 가지고 있습니다. 도형을 수정하거나, 이 입력물에 대해 또는 공간 처리 설정에서 전체 수준 설정을 “무결하지 않은 피처 필터링” 옵션으로 변경해주십시오.`}</CodeBlock>
                          </div>
                        </li>
                        <li>
                          “무결하지 않은 피처 필터링” 옵션은 해당 건물이나 도로가 결과에서 빠질 수
                          있으므로 도형 수정을 사용
                        </li>
                      </ul>
                    </li>
                    <li>
                      공간처리 &gt; 툴박스 &gt; 벡터 선택 &gt; 위치로 추출에서{' '}
                      <strong>원본이 아닌 도형 수정 결과 레이어</strong>를 선택하고, 위에서 추출한
                      시군구 레이어와 교차하는 객체만 추출
                    </li>
                    <li>
                      경계에 걸친 이웃 시군구 데이터가 섞이면 <InlineCode>sig_cd</InlineCode>로 한 번
                      더 걸러낸 뒤 저장
                    </li>
                  </ul>
                </li>
                <li className="space-y-3">
                  <h2 id="setup_jijuk" className={SUB_HEADING}>
                    지적도
                  </h2>
                  <ul className={STEP_LIST}>
                    <li>브이월드 &gt; 공간정보 다운로드 &gt; 연속지적도 검색</li>
                    <li>필요한 지역의 지적도를 SHP로 다운로드</li>
                    <li>압축을 풀고 아래 업로드 방법으로 올리기</li>
                  </ul>
                </li>
                <li className="space-y-3">
                  <h2 id="setup_contour" className={SUB_HEADING}>
                    고도(등고선)
                  </h2>
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">시스템 연계로 가져오기</h3>
                    <p>
                      개발자 메뉴 &gt; 시스템 연계 &gt; GNMS &gt; 등고선에서 시군구 경계로 잘라 파일을
                      받는다. 시군구 경계가 없으면 받을 수 없다. 파일을 받지 못하면 아래 수작업
                      가져오기로 받는다.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">수작업 가져오기</h3>
                    <ul className={STEP_LIST}>
                      <li>브이월드 &gt; 공간정보 다운로드 &gt; 등고선(지도-고도) 다운로드</li>
                      <li>필요 지역 대해 다운로드</li>
                      <li>
                        Qgis 열어서{' '}
                        <strong>레이어를 합치기(용량 문제로 브이월드가 레이어를 쪼개서 제공함)</strong>
                        <ul className="mt-1 list-[lower-alpha] pl-5">
                          <li>벡터 &gt; 데이터 관리 도구 &gt;벡터 레이어 병합</li>
                          <li>공간처리&gt; 툴박스 &gt; 중복 도형 삭제</li>
                        </ul>
                      </li>
                      <li>
                        Qgis에 현재 프로젝트 행정경계 레이어 추가
                        <ul className="mt-1 list-[lower-alpha] space-y-2 pl-5">
                          <li>
                            행정경계 없으면 아래에서 찾아서 레이어 추가
                            <div className="mt-1">
                              <CodeBlock>{`\\\\192.168.120.15\\ftp_농관원\\2026년 수급자료\\01 행정경계\\20260424 행정경계 통합 12차 (GTMM50, ~20260325까지 보완)`}</CodeBlock>
                            </div>
                          </li>
                          <li>전국 단위라서 필터(BJCD 입력해서 레이어 필터링)</li>
                        </ul>
                      </li>
                      <li>
                        Qgis &gt; 벡터 &gt; 지리정보처리도구 &gt; 잘라내기
                        <ul className="mt-1 list-[lower-alpha] pl-5">
                          <li>잘라내기 안하고 도 단위로 자르면 용량 문제로 내보내기가 안됨</li>
                        </ul>
                      </li>
                      <li>
                        layer, path 필드 삭제: 레이어 우클릭 &gt; 속성 테이블 &gt; 상단 연필(편집 모드) &gt;
                        필드 속성 삭제 &gt; 저장
                      </li>
                    </ul>
                  </div>
                </li>
                <li className="space-y-3">
                  <h2 id="setup_upload" className={SUB_HEADING}>
                    업로드
                  </h2>
                  <p>
                    준비한 파일은 개발자 메뉴 &gt; 레이어 관리 &gt; SHP 업로드에서 아래 레이어로 올린다.
                  </p>
                  <ul className={STEP_LIST}>
                    <li>
                      행정경계: 시군구 <InlineCode>sgg</InlineCode>, 읍면동 <InlineCode>emd</InlineCode>
                      , 리 <InlineCode>ri</InlineCode>
                    </li>
                    <li>도엽, 도로·건물: 위에 적힌 레이어명 그대로</li>
                    <li>
                      지적도: <InlineCode>jijuk</InlineCode>
                    </li>
                    <li>
                      고도: <InlineCode>elevation</InlineCode>
                    </li>
                  </ul>
                </li>
              </ul>
            </section>

            <section id="indexSlide" className="scroll-mt-4 space-y-3">
              <h1 className="text-xl font-semibold">INDEX 슬라이드</h1>
              <ul className={SUB_LIST}>
                <li className="space-y-3">
                  <h2 id="indexSlide_text" className={SUB_HEADING}>
                    문구 수정
                  </h2>
                  <p>
                    INDEX 화면 슬라이드 제목·설명은{' '}
                    <InlineCode>src/config/indexSliderSlides.json</InlineCode>을 수정하면 된다.
                  </p>
                  <ul className={STEP_LIST}>
                    <li>
                      프로젝트 이름과 같은 키가 있으면 그 문구를 쓴다. 없으면{' '}
                      <InlineCode>default</InlineCode>를 쓴다.
                    </li>
                    <li>
                      <InlineCode>title</InlineCode>은 제목, <InlineCode>content</InlineCode>는 설명이다.
                    </li>
                  </ul>
                </li>
                <li className="space-y-3">
                  <h2 id="indexSlide_image" className={SUB_HEADING}>
                    이미지 수정
                  </h2>
                  <p>
                    슬라이드 이미지는 <InlineCode>public/image/indexImage</InlineCode> 폴더에 둔다.
                  </p>
                  <ul className={STEP_LIST}>
                    <li>
                      파일명은 프로젝트명과 번호로 구성. 예:{' '}
                      <InlineCode>odor_ph_01.jpg</InlineCode> ~ <InlineCode>odor_ph_04.jpg</InlineCode>
                    </li>
                    
                  </ul>
                </li>
              </ul>
            </section>

            <section id="logo" className="scroll-mt-4 space-y-3">
              <h1 className="text-xl font-semibold">파비콘 및 로고</h1>
              <ul className={SUB_LIST}>
                <li className="space-y-3">
                  <h2 id="logo_favicon" className={SUB_HEADING}>
                    파비콘
                  </h2>
                  <p>
                    브라우저 탭 아이콘이다. <InlineCode>public/favicon.ico</InlineCode> 파일을 두면
                    된다.
                  </p>
                  <ul className={STEP_LIST}>
                    <li>
                      파일명은 프로젝트명 뒤에 <InlineCode>_favicon</InlineCode>를 붙인다. 예:{' '}
                      <InlineCode>odor_ph_favicon.ico</InlineCode>
                    </li>
                  </ul>
                </li>
                <li className="space-y-3">
                  <h2 id="logo_mark" className={SUB_HEADING}>
                    로고
                  </h2>
                  <p>
                    화면 헤더 등에 쓰는 로고다. <InlineCode>public/image/logo</InlineCode> 폴더에
                    두면 된다.
                  </p>
                  <ul className={STEP_LIST}>
                    <li>
                      파일명은 프로젝트명 뒤에 <InlineCode>_logo</InlineCode>를 붙인다. 예:{' '}
                      <InlineCode>odor_ph_logo.svg</InlineCode>
                    </li>
                  </ul>
                </li>
              </ul>
            </section>
          </article>
        </div>
      </main>
    </div>
  );
}
