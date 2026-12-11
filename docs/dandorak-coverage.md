# v2 구현·검증 추적표

기준: localhost 전용 사용자 정책 + DANDORAK_API_DEVELOPMENT_SPEC_v2.xlsx (SHA-256 bd12f24adabc489c7f129ef3241fd447fffa78e89d6913c83a9b65909c22e4a8).

HTTP 대상 118개 / 실제 DB HTTP 검증 118개 / 미구현 0개. 내부 작업 8개 중 8개 검증. JOB-007은 claim/ack 두 전송 경로를 사용합니다. 식재료·레시피 17개는 대상에서 제외했습니다.

기록 시각(UTC): 2026-12-11T07:12:10.448Z. 소스 해시: 4e2b1ce183df99b3df69ab50ef864f94d1decc86999846a6935afe87fcda41af. 운영 출시/실제 로그인 연계 완료를 의미하지 않습니다. 정상 응답의 이름만 등록한 항목을 집계하지 않고, 격리 MySQL·합성 데이터·localhost 내부 호출 메타데이터를 사용하는 test/mysql/v2.test.ts의 성공 호출과 응답 검증을 기준으로 작성했습니다. 전체 시나리오가 실패하면 이 보고서의 근거 파일을 생성하지 않습니다.

| ID | 경로 | 업무 | 상태 | 명세 DB 의존성 |
|---|---|---|---|---|
| DDK-001 | `GET /api/v1/dandorak/admin-orders` | 관리자 주문 및 카테고리별 수량·견적합계 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header, dandorak_sender, order_payment_request |
| DDK-004 | `GET /api/v1/dandorak/customer/district-policy` | 지역별 최소주문금액·배송비 조회 | 구현·실제 DB HTTP 검증 | 조회: district_master |
| DDK-005 | `GET /api/v1/dandorak/customer/duplicate-orders` | 고객 전화번호·주문일 기반 중복 주문 확인 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header |
| DDK-006 | `GET /api/v1/dandorak/customer/goods-menus` | 고객 추가상품·포함상품 구성 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item |
| DDK-007 | `GET /api/v1/dandorak/customer/marketing-survey` | 설문 유형별 질문 조회 | 구현·실제 DB HTTP 검증 | 조회: marketing_master |
| DDK-008 | `GET /api/v1/dandorak/customer/order-availability` | 시간대별 주문 가능 여부 계산 및 상태 동기화 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_detail, dandorak_order_header, district_master, order_availability; 등록: order_availability; 수정: order_availability |
| DDK-009 | `GET /api/v1/dandorak/customer/orders` | 고객 최근 주문 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, dandorak_sender |
| DDK-010 | `GET /api/v1/dandorak/customer/product-menus` | 고객 상품 메뉴 카테고리 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item, dandorak_item_position |
| DDK-011 | `GET /api/v1/dandorak/dandorak-items` | 단도락 품목 검색 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item |
| DDK-012 | `GET /api/v1/dandorak/delivery-map` | 배송 지도 주문·기사·저장 좌표 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_detail, dandorak_order_header, dandorak_sender |
| DDK-013 | `PATCH /api/v1/dandorak/delivery-map/geocode` | 배송 주소·좌표 저장 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_header; 수정: dandorak_order_header |
| DDK-014 | `PATCH /api/v1/dandorak/delivery-map/geocode-select` | 선택된 배송 주소·좌표 저장 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_header; 수정: dandorak_order_header |
| DDK-015 | `PATCH /api/v1/dandorak/delivery-map/assignment` | 배송 배차 변경 · 기사·배송순서·출발시간 변경 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, push_rules, push_templates; 등록: push_jobs; 수정: dandorak_order_header |
| DDK-016 | `GET /api/v1/dandorak/delivery` | 배송 주문·기사·카테고리 집계 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header, dandorak_sender |
| DDK-017 | `PATCH /api/v1/dandorak/delivery` | 배송 완료·순서·시간 등 주문 상태 변경 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_detail, dandorak_order_header, order_availability; 등록: order_availability; 수정: dandorak_order_header, order_availability |
| DDK-026 | `GET /api/v1/dandorak/invoice` | 주문·견적 기반 거래명세서 생성 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_item, dandorak_item_client, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header, order_payment_request |
| DDK-027 | `GET /api/v1/dandorak/kitchen` | 주방 주문·카테고리 수량·기사 목록 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header, dandorak_sender, order_payment_request |
| DDK-028 | `PATCH /api/v1/dandorak/kitchen` | 주방 주문 배차 변경 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, push_rules, push_templates; 등록: push_jobs; 수정: dandorak_order_header |
| DDK-029 | `GET /api/v1/dandorak/ledger-management/orders` | 장부 내역 조회 · 장부 연결 주문 검색 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_ledger, dandorak_order_detail, dandorak_order_header, dandorak_quote_header |
| DDK-030 | `GET /api/v1/dandorak/ledger-management/entries` | 장부 내역 조회 · 장부 잔액·내역 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_ledger, dandorak_order_header, information_schema.columns |
| DDK-031 | `POST /api/v1/dandorak/ledger-management` | 장부 등록 및 잔액 계산 | 구현·실제 DB HTTP 검증 | 조회: dandorak_ledger, dandorak_order_header, push_rules, push_templates; 등록: dandorak_ledger, push_jobs |
| DDK-032 | `PATCH /api/v1/dandorak/ledger-management` | 장부 수정 및 후속 잔액 재계산 | 구현·실제 DB HTTP 검증 | 조회: dandorak_ledger, dandorak_order_header, push_rules, push_templates; 등록: push_jobs; 수정: dandorak_ledger |
| DDK-033 | `POST /api/v1/dandorak/marketing-analysis/extension/import` | 수집 완료 통계 원본·지표 저장 | 구현·실제 DB HTTP 검증 | 조회: sp_business, sp_extension_raw_import, sp_metric, sp_metric_value, sp_period; 등록: sp_api_collection, sp_business, sp_extension_raw_import, sp_metric, sp_metric_value, sp_period; 수정: sp_business, sp_extension_raw_import, sp_metric, sp_metric_value, sp_period; 삭제: sp_metric |
| DDK-034 | `GET /api/v1/dandorak/marketing-analysis/monthly` | 스마트플레이스 운영 통계표 조회 | 구현·실제 DB HTTP 검증 | 조회: sp_metric, sp_metric_value |
| DDK-035 | `POST /api/v1/dandorak/marketing-analysis/naver/import` | 정규화된 네이버 통계 저장 | 구현·실제 DB HTTP 검증 | 조회: sp_business, sp_metric, sp_metric_value, sp_period; 등록: sp_api_collection, sp_business, sp_metric, sp_metric_value, sp_period; 수정: sp_business, sp_metric, sp_metric_value, sp_period; 삭제: sp_metric |
| DDK-036 | `GET /api/v1/dandorak/monthly-status/notifications` | 월간현황 미처리 주문 알림 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header |
| DDK-037 | `PATCH /api/v1/dandorak/monthly-status/notifications` | 월간현황 주문 알림 완료 처리 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_header; 수정: dandorak_order_header |
| DDK-038 | `GET /api/v1/dandorak/order-audit` | 내부 주문 검수 데이터 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_detail, dandorak_order_header |
| DDK-039 | `PUT /api/v1/dandorak/order-audit` | 주문 배송위치·비고·체크리스트 수정 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_header; 수정: dandorak_order_header |
| DDK-040 | `GET /api/v1/dandorak/order-detail` | 주문 상세 및 결제요청 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_item, dandorak_item_client, dandorak_order_detail, dandorak_order_header, order_payment_request |
| DDK-041 | `PATCH /api/v1/dandorak/order-detail` | 주문 사무실 결제 여부 변경 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_item, dandorak_item_client, dandorak_order_detail, dandorak_order_header, order_payment_request; 수정: dandorak_order_header |
| DDK-042 | `GET /api/v1/dandorak/order-lookup/{id}/comparative-quote/draft` | 비교견적서 초안 또는 HTML 생성 · 편집 견적 기반 비교견적 수동초안 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header |
| DDK-043 | `GET /api/v1/dandorak/order-lookup/{id}/comparative-quote/html` | 비교견적서 초안 또는 HTML 생성 · 주문 기반 비교견적 HTML 생성 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header |
| DDK-044 | `POST /api/v1/dandorak/order-lookup/{id}/comparative-quote` | 편집 초안 기반 비교견적서 HTML 생성 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header |
| DDK-045 | `PATCH /api/v1/dandorak/order-lookup/{id}/printed` | 주문 인쇄 완료 표시 | 구현·실제 DB HTTP 검증 | 수정: dandorak_order_header |
| DDK-046 | `GET /api/v1/dandorak/order-lookup/{id}` | 주문조회 상세·분할견적 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header |
| DDK-047 | `POST /api/v1/dandorak/orders/{orderId}/cancel` | 주문 취소 및 주문가능 상태 갱신 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header, order_availability, push_rules, push_templates; 등록: order_availability, push_jobs; 수정: dandorak_order_header, order_availability |
| DDK-048 | `GET /api/v1/dandorak/order-lookup/consolidated-quote` | 통합견적 대상 주문·기본견적 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header |
| DDK-049 | `POST /api/v1/dandorak/order-lookup/consolidated-quote` | 선택 주문의 통합견적 문서 생성 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_item, dandorak_item_client, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header, order_payment_request |
| DDK-050 | `GET /api/v1/dandorak/order-lookup` | 기간·전화번호·상호·활동순 주문 검색 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_header |
| DDK-051 | `GET /api/v1/dandorak/order-service-prices` | 배송비·수거비 서비스 품목 가격 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item |
| DDK-052 | `POST /api/v1/dandorak/order-service-prices` | 서비스 가격 기반 배송·수거 요금 계산 | 구현·실제 DB HTTP 검증 | 조회: dandorak_client, dandorak_item, dandorak_item_position |
| DDK-053 | `POST /api/v1/dandorak/order/address-resolve` | 확정 주소의 지역 정책·배송비 계산 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, district_master |
| DDK-054 | `GET /api/v1/dandorak/order/menu-candidates` | 전화번호별 선택 가능한 실시간 메뉴 후보 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_client, dandorak_item, dandorak_item_client, dandorak_item_position |
| DDK-055 | `POST /api/v1/dandorak/order/verified-items` | 요청 품목 ID의 현재 메뉴·배송품목 검증 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_client, dandorak_item, dandorak_item_client, dandorak_item_position |
| DDK-056 | `GET /api/v1/dandorak/orders/{id}` | 주문 입력 화면용 상세 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_item, dandorak_item_client, dandorak_order_detail, dandorak_order_header, order_payment_request |
| DDK-057 | `GET /api/v1/dandorak/orders/categories` | 거래처별 접근 가능한 메뉴 카테고리 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_client, dandorak_item, dandorak_item_client, dandorak_item_position |
| DDK-058 | `GET /api/v1/dandorak/orders/checklist` | 주문 체크리스트 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist |
| DDK-059 | `GET /api/v1/dandorak/orders/keymap` | 카테고리별 키맵 메뉴 및 수거 품목 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_client, dandorak_item, dandorak_item_client, dandorak_item_position |
| DDK-060 | `GET /api/v1/dandorak/orders/payment-profile` | 주문 조회 · 최근 결제요청·채널닉네임 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_header, order_payment_request |
| DDK-061 | `GET /api/v1/dandorak/orders/history` | 주문 조회 · 고객 주문이력 검색 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_header |
| DDK-062 | `GET /api/v1/dandorak/orders/recent` | 주문 조회 · 최근 주문 페이징 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_header |
| DDK-063 | `GET /api/v1/dandorak/orders/by-date` | 주문 조회 · 일자별 주문 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header, dandorak_sender, order_payment_request |
| DDK-064 | `POST /api/v1/dandorak/orders` | 관리자·거래처 주문 생성 및 견적·결제요청 저장 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_client, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header, district_master, order_availability, order_payment_request, push_rules, push_templates; 등록: dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header, order_availability, order_payment_request, push_jobs; 수정: order_availability |
| DDK-065 | `PATCH /api/v1/dandorak/orders/{orderId}` | 관리자·거래처 주문 수정 및 견적·결제요청 동기화 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_client, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header, dandorak_quote_header, district_master, order_availability, order_payment_request, push_rules, push_templates; 등록: dandorak_order_detail, dandorak_quote_detail, order_availability, order_payment_request, push_jobs; 수정: dandorak_order_detail, dandorak_order_header, dandorak_quote_header, order_availability, order_payment_request; 삭제: dandorak_order_detail, dandorak_quote_detail |
| DDK-066 | `POST /api/v1/dandorak/payment-management/auto-mapping/apply/step1` | 자동매핑 승인 적용 · 자동매핑 1단계 apply | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales; 등록: dandorak_payment_order_map; 수정: card_approval_details, dandorak_quote_header, settle_remained, tax_invoice_sales; 삭제: dandorak_payment_order_map |
| DDK-067 | `POST /api/v1/dandorak/payment-management/auto-mapping/apply/step2` | 자동매핑 승인 적용 · 자동매핑 2단계 apply | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales; 등록: dandorak_payment_order_map; 수정: card_approval_details, dandorak_quote_header, settle_remained, tax_invoice_sales; 삭제: dandorak_payment_order_map |
| DDK-068 | `POST /api/v1/dandorak/payment-management/auto-mapping/preview/step1` | 자동매핑 후보 추천 · 자동매핑 1단계 preview | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales |
| DDK-069 | `POST /api/v1/dandorak/payment-management/auto-mapping/preview/step2` | 자동매핑 후보 추천 · 자동매핑 2단계 preview | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales |
| DDK-070 | `POST /api/v1/dandorak/payment-management/manual-mapping/apply-temporary` | 수동매핑 임시 저장 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales; 등록: dandorak_payment_order_map; 수정: card_approval_details, dandorak_payment_order_map, dandorak_quote_header, settle_remained, tax_invoice_sales; 삭제: dandorak_payment_order_map |
| DDK-071 | `POST /api/v1/dandorak/payment-management/manual-mapping/apply` | 수동매핑 적용 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales; 등록: dandorak_payment_order_map; 수정: card_approval_details, dandorak_quote_header, settle_remained, tax_invoice_sales; 삭제: dandorak_payment_order_map |
| DDK-072 | `POST /api/v1/dandorak/payment-management/manual-mapping/complete` | 수동매핑 완료 및 잔액 생성 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales; 등록: dandorak_payment_order_map, settle_remained; 수정: card_approval_details, dandorak_payment_order_map, dandorak_quote_header, settle_remained, tax_invoice_sales; 삭제: dandorak_payment_order_map |
| DDK-073 | `POST /api/v1/dandorak/payment-management/manual-mapping/group-load` | 수동매핑 저장된 그룹 원천자료 불러오기 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales |
| DDK-074 | `GET /api/v1/dandorak/payment-management/manual-mapping/sources` | 수동매핑 원천자료 검색 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, settle_remained, tax_invoice_sales |
| DDK-075 | `POST /api/v1/dandorak/payment-management/remain-mapping/apply/temporary` | 잔액매핑 임시 저장 또는 완료 적용 · 잔액 매핑 임시 저장 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales; 등록: dandorak_payment_order_map, settle_remained; 수정: card_approval_details, dandorak_quote_header, settle_remained, tax_invoice_sales; 삭제: dandorak_payment_order_map |
| DDK-076 | `POST /api/v1/dandorak/payment-management/remain-mapping/apply/complete` | 잔액매핑 임시 저장 또는 완료 적용 · 잔액 매핑 완료 및 소진 처리 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales; 등록: dandorak_payment_order_map, settle_remained; 수정: card_approval_details, dandorak_quote_header, settle_remained, tax_invoice_sales; 삭제: dandorak_payment_order_map |
| DDK-077 | `POST /api/v1/dandorak/payment-management/remain-mapping/force-complete` | 잔액 강제 소진 완료 및 메모 저장 | 구현·실제 DB HTTP 검증 | 조회: settle_remained; 수정: settle_remained |
| DDK-078 | `POST /api/v1/dandorak/payment-management/remain-mapping/preview` | 잔액매핑 금액·소진 결과 미리보기 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales |
| DDK-079 | `GET /api/v1/dandorak/payment-management/remain-mapping/sources` | 미소진 잔액 및 매핑 후보 원천 검색 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, settle_remained, tax_invoice_sales |
| DDK-080 | `GET /api/v1/dandorak/payment-management` | 결제 매핑 그룹·원천자료·상태 조회 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_order_detail, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_header, information_schema.columns, settle_remained, tax_invoice_sales |
| DDK-081 | `POST /api/v1/dandorak/payment-management/upload/apply` | 승인·세금계산서·현금영수증 엑셀 선택행 저장 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, dandorak_payment_order_map, tax_invoice_sales; 등록: card_approval_details, tax_invoice_sales |
| DDK-082 | `POST /api/v1/dandorak/payment-management/upload` | 엑셀 업로드 원천 분류·검증·DB 중복 확인 | 구현·실제 DB HTTP 검증 | 조회: card_approval_details, tax_invoice_sales |
| DDK-083 | `GET /api/v1/dandorak/payment-requests/monthly` | 결제요청 조회 · 월 정산 결제요청 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, order_payment_request |
| DDK-084 | `GET /api/v1/dandorak/payment-requests/by-order` | 결제요청 조회 · 주문별 결제요청 조회 | 구현·실제 DB HTTP 검증 | 조회: order_payment_request |
| DDK-085 | `GET /api/v1/dandorak/payment-requests/detail` | 결제요청 조회 · 결제요청 상세 조회 | 구현·실제 DB HTTP 검증 | 조회: order_payment_request |
| DDK-086 | `GET /api/v1/dandorak/payment-requests/list` | 결제요청 조회 · 결제요청 목록 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_client, dandorak_item, dandorak_order_detail, dandorak_order_header, dandorak_quote_header, order_payment_request |
| DDK-087 | `POST /api/v1/dandorak/payment-requests` | 주문 결제요청 추가 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_header; 등록: order_payment_request |
| DDK-088 | `DELETE /api/v1/dandorak/payment-requests` | 주문 결제요청 삭제 | 구현·실제 DB HTTP 검증 | 삭제: order_payment_request |
| DDK-089 | `PATCH /api/v1/dandorak/payment-requests/tax-completed` | 결제요청 완료 여부 변경 · 세금계산서·현금영수증 발행 완료 변경 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, order_payment_request, push_rules, push_templates; 등록: push_jobs; 수정: order_payment_request |
| DDK-090 | `PATCH /api/v1/dandorak/payment-requests/completed` | 결제요청 완료 여부 변경 · 결제업무 완료 변경 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, order_payment_request, push_rules, push_templates; 등록: push_jobs; 수정: order_payment_request |
| DDK-091 | `POST /api/v1/dandorak/payment-requests/tax-invoice-excel/preview` | 주문별 세금계산서 발급자료 검증 및 엑셀 생성 · 세금계산서 발급자료 검증·미리보기 | 구현·실제 DB HTTP 검증 | 조회: dandorak_client, dandorak_order_header, dandorak_quote_header, order_payment_request |
| DDK-092 | `POST /api/v1/dandorak/payment-requests/tax-invoice-excel/download` | 주문별 세금계산서 발급자료 검증 및 엑셀 생성 · 세금계산서 발급 엑셀 다운로드 | 구현·실제 DB HTTP 검증 | 조회: dandorak_client, dandorak_order_header, dandorak_quote_header, order_payment_request |
| DDK-093 | `PATCH /api/v1/dandorak/push/subscription` | 디바이스 푸시 구독 상태 조회 | 구현·실제 DB HTTP 검증 | 조회: push_subscriptions |
| DDK-094 | `POST /api/v1/dandorak/push/subscription` | 디바이스 푸시 구독 등록·갱신 | 구현·실제 DB HTTP 검증 | 조회: push_subscriptions; 등록: push_subscriptions; 수정: push_subscriptions |
| DDK-095 | `GET /api/v1/dandorak/quote/print` | 견적서 인쇄용 HTML 생성 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_item, dandorak_item_client, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header, order_payment_request |
| DDK-096 | `GET /api/v1/dandorak/quote/detail` | 견적 조회 · 견적 상세 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header |
| DDK-097 | `GET /api/v1/dandorak/quote/by-order` | 견적 조회 · 주문 연결 견적 목록 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_quote_header |
| DDK-098 | `POST /api/v1/dandorak/quote` | 주문으로 기본 가견적 생성 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header; 등록: dandorak_quote_detail, dandorak_quote_header |
| DDK-099 | `PUT /api/v1/dandorak/quote` | 견적 정보·상세 수정 및 금액 재계산 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header, push_rules, push_templates; 등록: dandorak_quote_detail, push_jobs; 수정: dandorak_quote_header; 삭제: dandorak_quote_detail |
| DDK-107 | `GET /api/v1/dandorak/regular-orders/invoice-batch` | 정기주문 거래명세서 일괄 생성 | 구현·실제 DB HTTP 검증 | 조회: dandorak_checklist, dandorak_item, dandorak_item_client, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header, order_payment_request |
| DDK-108 | `GET /api/v1/dandorak/regular-orders/bootstrap` | 정기주문 조회 · 정기주문 초기 거래처·메뉴·운송품목 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_client, dandorak_item, dandorak_item_client, dandorak_item_position, district_master |
| DDK-109 | `GET /api/v1/dandorak/regular-orders/history` | 정기주문 조회 · 거래처 주문이력 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_client, dandorak_item, dandorak_item_client, dandorak_order_detail, dandorak_order_header, district_master |
| DDK-110 | `GET /api/v1/dandorak/regular-orders/payment-profile` | 정기주문 조회 · 최근 결제 프로필 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_client, dandorak_order_header, district_master, order_payment_request, vendor_master |
| DDK-111 | `GET /api/v1/dandorak/regular-orders/settlement` | 정기주문 조회 · 거래처 월별 정산 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_client, dandorak_item, dandorak_order_detail, dandorak_order_header, district_master |
| DDK-112 | `GET /api/v1/dandorak/regular-orders/invoice-range` | 정기주문 조회 · 명세서 대상 주문 ID 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_client, dandorak_order_header, district_master |
| DDK-113 | `GET /api/v1/dandorak/schedule` | 직원 목록 및 근무 일정 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_employee, dandorak_schedule |
| DDK-114 | `PATCH /api/v1/dandorak/schedule` | 직원 일자별 역할 등록·수정 | 구현·실제 DB HTTP 검증 | 조회: dandorak_schedule; 등록: dandorak_schedule; 수정: dandorak_schedule |
| DDK-115 | `GET /api/v1/dandorak/settlement/daily` | 매출 조회 · 일별 매출 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header |
| DDK-116 | `GET /api/v1/dandorak/settlement/weekday-monthly` | 매출 조회 · 일별·품목유형별 매출 및 요일 표시 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header |
| DDK-117 | `GET /api/v1/dandorak/settlement/daily-item` | 매출 조회 · 일별 품목 매출 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header |
| DDK-118 | `GET /api/v1/dandorak/settlement/daily-category` | 매출 조회 · 일별 카테고리 매출 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header |
| DDK-119 | `GET /api/v1/dandorak/settlement/monthly-item` | 매출 조회 · 월별 품목 매출 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header |
| DDK-120 | `GET /api/v1/dandorak/settlement/monthly-category` | 매출 조회 · 월별 카테고리 매출 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item, dandorak_item_position, dandorak_order_detail, dandorak_order_header |
| DDK-121 | `POST /api/v1/dandorak/tax-invoice/entities/{id}/alias` | 거래처 검색 별칭 등록 | 구현·실제 DB HTTP 검증 | 등록: vendor_keyword; 수정: vendor_keyword |
| DDK-122 | `DELETE /api/v1/dandorak/tax-invoice/entities/{id}/alias` | 거래처 검색 별칭 삭제 | 구현·실제 DB HTTP 검증 | 삭제: vendor_keyword |
| DDK-123 | `GET /api/v1/dandorak/tax-invoice/entities/{id}` | 세금계산서 거래처·별칭 상세 조회 | 구현·실제 DB HTTP 검증 | 조회: vendor_keyword, vendor_master |
| DDK-124 | `PATCH /api/v1/dandorak/tax-invoice/entities/{id}` | 세금계산서 거래처 기본정보 수정 | 구현·실제 DB HTTP 검증 | 수정: vendor_master |
| DDK-125 | `GET /api/v1/dandorak/tax-invoice/entities` | 세금계산서 거래처 검색 | 구현·실제 DB HTTP 검증 | 조회: vendor_keyword, vendor_master |
| DDK-126 | `POST /api/v1/dandorak/tax-invoice/entities` | 세금계산서 거래처 및 기본 키워드 등록 | 구현·실제 DB HTTP 검증 | 등록: vendor_keyword, vendor_master; 수정: vendor_keyword, vendor_master |
| DDK-127 | `POST /api/v1/dandorak/orders/preview` | 주문 등록·변경 계산 미리보기 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_checklist, dandorak_client, dandorak_item, dandorak_item_client, dandorak_item_position, dandorak_ledger, dandorak_order_detail, dandorak_order_header, dandorak_payment_order_map, dandorak_quote_detail, dandorak_quote_header, district_master, order_availability, order_payment_request |
| DDK-128 | `GET /api/v1/dandorak/operations/{requestId}` | 공통 저장 요청 결과 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_kakao_order_mutations |
| DDK-129 | `POST /api/v1/dandorak/operations/{requestId}/resolve` | 공통 저장 요청 복구 상태 확인 | 구현·실제 DB HTTP 검증 | 조회: dandorak_kakao_order_mutations; 등록: dandorak_kakao_order_mutations; 수정: dandorak_kakao_order_mutations |
| DDK-130 | `POST /api/v1/dandorak/operations/{requestId}/abort` | 미커밋 저장 요청 중단 | 구현·실제 DB HTTP 검증 | 조회: dandorak_kakao_quote_requests; 등록: dandorak_kakao_quote_requests; 수정: dandorak_kakao_quote_requests |
| DDK-131 | `GET /api/v1/dandorak/delivery-contacts` | 배송 담당 연락처 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_order_header, dandorak_sender |
| DDK-132 | `POST /api/v1/dandorak/orders/{orderId}/restore` | 취소 주문 복원 | 구현·실제 DB HTTP 검증 | 조회: dandorak_item, dandorak_order_detail, dandorak_order_header, dandorak_quote_detail, dandorak_quote_header, order_availability, push_rules, push_templates; 등록: order_availability, push_jobs; 수정: dandorak_order_header, order_availability |
| DDK-133 | `GET /api/v1/dandorak/public/menu` | 공개 메뉴·카테고리·포함 품목 조회 | 구현·실제 DB HTTP 검증 | 조회: dandorak_category, dandorak_item_position, dandorak_item |
| DDK-134 | `GET /api/v1/health/ready` | DB 준비 상태 확인 | 구현·실제 DB HTTP 검증 | 없음 / 별도 확인 |
| DDK-135 | `POST /api/v1/dandorak/identity/resolve` | 고객·담당자 신원 및 주문이력 확인 | 구현·실제 DB HTTP 검증 | 조회: dandorak_client |

