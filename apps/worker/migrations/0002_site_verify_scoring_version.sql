-- 사이트 토큰 소유 확인 (meta 태그 또는 /.well-known 파일). 1인 창업자는 회사 도메인 메일이 없는 경우가 많다.
CREATE TABLE site_challenges (
  token_hash TEXT PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX idx_site_challenges_company ON site_challenges(company_id);

ALTER TABLE scores ADD COLUMN scoring_version TEXT NOT NULL DEFAULT 's1-provisional';
