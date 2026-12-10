-- Schema-only reference supplied by the user. Never executed by install/build/start.
-- Test fixtures may import this ONLY into the managed isolated test container.

CREATE TABLE IF NOT EXISTS `card_approval_details` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `external_id` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '업로드 식별값(UUID, 파일명+라인번호 등)',
  `transaction_type` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '구분(승인/취소)',
  `transaction_date` date DEFAULT NULL COMMENT '거래일자',
  `transaction_time` time DEFAULT NULL COMMENT '거래시간',
  `card_company` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '카드사',
  `affiliate_card_company` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '제휴카드사',
  `card_number` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '카드번호',
  `approval_no` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '승인번호',
  `approval_amount` decimal(15,2) DEFAULT NULL COMMENT '승인금액',
  `installment_period` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '할부기간',
  `status` enum('complete_auto','complete_manual','partially_complete','initial') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'initial',
  `cancel_yn` tinyint NOT NULL DEFAULT (0),
  `created_at` timestamp NULL DEFAULT (now()),
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_external_id` (`external_id`),
  KEY `idx_transaction_date` (`transaction_date`),
  KEY `idx_card_company` (`card_company`),
  KEY `idx_approval_no` (`approval_no`),
  KEY `idx_card_number` (`card_number`),
  KEY `idx_search` (`transaction_date`,`approval_no`,`card_company`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='카드 승인내역 세부 저장 테이블';

CREATE TABLE IF NOT EXISTS `dandorak_category` (
  `id` smallint NOT NULL AUTO_INCREMENT,
  `name` varchar(6) NOT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `remark` varchar(25) DEFAULT NULL COMMENT '카테고리 비고',
  `comparative_quote_name` varchar(25) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_checklist` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(50) NOT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_client` (
  `id` int NOT NULL AUTO_INCREMENT,
  `phone` varchar(32) NOT NULL,
  `title` varchar(16) DEFAULT NULL,
  `manager_name` varchar(5) DEFAULT NULL,
  `manager_phone` varchar(32) NOT NULL,
  `address` varchar(128) DEFAULT NULL,
  `roadAddress` varchar(128) DEFAULT NULL,
  `detailedAdress` varchar(128) DEFAULT NULL,
  `item_set` json DEFAULT NULL,
  `category_set` json DEFAULT NULL,
  `latitude` double DEFAULT NULL,
  `longitude` double DEFAULT NULL,
  `delivery_qty` tinyint DEFAULT NULL,
  `pickup_qty` tinyint DEFAULT NULL,
  `minimun_order` mediumint DEFAULT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `remarks` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci,
  `type_qty_limit_yn` tinyint DEFAULT '1',
  `tax_invoice_settle_type` tinyint unsigned NOT NULL DEFAULT '1' COMMENT '1:건별발행/2:월별발행',
  `payment_settle_type` tinyint unsigned NOT NULL DEFAULT '2' COMMENT '1:건별결제/2:월별결제',
  `payment_method` enum('CARD_ONLINE','CARD_ONSITE','CASH','BANK_TRANSFER','MIXED','OTHER') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'BANK_TRANSFER',
  PRIMARY KEY (`id`),
  CONSTRAINT `chk_dandorak_client_category_or_item` CHECK (((`category_set` is null) or (`item_set` is null)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_employee` (
  `id` smallint NOT NULL AUTO_INCREMENT,
  `name` varchar(10) NOT NULL COMMENT '직원 이름 (한글 기준 최대 5글자)',
  `role` tinyint NOT NULL COMMENT '직원 기본 역할 (1=휴무, 2=주방, 3=센터, 4=홀)',
  `break_days` varchar(20) DEFAULT NULL COMMENT '휴무 요일. 0=일,1=월,2=화,3=수,4=목,5=금,6=토. 복수 휴무는 쉼표로 연결 (예: 0,6)',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_item` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(8) NOT NULL,
  `long_name` varchar(20) NOT NULL,
  `main_dish` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `price` mediumint NOT NULL,
  `included_item_set` json DEFAULT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `item_type` enum('PRODUCT','GOODS','SERVICE','OTHER') NOT NULL DEFAULT 'PRODUCT' COMMENT '메뉴 유형\r\nPRODUCT=제품: 직접 제조하는 도시락/식사류\r\nGOODS=상품: 생수, 음료, 김, 과일 등 부가 상품\r\nSERVICE=서비스: 배송비, 수거비 등 서비스 비용\r\nOTHER=기타: 위 유형으로 분류하기 어려운 예외 항목',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_item_client` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name_item_client` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `id_item_dandorak` int NOT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_item_position` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `seq` tinyint NOT NULL,
  `category_id` smallint DEFAULT NULL,
  `item_id` int DEFAULT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `dandorak_item_position_category_id_dandorak_category_id_fk` (`category_id`),
  KEY `dandorak_item_position_item_id_dandorak_item_id_fk` (`item_id`),
  CONSTRAINT `dandorak_item_position_category_id_dandorak_category_id_fk` FOREIGN KEY (`category_id`) REFERENCES `dandorak_category` (`id`) ON DELETE CASCADE,
  CONSTRAINT `dandorak_item_position_item_id_dandorak_item_id_fk` FOREIGN KEY (`item_id`) REFERENCES `dandorak_item` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_kakao_order_mutations` (
  `request_id` varchar(64) NOT NULL,
  `payload_hash` char(64) NOT NULL,
  `result_json` longtext NOT NULL,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_kakao_quote_requests` (
  `request_id` varchar(64) NOT NULL,
  `payload_hash` char(64) NOT NULL,
  `original_title` varchar(90) NOT NULL,
  `approved_by` varchar(80) NOT NULL,
  `order_id` bigint DEFAULT NULL,
  `quote_id` bigint DEFAULT NULL,
  `is_provisional` tinyint NOT NULL DEFAULT '1',
  `state` varchar(16) NOT NULL DEFAULT 'EXECUTING',
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`request_id`),
  UNIQUE KEY `kakao_quote_order_id` (`order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_ledger` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `ledger_key` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '장부 식별키. 현재는 정규화된 연락처 사용',
  `order_id` bigint DEFAULT NULL COMMENT '관련 주문 ID. 단순 잔액 조정 건은 NULL 가능',
  `previous_balance` bigint NOT NULL DEFAULT '0' COMMENT '기존 잔액',
  `order_amount` bigint NOT NULL DEFAULT '0' COMMENT '주문 금액',
  `payment_amount` bigint NOT NULL DEFAULT '0' COMMENT '실제 결제 금액',
  `payment_date` date DEFAULT NULL COMMENT '결제,조정일자',
  `adjustment_amount` bigint NOT NULL DEFAULT '0' COMMENT '잔액 조정 금액. 감면은 음수, 추가 부과는 양수',
  `current_balance` bigint NOT NULL DEFAULT '0' COMMENT '현재 잔액',
  `memo` text COLLATE utf8mb4_unicode_ci COMMENT '조정 사유 및 기타 장부 관련 메모',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ledger_key` (`ledger_key`),
  KEY `idx_order_id` (`order_id`),
  KEY `idx_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='고객 장부 관리';

CREATE TABLE IF NOT EXISTS `dandorak_order_detail` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `header_id` bigint DEFAULT NULL,
  `item_id` int DEFAULT NULL,
  `menu_name` varchar(48) DEFAULT NULL,
  `quantity` smallint DEFAULT '1',
  `unit_price` mediumint DEFAULT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `dandorak_order_detail_header_id_dandorak_order_header_id_fk` (`header_id`),
  KEY `dandorak_order_detail_item_id_dandorak_item_id_fk` (`item_id`),
  CONSTRAINT `dandorak_order_detail_header_id_dandorak_order_header_id_fk` FOREIGN KEY (`header_id`) REFERENCES `dandorak_order_header` (`id`) ON DELETE CASCADE,
  CONSTRAINT `dandorak_order_detail_item_id_dandorak_item_id_fk` FOREIGN KEY (`item_id`) REFERENCES `dandorak_item` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_order_header` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `phone` varchar(32) NOT NULL,
  `title` varchar(255) DEFAULT NULL,
  `address` varchar(128) DEFAULT NULL,
  `roadAddress` varchar(128) DEFAULT NULL,
  `detailedAddress` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `latitude` double DEFAULT NULL,
  `longitude` double DEFAULT NULL,
  `remarks` text,
  `sender` tinyint DEFAULT NULL,
  `receiver` varchar(16) DEFAULT NULL,
  `depart_time` varchar(4) DEFAULT NULL,
  `product_count` smallint DEFAULT NULL,
  `order_date` datetime DEFAULT NULL,
  `idx` smallint DEFAULT NULL,
  `complete_flag` varchar(1) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT '0',
  `office_payment_yn` tinyint NOT NULL DEFAULT '0' COMMENT '사무실 결제 여부: 0=아니오, 1=예',
  `printed` tinyint(1) DEFAULT '0',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  `created_by` varchar(50) DEFAULT NULL,
  `updated_by` varchar(50) DEFAULT NULL,
  `cancel_yn` int NOT NULL DEFAULT '0',
  `province` varchar(50) DEFAULT NULL COMMENT '배송지 시/도. 예: 서울특별시, 경기도',
  `district` varchar(50) DEFAULT NULL COMMENT '배송지 시/군/구. 예: 강남구, 성남시 분당구',
  `receiver_phone` varchar(30) DEFAULT NULL COMMENT '수령인 연락처',
  `last_modified_at` timestamp NULL DEFAULT NULL,
  `channel_nickname` varchar(20) DEFAULT NULL COMMENT '채널닉네임',
  `notify_status` tinyint unsigned NOT NULL DEFAULT '0' COMMENT '0=대상아님, 1=확인필요, 2=확인완료',
  `notify_type` tinyint unsigned NOT NULL DEFAULT '0' COMMENT '0=없음, 1=신규, 2=변경, 3=취소',
  `pickup_ready_at` datetime DEFAULT NULL COMMENT '수거 가능 시작 일시',
  `pickup_schedule_type` enum('timed','next_morning') DEFAULT NULL COMMENT '수거 유형: timed=시간 지정, next_morning=익일 오전',
  PRIMARY KEY (`id`),
  CONSTRAINT `chk_notify_status` CHECK ((`notify_status` in (0,1,2))),
  CONSTRAINT `chk_notify_type` CHECK ((`notify_type` in (0,1,2,3)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_payment_order_map` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `group_id` int NOT NULL,
  `quote_id` bigint DEFAULT NULL,
  `card_id` bigint DEFAULT NULL,
  `tax_id` bigint DEFAULT NULL,
  `remain_id` int DEFAULT NULL,
  `amount` decimal(15,2) NOT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_map_quote_id` (`quote_id`),
  UNIQUE KEY `uk_map_card_id` (`card_id`),
  UNIQUE KEY `uk_map_tax_id` (`tax_id`),
  UNIQUE KEY `remain_id_ux` (`remain_id`),
  KEY `idx_map_order` (`card_id`) USING BTREE,
  KEY `idx_map_payment` (`quote_id`) USING BTREE,
  KEY `tax_id` (`tax_id`),
  KEY `idx_payment_map_group_id` (`group_id`),
  KEY `remain_id` (`remain_id`),
  CONSTRAINT `chk_map_amount_positive` CHECK ((`amount` >= 0)),
  CONSTRAINT `chk_only_one_payment` CHECK ((((((`quote_id` is not null) + (`card_id` is not null)) + (`tax_id` is not null)) + (`remain_id` is not null)) = 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_quote_detail` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `quote_header_id` bigint NOT NULL,
  `sort_order` smallint DEFAULT '1',
  `menu_name` varchar(100) NOT NULL,
  `quantity` int NOT NULL DEFAULT '1',
  `unit_price` int NOT NULL DEFAULT '0',
  `line_amount` int NOT NULL DEFAULT '0',
  `memo` varchar(255) DEFAULT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_quote_detail_header` (`quote_header_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_quote_header` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `order_header_id` bigint NOT NULL,
  `title` varchar(100) DEFAULT NULL,
  `client_name` varchar(100) DEFAULT NULL,
  `phone` varchar(32) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `total_amount` int NOT NULL DEFAULT '0',
  `discount_amount` int NOT NULL DEFAULT '0',
  `final_amount` int NOT NULL DEFAULT '0',
  `status` enum('complete_auto','complete_manual','partially_complete','initial') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'initial',
  `split_group_no` int DEFAULT '1',
  `split_label` varchar(50) DEFAULT NULL,
  `memo` text,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_edited` tinyint(1) NOT NULL DEFAULT '0' COMMENT '수정 이력 존재 여부',
  `first_edited_at` datetime DEFAULT NULL COMMENT '최초 수정 시각',
  `last_edited_at` datetime DEFAULT NULL COMMENT '마지막 수정 시각',
  PRIMARY KEY (`id`),
  KEY `idx_quote_order` (`order_header_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_schedule` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employee_id` smallint NOT NULL,
  `date` date NOT NULL,
  `role` tinyint NOT NULL COMMENT '해당 날짜 역할 (1=휴무, 2=주방, 3=센터, 4=홀)',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_employee_date` (`employee_id`,`date`),
  CONSTRAINT `fk_schedule_employee` FOREIGN KEY (`employee_id`) REFERENCES `dandorak_employee` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dandorak_sender` (
  `id` tinyint NOT NULL AUTO_INCREMENT,
  `name` varchar(2) DEFAULT NULL,
  `phone` varchar(11) DEFAULT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `district_master` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT 'PK',
  `province` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '시/도. 예: 서울특별시, 경기도',
  `district` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '시/군/구. 예: 강남구, 성남시 분당구',
  `minimum_order_amount` int unsigned NOT NULL DEFAULT '0' COMMENT '최소주문금액',
  `delivery_fee` int unsigned NOT NULL DEFAULT '0' COMMENT '배송비',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성일시',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '수정일시',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_district_master_province_district` (`province`,`district`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='지역별 최소주문금액 및 배송비 정책';

CREATE TABLE IF NOT EXISTS `marketing_master` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT 'PK',
  `type` tinyint NOT NULL COMMENT '1:기본, 2:상세',
  `q_id` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '질문 코드',
  `q_ctxt` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '질문 내용',
  `a_id` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '답변 코드',
  `a_ctxt` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '답변 내용',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성일시',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '수정일시',
  PRIMARY KEY (`id`),
  KEY `idx_marketing_master_type` (`type`),
  KEY `idx_marketing_master_q_id` (`q_id`),
  KEY `idx_marketing_master_a_id` (`a_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='마케팅 설문 질문/답변 마스터';

CREATE TABLE IF NOT EXISTS `marketing_result` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT 'PK',
  `order_id` bigint unsigned NOT NULL COMMENT '주문 ID',
  `q_id` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '질문 코드. marketing_master.q_id 참조',
  `a_id` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '답변 코드. marketing_master.a_id 참조',
  `comment` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '기타 답변, 검색어, 자유입력 내용',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성일시',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '수정일시',
  PRIMARY KEY (`id`),
  KEY `idx_marketing_result_order_id` (`order_id`),
  KEY `idx_marketing_result_q_id` (`q_id`),
  KEY `idx_marketing_result_a_id` (`a_id`),
  KEY `fk_marketing_result_q_a` (`q_id`,`a_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='주문별 마케팅 설문 응답';

CREATE TABLE IF NOT EXISTS `order_availability` (
  `order_date` date NOT NULL COMMENT '적용할 주문 날짜',
  `time_slot` enum('lunch','afternoon') NOT NULL COMMENT 'lunch: 10시 이상 15시 미만, afternoon: 15시 이상 19시 미만',
  `status` enum('smooth','busy','closed') NOT NULL COMMENT 'smooth: 원활, busy: 혼잡, closed: 마감',
  `manual_yn` tinyint(1) NOT NULL DEFAULT '0' COMMENT '0: 자동 계산, 1: 수동 설정 유지',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_by` varchar(100) DEFAULT NULL COMMENT '최초 등록자 직접 입력',
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `updated_by` varchar(100) DEFAULT NULL COMMENT '최종 수정자 직접 입력',
  PRIMARY KEY (`order_date`,`time_slot`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='날짜·시간대별 혼잡도 수동 설정';

CREATE TABLE IF NOT EXISTS `order_payment_request` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT 'PK',
  `order_id` bigint unsigned NOT NULL COMMENT '주문 ID',
  `payment_method` enum('CARD_ONLINE','CARD_ONSITE','CASH','BANK_TRANSFER','MIXED','OTHER') COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '결제 예정 수단\r\nCARD_ONLINE=비대면 카드결제: 카드번호/유효기간 필요, receipt_type은 원칙적으로 NONE\r\nCARD_ONSITE=현장 카드결제: 추가 입력 없음, receipt_type은 원칙적으로 NONE\r\nCASH=현금결제: receipt_type NONE/CASH_RECEIPT/TAX_INVOICE 선택 가능\r\nBANK_TRANSFER=계좌이체: receipt_type NONE/CASH_RECEIPT/TAX_INVOICE 선택 가능\r\nMIXED=복합결제: payment_memo 필수 권장\r\nOTHER=기타: payment_memo 필수 권장',
  `receipt_type` enum('NONE','CASH_RECEIPT','TAX_INVOICE') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NONE' COMMENT '증빙 종류\r\nNONE=증빙 없음\r\nCASH_RECEIPT=현금영수증\r\nTAX_INVOICE=세금계산서\r\n카드결제(CARD_ONLINE/CARD_ONSITE)는 원칙적으로 NONE 사용',
  `cash_receipt_purpose` enum('INCOME_DEDUCTION','EXPENSE_PROOF') COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '현금영수증 용도\r\nINCOME_DEDUCTION=소득공제용\r\nEXPENSE_PROOF=지출증빙용\r\nreceipt_type=CASH_RECEIPT일 때 사용',
  `receipt_identifier_type` enum('PHONE','RESIDENT_NO','BUSINESS_NO','OTHER') COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '현금영수증 식별자 종류\r\nPHONE=휴대폰번호\r\nRESIDENT_NO=주민등록번호\r\nBUSINESS_NO=사업자등록번호\r\nOTHER=기타\r\nreceipt_type=CASH_RECEIPT일 때 사용',
  `receipt_identifier` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '현금영수증 식별자 값',
  `card_number_encrypted` text COLLATE utf8mb4_unicode_ci COMMENT '비대면 카드번호 암호화값. 평문 저장 금지',
  `card_expiry_month` tinyint unsigned DEFAULT NULL COMMENT '카드 유효기간 월',
  `card_expiry_year` smallint unsigned DEFAULT NULL COMMENT '카드 유효기간 년',
  `card_holder_name` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '카드 소유자명',
  `tax_invoice_business_number` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '세금계산서 사업자등록번호',
  `tax_invoice_company_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '세금계산서 상호',
  `tax_invoice_ceo_name` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '세금계산서 대표자명',
  `tax_invoice_address` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '세금계산서 사업장 주소',
  `tax_invoice_business_type` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '세금계산서 업태',
  `tax_invoice_business_item` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '세금계산서 종목',
  `tax_invoice_email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '세금계산서 수신 이메일',
  `payment_memo` text COLLATE utf8mb4_unicode_ci COMMENT '결제 관련 요청사항. MIXED/OTHER일 때 필수 권장',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성일시',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '수정일시',
  `requested_at` datetime DEFAULT NULL COMMENT '요청일시(예약 결제 실행 시각)',
  `completed_yn` tinyint(1) NOT NULL DEFAULT '0' COMMENT '완료여부(0:미완료, 1:완료)',
  `tax_completed_yn` tinyint(1) NOT NULL DEFAULT '0' COMMENT '완료여부(0:미완료, 1:완료)',
  PRIMARY KEY (`id`),
  KEY `idx_order_payment_request_order_id` (`order_id`),
  KEY `idx_order_payment_request_payment_method` (`payment_method`),
  KEY `idx_order_payment_request_receipt_type` (`receipt_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='주문 결제 예정 정보';

CREATE TABLE IF NOT EXISTS `push_jobs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `rule_id` bigint unsigned DEFAULT NULL,
  `template_id` bigint unsigned DEFAULT NULL,
  `target_type` enum('CUSTOMER','ADMIN','LEDGER_USER') NOT NULL,
  `target_key` varchar(32) DEFAULT NULL,
  `reference_type` varchar(50) DEFAULT NULL,
  `reference_id` bigint DEFAULT NULL,
  `order_id` bigint DEFAULT NULL,
  `title` varchar(255) NOT NULL,
  `body` text NOT NULL,
  `target_url` varchar(500) DEFAULT NULL,
  `payload_json` json DEFAULT NULL,
  `scheduled_at` datetime NOT NULL,
  `status` enum('READY','LOCKED','DONE','FAILED','CANCELLED') NOT NULL DEFAULT 'READY',
  `dedup_key` varchar(255) NOT NULL,
  `attempt_count` int unsigned NOT NULL DEFAULT '0',
  `locked_at` datetime DEFAULT NULL,
  `worker_id` varchar(100) DEFAULT NULL,
  `sent_at` datetime DEFAULT NULL,
  `last_error` text,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_push_job_dedup` (`dedup_key`),
  KEY `idx_push_job_worker` (`status`,`scheduled_at`),
  KEY `idx_push_job_order` (`order_id`),
  KEY `idx_push_job_target` (`target_type`,`target_key`),
  KEY `idx_push_job_reference` (`reference_type`,`reference_id`),
  KEY `fk_push_job_rule` (`rule_id`),
  KEY `fk_push_job_template` (`template_id`),
  CONSTRAINT `fk_push_job_rule` FOREIGN KEY (`rule_id`) REFERENCES `push_rules` (`id`),
  CONSTRAINT `fk_push_job_template` FOREIGN KEY (`template_id`) REFERENCES `push_templates` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `push_message_logs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `push_job_id` bigint unsigned NOT NULL,
  `subscription_id` bigint unsigned NOT NULL,
  `status` enum('SENT','FAILED','EXPIRED') NOT NULL,
  `http_status` int DEFAULT NULL,
  `fcm_error_code` varchar(100) DEFAULT NULL,
  `error_message` text,
  `sent_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_push_log_job` (`push_job_id`),
  KEY `idx_push_log_subscription` (`subscription_id`),
  KEY `idx_push_log_status` (`status`),
  CONSTRAINT `fk_push_log_job` FOREIGN KEY (`push_job_id`) REFERENCES `push_jobs` (`id`),
  CONSTRAINT `fk_push_log_subscription` FOREIGN KEY (`subscription_id`) REFERENCES `push_subscriptions` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `push_rules` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `rule_code` varchar(100) NOT NULL,
  `template_id` bigint unsigned NOT NULL,
  `target_type` enum('CUSTOMER','ADMIN','LEDGER_USER') NOT NULL,
  `trigger_type` enum('EVENT','SCHEDULE') NOT NULL,
  `trigger_key` varchar(100) NOT NULL,
  `config_json` json DEFAULT NULL,
  `enabled_yn` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_push_rule_code` (`rule_code`),
  KEY `idx_push_rule_trigger` (`trigger_type`,`trigger_key`),
  KEY `idx_push_rule_enabled` (`enabled_yn`),
  KEY `fk_push_rule_template` (`template_id`),
  CONSTRAINT `fk_push_rule_template` FOREIGN KEY (`template_id`) REFERENCES `push_templates` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `push_subscriptions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_key` varchar(32) DEFAULT NULL,
  `last_user_type` enum('CUSTOMER','REGULAR_CUSTOMER','ADMIN','SUPER_ADMIN') DEFAULT NULL,
  `admin_device_yn` tinyint(1) NOT NULL DEFAULT '0',
  `admin_registered_at` datetime DEFAULT NULL,
  `device_fingerprint` varchar(255) NOT NULL,
  `fcm_token` text NOT NULL,
  `browser` varchar(100) DEFAULT NULL,
  `platform` varchar(100) DEFAULT NULL,
  `user_agent` text,
  `locale` varchar(20) DEFAULT NULL,
  `enabled_yn` tinyint(1) NOT NULL DEFAULT '1',
  `last_seen_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_push_sub_user_key` (`user_key`),
  KEY `idx_push_sub_admin_device` (`admin_device_yn`,`enabled_yn`),
  KEY `idx_push_sub_device` (`device_fingerprint`),
  KEY `idx_push_sub_enabled` (`enabled_yn`),
  KEY `idx_push_sub_last_seen` (`last_seen_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `push_templates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `template_code` varchar(100) NOT NULL,
  `title_template` varchar(255) NOT NULL,
  `body_template` text NOT NULL,
  `target_url_template` varchar(500) DEFAULT NULL,
  `variables_json` json DEFAULT NULL,
  `enabled_yn` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_push_template_code` (`template_code`),
  KEY `idx_push_template_enabled` (`enabled_yn`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `settle_remained` (
  `id` int NOT NULL AUTO_INCREMENT,
  `source_table` enum('quote','card','tax') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'quote',
  `source_id` int DEFAULT NULL,
  `amount` decimal(15,2) DEFAULT NULL,
  `status` enum('complete','uncomplete') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT 'uncomplete',
  `memo` varchar(255) DEFAULT NULL COMMENT '잔여금 메모',
  `created_at` datetime DEFAULT (now()),
  `updated_at` datetime DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_remain_source` (`source_table`,`source_id`),
  CONSTRAINT `chk_remain_amount_positive` CHECK ((`amount` > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='분할결제하고 남은 데이터를 관리하는 테이블';

CREATE TABLE IF NOT EXISTS `sp_api_collection` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `business_id` bigint NOT NULL,
  `period_id` bigint DEFAULT NULL,
  `source` varchar(50) NOT NULL,
  `report_key` varchar(150) DEFAULT NULL,
  `endpoint` varchar(1000) NOT NULL,
  `request_method` varchar(10) NOT NULL DEFAULT 'GET',
  `request_params` json DEFAULT NULL,
  `request_headers` json DEFAULT NULL,
  `response_body` json DEFAULT NULL,
  `http_status` int DEFAULT NULL,
  `parse_status` enum('pending','success','failed','partial') NOT NULL DEFAULT 'pending',
  `parse_message` text,
  `collected_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_collection_business` (`business_id`,`collected_at`),
  KEY `idx_collection_period` (`period_id`),
  KEY `idx_collection_source` (`source`,`report_key`,`collected_at`),
  KEY `idx_collection_parse_status` (`parse_status`),
  CONSTRAINT `fk_collection_business` FOREIGN KEY (`business_id`) REFERENCES `sp_business` (`id`),
  CONSTRAINT `fk_collection_period` FOREIGN KEY (`period_id`) REFERENCES `sp_period` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `sp_business` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `place_id` bigint NOT NULL,
  `booking_business_id` bigint DEFAULT NULL,
  `smartcall_id` bigint DEFAULT NULL,
  `bizadvisor_site_id` varchar(100) DEFAULT NULL,
  `business_name` varchar(200) DEFAULT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_place` (`place_id`),
  UNIQUE KEY `uk_booking_business_id` (`booking_business_id`),
  UNIQUE KEY `uk_smartcall_id` (`smartcall_id`),
  UNIQUE KEY `uk_bizadvisor_site_id` (`bizadvisor_site_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `sp_extension_raw_import` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `capture_id` varchar(80) NOT NULL,
  `source` varchar(50) NOT NULL,
  `target_type` enum('report','place','smartcall') NOT NULL,
  `extension_version` varchar(50) NOT NULL,
  `captured_at` datetime NOT NULL,
  `received_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `place_id` varchar(50) NOT NULL,
  `booking_business_id` varchar(50) NOT NULL,
  `start_date` date NOT NULL,
  `end_date` date NOT NULL,
  `request_url` varchar(1000) NOT NULL,
  `request_method` varchar(10) NOT NULL,
  `response_status` int NOT NULL,
  `response_body_json` json NOT NULL,
  `payload_hash` char(64) NOT NULL,
  `parse_status` enum('received','pending','parsed','parse_failed','ignored') NOT NULL DEFAULT 'received',
  `parse_error` text,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_capture_id` (`capture_id`),
  KEY `idx_target_received` (`target_type`,`received_at`),
  KEY `idx_parse_status` (`parse_status`),
  KEY `idx_place_received` (`place_id`,`received_at`),
  KEY `idx_payload_hash` (`payload_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `sp_metric` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `source` enum('place','booking','review','report','smartcall') NOT NULL DEFAULT 'place',
  `category` varchar(100) NOT NULL,
  `report_key` varchar(150) NOT NULL DEFAULT '',
  `metric_code` varchar(150) NOT NULL DEFAULT '',
  `metric_name` varchar(200) NOT NULL,
  `default_dimension` varchar(150) DEFAULT NULL,
  `unit` varchar(50) DEFAULT NULL,
  `display_order` int NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_metric` (`source`,`category`,`report_key`,`metric_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `sp_metric_value` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `period_id` bigint NOT NULL,
  `metric_id` bigint NOT NULL,
  `value_scope` enum('daily','period_total','dimension') NOT NULL DEFAULT 'daily',
  `metric_date` date DEFAULT NULL,
  `metric_date_key` date GENERATED ALWAYS AS (coalesce(`metric_date`,_utf8mb4'1000-01-01')) STORED,
  `segment_key` varchar(200) NOT NULL DEFAULT '',
  `dimension_name` varchar(150) NOT NULL DEFAULT '',
  `dimension_value` varchar(500) NOT NULL DEFAULT '',
  `dimension_key` binary(32) GENERATED ALWAYS AS (unhex(sha2(concat(`segment_key`,char(31),`dimension_name`,char(31),`dimension_value`),256))) STORED,
  `metric_value` decimal(18,4) DEFAULT '0.0000',
  `ranking` int DEFAULT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_metric_value` (`period_id`,`metric_id`,`value_scope`,`metric_date_key`,`dimension_key`),
  KEY `idx_date` (`metric_date`),
  KEY `idx_metric` (`metric_id`),
  KEY `idx_metric_value_period` (`period_id`),
  KEY `idx_metric_value_scope` (`value_scope`),
  KEY `idx_metric_value_dimension` (`dimension_name`,`dimension_value`(100)),
  KEY `idx_metric_value_segment` (`segment_key`),
  CONSTRAINT `fk_metric` FOREIGN KEY (`metric_id`) REFERENCES `sp_metric` (`id`),
  CONSTRAINT `fk_metric_period` FOREIGN KEY (`period_id`) REFERENCES `sp_period` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `sp_period` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `business_id` bigint NOT NULL,
  `period_type` enum('daily','weekly','monthly','custom') NOT NULL,
  `start_date` date NOT NULL,
  `end_date` date NOT NULL,
  `collected_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_period` (`business_id`,`period_type`,`start_date`,`end_date`),
  CONSTRAINT `fk_period_business` FOREIGN KEY (`business_id`) REFERENCES `sp_business` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `tax_invoice_sales` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `external_id` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '업로드 식별값(UUID, 파일명+라인번호 등)',
  `write_date` date DEFAULT NULL COMMENT '작성일자',
  `approval_no` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '승인번호',
  `issue_date` date DEFAULT NULL COMMENT '발급일자',
  `transmit_date` date DEFAULT NULL COMMENT '전송일자',
  `supplier_biz_no` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급자 사업자등록번호',
  `supplier_branch_no` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급자 종사업장번호',
  `supplier_company_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급자 상호',
  `supplier_ceo_name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급자 대표자명',
  `supplier_address` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '공급자 주소',
  `supplier_email` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급자 이메일',
  `customer_biz_no` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급받는자 사업자등록번호',
  `customer_branch_no` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급받는자 종사업장번호',
  `customer_company_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급받는자 상호',
  `customer_ceo_name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급받는자 대표자명',
  `customer_address` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '공급받는자 주소',
  `customer_email1` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급받는자 이메일1',
  `customer_email2` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '공급받는자 이메일2',
  `total_amount` decimal(15,2) DEFAULT NULL COMMENT '합계금액',
  `supply_amount` decimal(15,2) DEFAULT NULL COMMENT '공급가액',
  `tax_amount` decimal(15,2) DEFAULT NULL COMMENT '세액',
  `invoice_category` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '전자세금계산서 분류',
  `invoice_type` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '전자세금계산서 종류',
  `issue_type` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '발급유형',
  `receipt_claim_type` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '영수/청구 구분',
  `remark` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '비고',
  `item_date` date DEFAULT NULL COMMENT '품목일자',
  `item_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '품목명',
  `item_spec` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '품목규격',
  `item_qty` decimal(15,2) DEFAULT NULL COMMENT '품목수량',
  `item_unit_price` decimal(15,2) DEFAULT NULL COMMENT '품목단가',
  `item_supply_amount` decimal(15,2) DEFAULT NULL COMMENT '품목공급가액',
  `item_tax_amount` decimal(15,2) DEFAULT NULL COMMENT '품목세액',
  `item_remark` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '품목비고',
  `status` enum('complete_auto','complete_manual','partially_complete','initial') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'initial',
  `cancel_yn` tinyint NOT NULL DEFAULT (0),
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_external_id` (`external_id`),
  KEY `idx_approval_no` (`approval_no`),
  KEY `idx_supplier_biz_no` (`supplier_biz_no`),
  KEY `idx_customer_biz_no` (`customer_biz_no`),
  KEY `idx_issue_date` (`issue_date`),
  KEY `idx_search` (`approval_no`,`supplier_biz_no`,`customer_biz_no`,`issue_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='매출 전자세금계산서 저장 테이블';

CREATE TABLE IF NOT EXISTS `vendor_keyword` (
  `keyword_id` bigint NOT NULL AUTO_INCREMENT,
  `vendor_id` bigint NOT NULL,
  `keyword` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `keyword_normalized` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `keyword_type` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`keyword_id`),
  UNIQUE KEY `uq_vendor_keyword_vendor_norm` (`vendor_id`,`keyword_normalized`),
  KEY `ix_vendor_keyword_normalized` (`keyword_normalized`),
  KEY `ix_vendor_keyword_keyword` (`keyword`),
  KEY `ix_vendor_keyword_vendor_id` (`vendor_id`),
  CONSTRAINT `fk_vendor_keyword_vendor` FOREIGN KEY (`vendor_id`) REFERENCES `vendor_master` (`vendor_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `vendor_master` (
  `vendor_id` bigint NOT NULL AUTO_INCREMENT,
  `legacy_entity_id` bigint DEFAULT NULL,
  `official_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `business_no` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `business_no_digits` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `unique_no` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `unique_no_digits` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `representative_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `address` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `open_date` date DEFAULT NULL,
  `primary_email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `memo` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `phone` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `channel_nickname` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`vendor_id`),
  UNIQUE KEY `uq_vendor_master_legacy_entity_id` (`legacy_entity_id`),
  UNIQUE KEY `uq_vendor_master_business_no_digits` (`business_no_digits`),
  UNIQUE KEY `uq_vendor_master_unique_no_digits` (`unique_no_digits`),
  KEY `ix_vendor_master_official_name` (`official_name`),
  KEY `ix_vendor_master_business_no` (`business_no`),
  KEY `ix_vendor_master_unique_no` (`unique_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
