-- 엔진 여러 개 (2026-12-08): 같은 질문을 다른 AI(ChatGPT API)로도 잰다.
-- 점수·진단은 engine = 'claude' 측정만 쓴다. 다른 엔진은 '엔진별 등장 비교'로만 보여준다.
ALTER TABLE measurement_runs ADD COLUMN engine TEXT NOT NULL DEFAULT 'claude';
-- 엔진 설정 버전 (packages/core/src/engines.ts). Claude 측정은 spec_version이 곧 기준이라 NULL
ALTER TABLE measurement_runs ADD COLUMN engine_version TEXT;
CREATE INDEX idx_runs_engine ON measurement_runs(category_id, engine, tier, status);
