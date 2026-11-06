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
pub struct UserSession {
    pub id: String,
    pub name: String,
    pub role_name: Option<String>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CartItemInput {
    pub product_id: String,
    pub quantity: f64,
    pub unit_price: f64,
    pub discount: f64,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PaymentInput {
    pub method: String, // cash | debit | credit | pix | on_account
    pub amount: f64,
    pub acquirer_id: Option<String>,
    pub installments: Option<i64>,
    pub gross_amount: Option<f64>,
    pub fee_percent_snapshot: Option<f64>,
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
