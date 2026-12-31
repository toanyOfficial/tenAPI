# S0–S7 공식 홈페이지 및 내부 API 호환성 검사

[검증 계획](../docs/dandorak_web-api-verification-plan.md)의 첫 실행 단위다. S0 착수 시 tenAPI main d887504, official main 0c40d95, web main e8514ac 및 refactor/tenapi-db-access d6d4e81은 [분석 기준](../docs/dandorak_web-api-gap-analysis.md)과 같았다. web은 DB223–236을 포함한 236개 매핑을 유지한다. 현장 카드 자동 완료와 매출·정산의 실제 차등 검사는 각각 W126과 W023·031 구현 시 수행한다.

## 실행

Node 24, git, tar가 필요하다. 빠른 검사에는 루트와 내부 조회 전용 패키지가 필요하다. 통합 검사에는 로컬 Docker, Bun(시험 버전 1.5.0), Chromium 및 고정 커밋을 포함한 두 저장소의 이력이 필요하다. tenAPI 루트에서 실행한다.

```sh
npm ci --ignore-scripts
npm ci --prefix src/internal --ignore-scripts --legacy-peer-deps
npm run verify:contracts
npm ci --prefix verification --ignore-scripts
OFFICIAL_REPO=../dandorak_official BUN_BIN=bun CHROMIUM_BIN=/usr/bin/chromium npm run verify:s6
```

- verify:contracts는 기존 공급자와 내부 인증·결과 조회·보고 판정을 검사한다. PR 자동 검사 범위다.
- verify:dandorak-official은 통합 검사만, verify:s1과 기존 이름 verify:s0는 위 두 검사를 실행한다. GitHub Actions의 전체 검사는 main에서 수동 실행(full 선택)하며 official 단일 저장소의 contents 읽기 전용 OFFICIAL_REPO_READ_TOKEN이 필요하다. PR 코드에 이 비밀을 제공하지 않는다.
- verify:all은 web 차등 검사와 혼합 부하가 PENDING이고 현장 확인이 MANUAL인 동안 비정상 종료한다. 검증 범위별 결과는 verification/reports/실행ID/summary.json 및 summary.md에 저장한다. 실패 시 phase를 확인한다. 기동 준비, Docker, 기준 지문 불일치는 BLOCKED다. 환경을 복원한 후 재실행한다. 어떤 검사도 배포하지 않는다.

## 비교 방식

sandbox.js의 SHA로 추출한 기존 서버와 작업 트리 서버를 비교한다. 공급자 lock 변경 시 기준 의존성을 분리하기 전까지 차단한다. official은 잠금 파일이 없어 양쪽 모두 verification/package-lock.json으로 동결했다. 각 프로세스는 임시 인증 정보로 실행한다. 일회용 MySQL 9.4.0 컨테이너에 동일한 합성 데이터로 두 DB를 만들고 각각 별도 SELECT 계정을 준다. 운영 DB 접속 설정은 사용하지 않는다.

기존 버전에서 먼저 확보한 42건의 상태·계약 헤더·JSON 지문을 contracts/dandorak_official/baseline.sha256과 비교한다. 기준이 달라지면 후보 비교를 중단한다. 갱신은 기존 버전만 독립 실행한 결과와 변경 이유를 검토한 별도 커밋으로 제한한다. 이후 후보의 각 응답을 대조한다. 공개 메뉴와 DB 상태 응답은 고정 OpenAPI로도 검사한다. official 자체 테스트와 Bun에서 실행한 Express 앱의 최종 응답, Chromium의 메뉴 표시 문구·정렬·이미지 확대·전체 해제·재선택을 확인한다. 이미지 파일은 합성 PNG다. 화면 비교는 표시 내용과 동작 기준이다.

42건은 OFF-RT 번호와 일대일 대응하지 않는다. 실제 자산, 운영 Bun 버전, 장애 주입·응답 역전, 운영 호스트의 성능·풀 용량과 복구, OFF-M-01–11은 별도 검증이 필요하다. 로컬 통과만으로 S1 운영 전환 조건이 충족되지 않는다.

## W125 내부 조회 경계

기존 npm start와 별개로 npm run start:internal을 실행할 때만 루프백에 바인딩한다. INTERNAL_PORT(3900 제외), INTERNAL_POOL_LIMIT, INTERNAL_DB_PORT, INTERNAL_DB_USER, INTERNAL_DB_PASSWORD, INTERNAL_DB_NAME, INTERNAL_DB_PUBLIC_KEY_FILE, INTERNAL_CLIENTS가 필요하다. 마지막 값은 service, token, signingKey, scopes를 가진 JSON 배열이다. token과 signingKey는 독립적으로 생성한 32바이트 소문자 hex로 기존 인증과 공유하지 않는다. DB는 로컬 전용 별도 계정이고 풀은 대기열 없이 제한한다.

GET /v1/operations/{key}는 operation:read 권한을 요구한다. Bearer 외에 X-Service, X-Tenant, X-Subject, X-Timestamp(밀리초), X-Nonce와 X-Signature를 보낸다. 서명은 tenapi-internal, 서비스, 테넌트, 주체, GET, 원문 경로, 시각, nonce를 LF로 이어 signingKey를 hex 디코딩한 키로 HMAC-SHA256한 소문자 hex다. 호출 서비스가 세션으로부터 주체와 테넌트를 검증해야 한다. 시각 오차 30초, 서비스별 nonce 중복은 단일 프로세스 메모리에서 60초 차단한다. 재시작과 다중 인스턴스를 넘는 쓰기 보호 수단으로 사용할 수 없다.

