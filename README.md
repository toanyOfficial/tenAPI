# Platform API

여러 웹 프로젝트의 공통 DB 접근과 실제로 동일한 업무 규칙을 단계적으로 이전하기 위한 독립 NestJS/Express API입니다. 첫 대상은 단도락 OPS의 Next.js **서버** 계층입니다. 현재는 기반 구현이며 업무 DB·인증·첫 읽기 계약은 미제공 상태입니다. 실제 연동이 완료된 서버가 아닙니다.

## 개발 및 실행

Node.js **24.22.3 LTS**, npm **11.19.1**을 고정합니다(`.nvmrc`, `.node-version`, `engines`, `packageManager`). Node 버전 관리 도구로 해당 버전을 활성화하세요. lockfile은 저장소에 포함하며 업데이트 시 함께 검토합니다.

```sh
npm ci
npm run typecheck
npm run build
npm test
# 개별 실행: npm run test:unit / test:integration / test:e2e
npm run openapi
cp .env.example .env
npm start
# 개발 시에만: npm run start:dev
```

쓰기 가능한 기본 npm 캐시가 없는 Cloud에서는 `NPM_CONFIG_CACHE=/tmp/platform-api-npm-cache npm ci`를 사용합니다. 배포 빌드에는 TypeScript 등 devDependencies가 필요하므로 `npm ci --include=dev`를 사용하거나 NODE_ENV=production의 devDependencies 생략을 해제해야 합니다.

`build`는 비밀값·DB 접속·DDL 없이 `dist/main.js`를 생성합니다. `start`는 정확히 `node dist/main.js`입니다. 환경변수는 프로세스 값이 `.env`보다 우선합니다. HOST → HOSTNAME → 0.0.0.0 순이며 배포에서는 `HOST=0.0.0.0`을 명시하세요. PORT 기본 제안은 3900입니다. 잘못된 PORT/HOST/NODE_ENV는 시작 실패로 처리합니다. DB와 인증을 활성화할 설정은 계약이 확정된 뒤 필수 검증과 함께 추가해야 합니다.

- `GET /health/live`: 200, DB 장애와 독립
- `GET /health/ready`, `GET /`: 동일한 readiness 판정, 현재는 의도적으로 503
- 위 세 경로는 `/api/v1`과 인증에서 제외
- 향후 업무 경로 `/api/v1/dandorak/...`: 계약 확정 후 추가
- 나머지 등록되는 컨트롤러는 기본 인증 거부. 현재 유효한 인증을 발급하거나 허용하는 구현은 없음

OpenAPI는 [docs/openapi.json](docs/openapi.json)에 저장하며 `npm run openapi`로 갱신합니다. 문서는 오프라인 계약 파일로 제공하며 공개 Swagger UI 경로는 열지 않습니다.

## 구조와 경계

`src/dandorak`는 단도락 전용 모듈입니다. 업무 구현 시 Controller → Service → Repository → TypeORM Entity/DB 순서를 따릅니다. Controller는 DTO/HTTP만 처리하고, Service가 권한·업무 규칙·트랜잭션을 관리합니다. 공통 모듈은 실제로 동일한 규칙만 추출합니다. 임의 SQL·테이블명을 받는 API, 마이크로서비스, Redis, 큐는 없습니다.

현재 구현: strict TypeScript, whitelist/추가 필드 거부 ValidationPipe, 페이지 크기 1~100 DTO, 서버 생성 request ID, 내부 정보가 없는 공통 오류, 기본 인증 거부, 헬스 경로, SIGTERM 종료, OpenAPI 생성, 단위·HTTP 통합·프로세스 e2e 테스트. 업무 Entity/Repository/SQL, 실제 인증/객체 권한, DB 연결은 아직 구현하지 않았습니다.

[계약 및 필요한 자료](docs/contracts.md) · [배포/이전/rollback](docs/operations.md) · [검증 결과](docs/validation.md)
