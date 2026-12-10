# 단도락 API·DB·인증 계약

## 근거와 구현 상태

사용자가 제공한 `DANDORAK_API_DEVELOPMENT_SPEC.xlsx`의 HTTP API 135개·내부 작업 8개를 `src/dandorak/spec/catalog.json`과 [전체 추적표](dandorak-coverage.md)에 보존합니다. 원문 필드 후보를 확정된 API/DB 계약으로 간주하지 않습니다. 표에 이름이 있다는 사실은 구현 완료를 뜻하지 않습니다.

추가 제공된 `dandorak.zip/dandorak.sql`은 MySQL Community Server **9.4.0**의 스키마이며 테이블 43개, INSERT 0개입니다. 따라서 `mysql2`를 추가했습니다. 명세에서 사용하지 않는 송금/수취인 관련 4개 및 `dandorak_payment`를 제외한 38개 테이블의 물리 컬럼 타입·nullable·PK·정밀도를 TypeORM EntitySchema로 매핑했습니다. 데이터는 복제하지 않았습니다. 스키마 출처/해시는 [provenance.json](schema/provenance.json)에 기록합니다.

`GET /api/v1/dandorak/customer/district-policy` (DDK-004)는 Controller → Service → Repository → 실제 MySQL 읽기를 구현했습니다. 현재 운영 인증 guard는 전부 거부하므로 외부 업무 호출에 401을 반환합니다. 테스트에서만 신뢰된 사용자 대역을 주입해 SQL·HTTP 계약을 검증합니다. 나머지 API를 가짜 성공 응답/범용 SQL/자동 CRUD로 생성하지 않았습니다.

## HTTP 계약

업무 JSON 성공: `{ "data": ..., "requestId": "server-generated-uuid" }`

오류: `{ "error": { "code": "...", "message": "..." }, "requestId": "..." }`

`X-Request-ID`는 API가 생성합니다. 외부 request ID나 신원 헤더를 그대로 믿지 않습니다. 400 입력, 401 미인증, 403 권한, 404 없음, 409 충돌, 422 업무 검증, 429 제한, 500 내부 오류, 503 의존성/미확정 계약을 구분합니다. 예외/SQL/입력/토큰/전화번호를 응답에 복사하지 않습니다. production 로그에는 requestId·HTTP 상태·처리 시간만 기록하며 호출 주체는 실제 인증 어댑터 연계 후 검증된 ID만 추가해야 합니다.

페이지 목록의 공통 DTO는 page≥1, pageSize 1~100입니다. Repository는 안정적인 정렬과 같은 범위의 total을 제공해야 합니다. 기존 명세의 limit/offset 후보는 최종 API별 계약에서 정리해야 합니다. 파일 응답은 StreamableFile과 MIME/Content-Disposition을 사용하고 JSON envelope에서 제외합니다. 실제 파일·HTML 템플릿/엑셀 계약은 미확정입니다.

헬스 정상 응답은 `{ "status": "ok" }`로 별도 유지합니다. 사용자 원래 요구의 `/health/live`, `/health/ready`, `/`가 prefix/인증 예외입니다. 명세 DDK-134의 `/api/v1/health/ready`와 ‘DB 연결만 확인’은 기존의 ‘초기화·DB·필요 스키마 확인’ 요구와 다릅니다. 이를 임의로 대체하거나 우회하지 않았습니다. 내부 노출 범위는 Caddy/방화벽에서 별도 운영 설정해야 하며 이 작업에서 변경하지 않았습니다.

OpenAPI는 3.1.0으로 생성합니다. DDK-004는 미출시 상태를 설명에 표시합니다. 135개 API의 미확정 모델을 임의의 OpenAPI 스키마로 공개하지 않습니다.

## MySQL 연결과 안전 조건

