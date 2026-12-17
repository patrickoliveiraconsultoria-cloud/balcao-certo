-- PDV local SQLite schema (offline-first).
-- Mirrors the subset of infra/migrations/001_init_schema.sql that the
-- cash register terminal needs to operate fully disconnected. Entities
-- here use TEXT ids (UUID v7 generated in Rust) — never AUTOINCREMENT —
-- so they merge into Postgres on sync without remapping.
-- Run in WAL mode (see db/mod.rs) so the sync worker thread never blocks
-- the sale UI thread.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ============================================================
-- Catalog (read-mostly cache, pulled from the server — see sync/pull)
-- ============================================================

CREATE TABLE IF NOT EXISTS product (
  id                 TEXT PRIMARY KEY,
  sku                TEXT,
  name               TEXT NOT NULL,
  category_id        TEXT,
  unit               TEXT NOT NULL DEFAULT 'un',
  cost_last          REAL NOT NULL DEFAULT 0,
  cost_avg           REAL NOT NULL DEFAULT 0,
  price_sale         REAL NOT NULL DEFAULT 0,
  stock_min          REAL NOT NULL DEFAULT 0,
  is_combo           INTEGER NOT NULL DEFAULT 0,
  active             INTEGER NOT NULL DEFAULT 1,
  version            INTEGER NOT NULL DEFAULT 1,
  updated_at         TEXT NOT NULL,
  deleted_at         TEXT
);

