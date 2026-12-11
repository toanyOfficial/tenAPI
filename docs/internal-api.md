# localhost 내부 호출 계약

이 문서는 사용자 후속 정책을 반영합니다. v2 명세의 서버 간 인증·서비스별 접근 목록 조항을 대체하며 주문·견적·결제의 업무 규칙은 유지합니다.

## 접속과 신뢰 범위

API는 `127.0.0.1`에만 listen합니다. 같은 호스트의 웹 서버에서 `http://127.0.0.1:3900/api/v1/dandorak/...`로 직접 호출합니다. PORT는 실행 관리자가 지정하며 예시의 3900은 제안값입니다. HOST/HOSTNAME 환경변수로 외부 주소에 바인딩할 수 없습니다. 별도 컨테이너의 localhost는 다른 네트워크 공간이므로 이 계약의 같은 호스트 직접 호출에 해당하지 않습니다.

서비스 비밀키, 토큰 서명·검증, 호출 프로젝트 등록, API별·사업장별 허용 목록을 사용하지 않습니다. 같은 호스트에서 API에 접속할 수 있는 모든 프로세스는 신뢰 대상이며 모든 단도락 API를 호출할 수 있습니다. 프로젝트 이름은 권한 경계가 아닙니다. 외부/Codex 접속은 이번 구현에 포함하지 않습니다.

공개 프록시 경로를 만들지 않습니다. Express trust proxy는 꺼져 있으며 실제 socket이 loopback인지 확인합니다. Forwarded/X-Forwarded-For/X-Forwarded-Host/X-Forwarded-Proto가 있으면 403입니다. 다만 모든 헤더를 지운 로컬 프록시는 직접 호출과 구별할 수 없습니다. 따라서 loopback 바인딩만으로 공개 프록시를 통한 접근까지 막았다고 간주하면 안 됩니다. 같은 호스트의 프로젝트가 임의 URL·헤더를 전달하는 공개 중계 기능을 만들지 않도록 관리합니다.

## 사용자 메타데이터

실제 로그인·관리자 여부 확인은 각 웹 프로젝트의 서버 계층이 담당합니다. tenAPI는 전달된 정보를 암호학적으로 인증하지 않습니다. 브라우저 요청 헤더나 본문의 관리자 플래그를 그대로 복사하지 말고, 검증된 서버 세션으로 다음 헤더를 구성합니다.

| 헤더 | 용도 및 조건 |
|---|---|
| X-Internal-Client | 안정적인 호출 프로젝트 이름. 영문/숫자/밑줄/하이픈 1~64자. 쓰기와 작업 조회·복구에 필수. 등록이나 비밀키 불필요 |
| X-Actor-Id | 서버 세션에서 확인한 안정적 사용자 ID, 1~128자 |
| X-Actor-Role | X-Actor-Id와 함께 ADMIN 또는 CUSTOMER |
| X-Actor-Phone | CUSTOMER에 필수인 서버에서 확인한 고객 전화번호, 최대 32자 |

Actor 헤더를 모두 생략하면 `actorId=system`, `role=ADMIN`인 신뢰한 내부 시스템 호출입니다. 읽기에서 프로젝트 이름도 생략하면 `clientId=internal`입니다. 사용자 헤더를 일부만 보내면 400입니다. 시스템 호출은 전체 데이터를 다룰 수 있으므로 고객 브라우저 요청의 인증 우회 수단으로 사용하지 않습니다.

CUSTOMER 컨텍스트에서는 기존 주문·견적·거래처 등의 소유 전화번호를 DB와 비교하고 관리자 전용 기능은 403으로 거부합니다. 이는 내부 호출자가 정확한 사용자 정보를 제공한다는 전제의 업무 검사입니다. 악의적인 로컬 프로세스의 관리자 사칭을 방어하는 인증은 아닙니다. 마케팅 businessId는 조회·저장 대상 선택값이며 프로젝트별 허용 목록이 아닙니다. JSON 본문에 임의 권한 필드를 추가하면 기존 DTO 검증으로 거부합니다.

## 호출 예시

사용자 정보가 필요 없는 읽기:

```sh
curl http://127.0.0.1:3900/api/v1/dandorak/public/menu
```

Next.js 등의 **서버 코드**에서 고객 주문 상세 조회:

```ts
// requireVerifiedSession은 호출 프로젝트의 기존 로그인 검증 함수입니다.
const session = await requireVerifiedSession();
const response = await fetch(`http://127.0.0.1:3900/api/v1/dandorak/orders/${orderId}`, {
  headers: {
    'X-Internal-Client': 'dandorak-ops',
    'X-Actor-Id': String(session.user.id),
    'X-Actor-Role': session.user.isAdministrator ? 'ADMIN' : 'CUSTOMER',
    'X-Actor-Phone': session.user.verifiedPhone,
  },
  cache: 'no-store',
});
```

쓰기에는 위 프로젝트/사용자 헤더 외에 `Idempotency-Key`와 API에 따라 `If-Match`가 필요합니다. 상세 입력은 [OpenAPI](openapi.json)를 따릅니다. 프로젝트 코드는 어떤 API를 호출할지 결정하며 새 API를 사용하기 위해 tenAPI 환경설정의 권한 목록을 수정할 필요가 없습니다.

## 중복 실행과 작업 복구

중복 처리 범위는 `[clientId, actorId, API ID, 자원]`입니다. 같은 업무 재시도에서 프로젝트·사용자 이름, Idempotency-Key와 본문을 유지합니다. 프로젝트 이름은 헤더로 전달하고 환경변수에 등록하지 않습니다. DDK-128/129/130 작업 조회·해결·중단에도 같은 프로젝트/사용자 컨텍스트를 사용합니다. 다른 컨텍스트에서는 기존 결과를 조회할 수 없습니다. 이는 저장 범위 구분이며 인증된 소유자 증명은 아닙니다.

기존 p2 저장 포맷과 해시 배열 순서는 유지했습니다. 이전 호출의 서비스 ID/사용자 sub와 **동일한 값**을 새 clientId/actorId로 전달하면 같은 저장 범위를 사용합니다. 값을 바꾸면 기존 중복 결과를 찾지 못하므로 이전 시 미확정 요청을 정리하거나 기존 식별자를 유지해야 합니다. 신규 system 기본값이 과거 사용자 식별자를 자동으로 대체하지 않습니다.

JOB-007의 leaseToken은 작업 선점 증명이며 계속 사용합니다. 동일 프로젝트/사용자 컨텍스트로 ack하고 만료·변조·다른 컨텍스트는 거부합니다. 이것은 제거한 서비스 인증키와 별개의 실행 중복 방지 데이터입니다. FCM 토큰, DB 비밀번호와 카드 암호화 키도 각각 기존 업무 용도로 유지합니다.
