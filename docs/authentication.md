# 서비스·사용자 인증 계약

## 처음 설정하는 사람을 위한 설명

DB 접속과 API 호출 인증은 서로 다른 단계입니다.

```text
고객 브라우저 → OPS의 Next.js 서버 → tenAPI → MySQL
                기존 로그인 확인     API 호출 검증  DB 계정 사용
```

`DB_USER/DB_PASSWORD`는 tenAPI가 MySQL에 로그인하는 정보입니다. `API_CLIENTS_JSON`의 id/secret은 OPS 같은 호출 서버를 tenAPI에 등록하는 정보입니다. 카드 암호화 키는 DB에 저장할 카드번호를 암호화하는 용도이며 이 두 종류의 인증 정보와도 별개입니다.

예를 들어 OPS 하나를 등록할 때는 다음 순서로 준비합니다.

1. 서비스 ID를 `dandorak-ops`처럼 정합니다. 기존 DB 사용자명이나 고객 ID가 아닙니다.
2. 서버 터미널에서 `node -p "require('node:crypto').randomBytes(32).toString('hex')"`로 서비스 전용 비밀값을 한 번 생성합니다. 이 명령은 값을 출력할 뿐 파일을 변경하지 않습니다.
3. tenAPI의 `API_CLIENTS_JSON`에 아래 구조로 등록합니다. 자리표시자는 생성한 값으로 바꾸고 JSON 전체를 한 줄로 작성합니다. 기존 `API_CLIENTS_JSON=[]` 설정을 대체합니다.

```dotenv
API_CLIENTS_JSON='[{"id":"dandorak-ops","secret":"<생성한 OPS 전용 비밀값>","domains":["dandorak"],"roles":["ADMIN","CUSTOMER"],"scopes":["DDK-004","DDK-056","DDK-064"],"businessIds":[]}]'
```

| 항목 | 넣는 내용과 의미 |
|---|---|
| id | 호출 서버의 고유 이름. OPS 서버가 서명할 때도 같은 이름 사용 |
| secret | 위에서 생성한 무작위 비밀값. tenAPI와 해당 OPS 서버만 보관 |
| domains | 이번 연계는 `["dandorak"]`. DB 이름이나 웹 도메인이 아님 |
| roles | 해당 서버가 전달할 수 있는 역할의 상한. ADMIN=관리자, CUSTOMER=고객 |
| scopes | 사용할 API의 ID 목록. 역할에 ADMIN이 있어도 등록하지 않은 API는 호출 불가 |
| businessIds | 마케팅 데이터에 접근할 때의 `sp_business.id` 문자열 목록. 일반 주문의 사업장 선택값이 아님 |

위 예시의 세 API는 각각 지역 정책 조회(004), 주문 상세 조회(056), 주문 등록(064)입니다. OPS 전체 기능을 허용하는 설정은 아니며, 연계할 기능에 필요한 API를 [추적표](dandorak-coverage.md)와 대조해 추가합니다. 마케팅 API를 쓰지 않으면 businessIds는 비워 둘 수 있지만, 마케팅 API를 호출할 때는 허용 사업장 ID와 해당 API scope가 모두 필요합니다.

4. OPS 서버에도 같은 서비스 ID와 secret을 **서버 전용 환경 설정**으로 등록합니다. 예를 들어 뒤의 호출 예시는 `TENAPI_SERVICE_ID`, `TENAPI_SERVICE_SECRET`, `TENAPI_BASE_URL`을 사용합니다. 이 키들은 OPS 측 키이며 tenAPI가 직접 읽는 설정 키는 아닙니다. 기존 OPS 코드의 실제 API 연계 작업은 별도로 필요합니다.
5. OPS 서버가 매 호출 시 기존 로그인 세션을 확인하고 사용자 식별자·검증된 전화번호·실제 역할을 JWT에 넣어 서명합니다. JWT는 최대 5분짜리 호출 증명이며 이 토큰 자체를 `.env`에 고정해서 넣는 방식이 아닙니다. tenAPI는 서명·서비스 권한·역할과 DB에 저장된 주문 소유권을 검사합니다.

관리자/고객 두 역할을 설정했다고 모든 고객이 관리자가 되는 것은 아닙니다. OPS가 브라우저에서 받은 관리자 플래그를 그대로 서명하면 안 되며 실제 로그인 세션의 역할을 사용해야 합니다. 서비스 id/secret 등록만으로 기존 로그인 연계가 자동 완성되지는 않습니다. 뒤의 서버 코드 예시가 이 연계를 설명합니다.

## 신뢰 경계

tenAPI는 인증된 웹 **서버**의 JWT를 검증합니다. 외부 공개 경로의 HTTPS는 Caddy 같은 역방향 프록시에서 관리합니다. 브라우저는 기존 Next.js 서버의 세션을 사용합니다. Next.js 서버가 세션에서 확인한 사용자 식별자·전화번호·역할로 짧은 JWT를 생성하고 tenAPI를 호출합니다. 브라우저가 보낸 `user_id`, `tenant_id`, 관리자 플래그를 이 값으로 복사하면 안 됩니다. tenAPI에는 로그인·비밀번호·토큰 발급 API가 없습니다.

`API_CLIENTS_JSON`은 서비스별 설정 배열입니다. 항목은 `id`, 32바이트 이상 무작위 `secret`, `domains`, `roles`, `scopes`, 선택적 `businessIds`입니다. 같은 비밀을 서로 다른 서비스에 재사용하지 않습니다.

