import { DocHead } from "../components/Paper";

/**
 * 개인정보 처리방침 (레드팀 필수 6). 보호책임자 정보는 운영자가 제공해야 한다(H9) → 비어 있으면 공개 전 차단 대상.
 */
const OFFICER = import.meta.env.VITE_PRIVACY_OFFICER as string | undefined;
const CONTACT = import.meta.env.VITE_PRIVACY_CONTACT as string | undefined;

export function Privacy() {
  return (
    <div className="prose">
      <DocHead left="개인정보 처리방침" right="시행 전 초안" />
      <h1 className="t1">개인정보 처리방침</h1>
      <h2>1. 수집 항목과 목적</h2>
      <ul>
        <li>회사 도메인, 서비스 이름, 카테고리: AI 평가와 결과 제공 (개인정보 아님)</li>
        <li>[필수, 이메일 확인을 고른 경우] 이메일 주소: 회사 소유 확인 링크 발송</li>
        <li>[선택] 같은 이메일로 매주 결과 알림 받기 (광고성 정보 수신 동의)</li>
        <li>접속 IP: 남용 방지(요청 횟수 제한). 원문을 저장하지 않고 해시값만 저장합니다.</li>
      </ul>
      <h2>2. 보유 기간</h2>
      <ul>
        <li>이메일: 알림 해지, 삭제 요청, 마지막 방문 후 1년 중 가장 빠른 날 파기</li>
        <li>IP 해시: 2일 이내 파기</li>
        <li>회사 평가 기록: 삭제 요청 시 즉시 파기</li>
      </ul>
      <h2>3. 동의를 거부할 권리</h2>
      <p>필수 항목에 동의하지 않으면 이메일 소유 확인을 쓸 수 없습니다. 대신 사이트에 확인 코드를 올리는 방식은 이메일 없이 쓸 수 있습니다. 선택 항목은 거부해도 서비스 이용에 제한이 없습니다.</p>
      <h2>4. 삭제·정정</h2>
      <p>회사 관리 화면의 "내 회사 정보 전부 삭제" 버튼으로 즉시 지울 수 있습니다. 관리 권한이 없으면 아래 연락처로 요청해 주세요.</p>
      <h2>5. 처리 위탁·국외 이전</h2>
      <p>서비스는 Cloudflare(호스팅·데이터베이스)에서 운영되고, AI 측정은 Anthropic API로 합니다. AI 측정 질문에는 회사 이름만 들어가고 이메일·IP는 보내지 않습니다.</p>
      <h2>6. 개인정보 보호책임자</h2>
      <p>{OFFICER && CONTACT ? `${OFFICER} · ${CONTACT}` : "공개 전에 등록 예정"}</p>
    </div>
  );
}
