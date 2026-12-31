# S0–S2 공식 홈페이지 및 내부 API 호환성 검사

[검증 계획](../docs/dandorak_web-api-verification-plan.md)의 첫 실행 단위다. S0 착수 시 tenAPI main d887504, official main 0c40d95, web main e8514ac 및 refactor/tenapi-db-access d6d4e81은 [분석 기준](../docs/dandorak_web-api-gap-analysis.md)과 같았다. web은 DB223–236을 포함한 236개 매핑을 유지한다. 현장 카드 자동 완료와 매출·정산의 실제 차등 검사는 각각 W126과 W023·031 구현 시 수행한다.

## 실행

Node 24, git, tar가 필요하다. 빠른 검사에는 루트와 내부 조회 전용 패키지가 필요하다. 통합 검사에는 로컬 Docker, Bun(시험 버전 1.5.0), Chromium 및 고정 커밋을 포함한 두 저장소의 이력이 필요하다. tenAPI 루트에서 실행한다.

```sh
npm ci --ignore-scripts
npm ci --prefix src/internal --ignore-scripts --legacy-peer-deps
npm run verify:contracts
npm ci --prefix verification --ignore-scripts
OFFICIAL_REPO=../dandorak_official BUN_BIN=bun CHROMIUM_BIN=/usr/bin/chromium npm run verify:s1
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
