import { MEASUREMENT_SPEC } from "@geo/core";

export async function seedCategory(db: D1Database) {
  await db.prepare("INSERT INTO categories (id, slug, name) VALUES (1, 'ai-meeting-notes', 'AI 회의록')").run();
  const cat = ["회의록 AI 추천해줘", "한국어 회의 요약 툴?", "스타트업용 회의록 비교", "줌 회의 자동 기록 서비스", "무료 AI 회의록 앱",
    "녹음 파일 받아쓰기 앱", "회의 끝나고 할 일 정리", "영어 회의 번역 기록", "팀 회의 요약 공유 툴", "강의 녹음 요약 서비스"];
  for (const [i, t] of cat.entries()) {
    await db.prepare("INSERT INTO prompts (category_id, tier, ordinal, template, spec_version) VALUES (1, 'category', ?, ?, ?)").bind(i + 1, t, MEASUREMENT_SPEC.version).run();
  }
  const brand = ["{brand}은 어떤 서비스야?", "{brand} 가격 알려줘", "{brand}는 누구를 위한 서비스야?"];
  for (const [i, t] of brand.entries()) {
    // v4: 브랜드 질문은 카테고리와 무관 (category_id NULL)
    await db.prepare("INSERT INTO prompts (category_id, tier, ordinal, template, spec_version) VALUES (NULL, 'brand', ?, ?, ?)").bind(i + 1, t, MEASUREMENT_SPEC.version).run();
  }
  await db.prepare("INSERT INTO companies (id, domain, name, aliases_json, category_id) VALUES (1, 'daglo.ai', '다글로', '[\"Daglo\"]', 1)").run();
  await db.prepare("INSERT INTO companies (id, domain, name, aliases_json, category_id) VALUES (2, 'newco.kr', '뉴코', '[]', 1)").run();
}
