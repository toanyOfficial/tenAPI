CREATE TABLE `banks` (
  `code` varchar(10) NOT NULL,
  `name` varchar(50) NOT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`code`)
) ENGINE=InnoDB;
CREATE TABLE `card_approval_details` (
  `id` bigint NOT NULL auto_increment,
  `external_id` varchar(100),
  `transaction_type` varchar(20),
  `transaction_date` date,
  `transaction_time` time,
  `card_company` varchar(100),
  `affiliate_card_company` varchar(100),
  `card_number` varchar(50),
  `approval_no` varchar(50),
  `approval_amount` decimal(15,2),
  `installment_period` varchar(50),
  `status` enum('complete_auto','complete_manual','partially_complete','initial') NOT NULL DEFAULT 'initial',
  `cancel_yn` tinyint NOT NULL DEFAULT '0',
  `created_at` timestamp DEFAULT now(),
  `updated_at` timestamp DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_card_company` (`card_company`),
  KEY `idx_approval_no` (`approval_no`),
  KEY `uk_external_id` (`external_id`),
  KEY `idx_transaction_date` (`transaction_date`),
  KEY `idx_card_number` (`card_number`),
  KEY `idx_search` (`transaction_date`, `approval_no`, `card_company`)
) ENGINE=InnoDB;
CREATE TABLE `dandorak_payment_order_map` (
  `id` bigint NOT NULL auto_increment,
  `group_id` int NOT NULL,
  `quote_id` bigint,
  `card_id` bigint,
  `tax_id` bigint,
  `remain_id` int,
  `amount` decimal(15,2) NOT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `remain_id` (`remain_id`),
  KEY `uk_map_tax_id` (`tax_id`),
  KEY `uk_map_quote_id` (`quote_id`),
  KEY `uk_map_card_id` (`card_id`),
  KEY `tax_id` (`tax_id`),
  KEY `remain_id_ux` (`remain_id`),
  KEY `idx_payment_map_group_id` (`group_id`),
  KEY `idx_map_payment` (`quote_id`),
  KEY `idx_map_order` (`card_id`)
) ENGINE=InnoDB;
CREATE TABLE `recipient_aliases` (
  `id` int NOT NULL auto_increment,
  `recipient_id` int NOT NULL,
  `alias` varchar(100),
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fk_alias_recipient` (`recipient_id`)
) ENGINE=InnoDB;
CREATE TABLE `recipients` (
  `id` int NOT NULL auto_increment,
  `name` varchar(100) NOT NULL,
  `bank_code` varchar(10),
  `account_number` varchar(50),
  `account_holder` varchar(100),
  `deposit_display` varchar(100),
  `withdraw_display` varchar(100),
  `memo` varchar(255),
  `cms_code` varchar(50),
  `phone` varchar(20),
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fk_recipients_bank` (`bank_code`)
) ENGINE=InnoDB;
CREATE TABLE `settle_remained` (
  `id` int NOT NULL auto_increment,
  `source_table` enum('quote','card','tax') NOT NULL DEFAULT 'quote',
  `source_id` int,
  `amount` decimal(15,2),
  `status` enum('complete','uncomplete') DEFAULT 'uncomplete',
  `memo` varchar(255),
  `created_at` datetime DEFAULT now(),
  `updated_at` datetime DEFAULT now() on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `uk_remain_source` (`source_table`, `source_id`)
) ENGINE=InnoDB;
CREATE TABLE `tax_invoice_sales` (
  `id` bigint NOT NULL auto_increment,
  `external_id` varchar(100),
  `write_date` date,
  `approval_no` varchar(100),
  `issue_date` date,
  `transmit_date` date,
  `supplier_biz_no` varchar(20),
  `supplier_branch_no` varchar(20),
  `supplier_company_name` varchar(255),
  `supplier_ceo_name` varchar(100),
  `supplier_address` text,
  `supplier_email` varchar(255),
  `customer_biz_no` varchar(20),
  `customer_branch_no` varchar(20),
  `customer_company_name` varchar(255),
  `customer_ceo_name` varchar(100),
  PRIMARY KEY (`id`),
  KEY `idx_approval_no` (`approval_no`),
  KEY `idx_customer_biz_no` (`customer_biz_no`),
  KEY `idx_issue_date` (`issue_date`),
  KEY `idx_search` (`approval_no`, `supplier_biz_no`, `customer_biz_no`, `issue_date`),
  KEY `idx_supplier_biz_no` (`supplier_biz_no`),
  KEY `uk_external_id` (`external_id`)
) ENGINE=InnoDB;
ALTER TABLE tax_invoice_sales ADD total_amount decimal(15,2), ADD cancel_yn tinyint default 0, ADD status varchar(30) default 'initial', ADD created_at datetime default current_timestamp;
ALTER TABLE tax_invoice_sales ADD customer_address text,
  ADD customer_email1 text,
  ADD customer_email2 text,
  ADD item_name text,
  ADD item_spec text,
  ADD item_qty text,
  ADD item_unit_price text,
  ADD item_supply_amount text,
  ADD item_tax_amount text,
  ADD item_remark text,
  ADD remark text,
  ADD supply_amount text,
  ADD tax_amount text,
  ADD invoice_category text,
  ADD invoice_type text,
  ADD issue_type text,
  ADD receipt_claim_type text,
  ADD item_date date;
ALTER TABLE recipient_aliases ADD CONSTRAINT reject_test CHECK(alias <> 'reject');
INSERT INTO banks(code,name) VALUES ('Z','second'),('A','first');

CREATE TABLE tenapi_recipient_access(
 tenant_id VARBINARY(96),subject_id VARBINARY(96),recipient_id BIGINT,
 PRIMARY KEY(tenant_id,subject_id,recipient_id)
);
CREATE TABLE tenapi_transfer_exports(
 file_ref CHAR(36) PRIMARY KEY,service_id VARBINARY(96) NOT NULL,tenant_id VARBINARY(96) NOT NULL,
 subject_id VARBINARY(96) NOT NULL,content LONGBLOB NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
