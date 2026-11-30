/**
 * 메일 발송 포트. 발송 서비스는 아직 미정(H7) → 기본 구현은 '설정 안 됨'으로 실패한다.
 * 토큰이 담긴 링크는 절대 로그에 남기지 않는다.
 */
export interface MailSender {
  sendMagicLink(to: string, link: string): Promise<void>;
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
};
