-- 소유 확인을 마친 사람이 넣은 이름으로만 이름 진단을 돌린다 (11-30).
-- 확인 링크·사이트 코드마다 요청한 사람이 넣은 이름·별칭을 같이 두고, 첫 확인 때 회사 이름을 그 값으로 바꾼다.
ALTER TABLE magic_links ADD COLUMN name TEXT;
ALTER TABLE magic_links ADD COLUMN aliases_json TEXT;
ALTER TABLE site_challenges ADD COLUMN name TEXT;
ALTER TABLE site_challenges ADD COLUMN aliases_json TEXT;
