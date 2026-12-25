# 결정 기록

표기: [결정] 사용자 · [제안] Claude가 정함, 바꿀 수 있음 · [가정] 실측 전 값 · [미확인]

## 2026-11-28 MVP 백엔드

| 항목 | 값 | 근거 |
| --- | --- | --- |
| 측정 모델 | `claude-haiku-5-5`, effort low, 시스템 프롬프트 없음, max_tokens 2000 | [결정] Haiku급 고정. 파일럿(pilot-2026-11-28)과 같은 조건으로 맞춤 |
| 웹 검색 도구 | `web_search_20250305`, max_uses 1, user_location KR/Asia/Seoul | ~~Haiku 5.5는 `web_search_20260209` 지원 목록에 없음~~ → 2026-12-08 공식 문서로 정정, 아래 2026-12-08 항목 |
| 단가 | 입력 $0.10/M, 출력 $0.50/M (프롬프트 100K 이하), 검색 $10/1,000회 | 같은 스킬 문서 가격표. [가정] 실측 후 Console 사용 내역과 대조 |
| 카테고리 측정 | ~~5질문 × 4회~~ → 10질문 × 2회 = 20응답, 주 1회 시작(일 18시 UTC = 월 03시 KST) 후 7일 분산 | [결정] 판정기준 v4 1장 (2026-11-29) |
| 브랜드 질문 | **등록 시 1회(정답 첫 입력 시) + 소유자 요청(주 1회 한도)**. 주간 자동 재측정 없음 | 비용 버그 수정: v3의 "100곳 × 3 × 4.33 ≈ $1.4/월"은 실제 ≈ $14.3/월. 테스트 `tiers-cost.test.ts`에 재현 |
| 3단 사다리 | 기본 꺼짐. `DEFAULT_TIER_PLAN.tiers.usecase`를 켜면 동작 | [제안] 파일럿 결과 후 확정 |
| 예산 상한 | 일 $1, 월 $9 (Console 워크스페이스 한도 $10이 최종 방어선) | [제안] 실측 후 조정 (P2-5) |
| 예약액 | 질문 1회 ≈ $0.016, 판정 1회 ≈ $0.0025. 10분 넘게 정산 안 된 예약은 사용으로 간주 | [제안] 보수적 |
| 정확도 보류 | ~~소유 확인 전이거나 판정 가능한 주장 3개 미만 → 나머지 75점을 100점으로 환산 + "정확도 미확인" 표시~~ → 2026-11-29 정확도 총점 제외로 대체 | [결정] 2026-11-28 사용자 |
| 소유 확인 수단 | 같은 도메인 이메일 매직 링크 **또는** 사이트 토큰(meta 태그 / `/.well-known/contextgeo-verification.txt`, 7일 유효, 1회용) | [제안] 1인 창업자는 회사 도메인 메일이 없는 경우가 많음. Search Console의 HTML 태그·파일 확인과 같은 방식 |
| 만점 기준 보정 | `ScoringConfig`를 측정 사양과 분리. 대조군 실측 비율의 상위 분위(0.9, 하한 15%)로 fullAt 설정 → `pnpm calibrate:pilot` | 판정기준 v2 2-2 "첫 측정 상위 회사 값을 보고 정해 분기 동안 고정" |
| 발견도·인용도 판정 | LLM 없이 코드로: 이름·별칭 문자열 매칭, citation 도메인 | 판정 모델 비용·환각 제거 |
| 추천도 판정 | 응답당 1회 LLM 판정(공유), 원문에 없는 이름은 버림 | 판정기준 v3 2장 |
| 판정 실행 | 동기 호출 (Batch 미사용) | [제안] 주 80회 수준이라 Batch 할인(50%) 효과가 작고 Workflow가 단순해짐 |
| 서류 3~5번 | 정규식 휴리스틱 (글자 존재 여부만) | [제안] 품질 판단 아님을 화면에 표시해야 함 |
| 서류 6번 | 카테고리 측정 인용(제목·인용문)에 회사가 나오면 통과, 데이터 없으면 "확인 불가" | [제안] |
| 메일 발송 | 미정 (H7). 설정 전엔 등록 API가 503 | — |
| 런타임 라이선스 | MIT, Apache-2.0, Unlicense(fast-sha256) | `scripts/check-licenses.mjs` |

