# S0 공식 홈페이지 호환성 검사

[검증 계획](../docs/dandorak_web-api-verification-plan.md)의 첫 실행 단위다. S0 착수 시 tenAPI main d887504, official main 0c40d95, web main e8514ac 및 refactor/tenapi-db-access d6d4e81은 [분석 기준](../docs/dandorak_web-api-gap-analysis.md)과 같았다. web은 DB223–236을 포함한 236개 매핑을 유지한다. 현장 카드 자동 완료와 매출·정산의 실제 차등 검사는 각각 W126과 W023·031 구현 시 수행한다.

## 실행

Node 24, git, tar가 필요하다. 빠른 검사에는 외부 의존성이 없다. 통합 검사에는 로컬 Docker, Bun(시험 버전 1.5.0), Chromium 및 고정 커밋을 포함한 두 저장소의 이력이 필요하다. tenAPI 루트에서 실행한다.

```sh
npm run verify:contracts
npm ci --ignore-scripts
npm ci --prefix verification --ignore-scripts
OFFICIAL_REPO=../dandorak_official BUN_BIN=bun CHROMIUM_BIN=/usr/bin/chromium npm run verify:s0
```

- verify:contracts는 기존 공급자와 내부 인증·결과 조회·보고 판정을 검사한다. PR 자동 검사 범위다.
- verify:dandorak-official은 통합 검사만, verify:s0는 위 두 검사를 실행한다. GitHub Actions의 전체 검사는 main에서 수동 실행(full 선택)하며 official 단일 저장소의 contents 읽기 전용 OFFICIAL_REPO_READ_TOKEN이 필요하다. PR 코드에 이 비밀을 제공하지 않는다.
- verify:all은 web 차등 검사와 혼합 부하가 PENDING이고 현장 확인이 MANUAL인 동안 비정상 종료한다. 검증 범위별 결과는 verification/reports/실행ID/summary.json 및 summary.md에 저장한다. 실패 시 phase를 확인한다. 기동 준비, Docker, 기준 지문 불일치는 BLOCKED다. 환경을 복원한 후 재실행한다. 어떤 검사도 배포하지 않는다.

## 비교 방식

sandbox.js의 SHA로 추출한 기존 서버와 작업 트리 서버를 비교한다. 공급자 lock 변경 시 기준 의존성을 분리하기 전까지 차단한다. official은 잠금 파일이 없어 양쪽 모두 verification/package-lock.json으로 동결했다. 각 프로세스는 임시 인증 정보로 실행한다. 일회용 MySQL 9.4.0 컨테이너에 동일한 합성 데이터로 두 DB를 만들고 각각 별도 SELECT 계정을 준다. 운영 DB 접속 설정은 사용하지 않는다.

기존 버전에서 먼저 확보한 42건의 상태·계약 헤더·JSON 지문을 contracts/dandorak_official/baseline.sha256과 비교한다. 기준이 달라지면 후보 비교를 중단한다. 갱신은 기존 버전만 독립 실행한 결과와 변경 이유를 검토한 별도 커밋으로 제한한다. 이후 후보의 각 응답을 대조한다. 공개 메뉴와 DB 상태 응답은 고정 OpenAPI로도 검사한다. official 자체 테스트와 Bun에서 실행한 Express 앱의 최종 응답, Chromium의 메뉴 표시 문구·정렬·이미지 확대·전체 해제·재선택을 확인한다. 이미지 파일은 합성 PNG다. 화면 비교는 표시 내용과 동작 기준이다.

42건은 OFF-RT 번호와 일대일 대응하지 않는다. 실제 자산, 운영 Bun 버전, 장애 주입·응답 역전, 운영 호스트의 성능·풀 용량과 복구, OFF-M-01–11은 별도 검증이 필요하다. 로컬 통과만으로 S1 운영 전환 조건이 충족되지 않는다.

## W125 내부 조회 경계

기존 npm start와 별개로 npm run start:internal을 실행할 때만 루프백에 바인딩한다. INTERNAL_PORT(3900 제외), INTERNAL_POOL_LIMIT, INTERNAL_DB_PORT, INTERNAL_DB_USER, INTERNAL_DB_PASSWORD, INTERNAL_DB_NAME, INTERNAL_DB_PUBLIC_KEY_FILE, INTERNAL_CLIENTS가 필요하다. 마지막 값은 service, token, signingKey, scopes를 가진 JSON 배열이다. token과 signingKey는 독립적으로 생성한 32바이트 소문자 hex로 기존 인증과 공유하지 않는다. DB는 로컬 전용 별도 계정이고 풀은 대기열 없이 제한한다.

GET /v1/operations/{key}는 operation:read 권한을 요구한다. Bearer 외에 X-Service, X-Tenant, X-Subject, X-Timestamp(밀리초), X-Nonce와 X-Signature를 보낸다. 서명은 tenapi-internal, 서비스, 테넌트, 주체, GET, 원문 경로, 시각, nonce를 LF로 이어 signingKey를 hex 디코딩한 키로 HMAC-SHA256한 소문자 hex다. 호출 서비스가 세션으로부터 주체와 테넌트를 검증해야 한다. 시각 오차 30초, 서비스별 nonce 중복은 단일 프로세스 메모리에서 60초 차단한다. 재시작과 다중 인스턴스를 넘는 쓰기 보호 수단으로 사용할 수 없다.

시험용 처리 기록은 internal.js에서만 생성한다. 서비스·테넌트·주체·키가 모두 일치해야 PENDING, COMMITTED, FAILED 중 상태만 반환한다. 미발견·타인 기록은 404, 저장소 장애는 503이며 어느 경우에도 쓰기를 자동 재실행하지 않는다. 영속 기록 생성, 보존 정책, 잠금과 업무 결과의 원자적 확정은 별도 스키마 검토 전까지 보류한다. 운영에서 이 리스너를 활성화하지 않는다.
