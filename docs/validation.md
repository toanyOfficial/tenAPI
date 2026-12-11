# 검증 기록과 한계

최종 수치는 [검증 결과 JSON](validation-result.json), API별 항목은 [추적표](dandorak-coverage.md)를 참조합니다. 구현 함수나 카탈로그 등록 수로 완료를 계산하지 않습니다. 테스트가 전체 성공한 경우에만 현재 src 해시·v2 명세 해시와 함께 실제 HTTP 성공 ID를 기록하고, 보고서 생성기는 해시가 달라지면 갱신을 거부합니다.

## 최종 결과

2026-12-11 실행: npm ci·typecheck·운영 DB/비밀 없는 build 통과. 단위/HTTP 통합/프로세스 e2e 45개, 격리 MySQL 34개 모두 통과(실패 0). HTTP 118개·내부 작업 8개 응답/동작을 검증했습니다. Playwright의 첫 주소 자동 이동·데스크톱/모바일 로그인·폼 입력·실제 503 응답·쓰기 확인·로그아웃 시나리오도 통과했습니다. npm audit 취약점 0건. OpenAPI 재생성 및 현재 소스 해시와 검증 보고서의 일치도 확인했습니다.

## 실행 환경과 명령

Node 24.22.3 / npm 11.19.1, npm lockfile, MySQL 9.4.0 이미지 digest `sha256:135bc87cce147c3d28cecb9ad270b814cb52805af7ddeea83bfcaf157d05a6b2`를 사용했습니다.

```sh
npm ci --include=dev
npm run typecheck
npm test
npm run test:mysql
npm run openapi
npm run report:coverage
npm run test:browser
npm audit
```

`npm test`는 단위·HTTP 통합·실제 dist 프로세스 e2e입니다. MySQL 검증은 별도의 로컬 관리 컨테이너를 만들고 제공 스키마와 합성 데이터만 적용합니다. 컨테이너명/DB명을 확인하고 원격 운영 DB URL을 받지 않습니다. 비밀번호는 무작위 생성해 노출하지 않으며 종료 시 컨테이너를 정리합니다. 인증서는 준비하지 않으며 수동 키 파일 없이 드라이버의 비밀번호 인증 교환 경로를 검증합니다.

엑셀 라이브러리의 취약한 전이 의존성은 glob 15.0.3 / unzipper 0.12.5 / uuid 11.1.1로 고정했습니다. 실제 업로드 및 양식 읽기→작성→다운로드→재읽기로 호환성을 검증하며 audit 결과를 따로 기록합니다. 잠금 파일 없이 부동 버전을 설치하지 않습니다.

최종 격리 DB 재검증은 `npm run build:test` 후 `node scripts/test-mysql.mjs`, 브라우저 재검증은 같은 build 산출물로 `node scripts/test-console-browser.mjs`를 실행했습니다. 각 npm 스크립트가 사용하는 동일 실행기이며 운영 DB는 사용하지 않았습니다.

## 실제 검사 내용

- 제공 38개 테이블·컬럼/타입 매핑, synchronize/migrationsRun/dropSchema 비활성, 명세 테이블 의존성과의 대조. information_schema는 시스템 읽기 의존성으로 구분.
- 실제 LocalRequestGuard를 사용해 비밀키·프로젝트 등록 없이 내부 호출 성공, CUSTOMER 메타데이터의 관리자 기능·다른 고객 주문/견적/작업 결과 거부, 잘못된 역할/사용자 헤더 거부. 사용자 정보는 호출 서버가 검증한다는 신뢰 계약이며 API 자체 로그인 인증 검증은 아님.
- 118개 HTTP API와 8개 내부 작업의 실제 DB 정상 호출. JSON은 실제 응답 DTO 스키마를 검증하고 HTML/XLSX는 MIME·내용·정밀도·XSS escaping·재읽기를 검사. OpenAPI 경로/메서드 및 operationId 고유성 확인.
- 주문 preview/생성의 같은 계산, 동시 같은 키 4회 중 한 번만 저장, 잘못된 키 본문·오래된 버전 거부, 편집 견적·복수 결제요청·단가 보존, 취소/복원의 소유권과 가용량 일관성.
- operation lookup/resolve, 미실행 중단 tombstone, 작업 실행 도중 별도 연결의 abort 경합. 중단이 먼저 저장되면 업무 INSERT가 실제 rollback되는지 확인. 연결 재시작 후 durable replay.
- 인증 캐시를 지운 뒤 최초 연결·재연결에서 실제 비밀번호 교환 성공과 DB 세션 통신 암호화가 사용되지 않는지 확인.
- 실제 DB 질의의 파라미터 바인딩/주입 거부, BIGINT/DECIMAL/시각 문자열 정밀도, 질의 timeout, pool 초과 제한, 실패한 관련 쓰기의 원자적 rollback.
- 결제 매핑 미리보기 후 상태 재검증, 임시 그룹·전체 완료, 자동 정확한 합계, 잔액 생성/소진/강제 완료와 중복 원천 거부. 장부 역사 수정 후 후속 잔액 재계산.
- 결제 파일 multipart/JSON 입력·분류·선택 저장·DB 중복 재확인·번호 마스킹, 세금 발급 자료 검증과 59열 XLSX 값 재확인. CARD_ONLINE 암호문 저장 및 평문 응답 배제.
- 실제 9/10/15개 활성 주문의 smooth/busy/closed, busy 최소액 1.5배, 거부된 주문이 추가로 저장되지 않음.
- 내부 28일 집계·다음날 문자 대상 실제 행·규칙별 작업 생성/중복 방지·선점/변조·다른 호출 프로젝트의 lease 거부·ack/만료 토큰 상태 저장. 외부 발송은 실행하지 않음.
- 테스트 DB 컨테이너 실제 중단 시 root/readiness=503, liveness=200 유지. 별도 dist/main.js 직접 실행으로 process PORT 적용·127.0.0.1 고정·외부 HOST/HOSTNAME override 무시·.env 실행 설정 무시, SIGTERM 정상 종료/30초 미만 확인.