## 2026-11-29 결과 화면 v3 (공유·실질 도움)
- 사용자 피드백: slop은 줄었지만 매력 부족 → 결과를 콘텐츠처럼 공유하고 싶게, 실제 개선 지점을 찾아주게. 배포 보류.
- 새 화면 요소는 전부 기존 측정값의 셈: 우리 대신 추천된 이름(재검증된 추천 목록), AI가 인용한 사이트(응답당 1회), 우리 이름이 나온 실제 문장. 순위 숫자는 쓰지 않는다.
- 할 일의 근거 강도·출처 (planning/0퍼센트리스크 문서 3장에서 가져옴, 이 PR에서 재확인하지 않음):
  - 크롤링: Brave 검색 크롤러 도움말 https://safe.search.brave.com/help/brave-search-crawler (A, 규칙)
  - 사실 정리 페이지: Seer Interactive 2026-11-10 https://www.seerinteractive.com/insights/llms.txt-vs-ai-info-page (B, 통제군 없음)
  - 외부 언급: Ahrefs 2025-05-26 https://ahrefs.com/blog/ai-overview-brand-correlation/ (A, 상관·Google AI Overviews 대상)
  - 인용구·통계·출처: GEO 논문 arXiv 2311.09735 (A, 시뮬레이션, 이미 검색에 잡힌 페이지 기준) → AI 답변에 아직 없는 회사에는 뒤로 보냄
- 3단 사다리는 화면에 "단계"로만 표시. 용도 칸은 tiers.ts에서 꺼져 있어 "준비 중". 점수 방식은 v3 그대로 (사다리 배점은 파일럿 후 결정).
- 링크 미리보기: /c/:domain은 Worker가 index.html에 회사별 og 문구를 넣는다. 소유 확인 전엔 이름 대신 도메인. 이미지는 일반 문구 정적 og.png (회사별 이미지는 workers-og 등 WASM 번들 필요해 보류).

## 2026-11-29 정확도를 총점에서 제외 (배점 s2)
- [결정] 사용자: 정확도 25점을 총점에서 빼고 "AI가 틀리게 말한 것 N건"으로 따로 표시. 근거는 planning/측정엔진 레드팀 2-6 (정답을 회사가 직접 정해 100%를 만들 수 있음, 등장 0번이어도 기본기+정확도로 대리 35점 도달, 소유 확인 후 총점이 떨어질 수 있음).
- [제안] 나머지 배점 기본기 13 · 발견도 40 · 추천도 27 · 인용도 20 = 100. 이전 비율 10:30:20:15를 정수로 반올림해, 기존 "75점 → 100점 환산" 결과와 지표별 0.4점 이내.
- 판정기준 v3 2장·3-4 예시를 같은 값으로 고침. 측정 사양(spec.ts)은 그대로라 SPEC_VERSION은 안 바꿈, 배점 버전만 s1 → s2.


## 2026-11-29 진단 중심 v4 (측정 사양 v4.0, 배점 s3)
- [결정] 사용자: 핵심은 GEO 진단(어디서 막혔나), 캐릭터는 부가. 엔진은 Claude만, 교체 가능하게. 질문 10×2, 주간 분산·첫 진단 즉시, 출력 4,000. 이름 질문은 업종 무관. 레드팀 필수 수정 6개. 기준 문서: planning/판정기준 v4.
- 검색 블록 저장: Claude API 응답의 `server_tool_use`(검색어)와 `web_search_tool_result`(결과 URL·제목, 오류 시 `error_code`). https만, 최대 30개. 이 형식은 기존 llm.ts가 이미 다루던 블록 이름 기준이며 이번에 공식 문서를 다시 열어보지 않음.
- [제안] 검색 없이 답한 답변은 표본에 포함(사용자가 보는 답). 잘림·검색 오류만 제외.
- [임시값] 반복 답변 상관(ICC) 하한 0.3. 근거 없는 가정, 파일럿에서 실측.
- [제안] 2음절 이하 한글 이름에 별도 규칙(도메인·영문 별칭 요구) 미도입. 경계·조사 규칙만.
- [제안] 이름 질문은 첫 소유 확인 직후 + 정답 첫 저장 시. 익명 첫 화면에서는 돌리지 않음(남용 방지).
- [미확인] Workflows `step.sleep` 최대 시간. 배포 전 확인.
- 배점 s3: 기본기 점수 항목 4개(13점, 항목당 3.25). 수치·외부 출처는 참고 항목.