경로 변수 id/orderId는 같은 자원 템플릿이며 실제 전송 필드는 OpenAPI를 따릅니다.

| 내부 ID | 작업 | 상태 |
|---|---|---|
| JOB-001 | 월간현황 28일 주문·상품수량·근무자 집계 | 구현·실제 DB HTTP 검증 |
| JOB-002 | 다음날 활성 주문 고객 문자 대상 조회 | 구현·실제 DB HTTP 검증 |
| JOB-003 | 요청시각 10분 이내 미완료 결제업무 관리자 푸시 작업 생성 | 구현·실제 DB HTTP 검증 |
| JOB-004 | 11시30분 이후 당일 미완료 결제업무 관리자 일일 푸시 작업 생성 | 구현·실제 DB HTTP 검증 |
| JOB-005 | 15시 이후 다음날 활성 주문 고객 안내 푸시 작업 생성 | 구현·실제 DB HTTP 검증 |
| JOB-006 | 15시 이후 위약금 구간 진입 고객 푸시 작업 생성 | 구현·실제 DB HTTP 검증 |
| JOB-007 | 푸시 작업 선점·결과 및 토큰 상태 저장 | 구현·실제 DB HTTP 검증 |
| JOB-008 | 기존 주문 시간대별 주문가능 상태 일괄 재계산 | 구현·실제 DB HTTP 검증 |

미구현 API 개별 사유: 없음. 남은 운영 연동 조건과 지원 형식·제한은 [계약](contracts.md), [검증](validation.md), [이전/rollback](operations.md)에 명시했습니다.
