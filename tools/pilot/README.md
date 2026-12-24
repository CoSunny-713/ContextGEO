# Context GEO 파일럿: 한 사이트 기준선 재기

서비스 배포 전에, 본인 PC에서 한 사이트의 "AI 검색 기준선"을 잰다. 숫자 계산은 저장소 `packages/core`와 같은 코드(`geo-core.mjs`).

## 준비 (처음 한 번)
1. Node.js 18 이상
2. 이 폴더에서 `npm install`
3. 키는 **`GEO_CLAUDE_KEY`** 환경 변수로만. `ANTHROPIC_API_KEY`는 만들지 않는다 (Claude Code 과금이 API로 바뀜). 키를 채팅·파일에 붙이지 않는다.
   - PowerShell: `$env:GEO_CLAUDE_KEY="..."` (그 창에서만 유효)
4. Console에서 이 키의 월 한도를 낮게(예: $2) 걸어 둔다. 검색 3회로 바뀐 뒤(2026-12-08) 한 번 재는 데 최악 약 $0.93.

## 순서
```
node pilot.mjs --site sites/doppia.json --dry     # 질문 25개와 예상 비용만 출력 (돈 0)
node pilot.mjs --site sites/doppia.json --smoke   # 1회 호출 (약 $0.01)
node pilot.mjs --site sites/doppia.json           # 본 측정 25회 (예상 약 $0.50, 최악 약 $0.93, $1.0 넘으면 자동 중단)
node report.mjs --site sites/doppia.json --results results_doppia_<날짜>.jsonl
```
- 중간에 끊기면 같은 명령을 다시 실행: 끝난 호출은 건너뛴다 (이중 과금 없음).
- `report.mjs`는 AI를 부르지 않는다. 출처 페이지와 우리 사이트를 직접 읽는다 (https만, robots.txt 지킴, 본문 저장 안 함).
- 결과: `report_<id>_<날짜>.md` (사람이 읽는 보고서), `baseline_<id>_<날짜>.json` (다음 비교용). 둘과 `results_*.jsonl`을 프로젝트에 올려 주면 같이 검토한다.

## ChatGPT로도 재기 (같은 질문, 2026-12-08 추가)
충전해 둔 OpenAI 크레딧을 씁니다. 키는 **`GEO_OPENAI_KEY`** 환경 변수로만 (`OPENAI_API_KEY` 아님). OpenAI 쪽 자동 충전(Auto recharge)은 꺼 두세요.
```
$env:GEO_OPENAI_KEY="..."                                              # PowerShell, 그 창에서만 유효
node pilot.mjs --site sites/doppia.json --dry --engine openai          # 질문·예상 비용만 (돈 0)
node pilot.mjs --site sites/doppia.json --smoke --engine openai        # 1회 (약 $0.03). 모델·검색 도구가 되는지 확인
node pilot.mjs --site sites/doppia.json --engine openai                # 25회 (예상 약 $0.75, 최악 약 $0.85, $1.0 넘으면 중단)
node report.mjs --site sites/doppia.json --results results_doppia_openai_<날짜>.jsonl
```
- 질문 25개·출력 상한·웹 검색 최대 3회·한국 위치는 Claude와 같습니다. 모델은 `gpt-6-luna`. `--smoke`에서 모델이나 `max_tool_calls` 오류가 나면 메시지를 그대로(키 빼고) 알려 주세요. `--model gpt-6.1-terra`로 바꿔 볼 수 있지만 약 10배 비쌉니다.
- 결과·보고서 파일 이름에 `_openai`가 붙어 Claude 결과를 덮지 않습니다. `--before`는 같은 엔진 기준선끼리만 받습니다.
- 보고서의 "등장"은 Claude 보고서와 같은 규칙입니다. 다만 ChatGPT가 검색하는 곳이 달라서, 두 엔진 숫자 차이는 "어느 AI에서 빠졌나"로 읽고 어느 쪽이 맞다고 보지는 않습니다.
- Gemini는 넣지 않았습니다. Gemini API 약관이 검색 기반 답변을 분석하지 못하게 해서입니다 (저장소 docs/DECISIONS.md 2026-12-08).

