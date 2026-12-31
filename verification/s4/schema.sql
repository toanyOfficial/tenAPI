-- Disposable integration database only. See verification/README.md before provisioning.
CREATE TABLE tenapi_order_gate(id int primary key,last_id bigint not null);
INSERT INTO tenapi_order_gate VALUES (1,0);
CREATE TABLE tenapi_order_versions(order_id bigint primary key,revision bigint not null);
CREATE TABLE tenapi_order_events(id bigint auto_increment primary key,event_type varchar(32) not null,reference_id bigint not null,attributes json not null,created_at datetime default current_timestamp,processed_at datetime null);
CREATE TABLE order_availability(order_date date,time_slot varchar(16),status varchar(16),manual_yn tinyint,created_at datetime,created_by varchar(50),updated_at datetime,updated_by varchar(50),primary key(order_date,time_slot));
CREATE TABLE marketing_result(id bigint auto_increment primary key,order_id bigint,q_id varchar(50),a_id varchar(50),comment text);
