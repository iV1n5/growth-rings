import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Modal,
  Descriptions,
  InputNumber,
  Typography,
  Tag,
  Button,
  Spin,
  Alert,
  Tooltip,
} from "antd";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import PlaylistAddIcon from "@mui/icons-material/PlaylistAdd";
import PlaylistAddCheckIcon from "@mui/icons-material/PlaylistAddCheck";
import axiosService from "../../helpers/axios";
import {
  formatNumber,
  formatDate,
  currencySymbol,
  CountryName,
  IssuerTypeTag,
  CouponTypeTag,
  VolumeBars,
  ISSUER_TYPES,
  MARKET_LABELS,
} from "./marketBondUi";

const { Text, Title } = Typography;

const DEFAULT_AMOUNT = 10000;

const Section = ({ color, children }) => (
  <Title level={5} style={{ color, marginTop: 20, marginBottom: 8 }}>
    {children}
  </Title>
);

// One headline number of the simulated purchase.
const Tile = ({ label, value, sub, color }) => (
  <div
    style={{
      flex: "1 1 0",
      minWidth: 160,
      padding: "10px 14px",
      background: "#fafafa",
      border: "1px solid #f0f0f0",
      borderRadius: 6,
    }}
  >
    <div style={{ fontSize: 12, color: "#8c8c8c" }}>{label}</div>
    <div style={{ fontSize: 20, fontWeight: 600, color, whiteSpace: "nowrap" }}>{value}</div>
    {sub && <div style={{ fontSize: 12, color: "#8c8c8c" }}>{sub}</div>}
  </div>
);

