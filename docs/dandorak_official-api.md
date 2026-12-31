# dandorak_official · tenAPI 명세 v1.1

- **범위**　공식 웹사이트의 공개 메뉴 조회와 내부 DB 연결 점검
- **기준**　`dandorak_official-db-access.md` 및 이관 결정 사항, [복원한 MySQL 스키마](../스키마.md)
- **연동용 파일**　[OpenAPI 3.1](./dandorak_official.openapi.yaml)

| ID | tenAPI 경로 | 호출자 | 결과 |
|---|---|---|---|
| M01 | `POST /v1/menu/query` | 공식 웹 서버 | 필터, 카테고리별 가격 범위, 상품과 구성품 |
| H01 | `GET /health/db` | 동일 호스트의 운영 점검 도구 | MySQL 연결 상태 |

M02 진단용 메뉴 표본 조회는 폐기한다. 대체 API나 CLI를 만들지 않는다. DB는 tenAPI에서만 읽는다. 쓰기, DDL, 이미지 전송, 정적 파일 제공은 범위에서 제외한다.

## 1. 호출 경계

```text
브라우저 → GET /api/menu → dandorak_official → POST /v1/menu/query → tenAPI → MySQL
동일 호스트의 운영 점검 도구                 → GET /health/db      → tenAPI → MySQL ping
```

- 두 서버는 같은 호스트에 둔다. tenAPI는 `http://127.0.0.1:<PORT>`에서만 수신한다. 포트는 배포 설정으로 지정한다. 두 내부 경로 모두 외부 프록시에서 공개하지 않는다.
- 두 요청에 `Authorization: Bearer <token>`을 사용한다. 메뉴용과 점검용 비밀값을 분리해 각 경로에서 해당 값만 허용한다. 누락 또는 불일치 시 DB 접근 전에 401을 반환한다. 브라우저에 토큰을 전달하거나 로그에 기록하지 않는다.
- 응답은 UTF-8 JSON이며 `Cache-Control: no-store`를 사용한다. 메뉴 요청은 읽기 전용이며 이미지 ID 배열을 본문에 담기 위해 POST를 사용한다.
- 기존 웹의 DB 점검 경로와 CLI는 이관 후 제거한다. 일반 웹 상태 점검은 그대로 둔다. 웹 프로젝트에서 MySQL 접속 정보와 직접 조회 코드를 제거한다.

## 2. M01 · 공개 메뉴

### 이미지 목록의 신뢰 경계

웹 서버가 시작할 때마다(재배포 포함) `public/assets/images/goods`에서 확장자가 PNG, JPG, JPEG, WebP인 파일을 찾는다. 확장자는 대소문자를 구분하지 않는다. 확장자를 뺀 이름 전체가 숫자인 파일에서 1~2,147,483,647 범위의 정수 ID만 추출하고 중복을 제거한다.

웹 서버는 이 목록을 메모리에 보관해 매 요청에 담는다. 실행 중 파일 변경은 다음 시작 때 반영한다. 브라우저가 보낸 `imageIds`는 무시한다. tenAPI는 목록을 저장하지 않는다. 이미지 URL은 웹에서 만든다.

**목록 읽기 실패와 빈 디렉터리 모두 빈 배열을 전송한다.** 읽기 실패는 웹 서버에서 경고로 기록한다. 두 경우 모두 상품 공개를 차단한다. 필드 자체가 누락된 내부 요청은 400이다.

### 요청

```http
POST /v1/menu/query HTTP/1.1
Authorization: Bearer <menu-token>
Content-Type: application/json
```

```json
{
  "imageIds": [101, 102, 103],
  "categories": [7],
  "minPrice": 12000,
  "maxPrice": 20000,
  "sort": "category"
}
```