`DB_ENABLED=false`가 기본이며 설치·build·OpenAPI 생성은 DB 없이 가능합니다. true일 때 DB_HOST/DB_USER/DB_PASSWORD/DB_NAME이 필수이고 DB_PORT 기본은 3306입니다. process 환경변수가 .env보다 우선합니다. production은 검증된 TLS를 요구하고 사설 CA는 DB_TLS_CA_FILE로 설정합니다. DB_SERVER_PUBLIC_KEY_FILE은 개발/격리 테스트에서 신뢰된 경로로 받은 RSA 공개키를 고정하는 용도입니다. 네트워크에서 공개키를 무검증으로 가져오는 옵션은 활성화하지 않습니다. DATABASE_URL은 지원하지 않습니다.

DataSource는 synchronize=false, migrationsRun=false, dropSchema=false, logging=false입니다. 서버 시작/설치/빌드에서 DDL/migration을 실행하지 않습니다. pool 10, 연결 3초, 대기열 비활성(가득 차면 즉시 실패), 쿼리 client deadline 2초입니다. 연결별 SELECT max_execution_time=1.8초, InnoDB lock wait=2초를 설정합니다. TypeORM 자체 질의에도 enableQueryTimeout/maxQueryExecutionTime=2초를 설정합니다. 쿼리 client timeout 시 연결을 파기해 풀에 재사용하지 않습니다. 긴 쓰기 질의의 서버 중단 시점까지 항상 2초라고 보장하지는 않습니다.

readiness DB probe는 SELECT 1과 제공된 38개 매핑의 테이블·컬럼명/기본 타입 존재를 읽기 전용으로 검사합니다. 인덱스·FK·모든 업무 제약의 충분성 검증을 대체하지 않습니다. HTTP readiness 예산은 2.5초입니다. **DB 검사 성공만으로 전체 readiness를 true로 바꾸지 않습니다.** 인증/업무 계약이 미출시 상태라 현재 root/ready는 503입니다.

Repository SQL은 고정된 테이블/컬럼을 사용하고 입력을 바인딩합니다. 단도락 외 서비스는 별도 namespace·scope·Repository 경계를 사용합니다. 업무 API에서 임의 SQL/테이블명은 받지 않습니다. 트랜잭션은 같은 SqlSession/연결에서 START→업무 변경→COMMIT, 실패 시 ROLLBACK하며 종료 때 DataSource를 닫습니다.

BIGINT/DECIMAL/DATE/DATETIME/TIMESTAMP는 드라이버에서 문자열로 받아 정밀도와 원본 표현을 유지합니다. INT UNSIGNED인 DDK-004 금액은 JSON 정수로 정확히 표현 가능합니다. 큰 정수 계산은 bigint 후 문자열로 반환합니다. DECIMAL에 소수 원화가 있으면 임의 반올림하지 않고 계약 대기 오류를 냅니다. 업무 시간은 Asia/Seoul이나 기존 DATETIME/TIMESTAMP 저장 시간대는 확인 전 임의 UTC 변환하지 않습니다.

## 구현된 업무 규칙의 범위

- DB가 제공한 119/91 단가를 입력으로 일반 배송/수거 요금 수량을 계산합니다. PRODUCT만 N에 포함합니다. 단가는 코드에 고정하지 않습니다. 수거 없음/무료·N×Pp<D·동일 경계·초과를 구분합니다.
- feeBasis가 같으면 기존 서비스 품목과 단가를 보존하고 명시적 재계산을 구분합니다. feeBasis는 모든 영향 입력에서 Repository가 생성해야 하며 아직 DB 어댑터가 없습니다. 단골 계약/매장 픽업/수동 금액→수량 변환 규칙을 추측하지 않습니다.
- 정수 견적 합계·할인 계산, 편집/분할 견적 보존 대상 분류를 제공합니다. 과도 할인·부가세/반올림·분할 기준은 미확정입니다. 기존 복수 결제요청 동기화는 아직 없습니다.
- 결제 매핑의 양수 금액, 취소 원천 제외, 중복/과다 배분, 전체 그룹 완료, 미수·선수 금액을 검사합니다. 내부 link 계산 모델은 실제 map 테이블 한 행에 양쪽 ID를 넣는 모델이 아닙니다. 실제 테이블은 한 행에 quote/card/tax/remain 중 정확히 하나만 허용하고 그룹으로 묶이므로 저장 어댑터는 별도 구현해야 합니다. 자동 후보 동일성/우선순위/허용 오차는 미확정입니다.
- 취소/복원을 명시적 명령으로 구분하고 version 충돌, 관리자 복원, 상태가 실제로 바뀔 때만 집계/취소 알림이 필요함을 계산합니다. 실제 취소 쓰기·집계 SQL·문자는 미구현입니다.
- 스키마의 장부 계산식(previous+order-payment+adjustment), 후속 잔액 계산과 공개 메뉴 후보 조건을 제공합니다. 장부 정렬/키 정규화와 이미지 저장 위치는 미확정입니다.
- 고객 전날 15:00 KST cutoff와 JOB-003/004/005의 시간 조건 함수를 제공합니다. 명세에 따라 접수/상담 승인 정책은 호출 서비스 책임이며 API가 관리자 승인 여부를 입력 플래그로 믿지 않습니다.