- `domains:["dandorak"]`: 단도락 영역. 다른 서비스 영역은 독립 모듈·권한으로 추가합니다.
- `roles:["CUSTOMER"]`: 이 서비스는 올바른 서명이라도 ADMIN을 주장할 수 없습니다. 관리자 서버에만 ADMIN 상한을 부여합니다.
- `scopes:["DDK-004","DDK-056",...]`: 허용할 API ID를 명시합니다. 와일드카드는 없습니다. 내부 작업은 JOB ID를 별도 부여합니다.
- `businessIds:["..."]`: 마케팅 `sp_business.id` 허용 목록. 없으면 해당 데이터 접근은 403입니다. 요청의 project_id/tenant_id를 권한으로 사용하지 않습니다.

기본 `[]`에서는 모든 업무 호출이 401이며 root/readiness는 503입니다. 잘못된 설정은 시작 시 거부합니다. 운영용 인증 정보가 없어도 합성 키를 사용하는 격리 테스트는 실행할 수 있습니다.

사용자가 없는 배치나 공개 메뉴 조회는 별도로 발급한 서버 계정으로 호출할 수 있습니다. 예를 들어 공개 메뉴 전용 서비스는 `roles:["ADMIN"]`, `scopes:["DDK-133"]`만 부여하고 sub는 `system:landing-menu` 같은 명시적 서버 계정 ID를 사용합니다. 이 계정의 ADMIN 표시는 해당 scope 안의 역할 상한이며 다른 관리자 API 접근을 허용하지 않습니다. 고객 전화번호나 로그인 사용자를 꾸며 넣지 않습니다. 배치 계정도 필요한 JOB scope만 부여하고 사람의 계정과 분리합니다.

## JWT 형식

보호 헤더: `alg=HS256`, `typ=JWT`, `kid=<설정된 서비스 id>`. 클레임: `iss=<동일 id>`, `aud="tenAPI"`(단일 문자열), `sub=<검증된 불투명 사용자 또는 명시적 서버 계정 ID>`, `role=ADMIN|CUSTOMER`, `phone=<검증된 고객 전화번호>`, `iat`, `exp`, `jti`. CUSTOMER는 phone이 필수입니다. 유효기간과 발급 후 나이는 최대 5분, 시계 오차 허용은 5초입니다. 토큰의 URL/JWKS로 키를 가져오지 않습니다. `jti`는 추적 식별자이며 일회용 토큰 보장은 하지 않습니다.

서비스 신원은 검증한 issuer/key로, 사용자 신원은 해당 서버가 검증하여 서명한 sub/role/phone으로 구분합니다. 고객의 주문·견적·결제요청·거래처·장부 등은 매 요청 현재 DB의 소유 전화번호와 비교합니다. 관리자는 ADMIN 상한과 API scope가 모두 필요합니다. 다른 고객의 ID를 URL에 넣으면 403입니다. 자기 서비스·사용자에 속하지 않는 작업 결과는 404입니다.

## Next.js 서버 호출 예시

아래 코드는 **서버 전용** 모듈의 예입니다. `verifiedSession`은 기존 웹의 검증된 세션을 의미하며 이 PR에서 웹 코드를 변경하지 않습니다. API는 주문 마감 시간·관리자 승인 등 채널 판단을 대신하지 않습니다.

```ts
import 'server-only';
import { SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';

const serviceId = process.env.TENAPI_SERVICE_ID!;
const secret = process.env.TENAPI_SERVICE_SECRET!;
const token = await new SignJWT({
  role: verifiedSession.role,
  phone: verifiedSession.verifiedPhone,
})
  .setProtectedHeader({ alg: 'HS256', typ: 'JWT', kid: serviceId })
  .setIssuer(serviceId).setAudience('tenAPI')
  .setSubject(verifiedSession.userId)
  .setIssuedAt().setExpirationTime('5m').setJti(randomUUID())
  .sign(new TextEncoder().encode(secret));

const response = await fetch(`${process.env.TENAPI_BASE_URL}/api/v1/dandorak/orders/${orderId}`, {
  headers: { Authorization: `Bearer ${token}` },
  cache: 'no-store',
});
```

쓰기에는 최초 시도 전에 생성·저장한 `Idempotency-Key`를 사용합니다. 수정에는 조회 응답의 `version`을 `If-Match`로 전달합니다. 네트워크 실패 후 같은 본문·버전·키를 재사용하고, 409이면 조회 후 업무 판단을 다시 합니다. 매 재시도 새 키를 만들면 중복 방지 효과가 없습니다. 파일 업로드는 multipart의 `file` 필드, 선택 저장은 `selectedExternalIds` JSON 배열 문자열과 `previewKey`를 추가합니다.

키 교체는 새 서비스 id/kid와 새 키를 병행 등록한 뒤 호출 서버를 전환하고 기존 키를 제거합니다. id 변경 시 중복 키의 서비스 namespace도 달라지므로 진행 중 쓰기 재시도를 마친 후 전환해야 합니다. 서비스 키·DB 자격증명·카드 암호화 키를 NEXT_PUBLIC_*나 브라우저로 보내지 않습니다. 운영 로그인과 역할 매핑의 실제 연결 검증은 각 웹 이전 단계에서 수행합니다.
