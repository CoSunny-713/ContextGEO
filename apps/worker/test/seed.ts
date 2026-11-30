import { MEASUREMENT_SPEC } from "@geo/core";

export async function seedCategory(db: D1Database) {
  await db.prepare("INSERT INTO categories (id, slug, name) VALUES (1, 'ai-meeting-notes', 'AI 회의록')").run();
  const cat = ["회의록 AI 추천해줘", "한국어 회의 요약 툴?", "스타트업용 회의록 비교", "줌 회의 자동 기록 서비스", "무료 AI 회의록 앱"];
  for (const [i, t] of cat.entries()) {
    await db.prepare("INSERT INTO prompts (category_id, tier, ordinal, template, spec_version) VALUES (1, 'category', ?, ?, ?)").bind(i + 1, t, MEASUREMENT_SPEC.version).run();
  }
  const brand = ["{brand}은 어떤 서비스야?", "{brand} 가격 알려줘", "{brand}는 누구를 위한 서비스야?"];
  for (const [i, t] of brand.entries()) {
    await db.prepare("INSERT INTO prompts (category_id, tier, ordinal, template, spec_version) VALUES (1, 'brand', ?, ?, ?)").bind(i + 1, t, MEASUREMENT_SPEC.version).run();
  }
  await db.prepare("INSERT INTO companies (id, domain, name, aliases_json, category_id) VALUES (1, 'daglo.ai', '다글로', '[\"Daglo\"]', 1)").run();
  await db.prepare("INSERT INTO companies (id, domain, name, aliases_json, category_id) VALUES (2, 'newco.kr', '뉴코', '[]', 1)").run();
}
