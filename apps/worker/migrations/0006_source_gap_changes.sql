-- 2026-12-01 설계 문서 "엔진 동등성·실제 개선" 4장 1~3번.
-- 1) 출처 갭: 업종 측정이 끝나면 답변들이 검색으로 읽은 페이지(2번 이상 잡힌 것, 최대 20개)를 한 번씩 읽어
--    어떤 이름이 글자로 있는지만 남긴다. 페이지 본문은 저장하지 않는다. LLM에 넣지 않는다(규칙 5).
CREATE TABLE source_checks (
  id INTEGER PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES measurement_runs(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  ok INTEGER NOT NULL,
  -- 못 읽은 이유 (http_403, timeout, robots 등). 우리 도구가 못 읽은 것이지 AI가 못 읽은 것은 아니다
  reason TEXT,
  -- 페이지에 글자로 나온 이름·별칭·도메인 (정규화한 값). 그때 업종 회사와 감지된 경쟁사만 대조한다
  terms_json TEXT NOT NULL DEFAULT '[]',
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (run_id, url)
);

-- 2) 변경 기록: 회사가 무엇을 언제 바꿨나. 전후 비교의 전제 (기록 없는 상승은 증거가 못 된다)
CREATE TABLE company_changes (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  changed_on TEXT NOT NULL,             -- YYYY-MM-DD (회사가 바꾼 날)
  kind TEXT NOT NULL CHECK (kind IN ('page','price','comparison','outreach','listing','robots','other')),
  note TEXT NOT NULL,                   -- 소유자만 본다
  url TEXT,                             -- https만
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_changes_company ON company_changes(company_id, changed_on);

-- 3) 처방 상태: 소유자가 "했어요"로 바꾼 것. "확인됨"은 저장하지 않고 매번 기계 확인으로 계산한다
CREATE TABLE prescription_status (
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  key TEXT NOT NULL,                    -- 처방 id 또는 "gap:<url>"
  status TEXT NOT NULL CHECK (status IN ('todo','doing','done')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (company_id, key)
);
