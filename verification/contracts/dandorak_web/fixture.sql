CREATE TABLE `dandorak_category` (
  `id` smallint NOT NULL auto_increment,
  `name` varchar(6) NOT NULL,
  `remark` varchar(25),
  `comparative_quote_name` varchar(25),
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_checklist` (
  `id` int unsigned NOT NULL auto_increment,
  `name` varchar(50) NOT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_client` (
  `id` int NOT NULL auto_increment,
  `phone` varchar(32) NOT NULL,
  `title` varchar(16),
  `manager_name` varchar(5),
  `manager_phone` varchar(32) NOT NULL,
  `address` varchar(128),
  `roadAddress` varchar(128),
  `detailedAdress` varchar(128),
  `item_set` json,
  `category_set` json,
  `latitude` double,
  `longitude` double,
  `delivery_qty` tinyint,
  `pickup_qty` mediumint,
  `type_qty_limit_yn` tinyint DEFAULT '1',
  `tax_invoice_settle_type` tinyint unsigned NOT NULL DEFAULT '1',
  `payment_settle_type` tinyint unsigned NOT NULL DEFAULT '1',
  `payment_method` enum('CARD_ONLINE','CARD_ONSITE','CASH','BANK_TRANSFER','MIXED','OTHER') COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'BANK_TRANSFER',
  `remarks` varchar(255),
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `chk_dandorak_client_category_or_item` CHECK (((`category_set` IS NOT NULL) AND (`item_set` IS NULL)) OR ((`category_set` IS NULL) AND (`item_set` IS NOT NULL)))
) ENGINE=InnoDB;
CREATE TABLE `dandorak_employee` (
  `id` smallint NOT NULL auto_increment,
  `name` varchar(10) NOT NULL,
  `role` tinyint NOT NULL,
  `break_days` varchar(20),
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_item` (
  `id` int NOT NULL auto_increment,
  `name` varchar(8) NOT NULL,
  `long_name` varchar(20) NOT NULL,
  `main_dish` varchar(40) NOT NULL,
  `price` mediumint NOT NULL,
  `item_type` enum('PRODUCT','GOODS','SERVICE','OTHER') NOT NULL DEFAULT 'PRODUCT',
  `included_item_set` json,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_item_client` (
  `id` int NOT NULL auto_increment,
  `name_item_client` varchar(8) NOT NULL,
  `id_item_dandorak` int NOT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_item_position` (
  `id` bigint NOT NULL auto_increment,
  `seq` tinyint NOT NULL,
  `category_id` smallint,
  `item_id` int,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `dandorak_item_position_category_id_dandorak_category_id_fk` (`category_id`),
  KEY `dandorak_item_position_item_id_dandorak_item_id_fk` (`item_id`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_order_detail` (
  `id` bigint NOT NULL auto_increment,
  `header_id` bigint,
  `item_id` int,
  `menu_name` varchar(48),
  `quantity` smallint DEFAULT '1',
  `unit_price` mediumint,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `dandorak_order_detail_header_id_dandorak_order_header_id_fk` (`header_id`),
  KEY `dandorak_order_detail_item_id_dandorak_item_id_fk` (`item_id`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_order_header` (
  `id` bigint NOT NULL auto_increment,
  `phone` varchar(32) NOT NULL,
  `title` varchar(16),
  `address` varchar(128),
  `roadAddress` varchar(128),
  `detailedAddress` varchar(255),
  `province` varchar(50),
  `district` varchar(50),
  `receiver_phone` varchar(30),
  `latitude` double,
  `longitude` double,
  `remarks` text,
  `sender` tinyint DEFAULT NULL,
  `receiver` varchar(16),
  `depart_time` varchar(4),
  `product_count` smallint,
  `order_date` datetime,
  `idx` smallint,
  `complete_flag` varchar(1) DEFAULT '0',
  `printed` tinyint(1) DEFAULT '0',
  `created_at` timestamp,
  `updated_at` timestamp on update CURRENT_TIMESTAMP,
  `created_by` varchar(50),
  `updated_by` varchar(50),
  `cancel_yn` int NOT NULL DEFAULT '0',
  `office_payment_yn` int NOT NULL DEFAULT '0',
  `channel_nickname` varchar(20) DEFAULT NULL,
  `notify_status` tinyint unsigned NOT NULL DEFAULT '0',
  `notify_type` tinyint unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  CONSTRAINT `chk_notify_status` CHECK ((`notify_status` in (0,1,2))),
  CONSTRAINT `chk_notify_type` CHECK ((`notify_type` in (0,1,2,3)))
) ENGINE=InnoDB;
CREATE TABLE `dandorak_quote_detail` (
  `id` bigint NOT NULL auto_increment,
  `quote_header_id` bigint NOT NULL,
  `sort_order` smallint DEFAULT '1',
  `menu_name` varchar(100) NOT NULL,
  `quantity` int NOT NULL DEFAULT '1',
  `unit_price` int NOT NULL DEFAULT '0',
  `line_amount` int NOT NULL DEFAULT '0',
  `memo` varchar(255),
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_quote_detail_header` (`quote_header_id`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_quote_header` (
  `id` bigint NOT NULL auto_increment,
  `order_header_id` bigint NOT NULL,
  `title` varchar(100),
  `client_name` varchar(100),
  `phone` varchar(32),
  `address` varchar(255),
  `total_amount` int NOT NULL DEFAULT '0',
  `discount_amount` int NOT NULL DEFAULT '0',
  `final_amount` int NOT NULL DEFAULT '0',
  `status` enum('complete_auto','complete_manual','partially_complete','initial') NOT NULL DEFAULT 'initial',
  `split_group_no` int DEFAULT '1',
  `split_label` varchar(50),
  `memo` text,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  `is_edited` tinyint(1) NOT NULL DEFAULT '0',
  `first_edited_at` datetime,
  `last_edited_at` datetime,
  PRIMARY KEY (`id`),
  KEY `idx_quote_order` (`order_header_id`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_schedule` (
  `id` int NOT NULL auto_increment,
  `employee_id` smallint NOT NULL,
  `date` date NOT NULL,
  `role` tinyint NOT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `uq_employee_date` (`employee_id`, `date`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_sender` (
  `id` tinyint NOT NULL auto_increment,
  `name` varchar(2),
  `phone` varchar(11),
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;
CREATE TABLE `district_master` (
  `id` bigint unsigned NOT NULL auto_increment,
  `province` varchar(50) NOT NULL,
  `district` varchar(50) NOT NULL,
  `minimum_order_amount` int unsigned NOT NULL DEFAULT '0',
  `delivery_fee` int unsigned NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_district_master_province_district` (`province`, `district`)
) ENGINE=InnoDB;
CREATE TABLE `marketing_master` (
  `id` bigint unsigned NOT NULL auto_increment,
  `type` varchar(50) NOT NULL,
  `q_id` varchar(50) NOT NULL,
  `q_ctxt` varchar(255) NOT NULL,
  `a_id` varchar(50) NOT NULL,
  `a_ctxt` varchar(255) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_marketing_master_type` (`type`),
  UNIQUE KEY `idx_marketing_master_q_id` (`q_id`,`a_id`),
  KEY `idx_marketing_master_a_id` (`a_id`),
  UNIQUE KEY `uq_marketing_master_type_q_a` (`type`, `q_id`, `a_id`)
) ENGINE=InnoDB;
CREATE TABLE `order_payment_request` (
  `id` bigint unsigned NOT NULL auto_increment,
  `order_id` bigint unsigned NOT NULL,
  `payment_method` enum('CARD_ONLINE','CARD_ONSITE','CASH','BANK_TRANSFER','MIXED','OTHER') NOT NULL,
  `receipt_type` enum('NONE','CASH_RECEIPT','TAX_INVOICE') NOT NULL DEFAULT 'NONE',
  `cash_receipt_purpose` enum('INCOME_DEDUCTION','EXPENSE_PROOF'),
  `receipt_identifier_type` enum('PHONE','RESIDENT_NO','BUSINESS_NO','OTHER'),
  `receipt_identifier` varchar(100),
  `card_number_encrypted` text,
  `card_expiry_month` tinyint unsigned,
  `card_expiry_year` smallint unsigned,
  `card_holder_name` varchar(100),
  `tax_invoice_business_number` varchar(50),
  `tax_invoice_company_name` varchar(255),
  `tax_invoice_ceo_name` varchar(100),
  `tax_invoice_address` varchar(500),
  `tax_invoice_business_type` varchar(100),
  `tax_invoice_business_item` varchar(100),
  `tax_invoice_email` varchar(255),
  `payment_memo` text,
  `requested_at` datetime DEFAULT NULL,
  `completed_yn` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_order_payment_request_order_id` (`order_id`),
  KEY `idx_order_payment_request_payment_method` (`payment_method`),
  KEY `idx_order_payment_request_receipt_type` (`receipt_type`)
) ENGINE=InnoDB;
CREATE TABLE `vendor_master` (
  `vendor_id` bigint NOT NULL auto_increment,
  `legacy_entity_id` bigint,
  `official_name` varchar(255) NOT NULL,
  `phone` varchar(32) NOT NULL,
  `channel_nickname` varchar(20) NOT NULL,
  `business_no` varchar(20),
  `business_no_digits` varchar(20),
  `unique_no` varchar(20),
  `unique_no_digits` varchar(20),
  `representative_name` varchar(255),
  `address` varchar(500),
  `open_date` date,
  `primary_email` varchar(255),
  `memo` text,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`vendor_id`),
  KEY `ix_vendor_master_business_no` (`business_no`),
  KEY `ix_vendor_master_official_name` (`official_name`),
  KEY `ix_vendor_master_unique_no` (`unique_no`),
  KEY `uq_vendor_master_business_no_digits` (`business_no_digits`),
  KEY `uq_vendor_master_legacy_entity_id` (`legacy_entity_id`),
  KEY `uq_vendor_master_unique_no_digits` (`unique_no_digits`)
) ENGINE=InnoDB;
ALTER TABLE dandorak_order_header ADD last_modified_at datetime;
ALTER TABLE order_payment_request ADD COLUMN tax_completed_yn tinyint default 0;
INSERT INTO dandorak_category(id,name) VALUES(1,'set');
INSERT INTO dandorak_item(id,name,long_name,main_dish,price,item_type) VALUES
 (2,'test','',0,100,'GOODS'),(1,'other','test',1,2000,'PRODUCT'),(3,'abc','shipping',0,300,'SERVICE');
INSERT INTO dandorak_item_position(seq,category_id,item_id) VALUES(1,1,1),(2,1,2);
INSERT INTO dandorak_checklist(name) VALUES('fork');
INSERT INTO dandorak_employee(name,role) VALUES('fixture',1);
INSERT INTO dandorak_sender(name,phone) VALUES('T','000');
INSERT INTO dandorak_client(phone,title,manager_phone,category_set) VALUES('01000000000','fixture','0000','[1]');
INSERT INTO dandorak_order_header(id,phone,title,order_date,cancel_yn,notify_status,notify_type) VALUES
 (1,'01000000000','alpha','2026-11-01 03:00:00',0,1,1),
 (2,'0002','cancelled','2026-11-01 03:00:00',1,0,0),
 (3,'0003','boundary','2026-10-31 15:00:00',0,0,0),
 (4,'0004',null,'2026-10-31 14:59:59',0,0,0),
 (5,'0005','alpha','2026-11-01 03:00:00',0,0,0);
UPDATE dandorak_order_header SET idx=id;
INSERT INTO dandorak_order_detail(header_id,item_id,menu_name,unit_price,quantity) VALUES(1,1,'other',2000,3),(2,2,'test',200,2);
INSERT INTO order_payment_request(order_id,payment_method) VALUES(1,'BANK_TRANSFER');
INSERT INTO district_master(province,district) VALUES('서울','중구');
INSERT INTO marketing_master(type,q_id,q_ctxt,a_id,a_ctxt) VALUES('1',1,'question',1,'answer');
INSERT INTO dandorak_item(id,name,long_name,main_dish,price,item_type) VALUES (119,'운송비','배송',0,500,'SERVICE'),(91,'수거','수거',0,200,'SERVICE');
INSERT INTO dandorak_item_position(seq,category_id,item_id) VALUES(3,1,1);
INSERT INTO dandorak_order_detail(header_id,item_id,menu_name,unit_price,quantity) VALUES(1,119,'배송',500,2),(1,119,'수거',200,1);
ALTER TABLE dandorak_order_header ADD pickup_ready_at datetime, ADD pickup_schedule_type enum('timed','next_morning');
INSERT INTO dandorak_quote_header(order_header_id,phone) VALUES (1,'01000000000');
INSERT INTO dandorak_item_client(name_item_client,id_item_dandorak) VALUES ('별칭',1);
INSERT INTO dandorak_order_header(id,phone,order_date,cancel_yn) VALUES
(6,'01000000001','2026-10-31 15:00:00',0),(7,'01000000001','2026-11-01 00:00:00',0),
(8,'01000000001','2026-11-01 00:00:00',0),(9,'01000000001','2026-11-01 00:00:00',0),
(10,'01000000001','2026-11-01 00:00:00',0),(11,'01000000001','2026-11-01 14:59:59',0),
(12,'01000000001','2026-11-01 15:00:00',0),(13,'01000000001','2026-11-01 00:00:00',1);
INSERT INTO dandorak_category(id,name) VALUES(7,'extra');
INSERT INTO dandorak_item_position(seq,category_id,item_id) VALUES(4,7,1);
INSERT INTO dandorak_client(id,phone,title,manager_phone,category_set) VALUES(2,'01000000002','second','0000','[7]');
INSERT INTO dandorak_order_header(id,phone,order_date,cancel_yn) VALUES
(20,'0000','2026-01-31 14:59:59',0),(21,'0000','2026-01-31 15:00:00',0),
(22,'0000','2026-01-31 14:00:00',1),
(23,'01000000002','2026-02-28 15:00:00',0),(24,'01000000002','2026-03-02 00:00:00',0),
(25,'01000000002','2026-03-31 14:59:59',0),(26,'01000000002','2026-03-31 15:00:00',0),
(27,'01000000002','2026-03-15 00:00:00',1);
INSERT INTO dandorak_order_detail(header_id,item_id,menu_name,unit_price,quantity) VALUES
(20,1,'old',0,1),(20,1,'new',NULL,2),(20,999,'missing',7500,2),
(21,1,'new',4500,2),(22,1,'excluded',999,1),
(23,119,'배송',10000,2),(23,119,'수거',5000,1),(24,119,'배송',15000,1),
(25,3,' 운송비 ',10000,1),(25,1,'일반',20000,116),(26,1,'next',1,1),(27,1,'cancelled',1,1);
