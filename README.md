# Context GEO

한국 초기 SaaS가 AI 답변에서 **발견·추천되는 빈도**를 재고, 고칠 점을 알려주는 서비스 (개발 중).

- 측정: Claude API + 웹 검색, 카테고리당 5질문 × 4회 = 20응답/주, 빈도 + Wilson 95% 범위 (순위 없음, "API 기준")
- 점수: 서류 10 · 발견도 30 · 추천도 20 · 정확도 25 · 인용도 15, 질문 단위 부트스트랩 오차
- 스택: React + TypeScript, Cloudflare Workers / Workflows / D1 / Durable Objects

- AI 비서 점검(`/ready`): 상품·요금 페이지가 글자로 읽히는지 규칙으로 확인하고, 비서별 입구를 출처·확인 날짜와 함께 보여준다. AI 호출 없음, 점수와 무관. 입구 표는 `packages/core/src/entrances.ts`에서 고친다.

## 개발
```
pnpm install
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```
테스트는 LLM을 가짜로 돌려 API 비용이 들지 않는다.

## 배포 전 사람이 할 일
1. `wrangler d1 create context-geo` → `apps/worker/wrangler.jsonc`의 `database_id` 교체 → `wrangler d1 migrations apply context-geo --remote`
2. Secrets: `wrangler secret put GEO_CLAUDE_KEY` (Console의 GEO 전용 워크스페이스 키, 지출 한도 $10, auto-reload 끔), `TURNSTILE_SECRET`, `ADMIN_TOKEN`, `HASH_SALT`
   - 선택: `wrangler secret put GEO_OPENAI_KEY` (OpenAI 충전 크레딧 키, Auto recharge 끔). 있으면 격주로 같은 업종 질문을 ChatGPT API로도 재서 결과 화면 '다른 AI' 표에 보여준다. 점수에는 안 들어감. 예산은 `OPENAI_DAILY_CAP_USD`/`OPENAI_MONTHLY_CAP_USD`(기본 $0.5/$2)로 따로.
3. 카테고리·질문 승인 후 `seeds/`의 SQL 적용

API 키는 Claude Code나 로컬 셸 환경 변수에 넣지 않는다.

## 로컬 화면 확인 (AI 호출 없음)

```bash
pnpm --filter web build
cd apps/worker
npx wrangler d1 migrations apply context-geo --local
node ../../scripts/dev-seed.mjs > /tmp/seed.sql && npx wrangler d1 execute context-geo --local --file /tmp/seed.sql
npx wrangler dev --local --var TURNSTILE_SECRET:<Turnstile 테스트 비밀값> --var ADMIN_TOKEN:<20자 이상 아무 값> --var HASH_SALT:dev
curl -X POST localhost:8787/api/admin/rescore -H "authorization: Bearer <위 값>" -H "content-type: application/json" -d '{"categorySlug":"ai-meeting-notes"}'
```

가상 데이터(`*.example.com`)만 쓴다. 시드는 측정 사양 v4.0 모양이다: 업종 답변 10×2(검색어·검색 결과 포함, 잘린 답변 1개), 지난주 측정, 이름 질문 결과 2곳(`samplenote`, 업종 없는 `solo`). 화면: `/c/samplenote.example.com`, `/c/solo.example.com`. 웹을 다시 빌드하면 wrangler도 다시 켜야 새 JS가 나온다. `GEO_CLAUDE_KEY`가 없으므로 측정 요청은 실패하고 과금되지 않는다.
Turnstile 비밀값은 Cloudflare가 문서에 공개한 테스트용 값을 넣는다 (값은 Cloudflare Turnstile 문서 "Testing"에서 확인). 사이트 키가 없으면 화면에 확인 상자 대신 안내 문구가 나온다.
