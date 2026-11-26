import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Modal,
  Descriptions,
  Table,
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
  formatEuro,
  formatDate,
  CountryName,
  IssuerTypeTag,
  CouponTypeTag,
  VolumeBars,
  ISSUER_TYPES,
  MARKET_LABELS,
  FREQUENCY_LABELS,
} from "./marketBondUi";

const { Text, Title } = Typography;

// Section headings use the Bond Performance colour code: grey = what you put
// in, green = income, red = costs, blue = net result.
const Section = ({ color, children }) => (
  <Title level={5} style={{ color, marginTop: 20, marginBottom: 8 }}>
    {children}
  </Title>
);

const Money = ({ value, type }) => (
  <Text type={type} style={{ whiteSpace: "nowrap" }}>
    {formatEuro(value)}
  </Text>
);

export default function MarketBondDetailModal({ isin, onClose, onAddToCatalog, adding }) {
  const [bond, setBond] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isin) return;
    let cancelled = false;
    setBond(null);
    setError(null);
    axiosService
      .get(`nala/api/bond-market/${isin}/`)
      .then((res) => !cancelled && setBond(res.data))
      .catch((e) => !cancelled && setError(e?.response?.data?.detail || e.message));
    return () => {
      cancelled = true;
    };
  }, [isin]);

  const p = bond?.projection;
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
          if (await onAddToCatalog(bond)) setBond({ ...bond, in_catalog: true });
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
      width={860}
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
      {error && <Alert type="error" showIcon message={error} />}
      {!bond && !error && (
        <div style={{ textAlign: "center", padding: 48 }}>
          <Spin />
        </div>
      )}
      {bond && (
        <>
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
            <Descriptions.Item label="Coupon">
              {bond.coupon_frequency === 0
                ? "—"
                : `${formatNumber(bond.coupon_rate, 3)} %`}
              <Text type="secondary">
                {" "}
                {FREQUENCY_LABELS[bond.coupon_frequency] || ""}
              </Text>
            </Descriptions.Item>
            <Descriptions.Item label="Currency">{bond.currency}</Descriptions.Item>
            <Descriptions.Item label="Tax">
              {formatNumber((bond.tax_rate || 0) * 100, 1)} %
            </Descriptions.Item>
            <Descriptions.Item label="Issued">
              {formatDate(bond.issue_date) || "—"}
              {bond.issue_price != null && (
                <Text type="secondary"> at {formatNumber(bond.issue_price, 3)}</Text>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Maturity">
              {formatDate(bond.maturity_date)}
              {bond.years_to_maturity != null && (
                <Text type="secondary"> · {formatNumber(bond.years_to_maturity, 1)} years</Text>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Redemption">
              {formatNumber(bond.redemption_price, 2)}
            </Descriptions.Item>
          </Descriptions>

          <Section color="#595959">
            Market <Text type="secondary" style={{ fontSize: 13, fontWeight: "normal" }}>as of {formatDate(bond.reference_date)}</Text>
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
            <Descriptions.Item label="Min lot">{formatNumber(bond.min_lot, 0)}</Descriptions.Item>
            <Descriptions.Item label="Mod. duration">
              {formatNumber(bond.duration, 2)}
            </Descriptions.Item>
          </Descriptions>

          {!p ? (
            <Alert
              style={{ marginTop: 20 }}
              type="info"
              showIcon
              message="No projection: the source publishes no cash flows for this bond."
            />
          ) : (
            <>
              <Section color="#1677ff">
                Buy {formatNumber(bond.nominal, 0)} nominal today{" "}
                <Text type="secondary" style={{ fontSize: 13, fontWeight: "normal" }}>
                  settles {formatDate(bond.settlement_date)}, held to maturity, coupons not reinvested
                </Text>
              </Section>
              <Descriptions size="small" bordered column={2}>
                <Descriptions.Item label="Clean price paid">
                  <Money value={p.cash_paid_clean} />
                </Descriptions.Item>
                <Descriptions.Item label="Gross coupons">
                  <Money value={bond.coupons_gross} type="success" />
                  <Text type="secondary"> · {bond.coupons.length} coupons</Text>
                </Descriptions.Item>
                <Descriptions.Item label="Accrued (rateo)">
                  <Money value={p.accrued} />
                </Descriptions.Item>
                <Descriptions.Item label="Redemption">
                  <Money value={p.redemption_value} type="success" />
                </Descriptions.Item>
                <Descriptions.Item label="Accrued tax credit">
                  <Money value={p.accrued_tax_credit} type="success" />
                </Descriptions.Item>
                <Descriptions.Item label="Coupon tax">
                  <Money value={p.tax_on_coupons} type="danger" />
                </Descriptions.Item>
                <Descriptions.Item label={<Text strong>Cost base</Text>}>
                  <Text strong>{formatEuro(p.net_cost_base)}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="OID tax">
                  <Money value={p.tax_on_disaggio} type="danger" />
                </Descriptions.Item>
                <Descriptions.Item label="Net interest">
                  <Money value={p.interest_value_net} type={p.interest_value_net < 0 ? "danger" : "success"} />
                  <Text type="secondary"> · {formatNumber(p.interest_pct_net, 2)} % total</Text>
                </Descriptions.Item>
                <Descriptions.Item label="Capital-gain tax">
                  <Money value={p.tax_on_capital} type="danger" />
                </Descriptions.Item>
                <Descriptions.Item label={<Text strong>Net yield</Text>}>
                  <Text strong style={{ fontSize: 16, color: "#1677ff" }}>
                    {formatNumber(p.yearly_return_net, 2)} % / year
                  </Text>
                </Descriptions.Item>
                <Descriptions.Item label="Net at maturity">
                  <Text strong>{formatEuro(p.total_value_net)}</Text>
                </Descriptions.Item>
              </Descriptions>

              <Section color="#389e0d">Coupon schedule</Section>
              <Table
                size="small"
                rowKey="date"
                pagination={false}
                scroll={{ y: 200 }}
                dataSource={bond.coupons}
                locale={{ emptyText: "No coupons left (zero coupon)" }}
                columns={[
                  { title: "Date", dataIndex: "date", render: formatDate },
                  { title: "Gross", dataIndex: "gross", align: "right", render: (v) => formatEuro(v) },
                  {
                    title: (
                      <Tooltip title={`After ${formatNumber((bond.tax_rate || 0) * 100, 1)} % tax (the first coupon's tax is partly offset by the accrued tax credit)`}>
                        Net
                      </Tooltip>
                    ),
                    dataIndex: "net",
                    align: "right",
                    render: (v) => formatEuro(v),
                  },
                ]}
              />
            </>
          )}
        </>
      )}
    </Modal>
  );
}