## 2026-11-30 화면 숫자 기준 하나 + 결과 화면 안 소유 확인
- [제안, coordinator 권고·사용자 이의 없음] 진단·기준 줄을 점수와 같은 창(최근 rollingRuns회)으로. 측정 사양·배점은 그대로라 SPEC_VERSION 유지. 주별 개수는 근거 자료에만.
- [제안] 결과 화면에서 바로 소유 확인 → 이름 진단. 이름 질문은 여전히 소유 확인 뒤에만 실행(익명 비용 방지). 이메일 매직 링크는 메일 발송 설정(H7) 전엔 503이라 사이트 태그로 자동 전환.

## 2026-11-30 첫 방문 처방 + 다시 확인 (위 항목 일부 대체)
- [결정] 사용자: 진단은 이번 주 기준(고친 효과가 바로 보이게). 점수는 최근 합산 유지, 화면 기준 줄에 둘을 이름 붙여 나눔.
- [제안] 처방은 수집 데이터로만: 사이트 점검, 제목·h1, Claude 검색어 낱말 대조(흔한 말 제외 목록 `QUERY_STOPWORDS`), 이름 질문 틀린 문장, 검색 결과 외부 사이트. 효과가 추론이면 표시.
- [제안] 등록 전 "다시 확인": `/api/screen` `fresh: true`, 도메인당 시간 3회, AI 호출 0.
- [coordinator 권고] 이름 진단은 소유 확인을 마친 사람이 넣은 이름으로 (migration 0004).
- 메일: 발송 포트에 주간 결과(`sendWeeklyResult`) 추가, 결과 주소는 `PUBLIC_ORIGIN` 설정값. 업체·보내는 주소 미정이라 기본 구현은 '설정 안 됨'. 선택 동의는 미리 체크하지 않음(정보통신망법상 광고성 정보 수신 동의는 사전 체크 금지로 알고 있으나, 결과 메일이 광고성인지는 법률 확인 안 함).