시험용 처리 기록은 격리 검증 DB에서만 생성한다. 서비스·테넌트·주체·키가 모두 일치해야 PENDING, COMMITTED, FAILED 중 상태만 반환한다. 미발견·타인 기록은 404, 저장소 장애는 503이며 어느 경우에도 쓰기를 자동 재실행하지 않는다. S2의 처리 기록은 아래 시험용 스키마로 검증한다. 운영 적용과 보존 정책은 별도 검토 대상이다. 운영에서 이 리스너를 활성화하지 않는다.

## S1 내부 조회 37개

[경로와 역할](../src/internal/routes.js) · [요청 예제와 서명](contracts/dandorak_web/cases.js) · [업무별 기준](../docs/dandorak_web-api-gap-analysis.md) · [설계](../docs/dandorak_web-api-design-proposal.md)

기준은 tenAPI main edad3da, web main e8514ac, 명세 d6d4e81, official main 0c40d95다. 기존 공개 서버의 실행·의존성은 유지한다. 내부의 queries는 web main 조회부를 JavaScript로 이식했고 DB180은 명세 브랜치의 공통 검색을 사용한다. 내부 전용 Drizzle 0.30.10은 web에서 사용한 버전에 맞췄다. 쓰기, 외부 호출, 카드 복호화와 웹 환경 로딩을 포함하지 않는다. DB 접속은 INTERNAL 설정만 사용한다.

### 호출 규칙

- W001–035, W127, W130은 각각 W번호 뒤에 `:read`를 붙인 scope와 경로별 X-Role이 모두 필요하다. S1 서비스는 INTERNAL_CLIENTS에 tenant도 지정한다. 프로세스 하나가 단일 tenant DB만 담당한다. 웹 서버는 세션과 권한 검증 후 서비스별로 분리한 자격으로만 서명한다. 로그인과 분석 서버에는 각각 W001, W006만 부여한다. 합성 시험용 전체 권한 설정을 배포하지 않는다.
- W125의 8개 서명 요소 뒤에 S1은 X-Role을 추가한다. POST는 마지막에 전송할 원본 UTF-8 JSON 바이트의 SHA-256 소문자 hex를 더한다. 구분은 LF다. GET은 쿼리를 포함한 원문 경로를 서명하고 목록 값은 쉼표로 구분한다. POST는 Content-Length가 있는 application/json 32 KiB 이하만 허용한다. 응답은 data 또는 기존 내부 error 구조다. 서명·인증 실패 401, 권한 부족 403, 입력 오류 400, 미존재·타 거래처 404, 집계 동시 실행 제한 429, DB 장애 503이다.
- X-Subject에는 사용자 범위를 확인한 전화번호를 숫자로 전달한다. W001은 purpose별 customer, manager, history를 분리한다. W012의 date, latest, history 중 한 방식만 요청한다. order:all은 관리자 전용이며 해당 서비스에서는 본인 제한이 풀린다. W027–031은 기본 본인, regular:manager는 담당자, regular:all은 관리자 전용으로 서로 다른 자격을 쓴다. W018의 경로 값은 검수일 YYYY-MM-DD다. 요청 경로·헤더·본문에 개인정보가 있을 수 있어 원문을 로깅하지 않는다.
- W023은 super-admin만 접근한다. W023·024·031을 합해 한 프로세스에 한 건만 실행한다. SELECT 제한은 문장당 5초다. 날짜 범위는 양끝 포함 최대 366일이다. 이 제한은 초기 보호 설정이며 실측한 운영 예산이 아니다. 응답을 구성하는 쿼리는 한 연결의 읽기 전용 REPEATABLE READ 트랜잭션을 사용한다. 오류 시 연결을 폐기한다.
- W130은 빈 객체면 단가만 반환한다. 비용 예상에는 품목 최대 100개와 수령 방법, 배송료, 수거 여부를 사용한다. 저장 단계의 재검사는 별도다. W028은 카드 제외 프로필만 제공한다.

### 검증 한계와 전환 조건

verify:s1은 S0 비교와 함께 일회용 DB의 별도 스키마에서 SELECT 전용 계정으로 37개 경로를 호출한다. 고정 합성 자료는 web 검증용 DDL에서 관련 테이블을 추출하고 최신 수거 일정 열을 추가했다. 운영 스키마에 적용하지 않는다. V26·27의 중복 배치, 취소, 월 경계, 미등록 상품과 운송비를 검산하고 매출 6개 축과 정기 정산 조회 중 official 메뉴·DB 상태도 호출한다. 전체 경로의 성공 응답과 주요 업무 결과를 검사한다. web 전체 직접 DB 응답과의 필드별 비교, 실제 인증 어댑터와 운영 부하·현장 검증은 남아 있다. 해당 검증 전에는 web의 연결을 전환하지 않는다. 롤백은 내부 리스너만 종료한다.

## S2 원재료·레시피·일정·발행처

루트와 내부, 검증 패키지는 위와 같이 설치한다. 전체 이력을 가진 저장소에서 다음 명령으로 S0–S2를 함께 검사한다.

