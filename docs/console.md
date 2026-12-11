# 일반 사용자를 위한 API 테스트 화면

브라우저에서 사이트 첫 주소(`/`)에 접속하면 `/console`을 거쳐 로그인 화면으로 자동 이동합니다. 이미 로그인했다면 콘솔을 표시합니다. `/console` 직접 접속도 지원하며 로그인 후 API를 선택하고 값을 입력해 실제 동작을 확인할 수 있습니다. UI/채널 업무를 이곳으로 이전하는 기능은 아니며 운영자가 API의 요청·응답을 확인하는 도구입니다.

## 처음 설정하기

기존 DB·카드 설정에 화면용 관리자 설정 세 개를 추가합니다. 실제 `.env`는 Git에 올리지 않습니다. process 환경의 값이 `.env`보다 우선하며 첨부 PHP 사례의 덮어쓰기 동작은 적용하지 않습니다.

```env
ADMIN_ID=원하는관리자아이디
ADMIN_PASSWORD=생성한비밀번호검증값
SESSION_SECRET=생성한무작위비밀값
```

1. 서버에서 `node -p "require('node:crypto').randomBytes(32).toString('hex')"`로 SESSION_SECRET을 생성해 보관합니다. 카드 키와 다른 값입니다.
2. `npm run admin:password`를 실행하고 관리자 비밀번호를 숨김 입력합니다. 12~1024자이며 셸 인자에 비밀번호를 넣지 않습니다. 출력된 `scrypt:...` 한 줄을 ADMIN_PASSWORD에 넣습니다. 이 값은 로그인 창에 입력할 비밀번호가 아닙니다.
3. 화면의 로그인 창에는 ADMIN_ID와 **해시 생성 때 입력한 원래 비밀번호**를 입력합니다. 서버 재시작 후 설정이 적용됩니다. 이 개발 작업에서는 운영 파일 수정이나 재시작을 실행하지 않습니다.

첨부 지침과 같은 `hmac-sha256:<64자리 소문자 hex>`도 검증합니다. 해당 방식으로 만들려면 SESSION_SECRET 설정 후 `npm run admin:password -- --hmac`를 사용합니다. HMAC 방식은 SESSION_SECRET이 바뀌면 검증값도 다시 만들어야 합니다. 기존 설정과의 호환을 위해 1~1024자의 비어 있지 않은 평문 비밀번호도 지원합니다(줄바꿈 불가). 잘못된 scrypt:/hmac-sha256: 형식은 평문으로 우회하지 않습니다. 신규 설정에는 느린 비밀번호 전용 KDF인 scrypt(N=32768,r=8,p=1,무작위 16바이트 salt)를 권장합니다.

평문을 사용하는 경우 `ADMIN_PASSWORD='사용할 비밀번호'`처럼 따옴표로 감쌉니다. 특히 #는 따옴표 밖에서 주석 시작으로 처리되므로, 따옴표 없이 입력하면 뒤쪽이 잘려 실제 비밀번호와 달라집니다. 로그인 창에는 따옴표 없이 원래 비밀번호를 입력합니다. 해시로 전환하려면 12자 이상의 비밀번호로 CLI를 실행해 저장값을 교체합니다. CLI는 항상 12자 이상을 요구하므로 짧은 기존 평문에서 전환할 때는 비밀번호도 함께 변경합니다.

세 값이 없거나 형식이 잘못되면 화면만 503으로 닫힙니다. 기존 내부 API와 root/DB readiness는 관리자 설정에 의존하지 않습니다. 로그인은 사용자 DB를 조회하지 않아 DB 장애 상태에서도 가능하며, 화면에서 준비되지 않은 연결 상태를 확인할 수 있습니다.

## 사용 순서

