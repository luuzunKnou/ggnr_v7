# swlMock (보관용, 사용 안 함)

하수행정 시안 단계에서 쓰던 목업과 자산 JSON(`swlAssetData.json`)을 그대로 보관한 폴더.

- 앱 코드는 이 폴더를 import·참조하지 않는다. tsconfig `exclude`, eslint `globalIgnores` 에 이 폴더와 `SwlMockNetworkOverlay.tsx` 가 들어 있어 빌드·검사 대상도 아니다.
- 실제 화면은 DB(`layer.swl_eqp_*`, `swl_ast_*`, `swl_diag_*`)를 쓴다. 적재 스크립트는 `scripts/swl-asset/`.
- `swlAssetData.json` 은 기술진단 적재 스크립트(`scripts/swl-asset/load_swl_diag.py`)가 한 번 읽은 원본이다.
- 목업을 되살리려면 이 파일들을 tsconfig·eslint 제외 항목을 빼고 `api.ts` 분기를 복구해야 한다 (git 이력 참고).