```sh
OFFICIAL_REPO=../dandorak_official BUN_BIN=bun CHROMIUM_BIN=/usr/bin/chromium npm run verify:s2
```

- PR에서 자동 실행하는 verify:contracts는 경로·권한·입력·서명·중복 처리 단위 검사다. 통합 검사는 공식 홈페이지 서버와 브라우저, 별도 스키마의 읽기 계정과 쓰기 계정을 사용한다. [업무 검사](s2/mysql.js)와 [합성 테이블](s2/schema.sql)은 일회용 컨테이너 전용이다.
- [S1 비교기](s2/compatibility.js)는 main 병합본 2cabf93e79f8ddca64aed291b19dc03aeb0ae719의 서버·경로·요청 생성기를 추출한다. S1 서버와 후보가 같은 시점의 같은 시험 DB를 읽는다. S2 작업 전후 각각 37건의 성공 상태, Content-Type, Cache-Control과 전체 JSON을 대조한다. 일정 변경이 반영되는 W024·026도 두 버전 간 일치를 요구하고 W026은 실제 변경까지 확인한다. 나머지 35건은 작업 전과도 일치해야 한다.
- V13에서 기준단위 환산, 중복 경쟁, 가격 누락, 동일일 최신 단가, 수율과 발행처 키워드 실패 시 롤백을 확인한다. W052는 헤더 및 단가 일괄 조회 두 번으로 계산한다. 합성 데이터 EXPLAIN에서 종속 서브쿼리가 없는지 확인한다. V20에서 동일 키 동시 요청, 본문 충돌, 재기동 후 재요청, W125 성공·실패 상태를 확인한다. 커밋 응답 유실은 단위 시험에서 모의한다.

### 내부 계약

[경로와 역할](../src/internal/resources/routes.js) · [필드 검사](../src/internal/resources/input.js) · [서명 예제](s2/client.js)

S2 조회는 S1과 같은 GET 서명이다. 변경은 별도 서비스로 분리해 대상 W번호의 `:write`와 operation:read만 부여한다. 기존 서명의 역할 다음에 Idempotency-Key와 원본 JSON 바이트의 SHA-256 소문자 hex를 LF로 이어 서명한다. POST·PATCH·PUT·DELETE 모두 JSON을 전송한다. 본문 필드가 없는 삭제는 빈 객체를 사용한다. 의도별 UUID를 유지하고 요청마다 nonce와 서명은 새로 만든다. W125에는 같은 서비스·주체·테넌트로 기존 서명 규칙을 사용한다.

|API|입력과 처리|
|---|---|
|W036–039|ingredient_id로 조회. 등록은 ingredient_id, unit_name, to_base_unit. 수정은 단위명이나 계수.|
|W040–043|선택 keyword로 검색. name, base_unit, unit_type(WEIGHT, VOLUME, COUNT). 이력이 있는 재료 삭제·기준단위 변경은 409.|
|W044–045|선택 startDate, endDate. 등록은 price, quantity, unit. KST 오늘 단가로 저장.|
|W046–048|dandorak_item_id로 조회. 등록은 품목과 yield_qty, 수정은 yield_qty.|
|W049–052|ingredient_id, input_qty, input_unit으로 구성 저장. 최신 단가가 없으면 첫 누락 재료를 422로 반환.|
|W053|날짜와 직원 ID에 role 1–4를 저장. 직원·일자별 MySQL 이름 잠금과 직원 행 공유 잠금으로 같은 일정의 동시 변경을 직렬화.|
|W054–055|keyword와 limit(기본 100, 최대 300) 또는 발행처 ID.|
|W056–057|keyword로 별칭 추가. 삭제는 경로의 키워드 ID와 본문의 vendorId를 함께 확인.|
|W058–059|수정은 phone, channelNickname, primaryEmail, memo, address 중 일부. 등록은 officialName, phone, channelNickname 필수. businessNo, uniqueNo, representativeName 선택. 명칭·사업자번호·메일 키워드도 함께 저장.|

### 쓰기 전환 제한

기본적으로 저장은 비활성이다. 내부 조회 계정과 다른 INTERNAL_WRITE_DB_USER, INTERNAL_WRITE_DB_PASSWORD, INTERNAL_WRITE_POOL_LIMIT 및 INTERNAL_WRITE_ENABLED=true가 있어야 한다. 이름 잠금은 단일 MySQL 서버 범위이므로 다중 쓰기 서버에서는 사용하지 않는다. 기존 INTERNAL_DB_NAME과 같은 DB에서 대상 업무 테이블의 필요한 DML, 접수 테이블의 조회·추가·수정만 허용한다. 처리 기록은 서비스·테넌트·주체·키가 유일해야 한다. 키와 정규화된 대상·본문이 충돌하면 409다. 처리 중이면 202와 조회 위치를 반환한다. 업무 실패 시 저장점을 되돌린 후 실패 상태를 확정한다. 완료 결과는 업무 변경과 함께 커밋한다. 커밋 여부가 불명확하면 연결을 폐기하고 자동 재시도하지 않는다.

