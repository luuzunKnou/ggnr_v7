'use client'

import { WtlAiAgentShell } from '../../wtlAdmin/aiAgent/WtlAiAgentShell'
import { SWL_AI_FALLBACK, SWL_AI_REPORTS, SWL_AI_SAMPLES } from './swlAiAgentSamples'

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
}

/** 하수행정 AI Agent — 상수 AI Agent 화면에 하수 예시만 바꿔 넣음 */
export function SwlAiAgentShell(props: Props) {
  return (
    <WtlAiAgentShell
      {...props}
      samples={SWL_AI_SAMPLES}
      fallbackAnswer={SWL_AI_FALLBACK}
      placeholder="하수도 업무를 물어보세요"
      reports={SWL_AI_REPORTS}
    />
  )
}