| 필드 | JSON 타입 | 생략 시 | 처리 |
|---|---|---|---|
| imageIds | 양의 정수 배열 | 필수 | 공개 대상 상품 ID 목록. 중복 제거 |
| categories | 정수 배열 | [] | 1~9만 허용. 첫 등장 순으로 중복 제거. 빈 배열은 전체 |
| minPrice | 숫자 | 9000 | 원 단위 하한 포함 |
| maxPrice | 숫자 | 50000 | 원 단위 상한 포함 |
| sort | 문자열 | category | category, price_asc, price_desc 중 하나 |

가격은 각 값을 반올림한 뒤 9,000~100,000원으로 제한한다. 하한이 더 크면 두 값을 교환한다. 상품·구성품 ID는 1~2,147,483,647 범위에서 처리한다. 잘못된 JSON, 미정의 필드, null, 타입·열거값 위반은 400이다. 입력값을 SQL에 직접 삽입하지 않는다.

### 성공 응답 · HTTP 200

아래는 가상 데이터다. 7번 카테고리의 10,000원 상품은 필터에서 빠져도 최저가 계산에는 포함된다. 1번은 선택하지 않아도 카테고리 목록에 남는다.

```json
{
  "filters": {
    "categories": [7],
    "minPrice": 12000,
    "maxPrice": 20000,
    "sort": "category"
  },
  "categories": [
    {"id": 1, "name": "기본", "remark": null, "minPrice": 9000, "maxPrice": 9000},
    {"id": 7, "name": "특선", "remark": "추천", "minPrice": 10000, "maxPrice": 15000}
  ],
  "items": [
    {
      "id": 101,
      "categoryId": 7,
      "shortName": "불고기",
      "longName": "소불고기 도시락",
      "mainDish": "소불고기",
      "price": 15000,
      "includedItems": [{"id": 201, "name": "계란말이"}]
    }
  ]
}
```

모든 응답 필드는 항상 포함한다. 배열은 결과가 없으면 `[]`이다. 문자열 열의 NULL은 아래 허용 범위에서 유지한다.

| 경로 | 타입 | 의미 및 출처 |
|---|---|---|
| filters | 객체 | imageIds를 제외한 정규화된 요청 4개 필드 |
| categories[].id | 정수 | c.id |
| categories[].name, remark | 문자열, 문자열 또는 null | c.name, c.remark |
| categories[].minPrice, maxPrice | 각각 정수 또는 null | 이미지가 있는 상품의 최저·최고 가격. 집계 대상이 없으면 모두 null |
| items[].id, categoryId | 각각 정수 | i.id, ip.category_id |
| items[].shortName, longName, mainDish | 각각 문자열 | i.name, i.long_name, i.main_dish |
| items[].price | 정수 | 원 단위 숫자 가격 |
| items[].includedItems | 객체 배열 | 각 원소는 양의 정수 id와 비어 있지 않은 문자열 name만 포함 |

### 조회 규칙

1. **카테고리** — `dandorak_category c`에서 `dandorak_item_position ip`와 `dandorak_item i`를 차례로 LEFT JOIN한다. 연결 조건은 `c.id = ip.category_id`, `ip.item_id = i.id`다. 이미지 조건은 i 조인에만 적용한다. 실재하는 1~9번 카테고리를 ID 오름차순으로 모두 반환한다. 요청 카테고리와 가격 필터는 집계에 적용하지 않는다.
2. **상품** — 같은 키로 INNER JOIN하고 카테고리 범위, 이미지 목록, 선택 카테고리와 가격 필터를 적용한다. 배치 행마다 한 건을 반환한다. DISTINCT와 페이지 제한은 없다. 비교·집계·정렬에는 정수 열 `i.price`를 직접 사용한다.
3. **구성품** — `i.included_item_set`은 배열 또는 JSON 배열 문자열이다. 각 원소의 id 또는 원소 자체를 상품 ID 범위의 정수로 변환한다. SQL NULL, JSON null, 잘못된 JSON과 비배열은 빈 목록으로 처리한다. 전체 고유 ID를 모아 같은 상품 테이블에서 한 번에 조회한다. ID가 없으면 조회를 생략한다. 상품별 최초 등장 순서를 유지하고 중복 ID, 잘못된 값, 미조회 행, 빈 이름을 제외한다. 구성품 이름 조회에는 이미지·카테고리·가격 제한을 적용하지 않는다.