## 고친 뒤 다시 재기
1주 이상 지나 같은 명령으로 다시 재고, 지난 기준선과 비교:
```
node report.mjs --site sites/doppia.json --results results_doppia_<새 날짜>.jsonl --before baseline_doppia_<처음 날짜>.json
```
보고서 9장에 "올랐다 / 비슷하다(오차 범위 안)"와 경쟁사가 함께 올랐는지가 나온다. 경쟁사도 같이 올랐으면 우리 효과로 말하지 않는다.

## 다른 사이트
`sites/doppia.json`을 복사해 도메인, 이름, 빈칸 3개(분야·대상·일), 경쟁사를 바꾼다. 빈칸 바로 뒤에 조사가 붙지 않게 틀을 썼다.

## 파일
- `pilot.mjs` 측정 (Claude API 또는 `--engine openai`로 ChatGPT API, 웹 검색 최대 3회/답변, KR 위치. 서비스 측정 사양 v4.1과 같음)
- `report.mjs` 기준선 보고서 (AI 호출 없음)
- `templates.json` 업종 질문 틀 10개 + 이름 질문 3개 (서비스 사양에는 아직 안 넣음)
- `sites/*.json` 사이트별 설정
- `geo-core.mjs` 생성 파일. 저장소에서 `node scripts/build-pilot.mjs`로 다시 만든다. 직접 고치지 않는다.

## 전후 비교 규칙 (고치기 전에 고정, 2026-12-08)
첫 기준선(2026-12-08: 업종 0/20, 이름 질문 3번 모두 doppia.ai가 검색 결과에 없음)은 검색 1회 조건이다. 같은 날 검색을 최대 3회로 바꿨으므로(사양 v4.1), **고치기 전에 지금 스크립트로 한 번 더 재서 그것을 비교 기준선으로 쓴다.** 그 기준선과 비교할 때 아래를 미리 정해 둔다. 고친 뒤에 규칙을 바꾸면 결과를 효과로 말하지 않는다. 근거: GEO 기술 리서치(2026-12-08) 10장 '수준 C'의 통제 항목(질문 분리, 비교 대상, 실패도 기록).

1. **같은 조건**: 질문 25개, 모델, 웹 검색 횟수(답변당 최대 3회), 위치(KR) 그대로. 하나라도 바꾸면 그날 기준선을 다시 재고 그 뒤부터 비교한다.
2. **수정에 쓰지 않는 질문**: X1(사용자가 실제로 쓴 문장, 2회)의 검색어·답변은 문구 수정이나 처방에 쓰지 않는다. 업종 질문에서 오르고 X1에서도 오르면 "질문 문구에만 맞춘 결과"가 아니라는 근거가 된다. 2회뿐이라 X1만으로 오름을 판정하지는 않는다.
3. **비교 대상**: 같은 답변에서 센 경쟁사 등장 수(추가 비용 없음, 보고서 9장). 경쟁사도 비슷하게 오르면 서비스 전체 변화로 보고 우리 효과로 말하지 않는다.
4. **판정 기준**: 새 기준선이 0/20이면 업종 20개 중 5개 이상 등장해야 "올랐다"(0/20 대비 Fisher 양측 p≈0.047, 답변 독립 가정이라 실제 확신은 이보다 약함). 새 기준선이 0이 아니면 같은 검정으로 문턱을 다시 계산해 고치기 전에 적어 둔다. 4개 이하는 "변화 확인 안 됨"으로 그대로 보고한다. 이름 질문에서 doppia.ai가 검색 결과에 들어오면 "색인 반영 확인"으로 따로 적는다(추천 상승과 별개).
5. **변경 기록**: 무엇을 언제 배포했는지와, 이름 질문에서 처음 검색 결과에 잡힌 날을 따로 적는다. 배포했다고 검색에 반영된 것은 아니다.
