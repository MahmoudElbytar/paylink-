ALTER TABLE payment DROP CONSTRAINT payment_idempotency_key_key;
ALTER TABLE payment ADD UNIQUE (account_id, idempotency_key);
ALTER TABLE payment ADD COLUMN request_fingerprint TEXT NOT NULL DEFAULT '';
ALTER TABLE payment ADD COLUMN bill_input TEXT NOT NULL DEFAULT '';
CREATE INDEX payment_account_created ON payment(account_id,created_at);
ALTER TABLE notification ADD UNIQUE (payment_id,channel);
ALTER TABLE retry_job ADD UNIQUE (payment_id,attempt);
CREATE TABLE session_token (
  token_hash TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES account(id),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE event_queue (
  id BIGSERIAL PRIMARY KEY,
  event_type TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX event_ready ON event_queue(available_at) WHERE finished_at IS NULL;
INSERT INTO config_rule(key,value) VALUES
 ('promotion_biller',''),('promotion_start',''),('promotion_end',''),('retry_seconds','60,300,900')
 ON CONFLICT DO NOTHING;
INSERT INTO biller(code,name,min_amount_piasters,max_amount_piasters) VALUES
 ('ELECTROCO','ElectroCo',500,1000000),('AQUACO','AquaCo',500,1000000),('TOPUPNET','TopUpNet',500,1000000)
 ON CONFLICT DO NOTHING;
INSERT INTO biller_service(biller_id,name,required_fields)
 SELECT id,'Bill payment',CASE code WHEN 'ELECTROCO' THEN '["meterNumber"]'::jsonb
 WHEN 'AQUACO' THEN '["CustomerNo"]'::jsonb ELSE '["phone"]'::jsonb END
 FROM biller WHERE code IN ('ELECTROCO','AQUACO','TOPUPNET')
 AND NOT EXISTS (SELECT 1 FROM biller_service WHERE biller_id=biller.id);
CREATE INDEX IF NOT EXISTS retry_pending ON retry_job(run_at) WHERE status='PENDING';
ALTER TABLE biller_service ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE biller_service ADD COLUMN fee_kind TEXT NOT NULL DEFAULT 'FIXED' CHECK(fee_kind IN ('FIXED','PERCENTAGE','TIERED'));
UPDATE biller_service SET fee_kind='PERCENTAGE' WHERE biller_id IN (SELECT id FROM biller WHERE code='TOPUPNET');
ALTER TABLE payment ADD COLUMN commission_piasters BIGINT NOT NULL DEFAULT 0;
INSERT INTO account(phone,password_hash,role) VALUES ('system-fee-wallet','!disabled','ADMIN') ON CONFLICT DO NOTHING;
INSERT INTO wallet(account_id) SELECT id FROM account WHERE phone='system-fee-wallet' ON CONFLICT DO NOTHING;
ALTER TABLE payment_event ADD COLUMN seq BIGINT GENERATED ALWAYS AS IDENTITY;
ALTER TABLE notification ADD COLUMN reason TEXT;
ALTER TABLE notification ADD COLUMN event_key TEXT;
ALTER TABLE notification DROP CONSTRAINT notification_payment_id_channel_key;
ALTER TABLE notification ADD UNIQUE (event_key,channel);
ALTER TABLE retry_job ADD COLUMN lease_until TIMESTAMPTZ;
ALTER TABLE settlement_file ADD UNIQUE (biller_id,business_date);
ALTER TABLE reconciliation_diff ADD COLUMN biller_reference TEXT;
ALTER TABLE settlement_line ADD UNIQUE (file_id,biller_reference);
ALTER TABLE reconciliation_report ADD UNIQUE (file_id);
