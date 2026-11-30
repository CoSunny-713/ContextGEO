-- [초안] 카테고리·질문은 사람이 승인해야 확정된다 (H6). 파일럿(2026-11-28)과 같은 질문 문구.
-- 적용: wrangler d1 execute context-geo --remote --file seeds/draft_ai_meeting_notes.sql
INSERT INTO categories (slug, name) VALUES ('ai-meeting-notes', 'AI 회의록');
INSERT INTO prompts (category_id, tier, ordinal, template, spec_version) VALUES
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 1, '회의 녹음하면 자동으로 회의록 정리해주는 AI 서비스 추천해줘.', 'v3.0'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 2, '한국어 회의 요약이 잘 되는 AI 회의록 툴 뭐가 있어?', 'v3.0'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 3, '스타트업 팀이 쓰기 좋은 AI 회의록 서비스 비교해줘.', 'v3.0'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 4, '줌이나 구글 미트 회의를 자동으로 기록하고 요약해주는 국내 서비스 알려줘.', 'v3.0'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 5, '무료로 쓸 수 있는 AI 회의록 앱 추천해줘.', 'v3.0'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'brand', 1, '{brand}는 어떤 서비스야? 가격과 주요 기능을 알려줘.', 'v3.0'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'brand', 2, '{brand}는 누구를 위한 서비스야?', 'v3.0'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'brand', 3, '{brand}의 장단점을 알려줘.', 'v3.0');
