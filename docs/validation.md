# 검증 기록

2026-12-10 Cloud `/workspace/tenAPI`, Node v24.22.3 / npm 11.19.1. 사용자가 제공한 MySQL 9.4.0 스키마와 API Excel 명세를 기준으로 검증했습니다. 운영 DB/웹/배포 서버에는 접속하지 않았습니다.

| 검사 | 결과 |
|---|---|
| npm ci --include=dev | 최종 mysql2 포함 lockfile로 성공(약 12초), Cloud npm cache는 /tmp 사용 |
| npm run typecheck | src/test strict 타입 검사 통과 |
| npm run build | 운영 DB·비밀 없이 dist/main.js 생성 |
| npm test | 34개 통과, 실패/skip 0 |
| npm run test:mysql | 12개 통과(부모 테스트 1개+실제 검사 11개), 실패/skip 0 |
| npm run openapi | OpenAPI 3.1.0 생성, 헬스와 미출시 DDK-004 문서화 |
| npm audit --audit-level=moderate | 실행 시점 취약점 0건 |

## 일반 테스트

요금 경계·무료 수거·PRODUCT 집계·단가/기존 요금 보존·수동 권한 검증, 정수 견적과 편집/분할 보존 대상, 매핑 1:N·취소 원천/과다 배분·그룹 완료·미수/선수, 취소/복원·버전 충돌·커밋 후 abort 금지, 공개 메뉴 후보·범위 권한 결정, KST 전날 15시 및 작업 시간 조건, 장부·DECIMAL 정밀도, 페이지 제한/offset 안전성을 검사했습니다.

메모리 **대역**에서는 동시 요청 12건에 한 번의 업무 변경/알림 enqueue, canonical hash 충돌, 주체 범위 분리, 재사용 전 권한 재검사, 실패 rollback, provider 중복 키 계약을 검사했습니다. 이것을 실제 SMS/FCM 발송 검증으로 간주하지 않습니다.

HTTP 통합은 위조 신원 헤더/토큰 거부, 오류 requestId·내부정보 비노출, probe 대역 상태 전환을 검사합니다. 프로세스 e2e는 dist/main.js 직접 실행, process PORT/HOST의 .env 우선순위, live=200/ready·root=503, SIGTERM exit 0과 30초 이내 종료를 확인합니다.

## 실제 MySQL 9.4.0 테스트

`npm run test:mysql`은 digest로 고정한 이미지로 로컬 관리 컨테이너 한 개를 만들고 임시 포트·DB·합성 자격증명을 사용합니다. 테스트가 운영 주소를 받지 않으며 제공된 스키마 중 대상 38개 테이블과 합성 fixture만 넣습니다. 종료 때 컨테이너/데이터/임시 신뢰 자료를 제거합니다. Docker는 선택적 검증 도구이며 운영 필수 계층이 아닙니다.

1. MySQL VERSION()=9.4.0과 38개 EntitySchema 메타데이터, synchronize/migrationsRun=false, 민감 컬럼 기본 선택 제외.
2. DDK-004 실제 SQL과 DTO 필드, 파라미터 바인딩에 대한 SQL injection 문자열의 무결과, 미인증/다른 서비스 범위 거부.
3. BIGINT 9007199254740993, DECIMAL(18,4), DATETIME 문자열의 정확한 보존.
4. 실제 트랜잭션 commit과 실패 rollback.
5. Controller→Service→Repository→MySQL HTTP 성공 envelope 및 추가 query 필드 400. 신원 어댑터는 **테스트 전용** 대역이며 운영 인증 구현이 아님.
6. 쿼리 client deadline 2초와 실패 후 풀 재사용. 이 검사에서만 서버 SELECT timeout을 해제해 client 한계를 독립 검증하며 production 설정은 해제하지 않음.
7. 필요한 테이블이 없을 때 DB readiness 실패 및 복원 후 성공.
8. 기존 mutation 테이블의 고유키 예약으로 동시 4요청의 한 번 쓰기, 새 연결 후 결과 재사용, 다른 본문 409.
9. 실패한 업무 변경과 idempotency 예약이 함께 rollback되어 안전하게 재시도됨.
10. 풀 10개 점유 시 추가 요청 즉시 거부와 무제한 대기열 없음.
11. **실제 테스트 DB 컨테이너 중단** 시 HTTP readiness 200→503, root=503, live=200 유지. 이 테스트의 health 구성은 DB probe만 사용하는 테스트 구성이고 실제 앱의 미출시 gate는 계속 false임.

MySQL caching_sha2_password의 공개키는 로컬 관리 컨테이너에서 직접 읽어 고정했습니다. 무검증 공개키 검색·TLS 검증 해제로 설치 문제를 우회하지 않았습니다. 테스트의 loopback DB는 명시적인 개발용 TLS-disabled 설정과 신뢰한 RSA 공개키를 사용하며, production은 검증된 TLS를 필수로 합니다. 실제 운영 인증서/네트워크는 별도 미검증입니다.

## 남은 수용 조건

- 운영 인증 발급자·서비스 신원·사용자 위임 검증, 실제 관리자/사업장/주문 객체 권한. 현재 기본 guard는 업무 요청을 전부 401로 거부합니다. 테스트의 권한 대역/도메인 결정은 실제 사용자 간 주문 접근 검증을 대체하지 않습니다.
- 135개 전체 API/8개 작업 완성. 상태는 docs/dandorak-coverage.md에 구분했습니다. 원가/레시피 5개 테이블은 덤프에 없으며 JSON·이미지·상태 집계·결제 하위 모델·외부 연계 계약도 필요합니다.
- 실제 주문/견적/복수 결제요청/가용성 집계의 원자적 저장, SMS/FCM 커밋 후 재시도와 provider 중복 방지. idempotency DB 어댑터는 아직 운영 컨트롤러에 연결하지 않았습니다.
- 운영 DB TLS CA/호스트/최소 권한 계정, 저장 시간대/반올림·분수 원화 정책, 카드 암호화/토큰/키 관리, 파일·문서 템플릿, 운영 트래픽 종료 drain.
- 운영 3900 포트 점유 해소·도메인/Caddy/systemd/appuser/배포 제한·rollback 성공. 사용자 제공 배포 로그는 실패 상태이며 이번 작업에서 운영 복구·배포를 수행하지 않았습니다.

현재 업무 출시 gate가 false라서 DB 검사에 성공해도 ready/root=503입니다. 통과를 위해 이를 200으로 우회하지 않습니다. DB/인증 연계 완료·운영 준비 완료라고 주장하지 않습니다.
