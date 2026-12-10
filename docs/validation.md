# 검증 기록

2026-12-10, Cloud `/workspace/tenAPI`, Node v24.22.3 / npm 11.19.1, 운영 DB·운영 비밀 없이 실행했습니다.

| 검사 | 결과와 한계 |
|---|---|
| npm ci --include=dev | 최종 lockfile로 성공, 약 6초. 기본 npm cache 쓰기 불가로 /tmp/platform-api-npm-cache 사용 |
| npm run typecheck | src/test strict 타입 검사 성공 |
| npm run build | 성공, dist/main.js 생성. npm test/openapi도 build를 재실행 |
| npm test | 6개 실행, 6개 통과, 실패/skip 0 |
| npm run openapi | 성공, docs/openapi.json 생성 |
| npm audit --audit-level=moderate | 최종 의존성에서 0 vulnerabilities. 실행 시점의 레지스트리 결과 |
| 운영 등록/배포/재부팅/DB 변경 | 실행하지 않음 |

단위 3개: 설정/포트·HOST 우선순위 검증, DTO 추가 필드 거부·페이지 제한, DB 미구성/예외/종료 readiness 검증.

HTTP 통합 2개: Nest+Express 실응답과 OpenAPI 경로 확인, DB probe 대역의 정상→예외 전환에서 루트와 readiness 200→503 및 live 200 유지, 내부 오류 비노출과 request ID 확인. 테스트 전용 보호 컨트롤러에 인증 없음/위조 토큰·다른 사용자·사업장 헤더로 요청하면 모두 401. 이 테스트용 경로는 운영 앱에 등록되지 않습니다.

프로세스 e2e 1개: 임시 working directory의 `.env`에 잘못된 PORT/HOST를 넣고 실제 process 환경값을 지정, **dist/main.js 직접 실행**, 동적으로 고른 127.0.0.1 포트에 HTTP 요청, live 200 / ready·루트 503 확인, SIGTERM 정상 exit 0 및 30초 이내 종료 확인. 전체 해당 테스트 약 0.88초. 테스트 프로세스는 종료했고 서버는 남겨두지 않았습니다.

처음 설치한 TypeORM 0.3 계열의 간접 의존성에서 moderate 취약점이 확인되어 TypeORM 1.1.4로 교체했습니다. 최종 lockfile로 재설치·typecheck·전체 테스트·OpenAPI·audit를 다시 실행했습니다. npm의 @scarf/scarf 선택적 설치 스크립트 승인 알림이 있었으나 별도로 승인하지 않았고 빌드/테스트는 성공했습니다.

## 아직 입증하지 않은 조건

- 업무 DB 엔진과 같은 테스트 DB의 실제 연결·질의·바인딩·트랜잭션 commit/rollback, 정밀도/날짜 보존, pool/쿼리 timeout, 실제 DB 장애/스키마 누락·연결 종료.
- 실제 유효 인증과 잘못된 issuer/audience/만료 검증, 인증된 다른 사용자·사업장의 객체 접근 거부. 현재는 인증을 전부 거부하므로 이것을 객체 권한 검증 성공으로 간주하지 않음.
- 단도락 첫 읽기 기능의 경로·DTO·Entity·Repository·SQL·업무 결과.
- 운영 포트 3900 가용성, 도메인/TLS/Caddy, appuser/systemd, 배포 도구 300/600초 제한, 이전 commit 복구와 실제 요청 drain/DB 종료.
- 쓰기 idempotency와 중복 요청 원자성. 쓰기 기능 자체가 아직 없음.

위 조건은 docs/contracts.md의 자료와 테스트 DB 접근/승인이 필요합니다. 기반 코드는 실행 가능하지만 **업무 연계 완료/운영 준비 완료는 아닙니다**. 기본 DB probe는 의도적으로 false이며 배포 루트 검사에 503을 반환합니다.

Cloud 재사용을 위한 install_script(버전 확인/ci/typecheck/build)와 start_skill(기존 checkout 사용·실행·미연동 제한·검사)을 환경 초안에 저장했습니다. 초안 저장은 실행·새 환경 검증·게시가 아닙니다. 환경 설정에서 검토·저장한 뒤 게시해야 재사용 가능한 게시 버전이 됩니다.
