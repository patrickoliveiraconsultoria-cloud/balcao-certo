-- Pata Beer ERP — initial schema
-- Convention: snake_case tables/columns, UUID everywhere.
-- Entities that can be CREATED OFFLINE on the PDV (sale, sale_item,
-- sale_payment, stock_movement, inventory_count*, customer_ledger) receive
-- their id from the client (UUID v7) — never DEFAULT gen_random_uuid() —
-- so the backend never remaps an id produced offline.
-- Entities only ever created server-side (store, supplier, category, user,
-- role, permission, acquirer*) use DEFAULT gen_random_uuid().

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- fuzzy name matching for OCR product match

-- ============================================================
-- Multi-tenant root (store_id is on every table from day one —
-- Fase 4 commercialization reuses this, it is not bolted on later)
-- ============================================================

CREATE TABLE store (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  document    text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- People, auth, audit
-- ============================================================

CREATE TABLE role (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id    uuid NOT NULL REFERENCES store(id),
  name        text NOT NULL,
  UNIQUE (store_id, name)
);

CREATE TABLE permission (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE  -- e.g. 'sale.create', 'financial.view'
);

CREATE TABLE role_permission (
  role_id       uuid NOT NULL REFERENCES role(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permission(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE app_user (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES store(id),
  name          text NOT NULL,
  login         text NOT NULL,
  password_hash text NOT NULL,
  pin_hash      text,              -- quick PIN login at the PDV
  role_id       uuid NOT NULL REFERENCES role(id),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, login)
);

CREATE TABLE terminal (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES store(id),
  label         text NOT NULL,
  app_version   text,
  last_sync_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id            bigserial PRIMARY KEY,
  store_id      uuid NOT NULL REFERENCES store(id),
  user_id       uuid REFERENCES app_user(id),
  terminal_id   uuid REFERENCES terminal(id),
  entity_type   text NOT NULL,
  entity_id     uuid NOT NULL,
  action        text NOT NULL,       -- create|update|delete|sync_conflict_resolved
  before_json   jsonb,
  after_json    jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_log_entity ON audit_log (entity_type, entity_id);

-- ============================================================
-- Catalog
-- ============================================================

CREATE TABLE product_category (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id    uuid NOT NULL REFERENCES store(id),
  name        text NOT NULL,
  parent_id   uuid REFERENCES product_category(id)
);

CREATE TABLE product (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id           uuid NOT NULL REFERENCES store(id),
  sku                text,
  name               text NOT NULL,
  category_id        uuid REFERENCES product_category(id),
  unit               text NOT NULL DEFAULT 'un',
  cost_last          numeric(14,4) NOT NULL DEFAULT 0,
  cost_avg           numeric(14,4) NOT NULL DEFAULT 0,
  price_sale         numeric(14,4) NOT NULL DEFAULT 0,
  stock_qty_cached   numeric(14,4) NOT NULL DEFAULT 0, -- projection only, see stock_movement
  stock_min          numeric(14,4) NOT NULL DEFAULT 0,
  is_combo           boolean NOT NULL DEFAULT false,
  active             boolean NOT NULL DEFAULT true,
  version            integer NOT NULL DEFAULT 1,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz
);
CREATE INDEX idx_product_store ON product (store_id);
CREATE INDEX idx_product_name_trgm ON product USING gin (name gin_trgm_ops);

CREATE TABLE product_barcode (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid NOT NULL REFERENCES product(id) ON DELETE CASCADE,
  barcode     text NOT NULL,
  is_primary  boolean NOT NULL DEFAULT false,
  UNIQUE (barcode)
);
CREATE INDEX idx_product_barcode_product ON product_barcode (product_id);

-- combo_id.is_combo = true; component is a regular product.
CREATE TABLE combo_item (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  combo_product_id     uuid NOT NULL REFERENCES product(id) ON DELETE CASCADE,
  component_product_id uuid NOT NULL REFERENCES product(id),
  quantity              numeric(14,4) NOT NULL CHECK (quantity > 0),
  UNIQUE (combo_product_id, component_product_id)
);

-- ============================================================
-- Suppliers & purchases
-- ============================================================

CREATE TABLE supplier (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id               uuid NOT NULL REFERENCES store(id),
  name                   text NOT NULL,
  document               text,
  phone                  text,
  default_payment_terms  text
);

-- Learned mapping "this supplier's raw receipt text" -> "this catalog product",
-- grown incrementally every time a human confirms an OCR match (see §3 of plan).
CREATE TABLE supplier_product_alias (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id       uuid NOT NULL REFERENCES supplier(id),
  raw_description   text NOT NULL,
  product_id        uuid NOT NULL REFERENCES product(id),
  UNIQUE (supplier_id, raw_description)
);

CREATE TABLE purchase (
  id             uuid PRIMARY KEY, -- client-generated when source = ocr_photo captured offline-capable device; otherwise app-generated
  store_id       uuid NOT NULL REFERENCES store(id),
  supplier_id    uuid REFERENCES supplier(id),
  purchase_date  date NOT NULL DEFAULT now(),
  invoice_number text,
  total_value    numeric(14,2),
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed')),
  source         text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ocr_photo')),
  image_url      text,
  created_by     uuid REFERENCES app_user(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE purchase_item (
  id                uuid PRIMARY KEY,
  purchase_id       uuid NOT NULL REFERENCES purchase(id) ON DELETE CASCADE,
  product_id        uuid REFERENCES product(id), -- null until OCR match is confirmed
  raw_description   text,
  quantity          numeric(14,4) NOT NULL,
  unit_cost         numeric(14,4) NOT NULL,
  total_cost        numeric(14,4) NOT NULL,
  match_confidence  numeric(5,4) -- 0..1, from the OCR matching step
);

-- ============================================================
-- Stock — append-only ledger (never update/delete a row)
-- ============================================================

CREATE TABLE stock_movement (
  id              uuid PRIMARY KEY, -- client-generated
  store_id        uuid NOT NULL REFERENCES store(id),
  product_id      uuid NOT NULL REFERENCES product(id),
  terminal_id     uuid REFERENCES terminal(id),
  type            text NOT NULL CHECK (type IN (
                    'SALE_OUT', 'PURCHASE_IN', 'COMBO_COMPONENT_OUT',
                    'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'INVENTORY_ADJUST', 'LOSS'
                  )),
  quantity        numeric(14,4) NOT NULL, -- signed delta
  reference_type  text,  -- 'sale' | 'purchase' | 'inventory_count' | ...
  reference_id    uuid,
  reason          text,
  created_at_client timestamptz NOT NULL,
  received_at_server timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_stock_movement_product ON stock_movement (product_id);
CREATE INDEX idx_stock_movement_reference ON stock_movement (reference_type, reference_id);

CREATE TABLE inventory_count (
  id           uuid PRIMARY KEY, -- client-generated
  store_id     uuid NOT NULL REFERENCES store(id),
  started_at   timestamptz NOT NULL,
  finished_at  timestamptz,
  user_id      uuid REFERENCES app_user(id),
  terminal_id  uuid REFERENCES terminal(id),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'finished', 'cancelled'))
);

CREATE TABLE inventory_count_item (
  id                     uuid PRIMARY KEY,
  inventory_count_id     uuid NOT NULL REFERENCES inventory_count(id) ON DELETE CASCADE,
  product_id             uuid NOT NULL REFERENCES product(id),
  counted_qty            numeric(14,4) NOT NULL,
  system_qty_snapshot    numeric(14,4) NOT NULL
);

-- ============================================================
-- Sales
-- ============================================================

CREATE TABLE acquirer (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES store(id),
  name    text NOT NULL
);

CREATE TABLE acquirer_fee_rule (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acquirer_id     uuid NOT NULL REFERENCES acquirer(id),
  payment_method  text NOT NULL, -- debit|credit_1x|credit_installments|pix
  fee_percent     numeric(6,4) NOT NULL,
  valid_from      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sale (
  id           uuid PRIMARY KEY, -- client-generated
  store_id     uuid NOT NULL REFERENCES store(id),
  terminal_id  uuid NOT NULL REFERENCES terminal(id),
  employee_id  uuid REFERENCES app_user(id),
  customer_id  uuid, -- FK added after customer table below
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'cancelled')),
  type         text NOT NULL DEFAULT 'avulsa' CHECK (type IN ('avulsa', 'comanda')),
  tab_label    text, -- e.g. customer/table name shown on an open comanda
  opened_at    timestamptz NOT NULL,
  closed_at    timestamptz
);

CREATE TABLE sale_item (
  id                 uuid PRIMARY KEY, -- client-generated
  sale_id            uuid NOT NULL REFERENCES sale(id) ON DELETE CASCADE,
  product_id         uuid NOT NULL REFERENCES product(id),
  quantity           numeric(14,4) NOT NULL,
  unit_price         numeric(14,4) NOT NULL,
  discount           numeric(14,4) NOT NULL DEFAULT 0,
  cost_at_sale_time  numeric(14,4) NOT NULL, -- snapshot of cost_avg — required for correct historical margin
  total              numeric(14,4) NOT NULL
);

CREATE TABLE sale_payment (
  id                     uuid PRIMARY KEY, -- client-generated
  sale_id                uuid NOT NULL REFERENCES sale(id) ON DELETE CASCADE,
  method                 text NOT NULL CHECK (method IN ('cash', 'debit', 'credit', 'pix', 'on_account')),
  amount                 numeric(14,4) NOT NULL,
  acquirer_id            uuid REFERENCES acquirer(id),
  installments           integer,
  gross_amount           numeric(14,4),
  fee_percent_snapshot   numeric(6,4), -- snapshot — fee rules change over time
  net_amount             numeric(14,4)
);

-- ============================================================
-- Customers (fiado / tab balance) — ledger, same pattern as stock
-- ============================================================

CREATE TABLE customer (
  id             uuid PRIMARY KEY, -- client-generated (can be created at the PDV)
  store_id       uuid NOT NULL REFERENCES store(id),
  name           text NOT NULL,
  document       text,
  phone          text,
  credit_limit   numeric(14,2),
  balance_cached numeric(14,2) NOT NULL DEFAULT 0 -- projection, see customer_ledger
);

ALTER TABLE sale ADD CONSTRAINT fk_sale_customer FOREIGN KEY (customer_id) REFERENCES customer(id);

CREATE TABLE customer_ledger (
  id           uuid PRIMARY KEY, -- client-generated
  customer_id  uuid NOT NULL REFERENCES customer(id),
  type         text NOT NULL CHECK (type IN ('charge', 'payment')),
  amount       numeric(14,2) NOT NULL,
  reference_sale_id uuid REFERENCES sale(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- Financial
-- ============================================================

CREATE TABLE account_payable_receivable (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id           uuid NOT NULL REFERENCES store(id),
  type               text NOT NULL CHECK (type IN ('payable', 'receivable')),
  counterparty_type  text NOT NULL CHECK (counterparty_type IN ('supplier', 'customer', 'acquirer', 'other')),
  counterparty_id    uuid,
  due_date           date NOT NULL,
  amount             numeric(14,2) NOT NULL,
  paid_amount        numeric(14,2) NOT NULL DEFAULT 0,
  status             text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partially_paid', 'paid', 'overdue')),
  origin_reference   text, -- e.g. 'purchase:<id>', 'sale_payment:<id>'
  dre_category       text NOT NULL, -- feeds the DRE: revenue | cogs | fixed_expense | variable_expense | acquirer_fee ...
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_apr_due_date ON account_payable_receivable (store_id, due_date, status);

CREATE TABLE financial_transaction (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES account_payable_receivable(id) ON DELETE CASCADE,
  amount      numeric(14,2) NOT NULL,
  paid_at     timestamptz NOT NULL DEFAULT now(),
  method      text
);

-- ============================================================
-- Sync bookkeeping (server side)
-- ============================================================

CREATE TABLE sync_processed_event (
  idempotency_key  text NOT NULL,
  terminal_id      uuid NOT NULL REFERENCES terminal(id),
  processed_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (terminal_id, idempotency_key)
);

CREATE TABLE sync_cursor (
  terminal_id  uuid PRIMARY KEY REFERENCES terminal(id),
  last_pulled_at timestamptz
);
