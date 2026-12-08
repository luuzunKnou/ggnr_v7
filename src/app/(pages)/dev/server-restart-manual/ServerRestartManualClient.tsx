'use client';

import { InlineCode } from '../install-manual/InlineCode';
import { ManualImage } from '../install-manual/ManualImage';

const SECTIONS = [
  { id: 'check_service', label: '서비스 등록 여부 확인' },
  { id: 'when_registered', label: '서비스가 등록되어 있을 경우' },
  { id: 'when_unregistered', label: '서비스가 등록되지 않은 경우' },
] as const;

const STEP_LIST = 'list-decimal space-y-3 pl-5';

export function ServerRestartManualClient() {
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
          {SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              title={sec.label}
              onClick={() => scrollToSection(sec.id)}
              className="block w-full cursor-pointer rounded-sm py-1 pr-1 pl-2.5 text-left text-xs font-medium leading-snug text-foreground hover:bg-primary/5 hover:text-primary"
            >
              {sec.label}
            </button>
          ))}
        </nav>
      </aside>

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <article
            className="px-12 w-full text-xs leading-relaxed"
            style={{ display: 'flex', flexDirection: 'column', gap: 64 }}
          >
            <header className="scroll-mt-4 space-y-2">
              <h1 className="text-xl font-semibold">V7 자체 구동 확인</h1>
              <p>
                v7 배포 이후 서버가 정지됐을 경우 확인해야 할 목록을 정리한 매뉴얼입니다.
              </p>
            </header>

            <section id="check_service" className="scroll-mt-4 space-y-3">
              <h1 className="text-xl font-semibold">서비스 등록 여부 확인</h1>
              <ol className={STEP_LIST}>
                <li>
                  <p>서비스 목록 열기</p>
                  <ul className="mt-1 list-[lower-alpha] space-y-2 pl-5">
                    <li>
                      방법1: <InlineCode>WIN+R</InlineCode>을 열어{' '}
                      <InlineCode>services.msc</InlineCode> 입력 후 실행
                    </li>
                    <li>
                      방법2: 검색에서 <strong>서비스</strong> 입력 후 선택
                    </li>
                  </ul>
                </li>
                <li>
                  <p>
                    <InlineCode>GGNR_V7</InlineCode>이 등록되어 있는지 확인
                  </p>
                  <ManualImage
                    src="/image/manual_image/server_restart_service_1.png"
                    alt="서비스 목록에서 GGNR_V7 확인"
                  />
                </li>
              </ol>
            </section>

            <section id="when_registered" className="scroll-mt-4 space-y-3">
              <h1 className="text-xl font-semibold">서비스가 등록되어 있을 경우</h1>
              <ol className={STEP_LIST}>
                <li>
                  <strong>정지</strong> 상태일 경우 <strong>구동</strong>시켜 주세요.
                </li>
                <li>
                  실행 로그를 확인하기 위해 현재 소스가 배포된 폴더에서{' '}
                  <InlineCode>00_open_ggnr_logs.bat</InlineCode>을 실행해 주세요.
                </li>
                <li>
                  로그 cmd 창이 2개(<InlineCode>ggnr_v7</InlineCode>,{' '}
                  <InlineCode>geoserver</InlineCode>)가 열리고, 확인했을 때 가동이
                  진행되고 있다면 정상 가동이 완료된 상태입니다.
                </li>
              </ol>
            </section>

            <section id="when_unregistered" className="scroll-mt-4 space-y-3">
              <h1 className="text-xl font-semibold">
                서비스가 등록되지 않은 경우(미등록 상태로 사용할 경우)
              </h1>
              <ol className={STEP_LIST}>
                <li>
                  서비스 등록이 필요하다면{' '}
                  <InlineCode>00_nssm_install_ggnr.bat</InlineCode>을 구동해 필요 정보를
                  입력해 주세요.
                </li>
                <li>
                  <p>
                    서비스 등록 없이 가동만 하려면 <InlineCode>ggnr_start.bat</InlineCode>
                    만 실행하고, 열린 cmd에 <InlineCode>✓ Ready in ~</InlineCode> 문구가
                    뜨길 기다리세요.
                  </p>
                  <p className="mt-2">
                    문구가 나왔고 geoserver cmd까지 총 2개의 cmd가 열려 있다면 정상 가동이
                    된 상태입니다.
                  </p>
                  <ManualImage
                    src="/image/manual_image/server_restart_cmd_1.png"
                    alt="정상 구동 CMD 예시"
                  />
                </li>
              </ol>
            </section>
          </article>
        </div>
      </main>
    </div>
  );
}
