import { MIN_PASSWORD_LENGTH, type LoginProblem } from "../../shared/login.ts";
import { RequestError } from "../account.ts";
import { explainWalletError } from "./providers.ts";

const PROBLEMS: Record<LoginProblem, string> = {
  originNotAllowed: "이 주소에서는 월렛을 쓸 수 없다. 서버의 WEBLOX_ORIGIN 설정에 이 주소를 넣어야 한다.",
  tooMany: "시도가 너무 많다. 10분 뒤에 다시 해야 한다.",
  badAddress: "월렛 주소를 읽지 못했다.",
  badSignature: "월렛 서명을 확인하지 못했다. 다시 시도해야 한다.",
  noAccount: "아이디에 연결되지 않은 월렛이다. 회원가입하거나 로그인한 뒤 연결해야 한다.",
  otherWallet: "이 아이디에는 이미 다른 월렛이 연결되어 있다.",
  badId: "아이디는 한글, 영문, 숫자, 밑줄로 2자에서 20자까지 쓸 수 있다.",
  badPassword: `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 한다.`,
  idTaken: "이미 있는 아이디이다.",
  wrongPassword: "아이디나 비밀번호가 맞지 않는다.",
};

export function explain(error: unknown): string {
  const known = error instanceof RequestError ? PROBLEMS[error.code as LoginProblem] : explainWalletError(error);
  return known ?? "요청에 실패했다. 다시 시도해야 한다.";
}
