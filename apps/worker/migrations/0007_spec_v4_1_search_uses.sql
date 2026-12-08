-- v4.1 (2026-12-08): 웹 검색 답변당 최대 1회 → 3회. 질문 문구는 그대로라 v4.0 질문을 v4.1로 복사한다.
-- 점수·추이는 버전별로 끊어서 계산하므로(scoring.ts) v4.0 측정은 v4.1 점수에 섞이지 않는다.
-- 번호 0006은 PR 7(출처 갭)이 쓰므로 건너뛴다.
INSERT INTO prompts (category_id, tier, ordinal, template, spec_version, active)
  SELECT p.category_id, p.tier, p.ordinal, p.template, 'v4.1', p.active
  FROM prompts p
  WHERE p.spec_version = 'v4.0'
    AND NOT EXISTS (
      SELECT 1 FROM prompts q
      WHERE q.spec_version = 'v4.1' AND q.tier = p.tier AND q.ordinal = p.ordinal
        AND ((q.category_id IS NULL AND p.category_id IS NULL) OR q.category_id = p.category_id)
    );
