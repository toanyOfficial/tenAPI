# tenAPI

[dandorak_official API v1.1](docs/dandorak_official-api.md) · [OpenAPI](docs/dandorak_official.openapi.yaml) · [DB 스키마](스키마.md)

Node.js 24와 MySQL 9.4를 기준으로 한다. 서비스는 127.0.0.1에만 바인딩하며 별도 빌드나 스키마 변경 없이 실행한다.

## 실행

```sh
npm ci
cp .env.example .env
# 아래 설정을 채운 뒤 실행
npm start
```

- PORT 기본값은 3000이다. DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD를 지정한다. 계정에는 dandorak_category, dandorak_item_position, dandorak_item 세 테이블의 SELECT만 부여한다.
- 같은 호스트의 MySQL에는 DB_SOCKET으로 Unix 소켓 경로를 지정할 수 있다. 로컬 TCP로 caching_sha2_password 인증을 사용할 때는 DB_PUBLIC_KEY_FILE에 신뢰할 수 있는 MySQL 서버 공개 키 PEM 경로를 지정한다. 공개 키는 DB 연결 전체를 암호화하지 않으므로 이 구성은 로컬 통신용이다.
- MENU_TOKEN과 HEALTH_TOKEN은 각각 별도로 생성한다. 예를 들어 `openssl rand -hex 32`를 두 번 실행한다. 전자는 웹 서버에, 후자는 점검 도구에만 전달한다. .env는 서비스 계정만 읽도록 한다. 외부 프록시에 내부 경로를 등록하지 않는다.

## 호출

다음 예시는 호출 측에 각 토큰이 환경 변수로 설정된 경우다.

```sh
curl -sS http://127.0.0.1:3000/health/db -H "Authorization: Bearer $HEALTH_TOKEN"
curl -sS http://127.0.0.1:3000/v1/menu/query \
  -H "Authorization: Bearer $MENU_TOKEN" -H 'Content-Type: application/json' \
  --data '{"imageIds":[101,102,103],"categories":[7]}'
```

메뉴 요청 본문은 최대 1 MiB이며 초과 시 400을 반환한다. 웹 서버가 시작할 때 수집한 이미지 ID 목록을 보내야 한다. 브라우저 입력으로 이 목록을 덮어쓰지 않는다. 이미지가 없으면 빈 배열을 보낸다. 웹의 기존 GET /api/menu 변환 규칙은 명세 2절을 따른다.

## 검증

- `npm test`는 DB 없이 실제 HTTP 요청으로 인증, 입력값, 장애 응답과 연결 반환을 확인한다.
- `npm run test:mysql`은 Docker에서 mysql:9.4.0을 임시로 실행한다. 스키마.md에서 세 테이블을 추출하고 합성 데이터로 두 API를 호출한 뒤 컨테이너를 종료한다. 운영용 .env는 읽지 않는다.

## 단계별 호환성 검증

[공식 홈페이지 회귀 검사와 내부 API 격리 시험](verification/README.md) · [전환 계획](docs/dandorak_web-api-migration-plan.md)