카테고리 최저가는 **요청 가격 필터 적용 전**의 공개 상품 기준이다. 아래 열은 왼쪽부터 우선한다. 가격순도 카테고리별로 묶는다.

| sort | 1순위 | 2순위 | 3순위 | 4순위 |
|---|---|---|---|---|
| category | 7 먼저, 9 마지막 | 카테고리 최저가 ↑ | 카테고리 ID ↑ | 상품 ID ↑ |
| price_asc | 카테고리 최저가 ↑ | 카테고리 ID ↑ | 상품 가격 ↑ | 상품 ID ↑ |
| price_desc | 카테고리 최저가 ↓ | 카테고리 ID ↑ | 상품 가격 ↓ | 상품 ID ↑ |

기존처럼 개별 SELECT 사이에 동일 시점 스냅샷을 보장하지 않는다. 요청 중 하나라도 실패하면 부분 결과를 보내지 않는다.

### 웹사이트 호환 처리

- 브라우저의 `GET /api/menu`는 유지한다. 웹 서버에서 categories의 쉼표 구분과 반복 입력을 해석하고 범위 밖의 값을 제거한다. 유효한 값이 없으면 전체다. 유효하지 않은 sort는 category로, 숫자로 변환할 수 없는 가격은 해당 기본값으로 바꾼다. 이로써 내부 요청의 엄격한 검증이 기존 웹 입력 동작을 바꾸지 않는다.
- 웹 응답은 `{ok:true, filters, categories, items}`를 유지한다. 필터 이름은 그대로 두고 카테고리와 상품 필드는 기존 snake_case로 변환한다. categoryId로 카테고리를 찾아 category_name, category_remark, category_min_price를 복원한다. tenAPI의 정수 price를 기존 웹의 price와 item_price 양쪽에 동일하게 넣는다. 천 단위 구분은 화면에서만 적용한다.
- 내부 호출 실패 시 기존 웹은 HTTP 500과 `{"ok":false,"message":"Menu query failed"}`만 반환한다.

## 3. H01 · 내부 DB 연결 점검

`GET /health/db`에 점검용 Bearer 토큰을 보낸다. 본문과 쿼리 파라미터는 없다. 연결 풀에서 연결을 빌려 ping을 한 번 실행하고 성공·실패 모두 빌린 연결을 반환한다. 테이블 권한이나 메뉴 데이터의 유효성은 검사하지 않는다.

- 성공 시 HTTP 200과 `{"ok":true}`
- 연결 대여 또는 ping 실패 시 HTTP 503과 `{"ok":false}`

## 4. 내부 오류 계약

H01의 503은 위의 단순 상태 형식을 사용한다. 나머지 오류는 다음 형식이다.

```json
{"ok": false, "code": "INVALID_REQUEST", "message": "Invalid request"}
```

| 적용 | HTTP | code | message |
|---|---|---|---|
| 공통 | 401 | UNAUTHORIZED | Unauthorized |
| M01 | 400 | INVALID_REQUEST | Invalid request |
| M01 | 415 | UNSUPPORTED_MEDIA_TYPE | Expected application/json |
| M01 | 503 | DB_UNAVAILABLE | Database unavailable |
| M01 | 500 | MENU_QUERY_FAILED | Menu query failed |

401에는 `WWW-Authenticate: Bearer`를 포함한다. DB 연결 불가는 503, 연결 후 쿼리 또는 결과 변환 실패는 500이다. SQL, 접속 정보, 스택과 드라이버 오류는 응답에서 제외한다.

## 5. 이관 검증 기준

동일한 MySQL 테스트 데이터와 이미지 목록을 사용해 기존 웹 조회와 이관 후 웹 조회를 비교한다. 아래는 인수 조건이며 실제 DB 검증은 별도 수행한다.

