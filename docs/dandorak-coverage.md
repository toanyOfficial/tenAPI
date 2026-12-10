# 단도락 전체 명세 추적표

원본: `DANDORAK_API_DEVELOPMENT_SPEC.xlsx`
`SHA-256: ae0dfa743168fe4050378ae886b15ed289bac22f771d03c59115c6108612aa4e`

HTTP 135개 / 내부 작업 8개. 이 표는 계획된 업무를 추적하며 구현 완료 목록이 아닙니다. 데이터 계약의 원문 후보는 `src/dandorak/spec/catalog.json`에 보존했습니다. 운영 라우팅/SQL을 이 카탈로그로 동적 생성하지 않습니다.

| ID | Method / 경로 | 기능 | 현재 상태 | 덤프에 없는 테이블 |
|---|---|---|---|---|
| DDK-001 | `GET /api/v1/dandorak/admin-orders` | 관리자 주문 및 카테고리별 수량·견적합계 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-002 | `PATCH /api/v1/dandorak/conversions/{id}` | 재료 단위 환산 수정 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient_unit_conversion |
| DDK-003 | `DELETE /api/v1/dandorak/conversions/{id}` | 재료 단위 환산 삭제 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient_unit_conversion |
| DDK-004 | `GET /api/v1/dandorak/customer/district-policy` | 지역별 최소주문금액·배송비 조회 | 읽기 경로·DB 질의 구현, 인증 대기 | — |
| DDK-005 | `GET /api/v1/dandorak/customer/duplicate-orders` | 고객 전화번호·주문일 기반 중복 주문 확인 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-006 | `GET /api/v1/dandorak/customer/goods-menus` | 고객 추가상품·포함상품 구성 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-007 | `GET /api/v1/dandorak/customer/marketing-survey` | 설문 유형별 질문 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-008 | `GET /api/v1/dandorak/customer/order-availability` | 시간대별 주문 가능 여부 계산 및 상태 동기화 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-009 | `GET /api/v1/dandorak/customer/orders` | 고객 최근 주문 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-010 | `GET /api/v1/dandorak/customer/product-menus` | 고객 상품 메뉴 카테고리 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-011 | `GET /api/v1/dandorak/dandorak-items` | 단도락 품목 검색 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-012 | `GET /api/v1/dandorak/delivery-map` | 배송 지도 주문·기사 조회 및 누락 좌표 보정 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-013 | `PATCH /api/v1/dandorak/delivery-map/geocode` | 배송 배차 변경 · 주소 후보 검색 및 단일 후보 좌표 저장 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-014 | `PATCH /api/v1/dandorak/delivery-map/geocode-select` | 배송 배차 변경 · 선택 후보 주소·좌표 저장 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-015 | `PATCH /api/v1/dandorak/delivery-map/assignment` | 배송 배차 변경 · 기사·배송순서·출발시간 변경 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-016 | `GET /api/v1/dandorak/delivery` | 배송 주문·기사·카테고리 집계 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-017 | `PATCH /api/v1/dandorak/delivery` | 배송 완료·순서·시간 등 주문 상태 변경 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-018 | `GET /api/v1/dandorak/ingredients/{id}/conversions` | 재료 단위 환산 목록 조회 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient_unit_conversion |
| DDK-019 | `POST /api/v1/dandorak/ingredients/{id}/conversions` | 재료 단위 환산 등록 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient_unit_conversion |
| DDK-020 | `GET /api/v1/dandorak/ingredients/{id}/prices` | 재료 가격 이력 조회 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient_price |
| DDK-021 | `POST /api/v1/dandorak/ingredients/{id}/prices` | 재료 가격 등록 및 기준단위 가격 계산 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient, ingredient_price, ingredient_unit_conversion |
| DDK-022 | `PATCH /api/v1/dandorak/ingredients/{id}` | 재료 기본정보 수정 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient |
| DDK-023 | `DELETE /api/v1/dandorak/ingredients/{id}` | 재료 삭제 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient |
| DDK-024 | `GET /api/v1/dandorak/ingredients` | 재료 목록 조회 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient |
| DDK-025 | `POST /api/v1/dandorak/ingredients` | 재료 등록 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient |
| DDK-026 | `GET /api/v1/dandorak/invoice` | 주문·견적 기반 거래명세서 생성 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-027 | `GET /api/v1/dandorak/kitchen` | 주방 주문·카테고리 수량·기사 목록 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-028 | `PATCH /api/v1/dandorak/kitchen` | 주방 주문 배차 변경 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-029 | `GET /api/v1/dandorak/ledger-management/orders` | 장부 내역 조회 · 장부 연결 주문 검색 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-030 | `GET /api/v1/dandorak/ledger-management/entries` | 장부 내역 조회 · 장부 잔액·내역 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-031 | `POST /api/v1/dandorak/ledger-management` | 장부 등록 및 잔액 계산 | 장부 정수 계산만 구현 | — |
| DDK-032 | `PATCH /api/v1/dandorak/ledger-management` | 장부 수정 및 후속 잔액 재계산 | 장부 정수 계산만 구현 | — |
| DDK-033 | `POST /api/v1/dandorak/marketing-analysis/extension/import` | 확장프로그램 수집 원본 및 통계 저장 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-034 | `GET /api/v1/dandorak/marketing-analysis/monthly` | 스마트플레이스 운영 통계표 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-035 | `POST /api/v1/dandorak/marketing-analysis/naver/collect` | 네이버 통계 수집 및 원본·정규화 지표 저장 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-036 | `GET /api/v1/dandorak/monthly-status/notifications` | 월간현황 미처리 주문 알림 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-037 | `PATCH /api/v1/dandorak/monthly-status/notifications` | 월간현황 주문 알림 완료 처리 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-038 | `GET /api/v1/dandorak/order-audit` | 내부 주문 검수 데이터 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-039 | `PUT /api/v1/dandorak/order-audit` | 주문 배송위치·비고·체크리스트 수정 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-040 | `GET /api/v1/dandorak/order-detail` | 주문 상세 및 결제요청 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-041 | `PATCH /api/v1/dandorak/order-detail` | 주문 사무실 결제 여부 변경 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-042 | `GET /api/v1/dandorak/order-lookup/{id}/comparative-quote/draft` | 비교견적서 초안 또는 HTML 생성 · 편집 견적 기반 비교견적 수동초안 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-043 | `GET /api/v1/dandorak/order-lookup/{id}/comparative-quote/html` | 비교견적서 초안 또는 HTML 생성 · 주문 기반 비교견적 HTML 생성 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-044 | `POST /api/v1/dandorak/order-lookup/{id}/comparative-quote` | 편집 초안 기반 비교견적서 HTML 생성 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-045 | `PATCH /api/v1/dandorak/order-lookup/{id}/printed` | 주문 인쇄 완료 표시 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-046 | `GET /api/v1/dandorak/order-lookup/{id}` | 주문조회 상세·분할견적 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-047 | `POST /api/v1/dandorak/orders/{orderId}/cancel` | 주문 취소 여부 전환 및 주문가능 상태 갱신 | 취소 도메인 규칙만 구현 | — |
| DDK-048 | `GET /api/v1/dandorak/order-lookup/consolidated-quote` | 통합견적 대상 주문·기본견적 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-049 | `POST /api/v1/dandorak/order-lookup/consolidated-quote` | 선택 주문의 통합견적 문서 생성 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-050 | `GET /api/v1/dandorak/order-lookup` | 기간·전화번호·상호·활동순 주문 검색 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-051 | `GET /api/v1/dandorak/order-service-prices` | 배송비·수거비 서비스 품목 가격 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-052 | `POST /api/v1/dandorak/order-service-prices` | 서비스 가격 기반 배송·수거 요금 계산 | 일반 요금 계산만 구현 | — |
| DDK-053 | `POST /api/v1/dandorak/order/address-resolve` | 주소 해석 및 DB 지역정책·배송 품목 기반 비용 계산 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-054 | `GET /api/v1/dandorak/order/menu-candidates` | 전화번호별 선택 가능한 실시간 메뉴 후보 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-055 | `POST /api/v1/dandorak/order/verified-items` | 요청 품목 ID의 현재 메뉴·배송품목 검증 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-056 | `GET /api/v1/dandorak/orders/{id}` | 주문 입력 화면용 상세 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-057 | `GET /api/v1/dandorak/orders/categories` | 거래처별 접근 가능한 메뉴 카테고리 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-058 | `GET /api/v1/dandorak/orders/checklist` | 주문 체크리스트 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-059 | `GET /api/v1/dandorak/orders/keymap` | 카테고리별 키맵 메뉴 및 수거 품목 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-060 | `GET /api/v1/dandorak/orders/payment-profile` | 주문 조회 · 최근 결제요청·채널닉네임 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-061 | `GET /api/v1/dandorak/orders/history` | 주문 조회 · 고객 주문이력 검색 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-062 | `GET /api/v1/dandorak/orders/recent` | 주문 조회 · 최근 주문 페이징 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-063 | `GET /api/v1/dandorak/orders/by-date` | 주문 조회 · 일자별 주문 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-064 | `POST /api/v1/dandorak/orders` | 관리자·거래처 주문 생성 및 견적·결제요청 저장 | 요금/중복방지 기반만 구현 | — |
| DDK-065 | `PATCH /api/v1/dandorak/orders/{orderId}` | 관리자·거래처 주문 수정 및 견적·결제요청 동기화 | 요금/견적 보존 규칙만 구현 | — |
| DDK-066 | `POST /api/v1/dandorak/payment-management/auto-mapping/apply/step1` | 자동매핑 승인 적용 · 자동매핑 1단계 apply | 그룹 금액 검증만 구현 | — |
| DDK-067 | `POST /api/v1/dandorak/payment-management/auto-mapping/apply/step2` | 자동매핑 승인 적용 · 자동매핑 2단계 apply | 그룹 금액 검증만 구현 | — |
| DDK-068 | `POST /api/v1/dandorak/payment-management/auto-mapping/preview/step1` | 자동매핑 후보 추천 · 자동매핑 1단계 preview | 업무 구현/인증/세부 계약 대기 | — |
| DDK-069 | `POST /api/v1/dandorak/payment-management/auto-mapping/preview/step2` | 자동매핑 후보 추천 · 자동매핑 2단계 preview | 업무 구현/인증/세부 계약 대기 | — |
| DDK-070 | `POST /api/v1/dandorak/payment-management/manual-mapping/apply-temporary` | 수동매핑 임시 저장 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-071 | `POST /api/v1/dandorak/payment-management/manual-mapping/apply` | 수동매핑 적용 | 그룹 금액 검증만 구현 | — |
| DDK-072 | `POST /api/v1/dandorak/payment-management/manual-mapping/complete` | 수동매핑 완료 및 잔액 생성 | 그룹 금액 검증만 구현 | — |
| DDK-073 | `POST /api/v1/dandorak/payment-management/manual-mapping/group-load` | 수동매핑 저장된 그룹 원천자료 불러오기 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-074 | `GET /api/v1/dandorak/payment-management/manual-mapping/sources` | 수동매핑 원천자료 검색 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-075 | `POST /api/v1/dandorak/payment-management/remain-mapping/apply/temporary` | 잔액매핑 임시 저장 또는 완료 적용 · 잔액 매핑 임시 저장 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-076 | `POST /api/v1/dandorak/payment-management/remain-mapping/apply/complete` | 잔액매핑 임시 저장 또는 완료 적용 · 잔액 매핑 완료 및 소진 처리 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-077 | `POST /api/v1/dandorak/payment-management/remain-mapping/force-complete` | 잔액 강제 소진 완료 및 메모 저장 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-078 | `POST /api/v1/dandorak/payment-management/remain-mapping/preview` | 잔액매핑 금액·소진 결과 미리보기 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-079 | `GET /api/v1/dandorak/payment-management/remain-mapping/sources` | 미소진 잔액 및 매핑 후보 원천 검색 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-080 | `GET /api/v1/dandorak/payment-management` | 결제 매핑 그룹·원천자료·상태 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-081 | `POST /api/v1/dandorak/payment-management/upload/apply` | 승인·세금계산서·현금영수증 엑셀 선택행 저장 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-082 | `POST /api/v1/dandorak/payment-management/upload` | 엑셀 업로드 원천 분류·검증·DB 중복 확인 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-083 | `GET /api/v1/dandorak/payment-requests/monthly` | 결제요청 조회 · 월 정산 결제요청 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-084 | `GET /api/v1/dandorak/payment-requests/by-order` | 결제요청 조회 · 주문별 결제요청 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-085 | `GET /api/v1/dandorak/payment-requests/detail` | 결제요청 조회 · 결제요청 상세 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-086 | `GET /api/v1/dandorak/payment-requests/list` | 결제요청 조회 · 결제요청 목록 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-087 | `POST /api/v1/dandorak/payment-requests` | 주문 결제요청 추가 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-088 | `DELETE /api/v1/dandorak/payment-requests` | 주문 결제요청 삭제 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-089 | `PATCH /api/v1/dandorak/payment-requests/tax-completed` | 결제요청 완료 여부 변경 · 세금계산서·현금영수증 발행 완료 변경 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-090 | `PATCH /api/v1/dandorak/payment-requests/completed` | 결제요청 완료 여부 변경 · 결제업무 완료 변경 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-091 | `POST /api/v1/dandorak/payment-requests/tax-invoice-excel/preview` | 주문별 세금계산서 발급자료 검증 및 엑셀 생성 · 세금계산서 발급자료 검증·미리보기 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-092 | `POST /api/v1/dandorak/payment-requests/tax-invoice-excel/download` | 주문별 세금계산서 발급자료 검증 및 엑셀 생성 · 세금계산서 발급 엑셀 다운로드 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-093 | `PATCH /api/v1/dandorak/push/subscription` | 디바이스 푸시 구독 상태 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-094 | `POST /api/v1/dandorak/push/subscription` | 디바이스 푸시 구독 등록·갱신 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-095 | `GET /api/v1/dandorak/quote/print` | 견적서 인쇄용 HTML 생성 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-096 | `GET /api/v1/dandorak/quote/detail` | 견적 조회 · 견적 상세 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-097 | `GET /api/v1/dandorak/quote/by-order` | 견적 조회 · 주문 연결 견적 목록 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-098 | `POST /api/v1/dandorak/quote` | 주문으로 기본 가견적 생성 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-099 | `PUT /api/v1/dandorak/quote` | 견적 정보·상세 수정 및 금액 재계산 | 정수 견적 계산만 구현 | — |
| DDK-100 | `PATCH /api/v1/dandorak/recipe-items/{id}` | 레시피 재료 사용량·단위 수정 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient, ingredient_unit_conversion, recipe_item |
| DDK-101 | `DELETE /api/v1/dandorak/recipe-items/{id}` | 레시피 재료 삭제 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | recipe_item |
| DDK-102 | `GET /api/v1/dandorak/recipes/{id}/cost` | 최신 재료 단가 기반 레시피 원가 계산 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient, ingredient_price, recipe, recipe_item |
| DDK-103 | `POST /api/v1/dandorak/recipes/{id}/items` | 레시피 재료 등록 및 기준단위 환산 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient, ingredient_unit_conversion, recipe, recipe_item |
| DDK-104 | `GET /api/v1/dandorak/recipes/{id}` | 품목 연결 레시피 및 재료 상세 조회 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient, recipe, recipe_item |
| DDK-105 | `PATCH /api/v1/dandorak/recipes/{id}` | 레시피 생산량 수정 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient, recipe, recipe_item |
| DDK-106 | `POST /api/v1/dandorak/recipes` | 품목별 레시피 생성 또는 기존 레시피 반환 | 업무 구현/인증/세부 계약 대기; 스키마 부족 | ingredient, recipe, recipe_item |
| DDK-107 | `GET /api/v1/dandorak/regular-orders/invoice-batch` | 정기주문 거래명세서 일괄 생성 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-108 | `GET /api/v1/dandorak/regular-orders/bootstrap` | 정기주문 조회 · 정기주문 초기 거래처·메뉴·운송품목 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-109 | `GET /api/v1/dandorak/regular-orders/history` | 정기주문 조회 · 거래처 주문이력 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-110 | `GET /api/v1/dandorak/regular-orders/payment-profile` | 정기주문 조회 · 최근 결제 프로필 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-111 | `GET /api/v1/dandorak/regular-orders/settlement` | 정기주문 조회 · 거래처 월별 정산 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-112 | `GET /api/v1/dandorak/regular-orders/invoice-range` | 정기주문 조회 · 명세서 대상 주문 ID 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-113 | `GET /api/v1/dandorak/schedule` | 직원 목록 및 근무 일정 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-114 | `PATCH /api/v1/dandorak/schedule` | 직원 일자별 역할 등록·수정 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-115 | `GET /api/v1/dandorak/settlement/daily` | 매출 조회 · 일별 매출 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-116 | `GET /api/v1/dandorak/settlement/weekday-monthly` | 매출 조회 · 일별·품목유형별 매출 및 요일 표시 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-117 | `GET /api/v1/dandorak/settlement/daily-item` | 매출 조회 · 일별 품목 매출 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-118 | `GET /api/v1/dandorak/settlement/daily-category` | 매출 조회 · 일별 카테고리 매출 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-119 | `GET /api/v1/dandorak/settlement/monthly-item` | 매출 조회 · 월별 품목 매출 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-120 | `GET /api/v1/dandorak/settlement/monthly-category` | 매출 조회 · 월별 카테고리 매출 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-121 | `POST /api/v1/dandorak/tax-invoice/entities/{id}/alias` | 거래처 검색 별칭 등록 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-122 | `DELETE /api/v1/dandorak/tax-invoice/entities/{id}/alias` | 거래처 검색 별칭 삭제 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-123 | `GET /api/v1/dandorak/tax-invoice/entities/{id}` | 세금계산서 거래처·별칭 상세 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-124 | `PATCH /api/v1/dandorak/tax-invoice/entities/{id}` | 세금계산서 거래처 기본정보 수정 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-125 | `GET /api/v1/dandorak/tax-invoice/entities` | 세금계산서 거래처 검색 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-126 | `POST /api/v1/dandorak/tax-invoice/entities` | 세금계산서 거래처 및 기본 키워드 등록 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-127 | `POST /api/v1/dandorak/orders/preview` | 주문 등록·변경 계산 미리보기 | 일반 요금 계산만 구현 | — |
| DDK-128 | `GET /api/v1/dandorak/operations/{requestId}` | 공통 저장 요청 결과 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-129 | `POST /api/v1/dandorak/operations/{requestId}/resolve` | 공통 저장 요청 복구 상태 확인 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-130 | `POST /api/v1/dandorak/operations/{requestId}/abort` | 미커밋 저장 요청 중단 | 커밋 후 중단 금지 규칙만 구현 | — |
| DDK-131 | `GET /api/v1/dandorak/delivery-contacts` | 배송 담당 연락처 조회 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-132 | `POST /api/v1/dandorak/orders/{orderId}/restore` | 취소 주문 복원 | 복원 도메인 규칙만 구현 | — |
| DDK-133 | `GET /api/v1/dandorak/public/menu` | 공개 메뉴·카테고리·포함 품목 조회 | 공개 후보 조건만 구현 | — |
| DDK-134 | `GET /api/v1/health/ready` | DB 준비 상태 확인 | 업무 구현/인증/세부 계약 대기 | — |
| DDK-135 | `POST /api/v1/dandorak/identity/resolve` | 고객·담당자 신원 및 주문이력 확인 | 업무 구현/인증/세부 계약 대기 | — |

