/**
 * 메일 발송 포트. 발송 서비스·보내는 주소는 아직 미정(H7: 서비스 이름·도메인을 정한 뒤) →
 * 기본 구현은 '설정 안 됨'으로 실패한다. 업체를 정하면 이 인터페이스 구현 하나만 추가한다.
 * 토큰이 담긴 링크와 받는 주소는 절대 로그에 남기지 않는다.
 *
 * 메일 링크 하나가 세 가지 일을 한다 (별도 비밀번호 로그인 없음, 11-30):
 *  1) 소유 확인  2) 결과 받기  3) 다시 들어오기(관리 권한 재발급)
 */
export interface WeeklyResult {
  /** 결과 화면 주소 (토큰 없음) */
  link: string;
  /** 관리 화면 주소 (수신 거부 포함, 토큰 없음) */
  manageLink: string;
  name: string;
  rankName: string;
  /** "지난주와 비슷해요 (오차 범위 안)" 같은 문장. 숫자 차이를 변화로 부르지 않는다 */
  change: string;
}

export interface MailSender {
  sendMagicLink(to: string, link: string): Promise<void>;
  sendWeeklyResult(to: string, r: WeeklyResult): Promise<void>;
}

export class MailNotConfigured extends Error {
  constructor() {
    super("mail_not_configured");
  }
}

export const unconfiguredMail: MailSender = {
  async sendMagicLink() {
    throw new MailNotConfigured();
  },
  async sendWeeklyResult() {
    throw new MailNotConfigured();
  },
};
