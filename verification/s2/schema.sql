ALTER TABLE tenapi_operation_receipts ADD request_hash CHAR(64), ADD claim_id CHAR(36), ADD lease_until DATETIME, ADD outcome JSON;
CREATE TABLE ingredient(id int auto_increment primary key,name text,base_unit text,unit_type text);
CREATE TABLE ingredient_unit_conversion(id int auto_increment primary key,ingredient_id int,unit_name varchar(32),to_base_unit decimal(14,4),unique(ingredient_id,unit_name));
CREATE TABLE ingredient_price(id int auto_increment primary key,ingredient_id int,price decimal(15,4),quantity decimal(15,4),unit text,price_per_base_unit decimal(15,4),valid_from date, KEY latest(ingredient_id,valid_from,id));
CREATE TABLE recipe(id int auto_increment primary key,dandorak_item_id int unique,yield_qty decimal(14,4));
CREATE TABLE recipe_item(id int auto_increment primary key,recipe_id int,ingredient_id int,input_qty decimal(14,4),input_unit text,normalized_qty decimal(14,4));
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
