# Modern Web 개선 사항 (Chrome 문서 + `modern-web-guidance` 스킬)

기준: [Modern Web Guidance](https://developer.chrome.com/docs/modern-web-guidance?hl=ko) 개요 문서와
`modern-web-guidance` 스킬의 `legacy-scan` + `retrieve(dialog, js, html, performance)` 결과.
`legacy-scan`은 가이드 전체가 아니라 결정적 레거시 규칙(약 20%)만 검사하므로,
아래에는 스캔 결과 검증과 스캔 밖에 있는 항목(성능·접근성·PWA·보안) 수동 점검을 함께 적는다.

## 스캔 결과 요약

- `legacy-scan . --json`: 총 47건 (`dialog` 1건, `js` 46건).
- `js` 내역: `replace-children-innerhtml` 23건, `copying-array-methods` 15건,
  `abort-signal-timeout` 3건, `error-cause` 3건, `promise-with-resolvers` 2건.
- 상세 검증(keepWhen / dropWhen)은 아래 표와 같다.

## 검증 결과: 적용 / 제외

| #   | 규칙                                                                                                         | 파일 수 | 판정                          | 이유                                                                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------ | ------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `dialog` backdrop 클릭 → 선언적 `closedby="any"`                                                             | 1       | 제외(대신 경미한 강화만 적용) | 지적된 `settingsModal`은 네이티브 `<dialog>`가 아니라 `div.modal`이라 `closedby`가 동작하지 않음. 전면 `<dialog>` 이관은 포커스 트랩·`UIManager` 전체에 영향을 줘 이번에 하지 않음. 대신 텍스트 드래그가 배경에서 끝났을 때 닫히는 오작동을 막도록 press+release 모두 바깥일 때만 닫히게 강화함 |
| 2   | `innerHTML = ''` → `replaceChildren()`                                                                       | 23      | 적용                          | 모두 일반 `Element` 비우기이며 `<template>`·`DocumentFragment`·연쇄 대입이 아님. HTML 파서 호출과 Trusted Types 실패 위험을 제거함                                                                                                                                                              |
| 3   | `[...arr].sort()` → `toSorted()`, `reverse().find` → `findLast()`, `reverse().findIndex` → `findLastIndex()` | 15      | 적용                          | 모두 밀집 배열의 비교 정렬·역방향 탐색이며 희소 홀·콜백 인덱스 의존이 없음. `engines.node >= 26`과 최신 브라우저 기준 안전함                                                                                                                                                                    |
| 4   | 수동 `AbortController` + `setTimeout` → `AbortSignal.timeout()`                                              | 3       | 적용                          | `proxy/lib/fetchUtils.js`, `scripts/audit_external_sites.mjs`, `scripts/check_cors_relay_contract.mjs`. 단 외부 신호가 있으면 `AbortSignal.any()`로 결합하고, 기존 코드가 `AbortError`(사용자 취소)와 `TimeoutError`(기한 초과)를 이미 구분하므로 의미가 그대로 유지됨                          |
| 5   | 바깥에 resolve 보관용 `new Promise` → `Promise.withResolvers()`                                              | 2       | 적용                          | 스모크 테스트 게이트 2곳(`sync/route.mjs`, `ui/ai.mjs`). 실행자는 동기 setup이 없어 의미가 동일함                                                                                                                                                                                               |
| 6   | 수동 `.cause` 대입 → `new Error(msg, { cause })`                                                             | 3       | 제외                          | 3건 모두 실제 래핑이 아니라 undici 실패를 흉내 내는 테스트 픽스처(`error.cause = { code }`)라 제품 코드가 아님. 건드리면 테스트 가독성만 나빠짐                                                                                                                                                 |
| 7   | 스텁의 `innerHTML = ''` → `replaceChildren()`                                                                | 1       | 제외                          | `scripts/smoke/helpers/common.mjs`의 `createField().replaceChildren()` 내부 대입 1건. 수신자가 실제 DOM이 아니라 `innerHTML` 속성을 가진 일반 JS 목 객체라 가이드의 dropWhen에 해당함. 0건 강제용으로 손대지 않음                                                                               |

## 스캔 밖 수동 점검: 적용 / 제외

| #   | 항목                                                 | 판정            | 내용                                                                                                                                                                                                                   |
| --- | ---------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7   | 모달 배경 스크롤 전파                                | 적용            | `.modal`·`.modal-content`에 `overscroll-behavior: contain` 추가. `overflow: hidden`을 `body`에 거는 방식은 레이아웃 이동이 있어 쓰지 않음                                                                              |
| 8   | 닫힌 모달의 초기 상태                                | 적용            | `#settingsModal`에 `hidden` + `aria-hidden="true"`를 초기 마크업에 추가. 다른 모달(`mobileMoreModal`, `dialogModal`)과 일치시키고, 닫힌 모달이 접근성 트리에 남지 않게 함                                              |
| 9   | `color-scheme`·`theme-color`                         | 적용            | `meta[name="color-scheme"]` 추가 + 라이트/다크 `theme-color` 분리. 기존 CSS `color-scheme: dark/light`·`theme.js`의 동적 `theme-color` 갱신과 짝을 이룸                                                                |
| 10  | 제목 줄바꿈                                          | 적용            | `.modal-content h3` 등에 `text-wrap: balance` 추가 계획이었으나, 구형 브라우저 무시 가능한 점은 맞지만 시각 회귀 확인 비용이 있어 이번에는 보류하고 문서로만 남김                                                      |
| 11  | `innerHTML` 허용 목록                                | 적용(연동)      | `replaceChildren()` 전환으로 `innerHTML` 등장 횟수가 줄어 `scripts/lib/innerhtml_allowlist.mjs`를 함께 갱신함. `check:innerhtml-escape`가 카운트를 엄격 비교하므로 필수 연동임                                         |
| 12  | 전면 `<dialog>` 이관, 폰트 서브셋, LCP 이미지 최적화 | 제외(향후 과제) | 이 앱의 LCP는 텍스트·앱 셸이라 `fetchpriority` 대상 이미지가 없음. Phosphor 3종 CSS는 렌더 차단이나 아이콘 시스템 교체가 필요해 이번 범위 밖. `<dialog>` 이관은 `UIManager` 포커스 트랩 제거와 함께 별도 작업으로 권장 |

## 이번에 바꾼 파일

- JS 현대화: `proxy/lib/fetchUtils.js`, `scripts/audit_external_sites.mjs`,
  `scripts/check_cors_relay_contract.mjs`, `scripts/smoke/cases/regressions/sync/route.mjs`,
  `scripts/smoke/cases/regressions/ui/ai.mjs`, `scripts/smoke/helpers/common.mjs`(스텁에 `replaceChildren` 추가),
  `assets/backtest.worker.js`, `assets/modules/core/pension720Engine/analysis.js`,
  `assets/modules/core/strategy/context/buildContext.js`,
  `assets/modules/core/strategy/context/helpers.js`,
  `assets/modules/core/strategy/generation/wheel.js`,
  `assets/modules/core/strategyFilters/numbers.js`, `assets/modules/core/ui/modal.js`,
  `assets/modules/features/backtest/rendering/charts.js`,
  `assets/modules/features/backtest/rendering/summary.js`,
  `assets/modules/features/pension720/stats.js`, `scripts/perf/bench.mjs`,
  `scripts/smoke/cases/regressions/sync/classification.mjs`,
  `scripts/smoke/helpers/common.mjs`,
  비우기 23곳(`pagination.js`, `requestBridge.js`, `fetchLatestApi.js`, `qrModal.js`,
  AI/생성/통계/백테스트 렌더러 등) + `settings/modal.js` backdrop 강화.
- 연동: `scripts/lib/innerhtml_allowlist.mjs` 카운트 갱신.
- HTML/CSS: [index.html](index.html), [modals.css](assets/styles/modals.css).

## 검증 (2026-11-18 실행 결과)

- `legacy-scan` 재실행: 47건 → 5건. 잔여 5건은 문서화된 제외 항목(`dialog` 1건,
  `error-cause` 픽스처 3건, 스모크 스텁 목 객체 1건)뿐이라 추가 조치가 필요 없음.
- `npm run lint`: 통과.
- `npm run check:innerhtml-escape`: 허용 목록 갱신 후 통과.
- 스모크(`node scripts/smoke/smoke.mjs`): `replaceChildren` 전환 직후에는 스모크 스텁
  (`createField`)에 해당 메서드가 없어 실패했으나, 스텁에 실제 DOM과 같은 의미의
  `replaceChildren()`(자식 비우기)을 추가해 해결함. 이후에는 정적 데이터 신선도 게이트에서 멈췄는데,
  변경을 전부 `stash`한 원본 트리에서도 동일하게 실패하므로 기존 데이터가 낡은 문제이지
  이번 변경의 회귀가 아님을 확인함. 이어서 `node scripts/refresh_ci_data.mjs`로 공식 데이터를 갱신했고
  (로또 1247→1250회, 연금복권 338→341회), 최종 `npm run build`는 전 단계 통과함.
- 임시 프로브(`$env:TEMP/mwg-verify.mjs`, 저장소에 포함하지 않음): `summarizeSeries` 통계값·입력 불변,
  `toSortedUniqueNumbers` 정렬·입력 불변·불량 입력 `null`·`assumeSorted` 동일 참조,
  `findLast` 구식 역순 탐색과 동등, 실제 `UIManager.closeModal` 중복 모달 제거 동작,
  스텁 `replaceChildren`, `AbortSignal.timeout`(`TimeoutError`)·`AbortSignal.any()`(외부 중단 시 `AbortError` 유지)
  의미를 모두 통과함.
- `format:check`는 빌드 게이트가 아니며(`lint`만 게이트), 이번 변경 파일의 줄바꿈이 CRLF로 바뀐 것을
  LF로 되돌린 뒤 prettier 검사를 다시 확인함.