| 사례 | 기대 결과 |
|---|---|
| 빈 이미지 목록 / 디렉터리 읽기 실패 | 200, items 빈 배열, 기존 카테고리 유지, 가격 범위 null |
| 브라우저가 임의의 imageIds 전송 | 서버가 수집한 목록만 적용 |
| 실행 중 이미지 변경 | 재시작 전 목록 유지, 재시작 후 갱신 |
| categories 중복 및 가격 110000 / 8999 | 중복 제거, 최종 범위 9000~100000, 양 끝 포함 |
| 선택 필터에 맞는 상품 없음 | 200, items 빈 배열, 카테고리 집계 불변 |
| 카테고리 7·9, 가격 동률, 복수 배치 | 세 정렬별 상품 ID와 카테고리 ID의 순서 및 행 수 일치 |
| 구성품 중복·누락·이미지 없음·잘못된 JSON | 순서와 제외 규칙 준수, 이미지 없는 유효 구성품 포함 |
| 잘못된 토큰 / 다른 용도의 토큰 | 두 경로 모두 401, DB 미접근 |
| 구성품 쿼리 실패 / ping 실패 | 각각 500 전체 실패 / 503 및 연결 반환 |

<a id="mapping"></a>

## 6. DDL 매핑 검증 결과

[스키마.md](../스키마.md)의 세 테이블에서 M01이 읽는 11개 열과 외래 키 2개를 확인했다. H01은 연결만 확인하므로 테이블 매핑이 없다.

| 테이블 | 열 | MySQL 타입 | NULL 허용 | API 처리 |
|---|---|---|---|---|
| dandorak_category | id | SMALLINT PK | 아니요 | 1~9만 사용 |
| | name | VARCHAR(6) | 아니요 | name |
| | remark | VARCHAR(25) | 예 | remark에 null 유지 |
| dandorak_item_position | category_id | SMALLINT FK | 예 | c.id 참조, 상품 행의 categoryId |
| | item_id | INT FK | 예 | i.id 참조 |
| dandorak_item | id | INT PK | 아니요 | 상품 및 구성품 id |
| | name | VARCHAR(8) | 아니요 | shortName 및 구성품 name |
| | long_name | VARCHAR(20) | 아니요 | longName |
| | main_dish | VARCHAR(40) | 아니요 | mainDish |
| | price | MEDIUMINT | 아니요 | 정수 price 하나로 전달 |
| | included_item_set | JSON | 예 | 구성품 ID를 추출해 includedItems로 변환 |

- 두 외래 키의 타입이 참조 대상과 일치한다. 한쪽 키가 NULL인 배치는 상품 INNER JOIN에서 빠진다. 카테고리 LEFT JOIN은 유효한 배치가 없어도 카테고리를 유지한다. 배치 PK인 BIGINT id는 반환하지 않는다. 배치 쌍에 UNIQUE 제약이 없어 중복 배치를 유지한다.
- price는 부호 있는 MEDIUMINT다. 0~8,388,607원은 요청 가격 필터와 무관하게 카테고리 집계에 포함할 수 있다. 음수는 기존 UNSIGNED 변환 시 큰 양수로 바뀔 수 있어 공개 가격 집계에서 제외한다. 이 조건은 LEFT JOIN의 상품 조인 조건과 정렬용 최저가 집계 양쪽에 적용한다. 음수만 있으면 두 집계값 모두 null이다.
- JSON 타입은 배열 구조까지 보장하지 않는다. 드라이버가 반환한 배열 또는 JSON 배열 문자열을 처리하고 NULL 및 비배열은 빈 배열로 변환한다.

**검증 범위**　Git에 남은 DDL 기준으로 검증했다. 배포 전 운영 스키마 변경 여부와 음수 가격 존재 여부를 확인하고, 실제 웹 결과는 5절 기준으로 비교한다.
