# Context GEO 파일럿: 한 사이트 기준선 재기

서비스 배포 전에, 본인 PC에서 한 사이트의 "AI 검색 기준선"을 잰다. 숫자 계산은 저장소 `packages/core`와 같은 코드(`geo-core.mjs`).

## 준비 (처음 한 번)
1. Node.js 18 이상
2. 이 폴더에서 `npm install`
3. 키는 **`GEO_CLAUDE_KEY`** 환경 변수로만. `ANTHROPIC_API_KEY`는 만들지 않는다 (Claude Code 과금이 API로 바뀜). 키를 채팅·파일에 붙이지 않는다.
   - PowerShell: `$env:GEO_CLAUDE_KEY="..."` (그 창에서만 유효)
4. Console에서 이 키의 월 한도를 낮게(예: $2) 걸어 둔다.

## 순서
```
node pilot.mjs --site sites/doppia.json --dry     # 질문 25개와 예상 비용만 출력 (돈 0)
node pilot.mjs --site sites/doppia.json --smoke   # 1회 호출 (약 $0.01)
node pilot.mjs --site sites/doppia.json           # 본 측정 25회 (예상 약 $0.27, 최악 약 $0.43, $0.6 넘으면 자동 중단)
node report.mjs --site sites/doppia.json --results results_doppia_<날짜>.jsonl
```
- 중간에 끊기면 같은 명령을 다시 실행: 끝난 호출은 건너뛴다 (이중 과금 없음).
- `report.mjs`는 AI를 부르지 않는다. 출처 페이지와 우리 사이트를 직접 읽는다 (https만, robots.txt 지킴, 본문 저장 안 함).
- 결과: `report_<id>_<날짜>.md` (사람이 읽는 보고서), `baseline_<id>_<날짜>.json` (다음 비교용). 둘과 `results_*.jsonl`을 프로젝트에 올려 주면 같이 검토한다.

## 고친 뒤 다시 재기
1주 이상 지나 같은 명령으로 다시 재고, 지난 기준선과 비교:
```
node report.mjs --site sites/doppia.json --results results_doppia_<새 날짜>.jsonl --before baseline_doppia_<처음 날짜>.json
```
보고서 9장에 "올랐다 / 비슷하다(오차 범위 안)"와 경쟁사가 함께 올랐는지가 나온다. 경쟁사도 같이 올랐으면 우리 효과로 말하지 않는다.

## 다른 사이트
`sites/doppia.json`을 복사해 도메인, 이름, 빈칸 3개(분야·대상·일), 경쟁사를 바꾼다. 빈칸 바로 뒤에 조사가 붙지 않게 틀을 썼다.

## 파일
- `pilot.mjs` 측정 (Claude API, 웹 검색 1회/답변, KR 위치)
- `report.mjs` 기준선 보고서 (AI 호출 없음)
- `templates.json` 업종 질문 틀 10개 + 이름 질문 3개 (서비스 사양에는 아직 안 넣음)
- `sites/*.json` 사이트별 설정
- `geo-core.mjs` 생성 파일. 저장소에서 `node scripts/build-pilot.mjs`로 다시 만든다. 직접 고치지 않는다.