## 내부 작업

스케줄러·외부 발송은 아직 활성화하지 않았습니다. 시간 조건/재시도 포트만 있는 경우에도 작업 완료로 보지 않습니다.

| ID | 기능 | 상태 |
|---|---|---|
| JOB-001 | 월간현황 28일 주문·상품수량·근무자 집계 | DB 작업·실행/재시도/외부 계약 대기 |
| JOB-002 | 다음날 활성 주문 고객 일괄 문자 발송 | DB 작업·실행/재시도/외부 계약 대기 |
| JOB-003 | 요청시각 10분 이내 미완료 결제업무 관리자 푸시 작업 생성 | DB 작업·실행/재시도/외부 계약 대기; 시간 조건 함수 구현 |
| JOB-004 | 11시30분 이후 당일 미완료 결제업무 관리자 일일 푸시 작업 생성 | DB 작업·실행/재시도/외부 계약 대기; 시간 조건 함수 구현 |
| JOB-005 | 15시 이후 다음날 활성 주문 고객 안내 푸시 작업 생성 | DB 작업·실행/재시도/외부 계약 대기; 시간 조건 함수 구현 |
| JOB-006 | 15시 이후 위약금 구간 진입 고객 푸시 작업 생성 | DB 작업·실행/재시도/외부 계약 대기 |
| JOB-007 | 대기 푸시 작업 선점·FCM 전송·전송로그·토큰 만료 처리 | DB 작업·실행/재시도/외부 계약 대기; 추상 발송/재시도 포트 구현 |
| JOB-008 | 기존 주문 시간대별 주문가능 상태 일괄 재계산 | DB 작업·실행/재시도/외부 계약 대기 |
