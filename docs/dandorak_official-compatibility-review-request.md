# dandorak_official 교차 검토 결과와 요청 이력

**회신 수신 · CONDITIONALLY_COMPATIBLE**. 사용자가 전달한 소비자 보고서는 [7c652c6](https://github.com/toanyOfficial/tenAPI/commit/7c652c6d751e200c8448df1e9adcb06c734d8013) 설계를 검토했다. 이후 추가한 W127–130과 검증 계획은 tenAPI의 후속 조치다. 소비자가 수정본을 다시 승인했다는 뜻은 아니다. 세 저장소 main은 기존 고정 SHA와 일치했다.

기존 official 코드·주소·토큰을 유지할 수 있다는 판단에 동의한다. 기존 서비스 재시작이 불필요하려면 배포 디렉터리와 의존성도 독립이어야 한다. CR-03·04는 초기 공급자 판단을 조건부로 조정한다. UI의 공개 정보와 응답 검사가 경로 동결만으로 보호되지 않기 때문이다. CR-05·07의 위험은 권한 오등록·기동 충돌 시 피해 규모를 반영한다. 아래 표에는 최초 공급자 판단과 실제 소비자 회신을 구분했다.

**당초 요청** 아래 CR-01–08을 소비자 코드와 대조해 마지막 표에 회신해 주세요. 변경 작업이나 운영 호출은 필요 없습니다. tenAPI는 web의 조회·쓰기를 별도 루프백 프로세스로 추가하고 기존 프로세스, 포트, SQL, 계정과 토큰은 동결하는 안을 검토 중입니다. 공통 MySQL과 호스트의 자원 경쟁이 남습니다. 현재 설계 판단이며 동등성 시험 전입니다.

- 소비자 [main 0c40d952fe37c852e26cca905b0e80c3f3c0e42a](https://github.com/toanyOfficial/dandorak_official/tree/0c40d952fe37c852e26cca905b0e80c3f3c0e42a) 기준 server.js, lib/menu.js, scripts/menu.test.mjs, docs/tenapi-db-access.md의 이관 전 기록 위쪽을 확인해 주세요. 하단 4e6a1e8의 M02·DB CLI·오류 상세는 과거 기록입니다.
- 공급자 [main d887504b172b4a0ff9a4b36ee3b35b329ed6c00a](https://github.com/toanyOfficial/tenAPI/tree/d887504b172b4a0ff9a4b36ee3b35b329ed6c00a). 구현 src/api.js, src/menu.js, src/main.js. docs/dandorak_official.openapi.yaml은 OpenAPI 3.1.0, 계약 버전 1.1.0입니다.
- DEC-001은 M01 확장 기각, DEC-003은 신규 토큰만 추가, DEC-004는 기존 풀 분리, DEC-010은 official 무변경 배포 조건입니다. 신규 W002·003(DB030·031·034)은 별도 상품 유형·분류 배치·이름 규칙으로 동작합니다. MENU_TOKEN으로 접근할 수 없습니다. 신규 진단을 위해 H01 권한을 확대하지 않습니다.

## 현재와 제안 후의 동일한 경계

**CR-01 • 입력** GET /api/menu → POST /v1/menu/query. 서버 시작 시 public/assets/images/goods의 숫자명 일반 파일 jpg·jpeg·png·webp를 대소문자 무관하게 읽고 1–2147483647 고유 ID 오름차순을 고정합니다. 실패하면 []이며 갱신 시 재시작합니다. 브라우저 imageIds는 무시합니다. categories는 반복 쿼리 배열 또는 단일 CSV를 Number 변환해 1–9 정수만 최초 순서대로 남깁니다. 가격은 Number 후 비유한 값만 기본값을 쓰므로 빈 문자열과 누락은 다를 수 있습니다. sort 미인식은 category입니다.

tenAPI 직접 요청은 imageIds 필수 양의 INT 배열, categories 기본 [], 가격 유한 숫자 기본 9000·50000, 반올림 후 9000–100000 제한, 역전 시 교환입니다. 두 배열 중복 제거, 알 수 없는 키·sort·null 거부입니다. 브라우저의 보정과 직접 요청의 400을 구분해 주세요.

**CR-02 • 조회와 정렬** 같은 연결에서 분류→상품→구성 이름 순으로 1–3회 execute, 명시적 스냅샷 트랜잭션은 없습니다. 분류는 실제 존재하는 ID 1–9 오름차순, LEFT JOIN으로 이미지가 있고 가격 ≥0인 상품의 필터 전 MIN/MAX를 냅니다. 대상이 없으면 둘 다 null입니다. 빈 이미지 목록이면 여기서 종료합니다. 상품은 배치 INNER JOIN, 이미지·선택 분류·가격 양끝 포함, 중복 배치 보존, 페이지 제한 없음입니다. item_type이나 91·119 제외 규칙을 추가하지 않습니다.

|sort|비교 키 순서|
|---|---|
|category|7 우선·9 마지막 → 분류 최저가 ↑ → 분류 ID ↑ → 상품 ID ↑|
|price_asc|분류 최저가 ↑ → 분류 ID ↑ → 상품 가격 ↑ → 상품 ID ↑|
|price_desc|분류 최저가 ↓ → 분류 ID ↑ → 상품 가격 ↓ → 상품 ID ↑|

**CR-03 • 구성과 공개 범위** 배열 또는 JSON 문자열 배열의 숫자·숫자 문자열·객체 id를 양의 INT 범위에서 최초 순으로 고유화합니다. 비배열·파싱 실패는 빈 배열, 미조회·공백뿐인 이름은 제외하고 유효 이름 원문을 유지합니다. 구성 ID는 한 번에 조회하며 자체 이미지·가격·분류 제한이 없습니다. 공개 상품의 구성 이름과 비공개 상품 전체 필드를 구분해 주세요. 공급자는 파일 존재를 직접 확인하지 않아 신뢰된 서버의 이미지 목록과 전용 토큰이 필수입니다.

**CR-04 • 형식** 성공은 filters, categories, items이며 내부 ok 키가 없습니다. 정수 ID와 가격, 문자열 name·shortName·longName·mainDish, nullable remark, 포함 항목 배열을 유지합니다. lib/menu.js는 적용 필터 값과 categories 순서가 정확히 같아야 하며 양쪽 가격 null 또는 양쪽 정수, 카테고리 참조와 이미지 회원성, 구성 ID·이름 등을 검사합니다. 모든 범위와 추가 키를 검사하지는 않습니다. OpenAPI의 additionalProperties:false와 소비자 검사 양쪽을 적용하고 새 키도 차이로 봅니다.

### 합성 요청과 응답

시험 분류 7과 이미지 11만 존재하고 구성 12에는 이미지가 없는 경우입니다. 인증 헤더 값은 생략했습니다.

|경계|변경 전|제안 후|
|---|---|---|
|브라우저 GET|/api/menu?categories=7|/api/menu?categories=7|
|M01 POST|{"imageIds":[11],"categories":[7],"minPrice":9000,"maxPrice":50000,"sort":"category"}|{"imageIds":[11],"categories":[7],"minPrice":9000,"maxPrice":50000,"sort":"category"}|
|M01 200|아래 A|아래 A 전체 동일|
|브라우저 200|아래 B|아래 B 전체 동일|
|H01 GET /health/db 성공|200 {"ok":true}|200 {"ok":true}|
|H01 연결·ping 실패|503 {"ok":false}|503 {"ok":false}|
|M01 오류 시 브라우저|500 {"ok":false,"message":"Menu query failed"}|500 {"ok":false,"message":"Menu query failed"}|

A · 내부 응답

```json
{"filters":{"categories":[7],"minPrice":9000,"maxPrice":50000,"sort":"category"},"categories":[{"id":7,"name":"특선","remark":null,"minPrice":12000,"maxPrice":12000}],"items":[{"id":11,"categoryId":7,"shortName":"시험","longName":"시험 도시락","mainDish":"주찬","price":12000,"includedItems":[{"id":12,"name":"반찬"}]}]}
```

B · 브라우저 응답

```json
{"ok":true,"filters":{"categories":[7],"minPrice":9000,"maxPrice":50000,"sort":"category"},"categories":[{"id":7,"name":"특선","remark":null,"min_price":12000,"max_price":12000}],"items":[{"id":11,"category_id":7,"category_name":"특선","category_remark":null,"short_name":"시험","long_name":"시험 도시락","main_dish":"주찬","price":12000,"item_price":12000,"category_min_price":12000,"included_items":[{"id":12,"name":"반찬"}]}]}
```

**CR-05 • 인증·실패** 정확한 URL과 Method만 라우팅합니다. 쿼리 문자열 추가·다른 Method도 404 NOT_FOUND입니다. 단일 Bearer 헤더를 길이 및 timingSafeEqual로 확인합니다. 누락·불일치·중복·교차 사용은 401 UNAUTHORIZED와 WWW-Authenticate Bearer, JSON 아님 415 UNSUPPORTED_MEDIA_TYPE, 잘못된 UTF-8·JSON·입력·1 MiB 초과는 400 INVALID_REQUEST입니다. M01 연결 획득 실패는 503 DB_UNAVAILABLE, 획득 후 실패는 500 MENU_QUERY_FAILED입니다. 오류는 ok:false, code, message이며 H01 연결 실패만 단순 본문입니다. no-store와 JSON UTF-8을 유지합니다. 소비자는 200 이외, 파싱·변환·설정·통신 실패를 B 대신 고정 500으로 처리합니다.

**CR-06 • 점검** GET /health/db는 HEALTH_TOKEN 전용이며 기존 풀의 getConnection → ping → finally release입니다. 테이블 권한·메뉴 SQL·신규 풀 정상 여부를 보장하지 않습니다. official의 GET /api/health는 웹 상태만 반환합니다. 별도 DB 점검 호출이 남았는지 확인해 주세요.

**CR-07 • 환경** TEN_API_URL은 사용자가 알려 준 http://127.0.0.1:3900 유지, TEN_API_TOKEN은 메뉴 전용입니다. 소비자는 HTTP와 해당 루프백 호스트만 허용하고 redirect:error, 10초 후 중단합니다. README 및 OpenAPI 예시 기본 3000과 실제 구성 차이를 고려해 포트를 덮어쓰지 않습니다. 신규 설정·재시작을 official에 요구하지 않습니다.

**CR-08 • 공유 자원** 기존 mysql2 풀 limit 10, queueLimit 100, connectTimeout 5000ms, HTTP requestTimeout 15000ms와 headersTimeout 10000ms입니다. 이는 풀 대기·SQL 총시간 상한이 아닙니다. 기존 세 테이블 SELECT 계정과 종료 시 pool.end를 유지합니다. 새 프로세스도 DB 연결·I/O·CPU·잠금·호스트 메모리를 경쟁합니다. 복합 부하에서 브라우저 10초 제한, M01·H01 오류와 배포 중 연결 누수를 측정해야 합니다.

## 회신표

COMPATIBLE은 코드 변경 없이 호환, CONDITIONALLY_COMPATIBLE은 조건부, INCOMPATIBLE은 기능 영향, NEEDS_VERIFICATION은 추가 검증입니다. 아래 공급자 판단은 정적 검토입니다. 소비자 칸에 결과와 근거 파일·사례·필수 조건을 적고 검토 SHA, 실행 환경, 미실행 사례와 최종 의견을 덧붙여 주세요.

|ID|검토 및 추가 회귀|영향과 근거|tenAPI 판단|소비자 결과|근거·조건|
|---|---|---|---|---|---|
|CR-01|누락·빈값·반복·역전·가격 반올림, 미정의 키|NONE 입력 처리 동결|COMPATIBLE|COMPATIBLE|NONE · `server.js:14–75`, `lib/menu.js:48–64`, `src/menu.js:1–20`|
|CR-02|중복·동률·무결과·음수·세 정렬 전체 배열|LOW SQL 유지, 동시 읽기 검증|CONDITIONALLY_COMPATIBLE|CONDITIONALLY_COMPATIBLE|MEDIUM · `src/menu.js:39–100`, `public/menu.js:275–325`|
|CR-03|빈 이미지·이미지 없는 구성·공백·중복|NONE 신규 투영 분리|COMPATIBLE|CONDITIONALLY_COMPATIBLE|HIGH · `server.js:14–32`, `src/menu.js:22–55,82–98`, `public/menu.js:87–101`|
|CR-04|A와 B 전체 키·타입·null·중복, 필터 불일치|NONE 변환 변경 없음|COMPATIBLE|CONDITIONALLY_COMPATIBLE|HIGH · `lib/menu.js:1–45`, `server.js:74–79`, OpenAPI L255–421|
|CR-05|모든 토큰 조합·리다이렉트·실패 은닉|LOW 별도 허용표 확인|CONDITIONALLY_COMPATIBLE|CONDITIONALLY_COMPATIBLE|HIGH · `lib/menu.js:48–69`, `src/api.js:5–74`, `public/menu.js:355–367`|
|CR-06|ping 실패·release·웹 상태 분리|MEDIUM DB 경합 가능|NEEDS_VERIFICATION|NEEDS_VERIFICATION|MEDIUM · `server.js:37–42`, `src/api.js:60–74`, `src/main.js:17–25`|
|CR-07|기존 설정만으로 기동·포트 충돌·복귀|HIGH 잘못된 바인딩 시 장애|CONDITIONALLY_COMPATIBLE|CONDITIONALLY_COMPATIBLE|HIGH · `lib/menu.js:48–64`, `package.json:3–7`, `src/main.js:17–32`|
|CR-08|동일 fixture 양쪽 실서버 및 복합 부하|UNKNOWN 운영 여유 미측정|NEEDS_VERIFICATION|NEEDS_VERIFICATION|UNKNOWN · `src/main.js:17–29`, `src/api.js:36,60–74`, `lib/menu.js:63`, 검증 계획 L39–44,64–68|

기존 scripts/menu.test.mjs의 HTTP 대역은 유지하고 두 버전의 실제 tenAPI를 각각 같은 이미지·DB와 연결한 웹 서버로 비교해 주세요. 공급자나 소비자의 조건이 미해결이면 변경 승인과 분리해 보류합니다.


### 보완 검토 범위

web main e8514ac에서 확인한 W023 주문 상세 매출과 W031 정기 정산은 CR-02·03의 M01 중복 배치 보존에 영향을 주면 안 됩니다. 매출에서만 중복 합산을 막습니다. W126은 전날 미완료 현장 카드 상태를 갱신하는 제한 배치입니다. CR-05에서 메뉴·점검 토큰의 접근 차단을, CR-08에서 배치와 장기 집계가 겹칠 때 메뉴·ping의 지연을 확인해 주세요. 신규 구현이 없으므로 동적 확인은 NEEDS_VERIFICATION으로 남겨 주세요.


## 추가 발견과 판정

|ID|소비자 판단|코드 대조와 조치|
|---|---|---|
|CR-09|CONDITIONALLY_COMPATIBLE · MEDIUM|server.js는 여러 확장자·앞자리 0을 허용하지만 public/menu.js 34–35는 숫자 ID.png를 요청한다. 기존 표시 실패와 신규 악화를 구분한다.|
|CR-10|NEEDS_VERIFICATION · MEDIUM|package.json의 test는 Node, start는 썸네일 생성 시도 후 Bun이다. 실배포 Bun 버전과 시작 명령을 확인한다.|
|CR-11|NEEDS_VERIFICATION · MEDIUM|public/menu.js 343 이하에서 최신 요청만 채택하는 처리가 보이지 않는다. 역전 가능성은 확인했지만 실제 발생 빈도는 미측정이다.|
|CR-12|CONDITIONALLY_COMPATIBLE · MEDIUM|최초 분류 구성 이후 전체 해제는 서버 호출 없이 빈 화면을 만든다. M01의 빈 categories가 전체 조회인 것과 분리 검증한다.|

[화면 코드](https://github.com/toanyOfficial/dandorak_official/blob/0c40d952fe37c852e26cca905b0e80c3f3c0e42a/public/menu.js) · [실행 명령](https://github.com/toanyOfficial/dandorak_official/blob/0c40d952fe37c852e26cca905b0e80c3f3c0e42a/package.json) · [검증 항목](dandorak_web-api-verification-plan.md)

## 공급자 처리 기록

12건 모두 설계에 채택한다. 001–010은 필수, 011은 핵심 화면 필수·전면 자동화 권장, 012는 권장이다. 채택은 검증 통과나 사용자 승인과 별개다.

|요청|결정|판단 근거와 반영 위치|
|---|---|---|
|OFFICIAL-REQ-001|DEC-001·003·010|경로 외 동작도 계약이다. CR-01–06 전체를 V01–09 동결 기준으로 지정|
|OFFICIAL-REQ-002|DEC-001·002|같은 배치가 서로 다른 개수를 낸다. OFF-RT-009–011 공동 자료 비교|
|OFFICIAL-REQ-003|DEC-001·003|이미지 없는 구성 108이 안내에 필요하다. V05·OFF-M-06|
|OFFICIAL-REQ-004|DEC-001·010|변환 중 추가 키가 사라진다. V06·09 스키마, M01, 최종 응답 독립 판정|
|OFFICIAL-REQ-005|DEC-003·006·008|등록 누락이 곧 권한 우회다. V07·24 전체 실제 등록표 검사|
|OFFICIAL-REQ-006|DEC-004·010|풀만 분리해도 배포 실패가 전파된다. S0·V23 독립 기동과 복귀|
|OFFICIAL-REQ-007|DEC-010|실행 환경 차이로 중단 동작이 달라질 수 있다. OFF-RT-038|
|OFFICIAL-REQ-008|DEC-002·004·006·008·010|월말과 익일 작업의 중첩을 V22에 반영|
|OFFICIAL-REQ-009|DEC-004·010|소비자 중단이 SQL을 자동 취소하지 않는다. V23 세 구간 추적|
|OFFICIAL-REQ-010|DEC-004·010|상한과 회복 수치 미확정. 후보 부하 시험 전 확정 필수, 미확정 시 차단|
|OFFICIAL-REQ-011|DEC-001·010|JSON만으로 화면을 확인할 수 없다. OFF-M-01–11 별도 증빙|
|OFFICIAL-REQ-012|DEC-010|기존 현상과 후보 악화를 분리한다. V06·22에 기준 재현 및 악화 판정 추가|
