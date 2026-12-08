-- [초안] 카테고리·질문은 사람이 승인해야 확정된다 (H6).
-- v4.0 (2026-11-29): 질문 10개 × 2회. 1~5는 파일럿(2026-11-28)과 같은 문구, 6~10은 새로 추가한 초안
-- v4.1 (2026-12-08): 웹 검색 횟수만 바뀜(1→3). 질문 문구 같음.
-- (레드팀 3-2: 추천형만이 아니라 문제형 질문을 섞음). 브랜드 질문은 카테고리와 무관한 공통 질문 (category_id NULL).
-- 적용: wrangler d1 execute context-geo --remote --file seeds/draft_ai_meeting_notes.sql
INSERT INTO categories (slug, name) VALUES ('ai-meeting-notes', 'AI 회의록');
INSERT INTO prompts (category_id, tier, ordinal, template, spec_version) VALUES
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 1, '회의 녹음하면 자동으로 회의록 정리해주는 AI 서비스 추천해줘.', 'v4.1'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 2, '한국어 회의 요약이 잘 되는 AI 회의록 툴 뭐가 있어?', 'v4.1'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 3, '스타트업 팀이 쓰기 좋은 AI 회의록 서비스 비교해줘.', 'v4.1'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 4, '줌이나 구글 미트 회의를 자동으로 기록하고 요약해주는 국내 서비스 알려줘.', 'v4.1'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 5, '무료로 쓸 수 있는 AI 회의록 앱 추천해줘.', 'v4.1'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 6, '회의 끝나고 회의록 정리하는 데 시간이 너무 오래 걸려. 줄일 방법이나 도구 있어?', 'v4.1'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 7, '회의 녹음을 받아쓰고 할 일까지 뽑아주는 서비스 알려줘.', 'v4.1'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 8, '한국어랑 영어가 섞인 회의도 정확하게 기록해주는 AI 회의록 있어?', 'v4.1'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 9, '팀 5명 정도가 쓸 AI 회의록 서비스, 가격 기준으로 골라줘.', 'v4.1'),
  ((SELECT id FROM categories WHERE slug = 'ai-meeting-notes'), 'category', 10, '회사 회의 내용을 외부에 맡기기 불안한데, 보안 괜찮은 회의 녹음 요약 서비스 있어?', 'v4.1');
-- 브랜드(진단) 질문: 이름으로 물으면 Claude가 우리 사이트를 찾아 읽는가. {brand} 뒤에 조사가 바로 붙지 않게 썼다 (받침 유무 무관).
INSERT INTO prompts (category_id, tier, ordinal, template, spec_version) VALUES
  (NULL, 'brand', 1, '{brand} 서비스에 대해 알려줘. 어떤 서비스고 가격과 주요 기능은 어때?', 'v4.1'),
  (NULL, 'brand', 2, '{brand} 서비스는 누구에게 잘 맞아?', 'v4.1'),
  (NULL, 'brand', 3, '{brand} 써본 사람들 평가와 장단점 알려줘.', 'v4.1');
