-- 확인을 마친 사람이 고른 업종·메일 수신 동의만 회사에 남긴다 (리뷰 H1·N1, 11-30).
-- 0004의 이름·별칭과 같은 방식: 확인 링크·사이트 코드마다 요청한 사람이 고른 값을 두고, 첫 확인 때 회사 값을 그것으로 바꾼다.
ALTER TABLE magic_links ADD COLUMN category_id INTEGER;
ALTER TABLE magic_links ADD COLUMN consent_marketing INTEGER NOT NULL DEFAULT 0;
ALTER TABLE site_challenges ADD COLUMN category_id INTEGER;
