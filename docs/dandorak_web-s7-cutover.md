# S7 구 문자 배치 및 직접 DB 접속 제거 판단

**현재 판단은 web DB 접속 유지, W124 비활성이다.** S7 서버 준비와 소비자 전환은 별도 단계다. [전환 계획](dandorak_web-api-migration-plan.md)과 [검증 명세](dandorak_web-api-verification-plan.md)의 DEC-008·009·010, V10·18·21, M-6·8에 따른다.

## 두 발송 대상의 차이

[web main](https://github.com/toanyOfficial/dandorak_web/tree/e8514ac690669735aac873118148dc70fcc13a8f) package.json에는 batch:send-mass-messages가 [Node 배치](https://github.com/toanyOfficial/dandorak_web/blob/e8514ac690669735aac873118148dc70fcc13a8f/batches/send-mass-messages.mjs)를 실행한다. [Python 배치](https://github.com/toanyOfficial/dandorak_web/blob/e8514ac690669735aac873118148dc70fcc13a8f/docs/send_mass_messages.py)는 [명세 브랜치](https://github.com/toanyOfficial/dandorak_web/tree/d6d4e813a6b76a2abad11411bb5fcb9231735755)와 동일하다. Git에서 Python 실행 등록은 확인되지 않았다. 외부 스케줄러 상태는 미확인이다.

|항목|W068 (DB010·011)|W124 (DB222)|
|---|---|---|
|호출|POST /v1/messages/audiences|POST /v1/messages/legacy-audiences|
|날짜|서울 기준 다음날 deliveryDate|Python 실행 호스트의 다음날을 storedDate로 전달. 저장된 DATETIME의 날짜로 선택|
|대상|취소 제외, ID 역순|취소 포함, 일반 모드 헤더 순서 미지정|
|시험|취소 제외 후 최대 ID|취소 포함 최대 ID 1건|

W124 본문 예시는 `{"storedDate":"2037-11-01","testMode":true}`다. 서명한 sms 역할과 별도 W124:read 전용 서비스만 허용한다. data는 header(id, phone, address, order_date, title), details(header_id, name, quantity 배열)의 목록이다. DB 일시 문자열은 Python에서 UTC로 해석한 뒤 서울 시각으로 표시한다. 카테고리 1–9의 중복 배치와 빈 상세를 보존한다. 날짜별 조회는 읽기 전용 스냅샷에서 최대 2회다. 시험 수신번호 치환은 호출자 책임이다. 응답에 실제 연락처가 포함되므로 로그와 테스트 발송 목록에 그대로 옮기지 않는다.

## 활성화 및 복귀 조건

1. 운영 담당자가 cron, systemd timer, 호스팅 예약 작업과 배포 스크립트에서 실행 경로·주기·시간대·마지막 성공·발송 주체를 대조한다. 폐기 확인과 승인 시 비활성을 유지한다.
2. 유지 승인 시 전용 SELECT 계정(주문 헤더·상세, 상품·배치·카테고리 5개 테이블)과 전용 서명 자격을 준비한다. 내부 프로세스의 INTERNAL_LEGACY_SMS_ENABLED=true, INTERNAL_LEGACY_SMS_DB_USER, INTERNAL_LEGACY_SMS_DB_PASSWORD, INTERNAL_CLIENTS로만 노출한다. 풀 한도 1이다. W068 자격과 섞지 않는다.
3. M-6은 발송 없는 결과 비교 후 승인된 시험 수신처로 확인한다. 두 배치가 같은 수신자에게 동시에 발송되지 않도록 기존 실행기를 먼저 정지한다. 타임아웃 시 발송사 기록을 대조하기 전 자동 재전송하지 않는다.
4. 장애 시 새 실행기 정지, 발송 완료·미확정 대사, W124와 전용 자격 비활성, 기존 실행기 단독 복귀 순으로 진행한다.

## HTTP로 이전하지 않는 12개 항목

|DB ID|관리 대상|제거 전 필요한 근거|
|---|---|---|
|035|lib/db.ts 풀, 연결 확인, 트랜잭션|모든 web 호출자와 배치의 직접 접속 해소 및 재시작 확인|
|073·213|가용성 슬롯 목록과 보정 스크립트|운영 전용 실행 위치, 슬롯별 커밋 및 실패 재개 대사|
|195|스마트플레이스 원본 테이블|사전 스키마 검증과 런타임 DDL 권한 제거|
|214|스마트플레이스 DB 검증|별도 읽기 전용 진단 절차와 실행 증빙|
|215·216·217|결제 스키마 역적용·적용·점검|DBA 변경 이력과 복원 연습|
|218·219·220·221|업무·운영·주문·예약 알림 시드|각 시드 버전, 실행 승인, 중복·적용 결과|

각 항목의 원본과 기능 매핑은 [대조표](dandorak_web-api-gap-analysis.md)에 있다. 운영 도구의 배포 경로·담당자·증빙은 M-8 검토 전까지 미확정이다. 이 PR에서 SQL을 실행하거나 web 저장소에서 파일을 이동하지 않는다.

## 접속 제거 보류 근거

[실행법](../verification/README.md)의 정적 검사는 경로와 신호 종류만 기록한다. web main e8514ac에서 91개 파일이 검토 후보였으며 그중 35개는 원명세 파일 목록 밖이다. 경로 변경·간접 참조·도구도 포함하므로 누락 기능 수로 해석할 수 없다. lib/db.ts와 관리자 은행 조회 등에서 DB 직접 호출이 확인된다. 카카오 연계 경로는 이후 프로젝트로 넘어가더라도 web 프로세스에 남은 호출 여부를 대조해야 한다.

원명세 222개와 기준 사례 241개의 ID·지문 형식 검사는 실제 재생과 구분한다. 보완분을 포함한 DB 236개와 W 130개의 연결은 계약 검사 대상이다. web 전환 후 실제 Next·브라우저·배치 13단계 이상 재생 및 DB 상태 비교, 우회 접속 0, 운영 도구 인계, 혼합 부하와 M-6·8, 최종 전환 승인을 모두 확인할 때까지 연결 설정을 유지한다. 제거 전에는 이전 릴리스로 복귀하고 제거 후에는 승인받아 자격을 재발급하고 격리 검증한 후 복귀한다.
