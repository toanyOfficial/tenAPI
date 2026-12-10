# tenAPI

단도락 DB 접근과 데이터 처리 규칙을 중앙화하는 NestJS/Express 모듈형 API입니다. 개발 기준은 `DANDORAK_API_DEVELOPMENT_SPEC_v2.xlsx`의 **HTTP API 118개·내부 작업 8개**입니다. 기존 PR #3의 MySQL 매핑과 계산 규칙을 보존하고 후속 API를 구현했습니다.

UI, 채널별 승인·접수 가능 시간 판단, 이미지 파일, 문자/FCM 발송, 주소 검색, 네이버 수집, AI 분석은 호출 프로젝트가 담당합니다. 식재료·레시피 API 17개는 제외했습니다. 기존 웹 소스·운영 DB·운영 배포는 변경하지 않았습니다.

## 개발 및 실행

Node **24.22.3**, npm **11.19.1** (`.nvmrc`, `.node-version`, package.json 참조).

```sh
npm ci --include=dev
cp .env.example .env
npm run typecheck
npm test
npm run test:mysql
npm run build
npm start
```

`test:mysql`만 로컬 Docker의 격리 MySQL **9.4.0**을 생성·삭제합니다. 제공 DDL과 합성 데이터로 검증하며 운영 접속 정보를 받지 않습니다. Docker는 개발 검증 도구이며 운영 실행 계층의 필수 구성은 아닙니다.

`npm run build`는 DB·비밀 없이 `dist/main.js` 및 문서 양식 자산을 생성합니다. `npm start`는 `node dist/main.js`를 실행합니다. 운영 환경에서 빌드하려면 devDependencies를 포함해 설치합니다. process PORT/HOST가 `.env`보다 우선합니다.

## API와 검증

- [OpenAPI 3.1](docs/openapi.json): `npm run openapi`로 재생성. 모든 업무 경로는 `/api/v1/dandorak` 아래입니다.
- [구현·검증 추적표](docs/dandorak-coverage.md): 실제 DB HTTP 검증에 근거한 API별 상태.
- [데이터·업무 계약](docs/contracts.md), [인증과 Next.js 호출 예시](docs/authentication.md), [검증 결과](docs/validation.md).
- [자동 배포 실행 조건·이전·rollback](docs/operations.md).

DB 연결/스키마 및 인증 설정이 갖춰지면 `/`와 `/health/ready`는 200, 준비되지 않으면 503입니다. `/health/live`는 DB 장애와 독립적으로 200을 반환합니다. 인증이 없는 기본 `.env.example`은 fail closed 상태입니다. API 도메인은 아직 정해지지 않았습니다.

서버 간 테스트 인증까지 검증한 결과이며, 운영 웹 로그인 연계·운영 인증/DB 설정·실제 발송·운영 배포를 완료했다는 뜻은 아닙니다. 이 PR은 자동 병합하지 않습니다.