## 2026-11-30 출시 전 리뷰 수정 (H1~H3, N2) + 무료 플랜 CPU
- 근거: 별도 스레드의 출시 전 코드·보안 리뷰. 사용자 요청으로 고침, 배포 없음.
- H1·N1: 확인 링크·사이트 코드에 요청한 사람이 고른 업종·결과 메일 동의도 저장(migration 0005). 첫 확인 때 회사 이름·별칭·업종·동의를 그 값으로 덮어씀. 사이트 방법은 메일 주소가 없으므로 동의 0으로 시작. "첫 확인"은 `UPDATE … WHERE verified_at IS NULL`이 바꾼 행 수로 판단(L2 동시 확인도 함께 해결).
- H2: 확인 전 회사는 이름 대신 도메인·도메인 앞부분으로만 대조(`domainIdentity`). 판정기준 v4 6장에 반영. 측정 사양(spec.ts)은 그대로라 SPEC_VERSION 유지.
- H3: ① 이름 질문 시작을 사이트(등록 도메인 근사, `siteKey`)당 주 3회로 제한. 키가 도메인이라 삭제·재등록·서브도메인으로 다시 열리지 않음. 정확도 다시 묻기 한도도 회사 id 대신 도메인 키(L3). ② 예산을 업종 질문(shared)과 회사별 질문(company)으로 나눔. company는 일·월 상한의 50%까지 [임시값, 추론: 업종 1개 주간 측정이 하루 질문 3개+판정 3개 수준]. ③ 하루 상한에 막히면 하루 쉬고 같은 질문부터 이어서(최대 3번). 월 상한이면 바로 멈춤.
- `siteKey`는 Public Suffix List가 아닌 근사(co.kr 등 2단계 목록). 목록에 없는 공용 접미사는 한 사이트로 묶여 한도를 같이 씀 [추론]. 공용 접미사 등록 차단(M1)은 이번 범위 밖.
- N2: `/api/screen` fresh의 도메인 한도를 Turnstile 통과 뒤에 셈.
- H4 [결정, 사용자: Cloudflare 무료 플랜으로 시작]: 점수 사양은 그대로 두고 계산만 줄임. ① 부트스트랩 반복에서 응답 배열을 다시 만들지 않고 질문 묶음별 개수만 더함(같은 난수·같은 계산 순서, 예전 계산과 값이 같은지 테스트로 비교). ② 문자 정규화 결과를 기억하고, 빈칸 줄이기 정규식을 같은 결과의 빠른 식으로. ③ 측정 Workflow의 재채점을 회사 하나 = step 하나로. ④ 익명 사이트 재확인은 점수 항목 결과가 바뀐 때만 재채점. 이 환경(Node) 측정: 답변 60개 회사 1곳 재채점 계산 7.4ms → 첫 회사 2.7ms, 같은 답변의 다음 회사 1.0ms. Workers 실측은 배포 전 스테이징에서 확인 필요 [미확인].

## 2026-12-01 출처 갭·경쟁사 등장률·변경 기록·처방 진행 + 파일럿 기준선 도구
- 근거: 설계 문서 "Context GEO 엔진 동등성·실제 개선 설계" (2026-12-01). 사용자: 엔진은 시장 도구와 비슷하게, 쓰면 실제로 나아지는 게 있어야 함. 배포 없음.
- 출처 갭: Peec AI의 Gap Analysis 정의("경쟁사는 언급하고 우리 브랜드는 언급하지 않는 출처")를 따름. 출처는 답변의 검색 결과·인용에서 2번 이상 잡힌 https 페이지, 측정 1회에 최대 20개. 계산은 `packages/core/src/gap.ts`(순수 함수), 서비스·파일럿이 같은 코드.
- [제안] 출처 페이지는 측정 뒤 step 하나에 한 장씩 읽고, robots.txt(`ContextGEO-Checker`)를 지키며, 본문은 저장하지 않고 글자로 나온 이름만 저장(`source_checks`). LLM에 넣지 않음. 못 읽은 페이지는 추정하지 않고 "못 읽음".
- [미확인] 출처 페이지 300KB 글자 추출이 무료 플랜 step당 CPU 10ms 안에 끝나는지. 배포 전 스테이징 실측 필요.
- [추론] 유형별 "들어가는 방법"(`HOW_TO_GET_IN`)은 일반론. 화면에 [추론] 표시.
- 경쟁사 등장률: 같은 답변·같은 규칙으로 센 횟수와 범위, 언급 점유율(Peec의 Share of Voice 개념). 순위 숫자는 쓰지 않음(절대 규칙 7). 경쟁사도 함께 오르면 우리 효과로 말하지 않는 대조군으로 씀.
- 변경 기록(`company_changes`)·처방 진행(`prescription_status`): 소유자만 쓰고, 리포트에는 날짜·종류만 공개(메모는 소유자만).
- 측정 사양(spec.ts)은 그대로라 SPEC_VERSION 유지. 업종 질문 틀 10개(`tools/pilot/templates.json`)는 아직 사양에 넣지 않음(사용자 승인 전).
- Claude 웹 검색이 Brave를 쓴다는 보도: TechCrunch 2025-03-21. 지금도 그런지는 [미확인].
- 파일럿 리포트의 AI 크롤러 이름(ClaudeBot, Claude-SearchBot, Claude-User, GPTBot, OAI-SearchBot, ChatGPT-User, PerplexityBot, Google-Extended)은 각 회사 공개 크롤러 문서 기준으로 알고 있으나 이번에 다시 열어보지 않음 [미확인].
- 파일럿 "올랐다" 기준: 같은 질문 수로 다시 쟀을 때 피셔 정확검정 단측 5% (답변 독립 가정). 기준선 0/20이면 5/20 이상. 같은 질문 반복의 상관 때문에 실제로는 조금 더 필요할 수 있음 [추론].
## 2026-12-08 기술 리서치 레드팀 (GEO_Technical_Research_2026-12-08 대조)
리서치 문서의 제안을 코드와 판정기준 v4에 대조해 꼭 필요한 것만 반영. 이미 있는 것(검색 단계·인용 분리 5단계 진단, "Claude API 기준" 표시, 처방 근거 등급, llms.txt·JSON-LD 미채점)은 그대로 둔다.

