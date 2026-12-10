/**
 * oracledb 미설치 환경용 스텁.
 * next.config 에서 패키지 resolve 실패 시에만 alias 된다.
 */

export const OUT_FORMAT_OBJECT = 4002;

export async function createPool(_attrs?: Record<string, unknown>): Promise<never> {
  throw new Error('oracledb 패키지가 설치되어 있지 않습니다.');
}

const oracledbStub = {
  OUT_FORMAT_OBJECT,
  createPool,
};

export default oracledbStub;
