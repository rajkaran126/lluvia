"""Phase 7 billing request/response models (spec §29)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Interval = Literal["month", "year"]


class SubscriptionInfo(BaseModel):
    id: uuid.UUID
    plan: Literal["free", "plus"]
    status: Literal["active", "trialing", "past_due", "grace", "cancelled", "expired"]
    provider: Literal["none", "razorpay", "google_play", "app_store", "dev"]
    provider_label: str
    interval: Literal["none", "month", "year"]
    current_period_end: datetime | None
    cancel_at_period_end: bool
    grace_until: datetime | None
    simulated: bool
    # Where the person manages it: "web" (cancel here), "google_play" / "app_store" (in the store).
    managed_in: Literal["web", "google_play", "app_store", "none"]


class UsageLine(BaseModel):
    key: str
    label: str
    used: int
    limit: int
    period: Literal["month", "total"]
    unit: Literal["count", "bytes"] = "count"


class CheckoutOptions(BaseModel):
    razorpay: bool
    dev_simulation: bool
    google_play: bool
    app_store: bool


class BillingStatusOut(BaseModel):
    plan: Literal["free", "plus"]
    plan_name: str
    subscription: SubscriptionInfo | None
    prices: dict[str, int]
    checkout: CheckoutOptions
    usage: list[UsageLine]
    over_limit: list[str]
    granted: list[str]
    grace_days: int
    store_products: dict[str, str]
    account_token: str


class CheckoutIn(BaseModel):
    interval: Interval


class RazorpayCheckout(BaseModel):
    key_id: str
    subscription_id: str
    name: str
    description: str


class CheckoutOut(BaseModel):
    checkout_id: uuid.UUID
    provider: Literal["razorpay", "dev"]
    simulated: bool
    amount_paise: int
    interval: Interval
    razorpay: RazorpayCheckout | None = None


class RazorpayVerifyIn(BaseModel):
    checkout_id: uuid.UUID
    razorpay_payment_id: str = Field(max_length=100)
    razorpay_subscription_id: str = Field(max_length=100)
    razorpay_signature: str = Field(max_length=200)


class DevCompleteIn(BaseModel):
    checkout_id: uuid.UUID
    outcome: Literal["success", "failure"] = "success"


class DevEventIn(BaseModel):
    event: Literal["renewal", "renewal_failed", "expire"]


class PlayVerifyIn(BaseModel):
    product_id: str = Field(max_length=120)
    purchase_token: str = Field(min_length=10, max_length=2000)


class AppleVerifyIn(BaseModel):
    signed_transaction: str = Field(min_length=20, max_length=20000)


class PaymentOut(BaseModel):
    id: uuid.UUID
    provider: str
    provider_label: str
    amount_paise: int
    currency: str
    status: Literal["captured", "failed", "refunded"]
    description: str
    method: str | None
    failure_reason: str | None
    receipt_number: str | None
    period_start: datetime | None
    period_end: datetime | None
    simulated: bool
    paid_at: datetime


class ReceiptOut(PaymentOut):
    account_name: str
    account_email: str | None
    seller: str
    note: str