Claude 웹 검색 공식 문서 확인 (https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool, 2026-12-08 열람). 리서치 문서는 Claude를 다루지 않아 직접 확인함:
- 도구 버전 3개: `web_search_20250305`(기본), `web_search_20260209`(동적 필터링: 모델이 코드로 결과를 걸러서 받음, Claude 4.6 이후 모델), `web_search_20260318`(응답 포함 제어). 지원 모델 목록에 `claude-haiku-5-5` 있음. 따라서 "Haiku 5.5는 20260209 미지원"이라는 11-28 근거는 틀렸다.
- 그래도 기본형 유지 [제안]: 동적 필터링은 검색 결과를 코드 실행 안에서 거른 뒤 넘기므로 "검색 결과에 있었나" 관측의 뜻이 바뀐다. 파일럿 기준선과 같은 조건 유지.
- `max_uses`: 한 턴의 검색 횟수 상한. 넘으면 해당 `web_search_tool_result`가 `max_uses_exceeded` 오류. 실패한 검색도 횟수에 포함, 오류 난 검색은 과금 안 함. 문서 표현: "Single-fact queries typically use 1–3 searches; comparative or multientity research can use 10 or more."
- 결과가 0개인 검색은 오류가 아니라 빈 `content` 목록.
- 결과 필드: `url`, `title`, `page_age`, `encrypted_content`. 문서는 결과 순서가 순위라고 말하지 않음 → 반환 순서를 순위로 쓰지 않는다 (현재 코드도 순서를 점수에 쓰지 않음).
- 인용은 항상 켜져 있고, 최종 사용자에게 API 출력을 보여줄 때 원 출처 인용을 함께 보여야 함 → `AnswerText`가 이미 citation 링크를 같이 표시.
- 가격: 검색 1,000회당 $10 + 결과 토큰은 입력 토큰으로 과금 (기존 단가와 같음).

바꾼 것:
- 리포트 기준 문구에 검색 횟수 표시: "Claude API 기준 (웹 검색 답변당 최대 N회)". 이유: '검색 결과에 없음' 진단은 답변당 N회 검색 결과만 본 것이고, 위 문서상 비교형 질문은 보통 더 많이 검색한다. doppia 파일럿에서도 20개 중 8개가 두 번째 검색을 시도했다 (PR 8).
- 처방 근거 "GEO 논문"을 A → C. 리서치 6.1·13장: 대상 문서를 모델 입력에 미리 넣어 준 생성 단계 실험이라 실제 웹 검색 효과로 옮길 수 없다. 이 근거를 쓰는 처방(수치·외부 출처)은 원래 점수 밖·추론 표시라 점수 영향 없음.

바꾸지 않은 것 (이유):
- 진입률·조건부 인용률 지표 추가: 5단계 진단이 같은 질문(어디서 빠졌나)에 이미 답한다. doppia처럼 결과 진입이 0이면 조건부 인용률은 분모가 0이라 정의되지 않는다.
- ~~max_uses 1 → 더 크게: 사용자 결정 사항~~ → 같은 날 사용자 결정으로 3회 (아래).
- 실험 수준 A·B (자체 RAG 재현), 인용 정합률·사실 오류율, Jaccard 조건 비교: 출시 범위 밖이고 비용이 든다.