## 중복 방지와 커밋 후 알림

IdempotentCommands는 검증된 서비스/사용자/업무/대상으로 키 범위를 분리하고, 검증된 body·path·query·version의 canonical SHA-256을 비교합니다. 같은 키·같은 요청은 결과 재사용, 다른 요청은 409입니다. 재사용 전에도 권한을 다시 확인합니다.

MysqlCommandStore는 기존 `dandorak_kakao_order_mutations`를 사용하는 **미활성 opt-in 어댑터**입니다. 새 API의 범위 해시를 p1로 시작하는 64자 저장 ID로 만들어 기존 외부 request ID와 분리합니다. PK 예약→업무 쓰기→result_json 저장이 한 트랜잭션에 포함되며 미완료 예약은 커밋하지 않습니다. 동시 재시도·재연결 후 재사용·실패 원자성은 실제 MySQL에서 검증합니다. 운영 연결/컨트롤러에는 아직 등록하지 않았습니다. 운영 사용 전 기존 호출자와의 키 구획, 결과 개인정보/보관·만료·삭제, operation API 소유권 계약을 확정해야 합니다.

알림은 트랜잭션 내 고유 event key enqueue와 커밋된 outbox 선점/발송/재시도 포트로 분리합니다. 실제 SMS outbox 스키마·provider와 FCM 어댑터/스케줄러는 아직 없습니다. provider의 idempotency가 없으면 send 후 ack 전 crash에서 정확히 한 번 발송을 보장할 수 없습니다. 이 제한을 숨기지 않습니다.

## 남은 자료와 확인 사항

1. 서비스 자격증명, 사용자/승인 주체 위임, issuer/audience/폐기·회전·만료·재사용 방지 계약. 실제 관리자 역할·주문/고객/사업장 소유권의 권위 있는 출처. push_subscriptions의 역할 문자열을 인증 근거로 사용하지 않습니다.
2. 누락 DDL: ingredient, ingredient_price, ingredient_unit_conversion, recipe, recipe_item.
3. 이미지 저장 위치/관계와 included_item_set, item_set, category_set의 비식별 JSON 구조. 현재 item 테이블에는 이미지 컬럼이 없습니다. checklistIds의 주문 연결 관계도 덤프에 없습니다.
4. 일반/단골/픽업의 입력 검증, 수동요금 의미, 주문가능 smooth/busy/closed 임계치·수동 우선 정책, 주문 상태/시간대·결제/설문 하위 타입, 버전 토큰 방식. order_header에는 전용 version 컬럼이 없고 timestamp는 nullable이므로 임의 version 컬럼을 추가하지 않습니다.
5. 카드 암호화/복호화·키 관리/결제 토큰 연계. 평문 카드 응답 금지와 명세의 cardNumber 출력 후보는 마스킹/최소 반환으로 확정해야 합니다.
6. 문자/FCM/주소검색/네이버 수집 계약, 파일 형식/크기/템플릿·업로드 중복 ID 기준, 작업 재시도/lease/운영 실행 책임.
7. 실제 접속 주소·TLS CA와 최소 권한 계정은 비밀 환경 설정으로만 제공. 운영 DB 변경·DDL·배포·기존 웹 수정은 별도 승인 없이는 실행하지 않습니다.
