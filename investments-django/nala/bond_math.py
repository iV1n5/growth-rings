"""
Buy-and-hold bond projection — the single source of truth for the net-yield
math shared by BondPerformanceView (the user's real purchases) and the bond
screener (hypothetical purchases of market bonds at today's price).

Pure function, no DB access: every input is passed in explicitly so the same
formula can run on a stored BondPurchase or on data synced from the market.
"""

from decimal import Decimal

ZERO = Decimal("0")
HUNDRED = Decimal("100")


def project_bond_purchase(
    *,
    purchase_date,
    maturity_date,
    purchase_price,
    nominal,
    accrued,
    commission,
    coupons_gross,
    tax_rate,
    issue_date,
    issue_price,
    redemption_price,
):
    """Project a bond purchase held to maturity.

    Prices are in % of nominal; amounts in the bond's currency.
    `coupons_gross` is the sum of every gross coupon paid after purchase_date
    through maturity (the caller projects it: BondPurchase.remaining_coupons()
    for stored purchases, the source's cash flows for market bonds).

    Numbers are projections to maturity:
      total_invested         = total cash you put in at purchase (clean +
                               accrued + commission)
      interest_value_gross   = (sum of remaining coupons gross) +
                               (redemption value − cash_paid_clean) −
                               accrued − commission
                             = pre-tax profit you'd realize at maturity
      tax_value              = tax_rate × max(0, sum_coupons − accrued) +
                               tax_rate × max(0, disaggio) +
                               tax_rate × max(0, capital_gain − commission)
      interest_value_net     = interest_value_gross − tax_value
      yearly_return_net      = CAGR of the final net value over the net cost
                               base, coupons NOT reinvested
    """
    accrued = accrued or ZERO
    commission = commission or ZERO

    cash_paid_clean = nominal * purchase_price / HUNDRED
    total_invested = cash_paid_clean + accrued + commission
    redemption_value = nominal * redemption_price / HUNDRED
    capital_gain = redemption_value - cash_paid_clean

    # Italian fiscal model: accrued offsets the first coupon's taxable amount.
    taxable_coupons = max(ZERO, coupons_gross - accrued)
    tax_on_coupons = taxable_coupons * tax_rate

    # Italian fiscal split for the gain on the principal:
    #   "disaggio di emissione" (= redemption_price − issue_price)
    #   accrues linearly issue_date → maturity_date and is taxed as
    #   coupon-like income for the buyer over their holding period.
    #   The residual gain = fiscal_value_at_purchase − purchase_price
    #   is the "pure" capital gain (or loss, if negative — losses
    #   produce no tax).
    # If issue_date is missing or issue_price == redemption_price we
    # fall back to the simple model (all gain treated as capital).
    buyer_disaggio = ZERO
    full_disaggio = ZERO  # total issue discount over the life
    pure_capital_gain = capital_gain
    if issue_date is not None and issue_price != redemption_price:
        full_disaggio = (redemption_price - issue_price) * nominal / HUNDRED
        life_days = (maturity_date - issue_date).days
        buyer_days = (maturity_date - purchase_date).days
        if life_days > 0 and buyer_days > 0:
            fiscal_value = issue_price + (redemption_price - issue_price) * Decimal(
                life_days - buyer_days
            ) / Decimal(life_days)
            buyer_disaggio = (redemption_price - fiscal_value) * nominal / HUNDRED
            pure_capital_gain = (fiscal_value - purchase_price) * nominal / HUNDRED

    # The commission is part of the fiscal cost ("costo aumentato degli oneri
    # inerenti", art. 68 c.6 TUIR — the bank's prezzo medio di carico includes
    # it), so it lowers the taxable capital gain. It doesn't touch the
    # disaggio, which comes from the issue price alone.
    pure_capital_gain -= commission

    tax_on_disaggio = max(ZERO, buyer_disaggio) * tax_rate
    tax_on_capital = max(ZERO, pure_capital_gain) * tax_rate
    tax_value = tax_on_coupons + tax_on_disaggio + tax_on_capital

    # The issue discount ("disaggio di emissione") is taxed as interest:
    # the whole discount's tax is debited at maturity ("addebito"), while
    # the slice that accrued before purchase is credited at purchase
    # ("credito"). They net to tax_on_disaggio.
    disaggio_debit = max(ZERO, full_disaggio) * tax_rate
    disaggio_credit = disaggio_debit - tax_on_disaggio

    # Display decomposition of the taxes:
    #   tax_interest_gross = full coupon tax (pre-accrued-offset) +
    #                        capital-gain tax. The disaggio is shown via
    #                        its own debit/credit columns, not here.
    #   accrued_tax_credit = coupon accrued rebate ("storno rateo").
    # Net tax: tax_value == tax_interest_gross + disaggio_debit
    #                       − accrued_tax_credit − disaggio_credit.
    gross_coupon_tax = coupons_gross * tax_rate
    accrued_tax_credit = gross_coupon_tax - tax_on_coupons
    tax_interest_gross = gross_coupon_tax + tax_on_capital

    # Net cash profit at maturity (vs. total_invested).
    interest_value_gross = coupons_gross + redemption_value - total_invested
    interest_value_net = interest_value_gross - tax_value
    total_value_gross = total_invested + interest_value_gross

    # Net measures use the cash actually withdrawn at purchase, net of
    # the accrued tax rebate: invested + accrued − credit (the Italian
    # "controvalore di regolamento"). Net € (final value) is that base
    # grown by the net profit — identically nominal + coupons − gross
    # tax − fee.
    net_cost_base = cash_paid_clean + accrued - accrued_tax_credit
    total_value_net = net_cost_base + interest_value_net

    interest_pct_gross = (
        (interest_value_gross / total_invested * 100) if total_invested > 0 else ZERO
    )
    interest_pct_net = (
        (interest_value_net / net_cost_base * 100) if net_cost_base > 0 else ZERO
    )

    # CAGR — annualized return assuming no reinvestment of coupons.
    # Formula: (final_value / initial)^(1/years) − 1.
    hold_days = (maturity_date - purchase_date).days
    years = hold_days / 365.25 if hold_days > 0 else 0.0
    yearly_return_gross = 0.0
    yearly_return_net = 0.0
    if years > 0 and total_invested > 0 and net_cost_base > 0:
        ratio_g = 1 + float(interest_value_gross) / float(total_invested)
        ratio_n = 1 + float(interest_value_net) / float(net_cost_base)
        if ratio_g > 0:
            yearly_return_gross = (ratio_g ** (1 / years) - 1) * 100
        if ratio_n > 0:
            yearly_return_net = (ratio_n ** (1 / years) - 1) * 100

    return {
        "cash_paid_clean": cash_paid_clean,
        "accrued": accrued,
        "commission": commission,
        "total_invested": total_invested,
        "redemption_value": redemption_value,
        "capital_gain": capital_gain,
        "tax_on_coupons": tax_on_coupons,
        "buyer_disaggio": buyer_disaggio,
        "full_disaggio": full_disaggio,
        "pure_capital_gain": pure_capital_gain,
        "tax_on_disaggio": tax_on_disaggio,
        "tax_on_capital": tax_on_capital,
        "tax_value": tax_value,
        "disaggio_debit": disaggio_debit,
        "disaggio_credit": disaggio_credit,
        "accrued_tax_credit": accrued_tax_credit,
        "tax_interest_gross": tax_interest_gross,
        "interest_value_gross": interest_value_gross,
        "interest_value_net": interest_value_net,
        "total_value_gross": total_value_gross,
        "net_cost_base": net_cost_base,
        "total_value_net": total_value_net,
        "interest_pct_gross": interest_pct_gross,
        "interest_pct_net": interest_pct_net,
        "years": years,
        "yearly_return_gross": yearly_return_gross,
        "yearly_return_net": yearly_return_net,
    }