운영 DDL은 포함하지 않는다. 원가 테이블은 web 검증용 정의를 참고한 합성 구조이며 실제 숫자 자릿수와 제약 확인이 필요하다. 운영 적용 전 테이블·인덱스·시간대, 접수 기록의 보존·삭제 권한, 계정별 연결 예산, 기존 직접 쓰기 중단 순서를 확인한다. 임대가 끝난 PENDING도 재실행하지 않는다. 담당자가 접수 행 잠금과 업무 커밋 증적을 대조하기 전까지 보류한다. 롤백 시 신규 쓰기를 먼저 막고 진행 중 요청과 완료 내역을 대조한 후 기존 경로를 재개한다.

## S3 푸시와 문자 대상 조회

[전환 계획](../docs/dandorak_web-api-migration-plan.md) S3, DEC-003·008, V18·20. [web e8514ac](https://github.com/toanyOfficial/dandorak_web/tree/e8514ac690669735aac873118148dc70fcc13a8f)의 batches 및 lib를 기준으로 한다. npm run verify:s3는 기존 S0–S2 검증과 S3 HTTP·MySQL 검증을 같은 격리 환경에서 수행한다. PR 기본 검사는 verify:contracts다. 실제 전송, 운영 부하, 웹 워커 교체는 포함하지 않는다.

### 권한과 운영 조건

- 기본 비활성. 내부 서버에서만 INTERNAL_PUSH_ENABLED=true와 INTERNAL_PUSH_DB_USER, INTERNAL_PUSH_DB_PASSWORD, INTERNAL_PUSH_POOL_LIMIT(1–10)을 설정한다. 읽기·S2 쓰기 계정과 다른 전용 계정이 필요하다. DB 총량과 official 여유분 확인 전 활성화 금지. S2 영수증 테이블과 기존 푸시 스키마를 사전 확인한다. SELECT는 필요한 주문·품목·배치·카테고리·결제요청·입금·장부·견적·푸시·영수증에 한정한다. INSERT/UPDATE는 push_jobs, push_subscriptions, tenapi_operation_receipts, INSERT는 push_message_logs에만 준다. 주문과 결제에는 쓰기 권한이 없다.
- S1 서명 규칙에 따라 모든 POST·PUT 본문 해시를 포함한다. W060·065·068은 W번호:read, 그 외는 W번호:write 및 operation:read, 서명한 Idempotency-Key 필수. 읽기와 쓰기, 서로 다른 역할은 각각 별도 서비스 자격을 쓴다. W061과 W063은 동일 서비스·테넌트·워커 주체를 사용한다. GET 외에는 JSON, 빈 입력은 {}다.
- 인증된 web 서버가 로그인과 기기 소유를 확인하고 서명한다. 구독에서는 X-Subject에 정규화한 사용자 전화번호를 사용한다. 영수증 subject_id도 개인정보로 취급해 접근과 보존 기간을 제한한다. 관리자 전용 서비스에만 subscription:admin 추가. URL·헤더·본문·대상·발송 자료는 로그에 남기지 않는다.

|ID와 역할|요청과 결과|
|---|---|
|W060 worker|POST /v1/push/diagnostics. orderId 선택. KST 오프셋과 규칙 15종 설정·주문 미리보기. 소스 연결과 공급자 자격 검사는 web에 둔다.|
|W061 worker|POST /v1/push/claims. limit 1–25. jobs 각각 id, attempt, 메시지, targets(id, fcmToken, tokenHash). 토큰은 최초 성공 응답에만 포함한다. 작업당 128개 초과는 결과 요청 크기 보호를 위해 전체 선점을 취소한다. 전환 전에 최대 대상 수와 32KiB 한도를 대조한다.|
|W062 worker|POST /v1/push/expirations. 30분 초과 LOCKED를 FAILED 처리하고 expired 반환. 자동 재등록하지 않는다.|
|W063 worker|POST /v1/push/claims/{id}/results. attempt 및 최초 순서대로 results 각 id·tokenHash·status(SENT, FAILED, EXPIRED), 선택 httpStatus·code. 발송 전 취소는 cancelled=true와 id·tokenHash만 사용한다. 소유자·시도·임대·대상 전체를 검증해 로그, 만료, 종료를 함께 커밋한다. 토큰 변경 후 과거 만료 결과는 새 토큰에 적용하지 않는다.|
|W064 event|POST /v1/push/events. 업무 커밋 후 event와 referenceId를 보낸다. ORDER_CREATED, ORDER_CANCELLED, ORDER_UPDATED(menuQuantityChanged), DRIVER_ASSIGNED(before)는 주문 ID, PAYMENT_COMPLETED(completion은 payment 또는 tax)는 결제 요청 ID, LEDGER_UPDATED와 QUOTE_UPDATED는 각 자료 ID. 규칙별 created와 미등록 사유를 반환한다. 주문 변경과 배차에는 매번 현재 시각을 생성하던 방식 대신 원 이벤트의 고정 요청 키를 사용한다. 업무별 발행자는 하나만 유지한다. 향후 주문 전환 시 같은 거래에 발행 참조를 기록하고 커밋 이후 전달한다.|
|W065 customer|GET /v1/me/subscription?deviceFingerprint=… 선택 tokenHash는 토큰의 SHA-256 소문자 16진수. 소유 불일치 시 관리자 여부와 마지막 사용자 유형을 숨긴다.|
|W066 customer|PUT /v1/me/subscription. deviceFingerprint, fcmToken, userType(CUSTOMER·REGULAR_CUSTOMER 또는 별도 관리자 자격 ADMIN·SUPER_ADMIN), 선택 browser·platform·locale·userAgent. 기기 이전과 중복 해제를 직렬화한다. 관리자 기기의 토큰 교체는 관리자 인증을 다시 요구한다.|
|W067 worker|POST /v1/push/scheduled-runs. 서버 DB 시각으로 임박·11시30분 결제, 14시 입금, 15시 익일 주문과 위약금 알림을 계산한다. 업무별 targets·created·errors를 반환한다. 개별 렌더링 오류는 집계하고 DB 장애는 일괄 롤백한다.|
|W068 sms|POST /v1/messages/audiences. deliveryDate(YYYY-MM-DD), testMode(boolean). 저장일 기준 취소 제외, 최신 ID 순, 시험은 첫 주문만, 카테고리 1–9 중복 배치 유지. header·details는 시험에서도 민감하다. 시험 수신처 강제는 web 책임이다.|

### 전환 전 확인

- W125로 처리 상태를 조회한다. 같은 키와 같은 본문으로만 재조회한다. W061 재조회는 claimed와 replayed만 돌려준다. 선점 후 응답 유실·외부 전송 결과 불명·임대 만료·409는 공급자와 작업 증적 대조 전 다시 발송하지 않는다. 워커는 외부 전송 직전 임대 여유와 대상 유효성을 확인하고 장시간 대기한 작업은 보내지 않는다. HTTP와 외부 발송 사이에 기기 변경이 발생할 수 있어 최종 전송 보장은 별도 현장 검증이 필요하다.
- M-5·6에서 시험 수신처, 관리자 재인증, 기기 교체, KST 경계, 문자 대상 및 단일 워커를 확인한다. 기존 워커 정지와 임대 정리 후 한 실행기만 가동한다. 롤백 시 예약을 먼저 중단하고 미확정 건을 대조한 다음 이전 실행기만 복원한다. W124는 비활성이다. S4 W126 전까지 현장 카드 자동 완료는 기존 실행기가 푸시 후 한 번만 담당한다. 이 PR은 소비자·운영 설정·DB 스키마를 변경하지 않는다.

## S4 주문·견적·결제 요청

[승인된 경로 22개](../docs/dandorak_web-api-gap-analysis.md)와 [전환 계획](../docs/dandorak_web-api-migration-plan.md) DEC-003·006·008을 따른다. 기준은 tenAPI 797b307과 [web e8514ac](https://github.com/toanyOfficial/dandorak_web/tree/e8514ac690669735aac873118148dc70fcc13a8f/lib)이다. src/internal/orders 아래 동명 모듈은 web의 주문·단가·알림·가용성·정기·견적·결제 쿼리와 정책 중 해당 부분을 이식했다. 화면 정규화, 로그인·마감 안내, 주소 검증, 카드 암복호화, 문자 전송과 외부 일정 실행은 web에 남는다.

### 실행과 권한

기존 격리 환경에서 npm run verify:s4를 실행한다. PR에는 verify:contracts를 적용한다. S1 원본 서버와 쓰기 전, S2 이후, S4 이후 같은 데이터를 비교한다. S2·S3은 기존 HTTP·DB 검사를 재실행한다. V12·14·15·18·20·25·28 중 S4 검사는 [계약 검사](../test/s4/orders.test.js)와 [격리 MySQL 검사](s4/mysql.js)를 참조한다. 기존 web 전체 차등, 운영 용량·장애 복구, 실발송과 M-2·3은 별도다.

- 기본 비활성. 내부 서버에서 INTERNAL_ORDERS_ENABLED=true, INTERNAL_ORDERS_DB_USER, INTERNAL_ORDERS_DB_PASSWORD, INTERNAL_ORDERS_POOL_LIMIT(1–10)을 별도로 구성해야 한다. 공식 서버의 설정은 그대로 둔다. 전용 계정은 주문 관련 읽기와 필요한 행 변경에 한정하고 카드 키는 주지 않는다. S1의 버전 조회 사용 시 읽기 계정에 버전 표 SELECT가 필요하다.
- [경로와 역할](../src/internal/orders/routes.js), [입력 검증](../src/internal/orders/input.js)을 함께 본다. 역할별 서비스 키를 나누고 GET은 W번호:read, 나머지는 W번호:write와 operation:read를 부여한다. W069는 가용성 표를 갱신하므로 쓰기다. S2와 같은 서명 및 Idempotency-Key, JSON 본문을 사용하며 빈 명령은 {}다. 성공 200 data, 처리 중 202 Location, 실패 4xx, DB 장애 503. 결과가 불명확하면 W125 조회 후 동일 키·동일 입력으로만 확인한다.
- 결제·견적·관리 권한은 web이 세션을 확인한 뒤 해당 전용 자격으로 서명한다. order는 정규화 전화번호 소유자, checkout:admin은 관리 주문 전용이다. regular는 본인 거래처, contract:manager는 담당 거래처, contract:admin은 관리자용이다. 별도 W015:read와 order:version 조합은 주문 상세에 version을 추가한다. 기존 S1 자격에는 필드가 추가되지 않는다. 담당자가 아닌 소비자에게 상세 조회 자격을 넘기지 않는다.
- 개인정보가 있는 주체·요청·응답·영수증의 접근, 보존 기간과 파기 절차를 운영 전 확인한다. 카드 평문과 로그를 남기지 않는다. W083 일반 기간 검색 외 결제 상세와 월 조회는 payment:sensitive가 필요하다. 구 해시는 null, 지원 형식의 암호문은 web 어댑터에서만 복호화한다.

|ID|입력과 처리|
|---|---|
|W069|date, time, province, district. KST 10–15시와 15–19시, 수동 우선, 혼잡 시 최소액 1.5배. 주문 검사는 저장 직전에 읽기 전용으로 다시 한다.|
|W070–074|검수는 version·detailedAddress·remarks, 알림은 기존 UTC updated_at 초 단위 문자열 version, 좌표는 latitude·longitude, 배차는 senderId·idx·departTime 중 일부다. 배송 전체 교체는 date와 HHmm orderTime 및 배송 필드를 사용하고 이전·현재 슬롯을 갱신한다.|
|W075–077|officePaymentYn 0/1, 출력 {}, 취소는 version·expectedCancelled·cancelled를 보낸다. 충돌 409는 최신 상태 재조회 후 결정한다.|
|W078–080|일반 주문은 KST orderDateTime(YYYY-MM-DDTHH:mm), phone, checklistIds, items(itemId·menuName·quantity), 지역·수령 정보 및 paymentRequest. 일반 생성은 설문 marketingResults 선택, 수정은 version과 결제 입력 필수다. 관리자 수동 비용은 MANUAL, 기존 수동 비용 유지는 PRESERVE. 정기는 clientId·orderDate·departTime·detailedAddress·remarks·rows(itemId 또는 itemClientId와 qty) 및 payment. 정기 운송은 품목 119 계약 수량을 유지한다. 생성 시 headerId와 version을 반환한다.|
|W081·082·128|분할 생성 {} 후 quoteId로 W034 상세 조회. 교체 시 헤더와 discount_amount, details(menu_name·quantity·unit_price·sort_order·선택 memo) 전체 전송. 삭제는 관리자 전용이며 상세와 헤더를 함께 삭제한다.|
|W083·084|startDate·endDate와 선택 필터(배열은 쉼표 구분), 또는 orderId 및 선택 monthly=true. W084는 단일 요청 상세다.|
|W085–088|payment로 추가, orderId로 삭제 대상 재확인, completed 불리언으로 결제와 증빙을 각각 처리한다. 금전 이동은 없다.|
|W126|payment-batch 단독 자격으로 {}만 받는다. 요청 키 최초 예약 시점의 서울 전날을 UTC 구간으로 환산한다. 미취소·사무실 결제 해제·현장 카드·미완료 조건만 갱신한다. 같은 키는 원래 건수, 새 키는 현재 대상 건수다. 수동 해제 후 당일 재완료, 누락 날짜 소급 금지, 세금 상태 유지. W067이 예외 없이 종료된 뒤 기존 실행기가 별도 키로 호출한다.|

### 전환 전 필수 조건

1. [격리 시험 스키마](s4/schema.sql)는 운영 설치 스크립트로 사용하지 않는다. 운영에는 기존 S2 영수증, 주문·결제·설문·가용성 표 및 별도 검토할 tenapi_order_gate(단일 행 id=1), tenapi_order_versions, tenapi_order_events가 필요하다. tenant 하나당 DB 하나를 사용한다. 기존 주문 ID 최댓값과 할당 행을 대조한다. 게이트 행 잠금과 SERIALIZABLE로 쓰기를 직렬화한다. 슬롯, 번호, 분할, 버전과 영수증을 함께 확정한다. 부하와 락 대기를 측정하고 기존 web 및 S5 직접 쓰기와 동시에 열지 않는다.
2. 알림 참조는 주문과 함께 커밋한다. INTERNAL_ORDER_EVENTS_ENABLED=true는 S3 전용 풀과 주문 풀이 모두 있을 때 별도로 설정한다. 단일 실행자가 미처리 참조를 순서대로 W064에 전달한다. 전송은 S3 워커가 담당한다. 영수증 재사용으로 중복 등록을 방지하며 처리 불명 시 대기한다. 첫 실패가 후속 건을 막을 수 있으므로 미처리 건과 가장 오래된 대기 시간을 감시한다. 오래된 참조는 수신자·주문 상태를 대조한 뒤 재개한다. 기존 알림 발행자를 동시에 사용하지 않는다.
3. 기존 DB 연결을 유지하고 전환 창과 복구 연습 승인 전에는 서버·릴레이·배치 전환을 하지 않는다. 신규 쓰기를 막고 진행 중 거래 종료, W125와 주문·결제·이벤트 대조, 미확정 건 해소 후 전체 업무군을 복귀한다. W126은 기존 배치와 동시 실행하지 않는다. 실결제·발송·운영 데이터 변경은 이번 검증에 포함하지 않는다.

## S5 장부·정산·입금 (DEC-003, DEC-007)

[경로와 DB 기능](../docs/dandorak_web-api-gap-analysis.md), [입력 허용 목록](../src/internal/finance/input.js), [실행 예](s5/mysql.js). dandorak_web main e8514ac690669735aac873118148dc70fcc13a8f의 SQL과 계산 규칙을 바탕으로 구성했다. HTTP 서명·결과 조회는 S2와 동일하다. 전용 서비스마다 finance, requester, tax-export 중 한 역할만 허용하고 읽기와 쓰기를 분리한다. 각 W 번호에 :read 또는 :write를 붙이며 쓰기에는 operation:read도 필요하다. W125에는 처리 상태만 노출한다.

- W089–092 장부 금액은 정수 문자열이다. 기존잔액 + 결제 + 조정 − 주문 순으로 계산한다. 직전 행과 기존잔액이 불일치하면 409다. 이전 행 수정은 후속 잔액·LEDGER_UPDATED 이벤트와 함께 커밋한다.
- W093–101 조회 kind는 manual, remain, group이다. W100 step manual/remain은 left/right에 sourceType과 sourceId만 받고 금액·취소·상태·그룹을 DB에서 재조회한다. previewKey와 동일 선택으로 W097/098/099 또는 W095를 실행한다. W098/099 masterSourceKey 형식은 quote:8102다. W095 차액 강제 확정은 balance:force와 메모, W096은 별도 쓰기 범위와 사유가 필요하다. 자동 step 1은 candidateIds와 previewKeys, 2는 selectedQuotes, selectedPayments와 selectionPreview.previewKey를 W101로 보낸다. 수기 W097의 허용 오차는 원본 10원이고 자동 2단계는 정확히 일치해야 한다. 409면 재조회한다.
- W102/103 파일 해석·현금영수증 미리보기는 web에서 수행한다. 파일 SHA-256과 선택한 카드·세금 행(종류, 원본 externalId, 취소 여부, 정규화한 data)을 보낸다. 카드번호는 마스킹 필수다. 요청당 500행, 1 MiB 한도다. 적용 시 같은 입력과 previewKey로 DB 중복을 다시 확인한다. 외부 키는 원본 파일명·시트·행에 의존하므로 파일을 바꿔 재업로드할 때는 별도 대사가 필요하다.
- W104 ids 1–1000건 또는 transfer:all이 있는 allPending=true(최대 5000건). 입금 요청과 수취인 잠금 후 하나은행용 CSV 원본, 파일 참조, 합계, EXCEL_CREATED 전환을 함께 저장한다. 동일 주체·동일 키로 재호출하면 원본 SHA-256을 확인하고 base64로 돌려준다. 은행 송금은 수행하지 않는다. 결과 불명 시 새 키로 생성하지 않는다.
- W105–116 상태 수정은 expectedStatus 필수다. 수취인 등록·수정은 별칭을 함께 저장한다. 공통 처리 기록에서 개인정보를 제외하기 위해 ID만 돌려주며 최신 상세는 W115를 사용한다. 요청자는 tenapi_recipient_access에 미리 연결한 tenant·subject의 수취인만 검색·조회·입금 요청할 수 있다. W129는 발행 전용 자격으로 주문 ID 최대 500개를 받아 취소·발행 완료를 제외한다. 발행 자체는 web 업무다.

기본 비활성이다. INTERNAL_FINANCE_ENABLED=true, INTERNAL_FINANCE_DB_USER, INTERNAL_FINANCE_DB_PASSWORD, INTERNAL_FINANCE_POOL_LIMIT(1–6), INTERNAL_CLIENTS를 내부 프로세스에만 준비한다. [검증 계정 권한](internal.js)과 [일회용 스키마](s5/schema.sql)를 참조하되 테스트용 CHECK와 샘플 데이터는 운영에 적용하지 않는다. 배포 전 실 스키마와 세금 컬럼, 접근 매핑 공급, 비공개 파일 저장 암호화·만료·백업 삭제 정책, DB 연결 예산을 확인한다. 파일 정리는 운영 준비 항목이다.

S4와 S5가 같은 tenapi_order_gate를 잠그므로 긴 업로드가 주문을 지연시킬 수 있다. S5 활성 시 연결된 견적 변경·삭제 및 관련 주문 취소·재작성은 409 MAPPING_CONFLICT로 중지한다. S4 계정에도 매핑 조회가 필요하다. 기존 직접 쓰기를 정지하고 단일 작성자로 전환한다. 복귀 시 신규 쓰기 차단 → 처리 중 키·매핑·파일·입금 상태 대사 → 기존 작성자 재개 순서를 따른다.

npm run verify:s5는 official 고정 기준 및 브라우저, S1–S4, S5 격리 MySQL 검사를 포함한다. 실제 web 전환 전 비교, 혼합 부하와 M-3·4 마감표·은행 파일 확인은 별도다. 자동 병합과 배포는 없다.

## S6 스마트플레이스 (DEC-009, V19·20)

[경로와 DB 기능](../docs/dandorak_web-api-gap-analysis.md) · [입력 검증](../src/internal/marketing/input.js) · [HTTP 실행 예](s6/mysql.js). [web 기준](https://github.com/toanyOfficial/dandorak_web/tree/e8514ac690669735aac873118148dc70fcc13a8f/lib)의 naver-smartplace-service, smartplace-extension-import-service, smartplace-query-service와 저장·재연결 규칙을 참조했다. 로그인, 외부 요청, 브라우저 및 확장 프로그램 페어링은 web 담당이다.

기본 비활성이다. 내부 프로세스에만 INTERNAL_MARKETING_ENABLED=true, INTERNAL_MARKETING_DB_USER, INTERNAL_MARKETING_DB_PASSWORD, INTERNAL_MARKETING_POOL_LIMIT(1–4)을 사용한다. INTERNAL_CLIENTS의 전용 서비스에 tenant, placeIds(허용 place ID 배열), marketing 역할 서명과 개별 W 번호의 :read 또는 :write 범위를 적용한다. 쓰기는 operation:read도 필요하다. 읽기와 쓰기 자격은 분리한다. 수집 주체별 사업장 접근을 허용한 후 web 서버가 서명해야 한다.

DB195는 운영자 사전 준비 항목이다. [검증용 테이블](s6/schema.sql)은 스키마.md에서 뽑은 일회용 MySQL 전용이다. 운영에서는 테이블·열·생성 키·권한·보관 기한을 별도 확인한다. 서버는 주요 고유 인덱스와 이력·처리 기록 열을 기동 시 확인한다. DDL 권한은 필요 없다. [최소 권한 예시](s6/mysql.js)의 테스트 전용 실패 제약은 운영에 적용하지 않는다.

|기능|호출과 결과|
|---|---|
|W117·118|placeId로 조회하며 허용 사업장이 하나일 때만 생략할 수 있다. PUT 경로 ID는 placeId다. 이전 placeSeq도 허용 범위인지 확인하며 새 ID가 없을 때만 기존 행을 보정한다. 다른 사업장의 예약·전화 식별자와 충돌하면 409다.|
|W119|chrome_extension 원본 10 MiB 이하. 요청 URL에서 분석 차원만 보존하고 헤더·인증 필드를 제거한다. 동일 captureId와 같은 정제 내용은 기존 접수 결과, 다른 내용은 409다.|
|W120|경로 ID는 W119가 돌려준 숫자 id다. placeId와 parserVersion 1을 보낸다. 유입과 스마트콜은 지표로 변환한다. 기존 확장의 report는 원본 이력만 남기며 예약 지표는 W123으로 제공한다. 해석 실패는 HTTP 200에서도 parseStatus가 parse_failed이므로 확인한다. 원본 수정이 필요하면 새 captureId로 접수한다.|
|W121|placeId 필수. captureId, targetType, parseStatus, receivedDate, from·to로 조회한다. 최근 100건까지 반환하며 응답 원문·URL·상세 오류는 노출하지 않는다.|
|W122|placeId와 month(YYYY-MM)로 월별 운영표를 받는다. 기존 web 조회에 사업장 조건을 추가했다. 미수집은 null, 수집된 0은 0이다. metricCode 지정 시 단위와 값 목록을 받는다. 월별 원본 2만 행, 지정 지표 5천 행을 초과하면 422로 중단한다.|
|W123|placeId, startDate, endDate, periodType, target, normalizedRows, 선택 apiCollection. 한 요청에 한 대상, 최대 366일·1 MiB·100개 지표 정의·2천 행이다. 같은 사업장 내 이전 예약 지표만 재연결하고 기간·이력·지표를 함께 저장한다. failedCount도 확인한다.|

쓰기마다 별도 멱등 키를 사용한다. 같은 키와 같은 내용은 저장한 응답을 재사용한다. 접수 이후 중단되면 이력에서 미완료 건만 찾는다. 통신 결과가 불명확하면 W125를 조회하고 같은 키로 확인한다. 확정 실패를 보정한 대상만 새 키로 제출한다. S6 쓰기는 전용 MySQL 잠금으로 직렬화한다. 직접 DB 작성자와 동시에 운영하지 않는다.

npm run verify:s6는 official 브라우저·HTTP와 S1–S5, S6를 검사한다. 실제 운영 활성화 전 M-7에서 시험 사업장 선택·보정, 원본 정제, 월 마감 지표, 중단 후 복구 및 혼합 부하를 확인한다. 전환·복귀 시 수집기를 먼저 멈추고 접수 키와 대상별 커밋을 대사해 미완료만 인계한다. 운영 전환과 배포는 별도 승인 대상이다.

## S7 구 문자 배치 및 DB 접속 제거 전 확인

[운영 전환 조건과 X 12건](../docs/dandorak_web-s7-cutover.md) · [격리 검증](s7/mysql.js). W124는 기본 비활성이다. S7 및 all 검증에는 mysql-connector-python 9.4.0이 설치된 python3가 필요하다. 임시 설치라면 S7_PYTHON_PATH에 설치 디렉터리만 지정한다. 기존 S0–S6 환경에서 다음을 실행한다.

- npm run verify:s7 — 단위·계약, official, S1–S7과 Python DB222 대조. 실제 문자 전송 없음.
- WEB_REPO=/path/to/dandorak_web npm run verify:residual — web Git 저장소에서 명세 커밋과 origin/main을 읽는다. WEB_REV로 고정 SHA 지정 가능. 커밋에 없는 로컬 파일은 검사하지 않는다. 결과의 파일 목록은 summary.json에서 확인한다.
- WEB_REPO=/path/to/dandorak_web npm run verify:all — 위 검사와 이행 승인 전 필수 항목을 함께 집계한다. 잔존 후보, web 비교 대기, 혼합 부하 대기, 현장 검토 미완료 중 하나라도 있으면 성공 처리하지 않는다.