// Whole numbers with "." thousands, as typed and shown in the amount field.
const groupThousands = (v) =>
  v === undefined || v === null || v === "" ? "" : `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const ungroup = (v) => (v || "").replace(/\./g, "");

export default function MarketBondDetailModal({ isin, onClose, onAddToCatalog, adding }) {
  // The amount is kept from one bond to the next; the price is per bond
  // (null = the market price).
  const [amount, setAmount] = useState(DEFAULT_AMOUNT);
  const [priceInput, setPriceInput] = useState({ isin: null, value: null });
  const price = priceInput.isin === isin ? priceInput.value : null;
  const [result, setResult] = useState({ isin: null, bond: null, error: null });
  const [loading, setLoading] = useState(false);
  const loadedIsin = useRef(null);

  // Fetch on open, and again (debounced) when the amount or price changes.
  useEffect(() => {
    if (!isin) return;
    // While the amount field is empty keep the last result (but still load a
    // newly opened bond, then for the default nominal).
    if (!(amount > 0) && loadedIsin.current === isin) return;
    const params = {};
    if (amount > 0) params.amount = amount;
    if (price > 0) params.price = price;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(
      () => {
        axiosService
          .get(`nala/api/bond-market/${isin}/`, { params })
          .then((res) => {
            if (cancelled) return;
            loadedIsin.current = isin;
            setResult({ isin, bond: res.data, error: null });
          })
          .catch((e) => {
            if (cancelled) return;
            setResult((r) => ({ ...r, isin, error: e?.response?.data?.detail || e.message }));
          })
          .finally(() => !cancelled && setLoading(false));
      },
      loadedIsin.current === isin ? 350 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [isin, amount, price]);

  const bond = result.isin === isin ? result.bond : null;
  const error = result.isin === isin ? result.error : null;
  const p = bond?.projection;
  const buy = bond?.purchase;
  const sym = currencySymbol(bond?.currency);
  const money = (v) => (v == null ? "—" : `${sym} ${formatNumber(v)}`);
  const signedMoney = (v) => (v == null ? "—" : `${v < 0 ? "−" : "+"}${sym} ${formatNumber(Math.abs(v))}`);
  const ratings = bond
    ? [bond.rating_sp, bond.rating_moodys, bond.rating_fitch].filter(Boolean)
    : [];

  const footer = bond && [
    bond.details_url && (
      <Button
        key="source"
        href={bond.details_url}
        target="_blank"
        rel="noopener noreferrer"
        icon={<OpenInNewIcon sx={{ fontSize: 16 }} />}
      >
        simpletoolsforinvestors
      </Button>
    ),
    bond.in_catalog ? (
      <Link key="catalog" to="/bonds/">
        <Button icon={<PlaylistAddCheckIcon sx={{ fontSize: 18, color: "#52c41a" }} />}>
          In your catalog
        </Button>
      </Link>
    ) : (
      <Button
        key="add"
        type="primary"
        loading={adding}
        icon={<PlaylistAddIcon sx={{ fontSize: 18 }} />}
        onClick={async () => {
          if (await onAddToCatalog(bond))
            setResult((r) => ({ ...r, bond: { ...r.bond, in_catalog: true } }));
        }}
      >
        Add to catalog
      </Button>
    ),
  ];

  return (
    <Modal
      open={!!isin}
      onCancel={onClose}
      width={880}
      // Above the screener's chart modal, which opens it from a dot.
      zIndex={1010}
      footer={footer}
      title={
        bond ? (
          <div>
            <div>{bond.name}</div>
            <div style={{ fontWeight: "normal", marginTop: 4, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Text copyable style={{ fontFamily: "monospace", fontSize: 13 }}>
                {bond.isin}
              </Text>
              <CountryName code={bond.country} />
              <IssuerTypeTag type={bond.issuer_type} />
              <CouponTypeTag type={bond.coupon_type} />
              {bond.seniority && bond.seniority !== "Senior" && (
                <Tag color="volcano">{bond.seniority}</Tag>
              )}
            </div>
          </div>
        ) : (
          isin
        )
      }
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      {!bond && !error && (
        <div style={{ textAlign: "center", padding: 48 }}>
          <Spin />
        </div>
      )}
      {bond && (
        <>
          <Section color="#1677ff">Your investment</Section>
          <div style={{ display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 12, color: "#8c8c8c", marginBottom: 4 }}>Amount to invest</div>
              <InputNumber
                value={amount}
                onChange={setAmount}
                min={1}
                step={1000}
                precision={0}
                formatter={groupThousands}
                parser={ungroup}
                prefix={sym}
                style={{ width: 160 }}
              />
            </div>
            <div>
              <div style={{ fontSize: 12, color: "#8c8c8c", marginBottom: 4 }}>
                Price (per 100 nominal)
              </div>
              <InputNumber
                value={price ?? bond.price}
                onChange={(v) => setPriceInput({ isin, value: v })}
                min={0.01}
                max={999}
                step={0.01}
                decimalSeparator=","
                style={{ width: 130 }}
              />
            </div>
            <div style={{ paddingBottom: 5, fontSize: 13 }}>
              {price != null && price !== bond.price ? (
                <Button
                  type="link"
                  size="small"
                  style={{ padding: 0 }}
                  onClick={() => setPriceInput({ isin, value: null })}
                >
                  Back to the market price ({formatNumber(bond.price, 2)})
                </Button>
              ) : (
                <Text type="secondary">
                  {bond.price_type === "RP" ? "Reference price (no trades today)" : "Last market price"}
                </Text>
              )}
            </div>
            {loading && <Spin size="small" style={{ paddingBottom: 6 }} />}
          </div>
          {buy && (
            <div style={{ marginTop: 8, fontSize: 13 }}>
              {buy.below_min_lot ? (
                <Text type="warning">
                  Less than one lot: the minimum is {formatNumber(buy.min_lot, 0)} nominal (about{" "}
                  {money(buy.lot_cost)}). Showing one lot.
                </Text>
              ) : (
                <Text type="secondary">
                  Buys {formatNumber(buy.lots, 0)} × {formatNumber(buy.min_lot, 0)} ={" "}
                  {formatNumber(buy.nominal, 0)} nominal (whole lots)
                  {p && buy.amount - p.net_cost_base >= 0.005 && (
                    <> · {money(buy.amount - p.net_cost_base)} left over</>
                  )}
                </Text>
              )}
            </div>
          )}

          {!p ? (
            <Alert
              style={{ marginTop: 16 }}
              type="info"
              showIcon
              message="No projection: the source publishes no cash flows for this bond."
            />
          ) : (
            <>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 14 }}>
                <Tile
                  label="You pay"
                  value={money(p.net_cost_base)}
                  sub={`on ${formatDate(bond.settlement_date)}`}
                />
                <Tile
                  label="You get back, after taxes"
                  value={money(p.total_value_net)}
                  sub={`by ${formatDate(bond.maturity_date)}, when it ends`}
                />
                <Tile
                  label="Net gain"
                  value={signedMoney(p.interest_value_net)}
                  sub={`${p.interest_pct_net < 0 ? "−" : "+"}${formatNumber(Math.abs(p.interest_pct_net), 2)} % in total`}
                  color={p.interest_value_net < 0 ? "#cf1322" : "#389e0d"}
                />
                <Tile
                  label="Net yield"
                  value={`${formatNumber(p.yearly_return_net, 2)} % / year`}
                  sub={`over ${formatNumber(p.years, 1)} years, coupons not reinvested`}
                  color="#1677ff"
                />
              </div>

              {/* How the two totals add up. The accrued tax credit is
                  netted at purchase, so the coupons carry their full tax. */}
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 14 }}>
                <Descriptions
                  size="small"
                  bordered
                  column={1}
                  title={<Text type="secondary" style={{ fontSize: 13 }}>At purchase</Text>}
                  style={{ flex: "1 1 300px" }}
                >
                  <Descriptions.Item label="Clean price">{money(p.cash_paid_clean)}</Descriptions.Item>
                  <Descriptions.Item label="Accrued interest (rateo)">+ {money(p.accrued)}</Descriptions.Item>
                  <Descriptions.Item label="Tax credit on the accrued">
                    <Text type="success">− {money(p.accrued_tax_credit)}</Text>
                  </Descriptions.Item>
                  <Descriptions.Item label={<Text strong>You pay</Text>}>
                    <Text strong>{money(p.net_cost_base)}</Text>
                  </Descriptions.Item>
                </Descriptions>
                <Descriptions
                  size="small"
                  bordered
                  column={1}
                  title={<Text type="secondary" style={{ fontSize: 13 }}>Until maturity</Text>}
                  style={{ flex: "1 1 300px" }}
                >
                  <Descriptions.Item label="Coupons, gross">{money(bond.coupons_gross)}</Descriptions.Item>
                  <Descriptions.Item label="Redemption">+ {money(p.redemption_value)}</Descriptions.Item>
                  <Descriptions.Item label="Coupon tax">
                    <Text type="danger">− {money(p.tax_on_coupons + p.accrued_tax_credit)}</Text>
                  </Descriptions.Item>
                  {p.tax_on_disaggio > 0 && (
                    <Descriptions.Item label="Issue-discount (OID) tax">
                      <Text type="danger">− {money(p.tax_on_disaggio)}</Text>
                    </Descriptions.Item>
                  )}
                  <Descriptions.Item label="Capital-gain tax">
                    <Text type="danger">− {money(p.tax_on_capital)}</Text>
                  </Descriptions.Item>
                  <Descriptions.Item label={<Text strong>You get back</Text>}>
                    <Text strong>{money(p.total_value_net)}</Text>
                  </Descriptions.Item>
                </Descriptions>
              </div>
            </>
          )}

          <Section color="#595959">Bond</Section>
          <Descriptions size="small" bordered column={3}>
            <Descriptions.Item label="Issuer">{bond.issuer_name}</Descriptions.Item>
            <Descriptions.Item label="Type">
              {ISSUER_TYPES[bond.issuer_type]?.full}
            </Descriptions.Item>
            <Descriptions.Item label="Ratings">
              <Tooltip title="As reported by the source (S&P, Moody's / DBRS, Fitch)">
                {ratings.length ? ratings.join(" · ") : "—"}
              </Tooltip>
            </Descriptions.Item>
            <Descriptions.Item label="Maturity">
              {formatDate(bond.maturity_date)}
              {bond.years_to_maturity != null && (
                <Text type="secondary"> · {formatNumber(bond.years_to_maturity, 1)} years</Text>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Coupon">
              {bond.coupon_rate ? `${formatNumber(bond.coupon_rate, 3)} %` : "—"}
            </Descriptions.Item>
            <Descriptions.Item label="Tax">
              {formatNumber((bond.tax_rate || 0) * 100, 1)} %
            </Descriptions.Item>
            <Descriptions.Item label="Issued">
              {formatDate(bond.issue_date) || "—"}
              {bond.issue_price != null && (
                <Text type="secondary"> at {formatNumber(bond.issue_price, 3)}</Text>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Redemption">
              {formatNumber(bond.redemption_price, 2)}
            </Descriptions.Item>
            <Descriptions.Item label="Currency">{bond.currency}</Descriptions.Item>
          </Descriptions>

          <Section color="#595959">
            Market{" "}
            <Text type="secondary" style={{ fontSize: 13, fontWeight: "normal" }}>
              as of {formatDate(bond.reference_date)}
            </Text>
          </Section>
          <Descriptions size="small" bordered column={3}>
            <Descriptions.Item label="Price">
              {formatNumber(bond.price, 3)}
              <Text type="secondary">
                {bond.price_type === "RP" ? " reference (no trades)" : " last"}
              </Text>
            </Descriptions.Item>
            <Descriptions.Item label="Volume today">
              {bond.volume ? formatNumber(bond.volume, 0) : "—"}
            </Descriptions.Item>
            <Descriptions.Item label="Volume rating">
              <VolumeBars value={bond.volume_rating} />
            </Descriptions.Item>
            <Descriptions.Item label="Market">
              {bond.markets.map((m) => MARKET_LABELS[m] || m).join(", ")}
            </Descriptions.Item>
            <Descriptions.Item label="Min lot" span={2}>
              {formatNumber(bond.min_lot, 0)}
            </Descriptions.Item>
          </Descriptions>
        </>
      )}
    </Modal>
  );
}