## 2026-12-08 측정 사양 v4.1: 웹 검색 답변당 최대 3회
- [결정] 사용자 (결정 카드 "최대 3회로 올리기"). 이유: 위 공식 문서상 비교형 질문은 여러 번 검색하고, doppia 파일럿 20개 중 8개가 두 번째 검색을 시도했다. 1회로 자르면 '검색 결과에 없음'이 실제 Claude 검색보다 좁은 범위만 본다.
- 바뀐 것: `webSearchMaxUses` 1 → 3, `SPEC_VERSION` v4.0 → v4.1. 질문 문구는 그대로라 마이그레이션 `0007`이 v4.0 질문을 v4.1로 복사한다 (0006은 PR 7 몫). 점수·추이는 버전별로 끊기므로 v4.0 측정은 v4.1 점수에 섞이지 않는다.
- 비용 [계산·가정]: 답변 1개 예약액 ≈ $0.017 → ≈ $0.037 (검색 3회 × $0.01 + 입력 50K + 출력 4,000 상한). 검색을 3번 다 쓰는 최악의 경우 업종 하나 주간 20답변 ≈ 월 $2.7 (이전 ≈ $1.0). 실제는 검색 횟수 분포에 달림: 파일럿에서 두 번째 검색 시도는 20개 중 8개였고 세 번째 이상은 1회 한도라 관측 못 함 [미확인]. 하루 $1·월 $9 상한은 그대로 → 최악이면 한 달에 업종 약 3개까지. `cost.ts`의 `usdPerCall`은 호출하는 쪽 가정값이라 그대로 두고, 첫 v4.1 실측 usage로 교체한다.
- doppia 기준선(2026-12-08)은 v4.0(검색 1회)이라 v4.1 결과와 바로 비교하지 않는다. 고치기 전에 파일럿을 검색 3회로 다시 재서 새 기준선으로 쓴다 (`pilot/doppia/README.md` 전후 비교 규칙 1).


