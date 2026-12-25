# Context GEO — 작업 규칙

## 목표
한국 초기 SaaS가 AI에게 발견·추천되는지 재고(빈도 + 오차 범위), 직급 카드로 보여주고, 매주 자동 재측정한다.

## 구조
- `packages/core` — 점수·Wilson·부트스트랩·직급·문턱·질문 tier 설정·판정 재검증 (순수 함수)
- `apps/worker` — Cloudflare Worker (Hono API) + D1 + Durable Object(예산 카운터) + Workflows(측정)
- `apps/web` — React + Vite (CSR). Worker static assets로 같은 도메인에서 서빙
- 기획 원본: 프로젝트 공유 폴더 `planning/` (측정 사양의 유일한 기준은 판정기준 v4 `Context_GEO_판정기준_v4_진단중심_2026-11-29.md`)

## 절대 규칙
1. 비밀값을 코드·커밋·로그·PR·채팅에 쓰지 않는다. **`ANTHROPIC_API_KEY` 환경 변수를 만들거나 요구하지 않는다** (Claude Code가 구독 대신 API로 과금됨). 서비스 키는 Cloudflare Secret `GEO_CLAUDE_KEY`에만.
2. 테스트에서 실제 Claude API를 호출하지 않는다 (`apps/worker/test/fakes.ts`의 FakeLlm 사용).
3. 테스트를 건너뛰거나 지우거나 약화해서 녹색을 만들지 않는다.
4. AI 출력은 텍스트로만 렌더링. 링크는 citation의 https URL만. 판정은 zod 스키마 + 원문 재검증. 점수는 코드로만.
5. 서류 전형 HTML을 LLM에 넣지 않는다.
6. SQL은 바인딩(`?`)만 (`pnpm lint`가 검사).
7. 순위 숫자를 표시하지 않는다. 빈도 + 표본 수 + 범위, "API 기준" 라벨.
8. 측정 사양(`packages/core/src/spec.ts`)을 바꾸면 `SPEC_VERSION`을 올린다.
9. 질문 단계(사다리)는 `tiers.ts` 설정으로만 바꾼다. 엔진에 tier를 하드코딩하지 않는다.
10. 사실(가격·정책·한도)을 코드에 쓸 때 출처를 `docs/DECISIONS.md`에 남긴다. 모르면 "미확인".
11. 사용자가 보는 화면은 휴대폰 한 화면(390x844)에서 결론과 다음 행동 하나가 보여야 한다. 나머지는 접는다. PR 전에 휴대폰 화면을 찍어 길이를 확인한다 (사용자 12-09, 12-25).

## 명령
pnpm lint / pnpm typecheck / pnpm test / pnpm build
