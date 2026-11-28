-- Context GEO D1 스키마 v1 (2026-11-28)
-- 원칙: 모든 쿼리는 바인딩(?)만 사용. 토큰·IP는 원문 대신 SHA-256 해시로 저장.

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 질문은 tier별로. 문구를 바꾸면 spec_version을 올리고 새 행을 만든다 (기존 행은 active=0).
CREATE TABLE prompts (
  id INTEGER PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  tier TEXT NOT NULL CHECK (tier IN ('category','usecase','brand')),
  ordinal INTEGER NOT NULL,
  template TEXT NOT NULL,
  spec_version TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_prompts_cat ON prompts(category_id, tier, active);

CREATE TABLE companies (
  id INTEGER PRIMARY KEY,
  domain TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  category_id INTEGER REFERENCES categories(id),
  -- 소유 확인 (같은 도메인 이메일 매직 링크)
  owner_email TEXT,
  verified_at TEXT,
  manage_token_hash TEXT UNIQUE,
  -- 개인정보 동의 (필수/선택 분리, 미리 체크 금지는 화면에서)
  consent_required_at TEXT,
  consent_marketing INTEGER NOT NULL DEFAULT 0,
  last_visit_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 정확도 정답 (소유자가 입력: 가격·대상·기능)
CREATE TABLE company_facts (
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  field TEXT NOT NULL CHECK (field IN ('price','target','feature')),
  value TEXT NOT NULL,
  PRIMARY KEY (company_id, field)
);

CREATE TABLE measurement_runs (
  id INTEGER PRIMARY KEY,
  category_id INTEGER REFERENCES categories(id),
  company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
  tier TEXT NOT NULL,
  trigger TEXT NOT NULL,
  spec_version TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','done','failed','budget_blocked')),
  cost_micro_usd INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE INDEX idx_runs_cat ON measurement_runs(category_id, tier, status, started_at);
CREATE INDEX idx_runs_company ON measurement_runs(company_id, tier, started_at);

CREATE TABLE responses (
  id INTEGER PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES measurement_runs(id) ON DELETE CASCADE,
  prompt_id INTEGER NOT NULL REFERENCES prompts(id),
  repetition INTEGER NOT NULL,
  prompt_text TEXT NOT NULL,
  model TEXT NOT NULL,
  stop_reason TEXT,
  text TEXT NOT NULL,
  citations_json TEXT NOT NULL DEFAULT '[]',
  usage_json TEXT NOT NULL,
  cost_micro_usd INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (run_id, prompt_id, repetition)
);

-- 판정 (응답당 1회, 회사와 무관하게 공유). 재검증 통과분만 저장.
CREATE TABLE judgements (
  response_id INTEGER PRIMARY KEY REFERENCES responses(id) ON DELETE CASCADE,
  judge_model TEXT NOT NULL,
  recommended_json TEXT,           -- 카테고리 tier: 재검증된 추천 브랜드 목록, 판정 실패 시 NULL
  claims_json TEXT,                -- 브랜드 tier: 재검증된 주장 목록
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE screenings (
  id INTEGER PRIMARY KEY,
  domain TEXT NOT NULL,
  passed INTEGER NOT NULL,
  results_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_screenings_domain ON screenings(domain, created_at);

CREATE TABLE scores (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  spec_version TEXT NOT NULL,
  total REAL NOT NULL,
  ci_low REAL NOT NULL,
  ci_high REAL NOT NULL,
  rank TEXT NOT NULL,
  badge TEXT,
  sample_size INTEGER NOT NULL,
  metrics_json TEXT NOT NULL,
  computed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_scores_company ON scores(company_id, computed_at);

CREATE TABLE rate_limits (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
);

CREATE TABLE magic_links (
  token_hash TEXT PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

-- Turnstile 토큰 재사용 차단 (해시만, 1일 후 정리)
CREATE TABLE turnstile_seen (
  token_hash TEXT PRIMARY KEY,
  seen_at INTEGER NOT NULL
);