## 2026-12-08 두 번째 엔진: ChatGPT API (Gemini는 보류)
- 요청 (사용자): "충전해놓은 거 활용 + Gemini를 두 번째 엔진으로 먼저". 근거: doppia가 Claude API 0/20인데 사용자는 ChatGPT에서 보인다고 함 → 엔진 하나만 보면 진단이 틀릴 수 있음.
- **Gemini를 넣지 않은 이유** (Gemini API 추가 약관 https://ai.google.dev/gemini-api/terms, 2026-03-23 시행, 2026-12-08 열람):
  - Grounding with Google Search 결과(Grounded Results)는 "the end user who submitted the prompt"에게 Search Suggestions와 함께만 보여줄 수 있다.
  - Grounded Results·Search Suggestions를 "cache, frame, syndicate, resell, analyze, train on, or otherwise learn from" 할 수 없다.
  - 우리 서비스는 검색 기반 답변을 세고(분석) 질문하지 않은 창업자에게 보여준다 → 정면으로 걸린다 [추론, 법률 판단 아님]. 같은 용도의 개발자가 이 조항 때문에 검색을 껐다는 포럼 글(https://discuss.ai.google.dev/t/grounding-with-google-search-for-a-paid-brand-monitoring-saas-permitted-or-is-there-a-license/199077, 2026-11-08)이 있고, 답변은 법률 판단을 거절했다.
  - 무료 등급 (가격표 https://ai.google.dev/gemini-api/docs/pricing): 검색 grounding 무료는 gemini-2.5-flash / 2.5-flash-lite만 (하루 500회 공유). Gemini 3 계열 무료 등급은 grounding "Not available". 무료 등급 입력은 Google 제품 개선과 사람 검토에 쓰인다.
  - 결정 대기: 사용자 결정 카드 (ChatGPT 먼저 / 검색 없는 Gemini 참고 지표 / 위험 알고 Gemini 검색).
- **ChatGPT API** (OpenAI Responses API + `web_search`, https://developers.openai.com/api/docs/guides/tools-web-search, 2026-12-08 열람):
  - 문서상 조건: 웹 결과를 보여줄 때 인라인 인용을 눈에 띄는 클릭 가능한 링크로 → 결과 화면은 엔진별 숫자만 보여주고 ChatGPT 답변 원문은 아직 안 보여준다. 원문을 보여줄 때는 인용 링크를 같이 (AnswerText와 같은 방식).
  - 분석 금지 조항은 이 문서에서 못 봤다. 이용약관 전체는 다시 읽지 않음 [미확인].
  - 검색 결과 목록: `include: ["web_search_call.action.sources"]` (모델이 본 URL 전체). 검색 횟수 상한은 문서에 없음 → `max_tool_calls: 3`을 보낸다. 이 파라미터는 응답 객체에 필드가 있는 것만 확인, 설명은 못 읽음 [미확인] → 파일럿 `--smoke`로 확인.
  - 모델 `gpt-6-luna`, 단가 입력 $0.05/M·캐시 $0.005/M·출력 $0.25/M, 검색 $10/1k: 2026-11-29 가격표 열람값(pilot_openai.mjs). 웹 검색 지원 여부 [미확인].
- 설계 [제안]:
  - 질문 문구·반복(10×2)·출력 상한·검색 상한(3)·한국 위치는 Claude와 같다. 판정(추천 추출)은 Claude가 같은 규칙으로 한다 (엔진마다 판정기가 다르면 비교가 안 됨).
  - 점수·직급·진단·처방·출처 갭은 Claude 측정만 (`measurement_runs.engine = 'claude'`, migration 0008). ChatGPT는 결과 화면 "다른 AI에도 같은 질문을 했어요" 표에 빈도·답변 수·범위만. 순위 숫자 없음.
  - 엔진 설정은 `packages/core/src/engines.ts` (자체 버전 `openai-1`). Claude 측정 사양(spec.ts)은 그대로라 SPEC_VERSION 유지.
  - 업종 질문만, 격주 자동 (`everyWeeks: 2`). 이름 질문·정확도는 Claude만.
  - 예산은 따로: Budget DO 안에 엔진별 장부(Claude는 기존 키 그대로). 기본 하루 $0.5·월 $2. 업종 1개 20답변 최악 ≈ $0.67 (예약 $0.0335/답변) → 충전 $5로 격주 업종 1개 약 3~4달 [계산·가정]. 판정 비용은 Claude 예산.
  - 키: Worker Secret `GEO_OPENAI_KEY` (없으면 ChatGPT 측정 안 함). 파일럿도 `GEO_OPENAI_KEY`.

## 2026-12-25 AI 비서 점검 (읽히기 + 입구 지도)
- [결정] 사용자: 고객을 자사몰이 있는 작은 쇼핑몰까지 넓힘. AI 호출 없는 두 점검부터 개발. 카카오 하츠도 입구에 포함. 노출은 보장하지 않음.
- [제안] 총점·직급·SPEC_VERSION과 무관한 별도 화면(`/ready`, `/api/readiness`). 각 항목이 AI의 선택을 바꾸는지는 시험 전이라 "고치면 뽑힌다"고 쓰지 않음. 결과를 저장하지 않으므로 migration 없음.
- [제안] 낱말이 아니라 조건을 봄("환불정책" 링크만으로는 통과 아님). 찾은 글자를 근거로 보여 줘 사람이 틀린 판정을 알아볼 수 있게 함. 잘린 페이지·못 읽은 페이지는 "없음"이 아니라 "모름". JSON-LD는 참고 항목(12-09 결정과 같음).
- 읽는 규칙: robots.txt가 `ContextGEO-Checker`를 막으면 읽지 않음, 같은 사이트 안에서만, 한 번에 최대 4쪽(robots, 첫 화면, 상품, poppy.json), 페이지당 600KB, 사이트당 1시간 10회.
- 입구 표(`packages/core/src/entrances.ts`)는 사람이 출처를 읽고 채움. 공식 출처 없이는 "누구나 가능"(open)을 쓰지 않음(테스트로 막음). 30일이 지나면 화면에 재확인 필요 표시. 2026-12-25 확인:
  - Muse 커넥터: https://platform.muse.ai/docs (공식). 5.2 조직과 신청 권한 확인, 1.2 "Muse can already browse websites". 한국 개인사업자 가능 여부는 문서에 없음.
  - Muse와 poppy.json: https://muse.ai/blog/poppy-personal-agent-protocol (공식, "first personal agent to support Poppy"), 규격 https://personalagentprotocol.org/docs/1.0/spec. 추천이 늘어난다는 근거는 없음.
  - Muse 상품 목록 공유: 업체 블로그뿐(https://commercetools.com/blog/meta-muse-for-merchants-questions-answered). 한국 대상 여부 미확인.
  - 카나나 비즈니스 커넥트: https://business.kakao.com/kananabusinessconnect (공식, "업종과 규모에 상관없이" 문의, "별도 제휴 계약"), https://www.kakaocorp.com/page/detail/12231. 하츠 연결 여부는 발표 없음.
  - 카카오 하츠: https://byline.network/2026/12/22_hearts/ (기사). 12-29부터 비공개 시험, 가게 입구 공개 안 됨.
  - 톡톡박사 https://www.kakaocorp.com/page/detail/12228, PlayMCP https://playmcp.kakao.com/llms.txt (공식). PlayMCP 도구가 톡톡박사에 나오는지 미확인.
  - 에이닷올 https://news.sktelecom.com/233980 (공식), 이음큐브 https://byline.network/2026/12/14_ai/ · https://dealsite.co.kr/articles/174779 (기사).
  - 피클: 등록 창구 못 찾음. 포피 참여 https://sierra.ai/kr/blog/pickle-joins-poppy, https://etnews.com/20261217000287.
- 플랫폼 표식: 아임웹 `vendor-cdn.imweb.me`, 카페24 `EC_ROOT_DOMAIN` 등, Shopify `cdn.shopify.com`. 출처: https://github.com/enthec/webappanalyzer (공개 기술 식별 목록, 비공식).
- 상품 페이지 주소 모양(카페24·아임웹·고도몰·메이크샵)은 [추론]. 못 찾으면 첫 화면을 읽었다고 밝힘.
- [미확인] Workers 무료 플랜 CPU 10ms 안에 600KB 페이지 처리가 끝나는지. 배포 전 스테이징에서 실측.
- [결정] 사용자(12-25): 결과가 길면 내리다 안 읽는다. 진단도 직관적이어야 한다. → 결과는 휴대폰 한 화면: 결론 한 문장, 읽힌 값과 빈칸 네 줄, 지금 할 일 하나(복사할 문장). 나머지 할 일·입구·근거는 접음. 할 일 순서는 [가정], 자체 시험 결과가 나오면 바꿈. 복사 문장의 숫자는 ○로 비워 가게가 채움(지어낸 거래 조건을 올리지 않게).
- [결정] 사용자(12-25, 두 번째): 문구에 AI 티가 많이 나고, "배송 한 줄 보태기"가 왜 핵심인지 근거가 없다. → 못 찾은 항목을 표 순서대로 한 묶음에 모두 싣고 하나를 앞세우지 않음(위 "할 일 하나"와 [가정] 순서를 대체). 봇 차단만 예외(막히면 글을 고쳐도 읽지 못함). 비유·의인화 문구 삭제, "안 보여요"는 "못 찾음"으로(이미지에 적혀 있을 수 있음). 후기 수는 계속 바뀌므로 손으로 적으라고 하지 않음.
- 문구 참고: 토스쇼핑 판매자 안내 https://shopping-docs.toss.im/products/add/delivery ("상품 출고 소요일", "상세페이지"), 구글 https://support.google.com/webmasters/answer/14907594?hl=ko ("배송비", "반품 기간"), 국내 SEO 점검기 https://www.i-boss.co.kr/ab-6884-86 ("확인 불가"), 앱인토스 UX 안내 https://developers-apps-in-toss.toss.im/landing-page/landing-page-en/design/consumer-ux-guide (해요체, 능동, 모호한 버튼 금지).