1. 왼쪽에서 기능 이름·API ID·경로로 검색합니다. 조회 API부터 시작하면 데이터를 변경하지 않고 확인할 수 있습니다.
2. 조회 조건/주소 값과 요청 본문 필드를 입력합니다. 복잡한 배열·객체는 JSON으로 입력합니다. 큰 정수 ID와 금액은 문자열로 입력합니다. 엑셀 API는 XLSX 파일 선택을 지원합니다(최대 2MiB).
3. 요청 보내기를 누르면 실제 API의 HTTP 상태·처리 시간·request ID와 응답 데이터가 표시됩니다. DB 비활성/준비 실패 등의 실제 503 응답도 그대로 표시합니다. 성공 응답을 꾸며내지 않습니다.
4. 저장·수정·삭제에는 실제 DB 변경 확인란과 중복 방지 키가 필요합니다. 동일 요청을 재시도할 때 키를 유지하고, 별개의 새 요청은 새 키를 만듭니다. 수정에서 If-Match가 필요한 경우 상세 조회의 version을 고급 설정에 넣습니다.
5. 파일 응답은 다운로드로 받습니다. API가 반환한 HTML을 화면 안에서 실행하지 않습니다. 로그아웃하면 서버 세션과 쿠키를 제거합니다.

화면을 열거나 API를 선택하는 동작은 업무 쓰기를 실행하지 않습니다. 다만 실행 버튼을 누르면 **현재 연결된 DB**에서 실제 처리됩니다. 화면 전용 샌드박스나 자동 rollback을 제공하는 것이 아닙니다. 실행 결과/고객 데이터는 현재 페이지 메모리에만 표시하며 브라우저 저장소·서버 요청 기록 DB에 저장하지 않습니다. API 자체의 기존 중복 실행 결과 저장은 그대로 유지합니다.

API 118개와 내부 작업 8개를 노출하며 JOB-007 claim/ack가 별도라 실행 경로는 총 127개입니다. 화면은 실제 OpenAPI로 필드/경로를 구성합니다. 관리자 단일 계정이며 회원가입·사용자별 권한·소셜 로그인은 없습니다. 내부 API에 보내는 호출 프로젝트는 tenapi-console, 사용자 ID는 console:<관리자 ID>, 역할은 ADMIN으로 서버가 정합니다. 브라우저가 임의 URL·인증 역할·내부 헤더를 지정할 수 없습니다.

## 서버 세션과 로그인 보호

express-session과 용량/유휴 만료가 있는 프로세스 메모리 저장소를 사용합니다. 브라우저에는 무작위 세션 ID를 서명한 HttpOnly/SameSite=Lax 쿠키만 저장하며 비밀번호·인증 토큰을 JavaScript 저장소에 보관하지 않습니다. 로그인 성공 시 세션 ID와 CSRF 값을 교체합니다. POST 로그인/로그아웃/실행은 CSRF를 확인하고, 동일 관리자에 대한 실패는 10분 창에 최대 8회로 제한합니다. 프록시 뒤에서 주소를 임의 신뢰하지 않도록 이 제한은 프로세스의 관리자 전체에 적용합니다.

유휴 30분/최대 8시간에 만료합니다. 최대 2,000세션으로 메모리를 제한하며 프로세스 재시작 시 모두 로그아웃됩니다. 여러 인스턴스에서 세션을 공유하는 구성은 이번 범위가 아닙니다. 세션 저장용 DB 테이블이나 Redis를 추가하지 않습니다. 인증되지 않은 화면은 로그인으로 이동하고 화면용 API는 JSON 401을 반환합니다. API 입력/비밀번호/세션 쿠키는 운영 로그에 기록하지 않습니다.

## 브라우저 접속 경로

tenAPI의 listen은 여전히 `127.0.0.1`입니다. 같은 서버의 Caddy를 통해 **화면 경로만** HTTPS로 연결합니다. 아래는 운영 담당자가 검토·적용할 예시이며 이 작업에서 Caddy나 도메인을 수정하지 않습니다. example 도메인을 실제 확보한 도메인으로 교체하고 포트도 실제 값으로 맞춥니다.