소켓 주소·전달 헤더 검사와 실제 컴파일 서버의 비-loopback IPv4 접속 거부를 검증했습니다. 공개 프록시를 구축하거나 Codex 외부 연결을 검증한 것은 아닙니다. 산출물은 매 빌드 전 정리하여 삭제한 인증 코드/테스트의 이전 JavaScript가 남지 않도록 했습니다.

## 첫 주소와 배포 검사 구분

GET /의 HTML 우선 브라우저 요청은 /console로 302 이동하고 프록시의 전달 헤더가 있어도 로그인 화면으로 진입합니다. Accept 없음·*/*·application/json 및 HTML보다 JSON 우선인 localhost 요청은 DB 정상 200/장애 503을 유지합니다. HEAD /와 /health/live, /health/ready의 기존 판정, 업무 API의 전달 헤더 거부도 검증했습니다. 실제 Chromium은 /에서 시작해 /console/login에 도착하는지 확인합니다. OpenAPI에 추가된 302 응답도 검사합니다.

## 테스트 화면 검사

- 관리자 미설정 시 UI만 503, 로그인 없이 페이지는 redirect/API는 401.
- HMAC 호환 및 stdin CLI의 scrypt 검증, 따옴표로 감싼 # 포함 평문 호환과 잘못된 해시 형식 거부, 로그인 오류 1회 표시, 로그인 시 세션 ID 교체, CSRF/다른 Origin 거부, 연속 실패 429.
- HttpOnly/SameSite 쿠키, loopback HTTPS 프록시의 Secure 쿠키, 로그아웃 후 이전 쿠키 재사용 거부, 메모리 저장소 용량/유휴 만료.
- 미등록 API·임의 URL·주소 정규화 우회·쓰기 확인 없는 요청 거부, 기존 업무 API의 전달 헤더 거부 유지.
- 로그인 세션으로 실제 MySQL 지역 정책 조회와 주문 저장·동일 키 replay·DB 저장 행을 확인.
- 실제 Chromium에서 로그인·API 검색/자동 폼·API의 실제 오류 표시·쓰기 확인·모바일 가로 넘침 방지·로그아웃 확인. 캡처는 .test-results/console에 저장. 브라우저 시나리오는 임시 .env에 따옴표로 감싼 # 포함 평문 계정을 넣는 DB 비활성 환경이며 실제 DB 성공 처리는 위 격리 MySQL 테스트에서 별도 확인.

## 입력 검증 도움말 검사

원본 OpenAPI의 날짜·필수·허용값·길이/수치 범위·배열·객체·대안/참조/재귀 조건을 읽는 순수 함수 테스트를 추가했습니다. 실제 Chromium에서는 조회 조건·날짜·배열 본문·중복 방지 키·변경 확인의 ?를 눌러 현재 화면 전체 목록이 표시되는지, 클릭한 항목 하나만 펼쳐지고 제목으로 포커스가 이동하는지 확인했습니다. Esc/닫기 후 버튼 포커스 복귀, 모달 안 키보드 포커스 유지, 모바일 가로 넘침 방지와 데이터 변경 확인란이 선택되지 않음도 검사했습니다. 캡처는 .test-results/console/validation-modal-desktop.png 및 validation-modal-mobile.png입니다.

## 검증하지 않은 운영 항목

운영 DB 접속·운영 데이터/DDL 변경·배포·재시작·PR 병합은 실행하지 않았습니다. 합성 데이터의 테스트 통과는 실제 모든 레거시 데이터의 품질·운영 트래픽 성능·실제 로그인 연계·외부 발송/홈택스 수용을 보장하지 않습니다.

기존 웹 세션을 내부 사용자 메타데이터에 매핑하는 수용 검증, 프로젝트/사용자 이름을 유지한 중복 요청 이전, DB 최소 권한·내부 연결·포트, 직접 DB 쓰기 및 기존 작업 실행자의 전환은 서비스 이전 단계에서 확인합니다. XLSX 2MiB/500행 등 입력 제한과 지원 형식은 [계약](contracts.md)에 명시합니다. 이미 제공된 전체 DDL·운영 비밀번호·제외 기능 자료를 다시 요구하지 않습니다.
