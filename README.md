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
PORT=3900 npm start
```

`test:mysql`만 로컬 Docker의 격리 MySQL **9.4.0**을 생성·삭제합니다. 제공 DDL과 합성 데이터로 검증하며 운영 접속 정보를 받지 않습니다. Docker는 개발 검증 도구이며 운영 실행 계층의 필수 구성은 아닙니다.

`npm run build`는 DB·비밀 없이 `dist/main.js` 및 문서 양식 자산을 생성합니다. `npm start`는 `node dist/main.js`를 실행합니다. 운영 환경에서 빌드하려면 devDependencies를 포함해 설치합니다. PORT와 NODE_ENV는 실행 명령/systemd에서 지정합니다. listen은 `127.0.0.1` 고정이며 HOST/HOSTNAME은 무시합니다. `.env`는 DB·카드 설정과 테스트 화면 관리자 설정을 읽습니다.

## 브라우저 테스트 화면

로컬에서 바로 시험하려면 의존성 설치 후 `npm run console:local`을 실행하세요. [테스트 콘솔](http://127.0.0.1:3900/console)에 터미널의 임시 계정으로 로그인한 뒤 **예시 입력 → 요청 미리보기 → 요청 보내기**를 눌러 보세요. 이 명령은 DB를 비활성화하므로 DB가 필요한 API는 503을 반환합니다.

브라우저로 첫 주소(`/`)에 접속하면 `/console` 로그인 화면으로 이동합니다. 단일 관리자 로그인 후 API 선택·입력·실행·응답 확인을 할 수 있습니다. ADMIN_ID/ADMIN_PASSWORD/SESSION_SECRET 설정과 HTTPS 연결 방법은 [테스트 화면 안내](docs/console.md)를 참고하세요. 기존 내부 API는 localhost 전용이며, 외부 브라우저에는 화면 경로만 연결합니다.

## API와 검증

- [OpenAPI 3.1](docs/openapi.json): `npm run openapi`로 재생성. 모든 업무 경로는 `/api/v1/dandorak` 아래입니다.
- [구현·검증 추적표](docs/dandorak-coverage.md): 실제 DB HTTP 검증에 근거한 API별 상태.
- [데이터·업무 계약](docs/contracts.md), [localhost 내부 호출과 Next.js 예시](docs/internal-api.md), [검증 결과](docs/validation.md).
- [자동 배포 실행 조건·이전·rollback](docs/operations.md).

DB 연결/필요 스키마가 준비되면 `/`와 `/health/ready`는 200, 준비되지 않으면 503입니다. `/health/live`는 DB 장애와 독립적으로 200을 반환합니다. 기본 `.env.example`은 DB 비활성이라 ready/root가 503입니다. 서버 간 비밀키나 프로젝트별 API 접근 목록은 필요하지 않습니다.

같은 호스트의 호출 프로젝트를 신뢰하는 내부 API입니다. 사용자 로그인·역할 확인은 호출 웹 서버가 담당하며 사용자 메타데이터는 서명되지 않은 주장입니다. 업무 API의 외부/Codex 직접 접근은 후속 개발입니다. 운영 웹 변경·운영 DB 접속·배포·PR 병합은 수행하지 않습니다.