```caddy
console.example.com {
    @console path /console /console/*
    handle @console {
        reverse_proxy 127.0.0.1:3900
    }
    handle / {
        reverse_proxy 127.0.0.1:3900
    }
    handle {
        respond "Not found" 404
    }
}
```

`/api/v1/*`, `/health/*`를 이 공개 프록시로 연결하지 않습니다. 애플리케이션의 GET `/`는 Accept에 text/html을 명시하고 HTML을 우선하는 브라우저 요청만 /console로 안내합니다. 헤더가 없거나 */* 또는 application/json인 localhost 배포 상태 검사는 기존 readiness의 200/503을 그대로 반환합니다. /health/live와 /health/ready도 그대로 유지합니다. Caddy가 이미 /를 /console로 redirect하도록 설정된 경우에도 동작하며 이 수정에 필수적인 Caddy 변경은 없습니다. UI 라우터만 loopback 프록시의 X-Forwarded-Proto를 HTTPS 쿠키 판정에 사용합니다. 기존 업무 API는 전달 헤더 거부와 localhost 접속 계약을 유지합니다. 다른 호스트의 Caddy가 tenAPI에 직접 연결하는 구성은 지원하지 않습니다.

공개 접속은 HTTPS를 사용해야 합니다. 로컬 HTTP 개발에서는 Secure가 없는 세션 쿠키를, HTTPS 프록시에서는 Secure 쿠키를 설정합니다. Caddy 기본 Host 전달과 X-Forwarded-Proto 설정을 유지합니다. 콘솔 로그인은 Codex 자동 접속 경로나 외부 프로젝트용 API 인증을 제공하는 기능이 아닙니다.

## 검증 명령

```sh
npm ci --include=dev
npm run typecheck
npm test
npm run test:mysql
npm run test:browser
```

브라우저 테스트는 별도 임시 .env의 # 포함 평문 관리자와 DB 비활성 프로세스를 실행합니다. Playwright와 로컬 Chromium을 사용하며 브라우저가 없다면 `npx playwright install chromium`으로 개발 환경에 설치합니다. 실행 파일 경로는 PLAYWRIGHT_CHROMIUM_EXECUTABLE로 지정할 수 있습니다(개발 테스트 전용). 캡처는 `.test-results/console`에 남습니다. 실제 DB 성공 호출·확인된 쓰기·동일 키 재실행은 제공 DDL 기반의 별도 격리 MySQL 테스트에서 확인합니다. 운영 DB 정보는 테스트에 사용하지 않습니다.

## 화면 서버 API 계약

아래 경로는 UI 세션에만 쓰며 웹 프로젝트의 업무 연계에는 기존 `/api/v1`을 사용합니다.

| 경로 | 동작 |
|---|---|
| GET /console/login | 로그인 폼과 CSRF 토큰; 이미 로그인했으면 /console 이동 |
| POST /console/login | admin_id/admin_password/csrf 폼 검증과 세션 ID 교체 |
| POST /console/logout | CSRF 검사 후 서버 세션·쿠키 제거 |
| GET /console/api/catalog | 로그인 후 실제 OpenAPI의 실행 경로·필드·참조 스키마 반환 |
| GET /console/api/status | 로그인 후 loopback live/ready 상태 코드를 반환 |
| POST /console/api/execute | 로그인·X-CSRF-Token 검사 후 선택한 업무 API 실행 |

execute의 JSON 입력은 operationId, 선택적 path/query 문자열 객체, body JSON, ifMatch, idempotencyKey, confirmation입니다. 미등록 필드·API·임의 URL은 거부합니다. 쓰기에는 confirmation=true와 idempotencyKey가 필수입니다. 결과의 status는 **실제 업무 API의 상태 코드**이며, durationMs/requestId/contentType과 body 또는 다운로드용 file을 반환합니다. 업무 API가 503인 경우에도 중계 자체가 완료되면 화면 서버 응답은 HTTP 200이고 결과의 status=503입니다. 로그인 만료는 중계 전에 HTTP 401로 거부합니다.
