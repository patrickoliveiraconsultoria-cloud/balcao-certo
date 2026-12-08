use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Product {
    pub id: String,
    pub sku: Option<String>,
    pub name: String,
    pub unit: String,
    pub cost_avg: f64,
    pub price_sale: f64,
    pub is_combo: bool,
    pub stock_qty: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CustomerSummary {
    pub id: String,
    pub name: String,
    pub balance_cached: f64,
    pub employee_user_id: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UserSession {
    pub id: String,
    pub name: String,
    pub role_name: Option<String>,
    /// Entrou com senha provisória: o caixa pede pra criar a própria senha.
    pub must_change_password: bool,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CartItemInput {
    pub product_id: String,
    pub quantity: f64,
    pub unit_price: f64,
    pub discount: f64,
    /// Copão/combo: o que foi escolhido e quanto sai de cada um por combo.
    #[serde(default)]
    pub choices: Option<Vec<ComboChoice>>,
    #[serde(default)]
    pub choices_label: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ComboChoice {
    pub product_id: String,
    #[serde(default)]
    pub name: Option<String>,
    pub qty: f64,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PaymentInput {
    pub method: String, // cash | debit | credit | pix | on_account
    pub amount: f64,
    // #[serde(default)] matters here: the frontend omits these keys entirely
    // for a plain cash/pix payment (TS optional props aren't sent as null) —
    // without `default`, serde requires the key to be *present* even for an
    // Option field, and every finalize_sale call without a card would fail
    // to deserialize with "missing field".
    #[serde(default)]
    pub acquirer_id: Option<String>,
    #[serde(default)]
    pub card_brand: Option<String>, // visa | mastercard | elo | amex | hipercard | outra
    #[serde(default)]
    pub installments: Option<i64>,
    #[serde(default)]
    pub gross_amount: Option<f64>,
    #[serde(default)]
    pub fee_percent_snapshot: Option<f64>,
    #[serde(default)]
    pub net_amount: Option<f64>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CreateSaleRequest {
    pub employee_id: Option<String>,
    pub customer_id: Option<String>,
    #[serde(rename = "type")]
    pub sale_type: String, // avulsa | comanda
    pub tab_label: Option<String>,
    pub items: Vec<CartItemInput>,
    pub payments: Vec<PaymentInput>,
    /// true closes the sale now (payment taken); false keeps it open (comanda in progress).
    pub close_now: bool,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SaleSummary {
    pub sale_id: String,
    pub total: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TodaySummary {
    pub total: f64,
    pub sales_count: i64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CashLine {
    pub method: String,
    pub card_brand: Option<String>,
    pub expected_amount: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CashSummary {
    pub period_start: String,
    pub period_end: String,
    pub lines: Vec<CashLine>,
    /// Troco inicial do turno aberto (já somado na linha "cash"); 0 se não há abertura.
    pub opening_amount: f64,
    /// Como o esperado em dinheiro foi composto (troco + vendas + aportes − retiradas).
    pub cash_breakdown: CashBreakdown,
    /// Aportes/retiradas do turno, um por um, pro atendente conferir.
    pub movements: Vec<CashMovementRow>,
    /// Fiado lançado no turno — fora da conferência (não é dinheiro na gaveta).
    pub on_account_total: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CashBreakdown {
    pub opening: f64,
    pub cash_sales: f64,
    pub deposits: f64,
    pub withdrawals: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CashMovementRow {
    #[serde(rename = "type")]
    pub movement_type: String,
    pub amount: f64,
    pub description: Option<String>,
    pub created_at: String,
    pub employee_name: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CashOpening {
    pub id: String,
    pub employee_id: Option<String>,
    pub employee_name: Option<String>,
    pub amount: f64,
    pub opened_at: String,
}

/// Estado do caixa pro PDV decidir se libera a venda ou pede abertura.
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CashSessionState {
    pub open: Option<CashOpening>,
    /// Dinheiro contado no último fechamento — sugestão pra próxima abertura.
    pub suggested_amount: Option<f64>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpenRegisterInput {
    #[serde(default)]
    pub employee_id: Option<String>,
    pub amount: f64,
    /// Conta pra onde foi (ou de onde veio) a diferença em relação ao fechamento anterior.
    #[serde(default)]
    pub handover_account_id: Option<String>,
}

/// Conta financeira (cofre, banco, dinheiro com o dono) vinda do painel pelo sync.
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MoneyAccountOption {
    pub id: String,
    pub name: String,
    pub kind: String,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CountedLineInput {
    pub method: String,
    #[serde(default)]
    pub card_brand: Option<String>,
    pub counted_amount: f64,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CloseRegisterInput {
    #[serde(default)]
    pub employee_id: Option<String>,
    pub lines: Vec<CountedLineInput>,
    /// Justificativa — obrigatória quando alguma linha tem diferença.
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CashClosingLineResult {
    pub method: String,
    pub card_brand: Option<String>,
    pub expected_amount: f64,
    pub counted_amount: f64,
    pub difference: f64, // counted - expected: positivo = sobra, negativo = falta
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CloseRegisterResult {
    pub id: String,
    pub period_start: String,
    pub period_end: String,
    pub lines: Vec<CashClosingLineResult>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CreateCashMovementInput {
    #[serde(default)]
    pub employee_id: Option<String>,
    #[serde(rename = "type")]
    pub movement_type: String, // deposit | withdrawal
    pub amount: f64,
    #[serde(default)]
    pub description: Option<String>,
    /// Conta do outro lado (de onde veio o aporte / pra onde foi a retirada); None = dono.
    #[serde(default)]
    pub counterpart_account_id: Option<String>,
    /// Retirada: "expense" (pagar despesa) ou "transfer" (entregar a outra conta).
    #[serde(default)]
    pub purpose: Option<String>,
}
