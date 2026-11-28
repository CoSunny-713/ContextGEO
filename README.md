# Context GEO

한국 초기 SaaS가 AI 답변에서 **발견·추천되는 빈도**를 재고, 고칠 점을 알려주는 서비스 (개발 중).

- 측정: Claude API + 웹 검색, 카테고리당 5질문 × 4회 = 20응답/주, 빈도 + Wilson 95% 범위 (순위 없음, "API 기준")
- 점수: 서류 10 · 발견도 30 · 추천도 20 · 정확도 25 · 인용도 15, 질문 단위 부트스트랩 오차
- 스택: React + TypeScript, Cloudflare Workers / Workflows / D1 / Durable Objects

## 개발
```
pnpm install
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```
테스트는 LLM을 가짜로 돌려 API 비용이 들지 않는다.

## 배포 전 사람이 할 일
1. `wrangler d1 create context-geo` → `apps/worker/wrangler.jsonc`의 `database_id` 교체 → `wrangler d1 migrations apply context-geo --remote`
2. Secrets: `wrangler secret put GEO_CLAUDE_KEY` (Console의 GEO 전용 워크스페이스 키, 지출 한도 $10, auto-reload 끔), `TURNSTILE_SECRET`, `ADMIN_TOKEN`, `HASH_SALT`
3. 카테고리·질문 승인 후 `seeds/`의 SQL 적용

API 키는 Claude Code나 로컬 셸 환경 변수에 넣지 않는다.