CREATE TABLE IF NOT EXISTS product_barcode (
  id          TEXT PRIMARY KEY,
  product_id  TEXT NOT NULL REFERENCES product(id),
  barcode     TEXT NOT NULL,
  is_primary  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_product_barcode_barcode ON product_barcode (barcode);

-- Promoção: snapshot completo das promoções ativas (ver sync/outbox_worker.rs
-- pull_catalog) — a busca de produto (commands/catalog.rs) já devolve o
-- preço com desconto aplicado quando há uma promoção vigente agora.
CREATE TABLE IF NOT EXISTS promotion (
  id             TEXT PRIMARY KEY,
  product_id     TEXT NOT NULL REFERENCES product(id),
  discount_type  TEXT NOT NULL, -- percent | fixed_amount
  discount_value REAL NOT NULL,
  starts_at      TEXT NOT NULL,
  ends_at        TEXT
);

CREATE TABLE IF NOT EXISTS combo_item (
  id                     TEXT PRIMARY KEY,
  combo_product_id      TEXT NOT NULL REFERENCES product(id),
  component_product_id  TEXT NOT NULL REFERENCES product(id),
  quantity               REAL NOT NULL
);

-- Copão/combo com escolha (sabor do gelo...): snapshot do servidor.
CREATE TABLE IF NOT EXISTS combo_choice_group (
  id                TEXT PRIMARY KEY,
  combo_product_id  TEXT NOT NULL,
  name              TEXT NOT NULL,
  picks             INTEGER NOT NULL,
  sort              INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS combo_choice_option (
  group_id    TEXT NOT NULL,
  product_id  TEXT NOT NULL,
  quantity    REAL NOT NULL,
  sort        INTEGER NOT NULL DEFAULT 0,
  price_delta REAL NOT NULL DEFAULT 0
);

-- ============================================================
-- Stock — append-only ledger, same rule as the server: stock on hand is
-- always SUM(quantity), never a mutable counter (see packages/domain-logic/src/stock.ts)
-- ============================================================

CREATE TABLE IF NOT EXISTS stock_movement (
  id                  TEXT PRIMARY KEY,
  product_id          TEXT NOT NULL REFERENCES product(id),
  type                TEXT NOT NULL,
  quantity            REAL NOT NULL,
  reference_type      TEXT,
  reference_id        TEXT,
  reason              TEXT,
  created_at_client   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stock_movement_product ON stock_movement (product_id);

CREATE TABLE IF NOT EXISTS inventory_count (
  id           TEXT PRIMARY KEY,
  started_at   TEXT NOT NULL,
  finished_at  TEXT,
  user_id      TEXT,
  status       TEXT NOT NULL DEFAULT 'open'
);

CREATE TABLE IF NOT EXISTS inventory_count_item (
  id                   TEXT PRIMARY KEY,
  inventory_count_id   TEXT NOT NULL REFERENCES inventory_count(id),
  product_id           TEXT NOT NULL REFERENCES product(id),
  counted_qty          REAL NOT NULL,
  system_qty_snapshot  REAL NOT NULL
);

-- ============================================================
-- Sales
-- ============================================================

CREATE TABLE IF NOT EXISTS sale (
  id           TEXT PRIMARY KEY,
  employee_id  TEXT,
  customer_id  TEXT,
  status       TEXT NOT NULL DEFAULT 'open',
  type         TEXT NOT NULL DEFAULT 'avulsa',
  tab_label    TEXT,
  opened_at    TEXT NOT NULL,
  closed_at    TEXT
);

CREATE TABLE IF NOT EXISTS sale_item (
  id                 TEXT PRIMARY KEY,
  sale_id            TEXT NOT NULL REFERENCES sale(id),
  product_id         TEXT NOT NULL REFERENCES product(id),
  quantity           REAL NOT NULL,
  unit_price         REAL NOT NULL,
  discount           REAL NOT NULL DEFAULT 0,
  cost_at_sale_time  REAL NOT NULL,
  total              REAL NOT NULL,
  choices            TEXT,
  choices_label      TEXT
);

CREATE TABLE IF NOT EXISTS sale_payment (
  id                    TEXT PRIMARY KEY,
  sale_id               TEXT NOT NULL REFERENCES sale(id),
  method                TEXT NOT NULL,
  amount                REAL NOT NULL,
  acquirer_id           TEXT,
  card_brand            TEXT, -- visa|mastercard|elo|amex|hipercard|outra — só débito/crédito
  installments          INTEGER,
  gross_amount          REAL,
  fee_percent_snapshot  REAL,
  net_amount            REAL
);

-- Contas financeiras do painel (cofre, banco, dinheiro com o dono) — snapshot
-- do sync, oferecidas como destino/origem na troca de turno, aporte e retirada.
CREATE TABLE IF NOT EXISTS money_account (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  kind  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS acquirer (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS acquirer_fee_rule (
  id              TEXT PRIMARY KEY,
  acquirer_id     TEXT NOT NULL REFERENCES acquirer(id),
  payment_method  TEXT NOT NULL,
  card_brand      TEXT, -- visa|mastercard|elo|... — nulo pra pix
  fee_percent     REAL NOT NULL,
  valid_from      TEXT NOT NULL
);

-- ============================================================
-- Fechamento de caixa — reconciliação local deste terminal. Compara o
-- esperado (soma de sale_payment por forma/bandeira desde o último
-- fechamento) com o que o caixa contou de verdade, guardando a diferença
-- por linha pra apontar exatamente onde "não bateu".
-- ============================================================

-- Abertura de caixa (início do turno): valor em dinheiro na gaveta antes
-- da primeira venda. Turno aberto = abertura sem fechamento apontando pra
-- ela (cash_closing.opening_id). O valor entra no esperado da linha
-- "cash" do fechamento — ver expected_lines em commands/cash_closing.rs.
-- suggested_amount = dinheiro contado no fechamento anterior (o que o
-- sistema sugeriu), guardado pra comparar com o que foi de fato aberto.
CREATE TABLE IF NOT EXISTS cash_opening (
  id                TEXT PRIMARY KEY,
  employee_id       TEXT,
  amount            REAL NOT NULL,
  suggested_amount  REAL,
  opened_at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cash_closing (
  id            TEXT PRIMARY KEY,
  period_start  TEXT NOT NULL,
  period_end    TEXT NOT NULL,
  employee_id   TEXT,
  created_at    TEXT NOT NULL,
  opening_id    TEXT REFERENCES cash_opening(id),
  note          TEXT -- justificativa, obrigatória quando há diferença
);

CREATE TABLE IF NOT EXISTS cash_closing_line (
  id               TEXT PRIMARY KEY,
  cash_closing_id  TEXT NOT NULL REFERENCES cash_closing(id),
  method           TEXT NOT NULL,
  card_brand       TEXT,
  expected_amount  REAL NOT NULL,
  counted_amount   REAL NOT NULL,
  difference       REAL NOT NULL
);

-- Aporte (dinheiro colocado no caixa) e retirada (sangria) — entram no
-- esperado da linha "cash" do fechamento (ver expected_lines em
-- commands/cash_closing.rs). Uma retirada com descrição já cria a despesa
-- correspondente sozinha quando sincroniza (ver sync.service.ts no backend).
CREATE TABLE IF NOT EXISTS cash_movement (
  id            TEXT PRIMARY KEY,
  employee_id   TEXT,
  type          TEXT NOT NULL, -- deposit | withdrawal
  amount        REAL NOT NULL,
  description   TEXT,
  created_at    TEXT NOT NULL
);

-- ============================================================
-- Customers (fiado) — same ledger pattern as stock
-- ============================================================

CREATE TABLE IF NOT EXISTS customer (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  document           TEXT,
  phone              TEXT,
  credit_limit       REAL,
  balance_cached     REAL NOT NULL DEFAULT 0,
  employee_user_id   TEXT -- quando não nulo, esse cliente é um funcionário (vale de produto)
);

CREATE TABLE IF NOT EXISTS customer_ledger (
  id                 TEXT PRIMARY KEY,
  customer_id        TEXT NOT NULL REFERENCES customer(id),
  type               TEXT NOT NULL,
  amount             REAL NOT NULL,
  reference_sale_id  TEXT,
  created_at         TEXT NOT NULL
);

-- ============================================================
-- Auth cache (pulled from server so login/PIN work offline)
-- ============================================================

CREATE TABLE IF NOT EXISTS app_user (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  login          TEXT,
  password_hash  TEXT,
  pin_hash       TEXT,
  role_name      TEXT,
  active         INTEGER NOT NULL DEFAULT 1
);

-- ============================================================
-- Sync bookkeeping (local side)
-- ============================================================

-- Outbox pattern: every domain write above is paired, in the same SQLite
-- transaction, with a row here. A background worker drains this table to
-- POST /sync/push with backoff, and only marks a row 'synced' on ack.
CREATE TABLE IF NOT EXISTS outbox_event (
  id               TEXT PRIMARY KEY,
  aggregate_type   TEXT NOT NULL,
  aggregate_id     TEXT NOT NULL,
  payload_json     TEXT NOT NULL,
  idempotency_key  TEXT NOT NULL UNIQUE,
  sync_status      TEXT NOT NULL DEFAULT 'pending', -- pending | synced | error
  retry_count      INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbox_status ON outbox_event (sync_status);

CREATE TABLE IF NOT EXISTS sync_cursor (
  id              INTEGER PRIMARY KEY CHECK (id = 1), -- single row
  last_pulled_at  TEXT
);

CREATE TABLE IF NOT EXISTS terminal_config (
  id            INTEGER PRIMARY KEY CHECK (id = 1), -- single row
  terminal_id   TEXT,
  api_key       TEXT, -- issued once by POST /terminals — see TerminalAuthGuard on the backend
  label         TEXT,
  backend_url   TEXT
);
