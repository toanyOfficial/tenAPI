# Platform API

단도락 등 여러 웹 프로젝트의 DB 접근과 공통 업무 규칙을 이관하는 독립 NestJS/Express 모듈형 모놀리스입니다. 웹은 인증된 서버 HTTP 요청을 사용하고 API의 Controller → Service → Repository → 기존 MySQL DB 순서로 접근합니다. 기존 웹 소스·운영 DB·배포 사이트는 이 작업에서 변경하지 않습니다.

현재 단도락 명세 135개 API/8개 작업과 MySQL 9.4.0 스키마를 반영하고 있습니다. **전체 업무 구현/인증 연계 완료 상태가 아닙니다.** 전체 항목별 상태는 [추적표](docs/dandorak-coverage.md), 범위와 미해결 조건은 [계약 문서](docs/contracts.md)를 보세요.

## 개발·빌드·실행

Node **24.22.3 LTS**, npm **11.19.1**을 활성화하세요. `.nvmrc`, `.node-version`, engines/packageManager와 package-lock.json을 저장소에 포함합니다.

```sh
npm ci --include=dev
npm run typecheck
npm test
npm run build
npm run openapi
cp .env.example .env
npm start
# 개발 watch: npm run start:dev
```

npm cache 쓰기 권한이 없는 Cloud에서는 `NPM_CONFIG_CACHE=/tmp/platform-api-npm-cache npm ci --include=dev`를 사용합니다. build는 DB·비밀 없이 dist/main.js를 생성하고 start는 정확히 node dist/main.js입니다. production에도 빌드 단계에서는 devDependencies가 필요합니다.

실제 DB 연결 설정은 [.env.example](.env.example)에 있습니다. DB_ENABLED=false가 기본입니다. true일 때 DB_HOST/DB_USER/DB_PASSWORD/DB_NAME이 필수이며 production은 검증된 TLS를 요구합니다. `.env`보다 process 환경변수가 우선합니다. HOST → HOSTNAME → 0.0.0.0 순이며 HOST를 명시하세요. PORT 3900은 제안값으로 가용성을 별도 확인해야 합니다.

## 현재 실행 동작

- GET /health/live: 200, DB 장애와 독립
- GET /health/ready 및 GET /: 초기화·DB·스키마·업무 출시 상태 검사, **현재는 503**
- GET /api/v1/dandorak/customer/district-policy: DDK-004 실제 DB 읽기 구현, 인증 guard가 현재 모든 운영 호출을 401로 거부
- 인증 프로토콜을 임의 도입하지 않았고 호출자가 보낸 user_id/project_id/tenant_id/admin은 신뢰하지 않음
- 문서의 후보 항목은 자동 CRUD/API/SQL로 실행하지 않음

`src/dandorak/domain`에는 명세의 일반 요금·보존·정수 견적·그룹 금액·취소/복원·장부·시간 조건·중복 방지 규칙이 있습니다. 이 함수들의 테스트 성공을 135개 API 완료로 간주하지 않습니다. DB·인증·외부 시스템의 빠진 계약은 계약 문서에 명시합니다.

OpenAPI 3.1 문서는 [docs/openapi.json](docs/openapi.json)에 생성합니다. 헬스 및 미출시 DDK-004만 문서화하며 외부 Swagger UI는 열지 않습니다.

## 동일 엔진 DB 검증

```sh
npm run test:mysql
```

이 명령만 격리된 **MySQL 9.4.0** Docker 컨테이너를 만들고 제공된 DDL과 합성 fixture를 적용합니다. digest로 고정한 이미지가 필요하며 종료 시 컨테이너/데이터/임시 인증 자료를 제거합니다. 운영 DB 주소를 입력받지 않습니다. 테스트 전용 RSA 공개키는 로컬 관리 컨테이너에서 안전하게 가져와 고정하며 무검증 공개키 수집을 허용하지 않습니다. Docker는 이 검증 도구에만 필요하고 운영 실행 계층이 아닙니다. 일반 npm test는 외부 DB 없이 단위·HTTP 통합·프로세스 e2e를 수행합니다.

[API·DB·인증 계약](docs/contracts.md) · [배포·이전·rollback](docs/operations.md) · [검증 기록](docs/validation.md)
