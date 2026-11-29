-- v4.0 (2026-11-29, 측정엔진 레드팀 승인분)
-- 1) 응답마다 모델이 실제로 한 검색(검색어·검색 결과 페이지·오류)을 저장 → "어디서 빠졌나" 진단. 옛 응답은 NULL.
-- 2) 브랜드 질문을 카테고리와 무관하게: prompts.category_id를 NULL 허용으로 (카테고리가 없는 회사도 진단).
--    SQLite는 NOT NULL을 바로 못 바꾸므로 표를 다시 만든다. responses.prompt_id가 이 표를 가리키므로 외래키 검사를 끝까지 미룬다.
PRAGMA defer_foreign_keys = on;

ALTER TABLE responses ADD COLUMN search_json TEXT;

CREATE TABLE prompts_v4 (
  id INTEGER PRIMARY KEY,
  category_id INTEGER REFERENCES categories(id),
  tier TEXT NOT NULL CHECK (tier IN ('category','usecase','brand')),
  ordinal INTEGER NOT NULL,
  template TEXT NOT NULL,
  spec_version TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  CHECK (category_id IS NOT NULL OR tier = 'brand')
);
INSERT INTO prompts_v4 (id, category_id, tier, ordinal, template, spec_version, active)
  SELECT id, category_id, tier, ordinal, template, spec_version, active FROM prompts;
DROP TABLE prompts;
ALTER TABLE prompts_v4 RENAME TO prompts;
CREATE INDEX idx_prompts_cat ON prompts(category_id, tier, active);
