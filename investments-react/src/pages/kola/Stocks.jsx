import React, { useState, useCallback, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter } from "../../utils";
import ToolTipIcon from "../../components/layout/ToolTipIcon";
import { usePrivacy } from "../../hooks/privacyContext";
import { Button, Spin, Tag, Tooltip, theme } from "antd";
import dayjs from "dayjs";
import PublicIcon from "@mui/icons-material/Public";
import CategoryIcon from "@mui/icons-material/Category";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CancelIcon from "@mui/icons-material/Cancel";
import HelpIcon from "@mui/icons-material/Help";

// Yahoo checks hit Yahoo Finance from the backend (~0.5–1 s each when not
// cached), so run a few at a time instead of one request per asset at once.
const YAHOO_CHECK_CONCURRENCY = 3;

const BRIGHT_GREEN = "#00c853";

// Sort order of the Yahoo column: problems first.
const yahooRank = (status) => {
  if (!status || status.loading) return 2;
  if (!status.result) return 1; // the check itself failed
  return status.result.available ? 3 : 0;
};

function YahooBadge({ status, onRecheck }) {
  const { token } = theme.useToken();
  const { formatMoney } = usePrivacy();

  if (!status || status.loading) return <Spin size="small" />;

  const { result } = status;
  const iconStyle = { fontSize: 20, verticalAlign: "middle", cursor: "pointer" };
  let icon;
  let title;
  if (!result) {
    icon = <HelpIcon style={{ ...iconStyle, color: token.colorTextQuaternary }} />;
    title = "Yahoo Finance check failed.";
  } else {
    icon = result.available ? (
      <CheckCircleIcon style={{ ...iconStyle, color: BRIGHT_GREEN }} />
    ) : (
      <CancelIcon style={{ ...iconStyle, color: token.colorError }} />
    );
    title = (
      <div>
        <div style={{ marginBottom: 4 }}>{result.message}</div>
        {result.ticker && (
          <>
            <div>
              {result.quote ? "✓" : "✗"} Live price
              {result.price != null && `: ${formatMoney(result.price, 3)}`}
            </div>
            <div>
              {result.history ? "✓" : "✗"} Daily history
              {result.last_close_date &&
                ` (last close ${dayjs(result.last_close_date).format("DD.MM.YYYY")})`}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <Tooltip
      title={
        <>
          {title}
          <div style={{ marginTop: 4, opacity: 0.7 }}>Click to re-check</div>
        </>
      }
    >
      <span
        onClick={(e) => {
          e.stopPropagation(); // a cell click would put the row in edit mode
          onRecheck();
        }}
      >
        {icon}
      </span>
    </Tooltip>
  );
}

const TAG_COLORS = {
  STOCK: "red",
  ETF: "green",
  ETC: "gold",
  CRYPTO: "geekblue",
};

const API_ENDPOINTS = {
  list: "nala/api/stocks/",
  create: "nala/api/stocks/",
  update: "nala/api/stocks/",
  delete: "nala/api/stocks/",
};

export default function Stocks() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);

    try {
      const response = await axiosService.get(API_ENDPOINTS.list);
      setData(response.data);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Yahoo Finance availability per asset: stock id -> { ticker, loading, result }.
  // Checked asynchronously so the table shows up without waiting on Yahoo.
  const [yahooStatus, setYahooStatus] = useState({});
  const yahooRequested = useRef({}); // stock id -> ticker of the latest check
  const yahooQueue = useRef([]);
  const yahooRunning = useRef(0);

  const runYahooQueue = useCallback(() => {
    while (yahooRunning.current < YAHOO_CHECK_CONCURRENCY && yahooQueue.current.length) {
      const { id, ticker, refresh } = yahooQueue.current.shift();
      if (yahooRequested.current[id] !== ticker) continue; // ticker changed since
      yahooRunning.current += 1;
      axiosService
        .get(`nala/api/stocks/${id}/yahoo-check/`, {
          params: refresh ? { refresh: "true" } : {},
        })
        .then((response) => response.data)
        .catch(() => null)
        .then((result) => {
          if (yahooRequested.current[id] !== ticker) return;
          setYahooStatus((prev) => ({ ...prev, [id]: { ticker, loading: false, result } }));
        })
        .finally(() => {
          yahooRunning.current -= 1;
          runYahooQueue();
        });
    }
  }, []);

  const checkYahoo = useCallback(
    (stock, refresh = false) => {
      const ticker = stock.ticker || "";
      yahooRequested.current[stock.id] = ticker;
      setYahooStatus((prev) => ({ ...prev, [stock.id]: { ticker, loading: true } }));
      yahooQueue.current.push({ id: stock.id, ticker, refresh });
      runYahooQueue();
    },
    [runYahooQueue]
  );

  // Check every saved asset once, and again whenever its ticker is edited.
  useEffect(() => {
    data.forEach((stock) => {
      if (!stock.id || yahooRequested.current[stock.id] === (stock.ticker || "")) return;
      checkYahoo(stock);
    });
  }, [data, checkYahoo]);

  const columns = [
    {
      title: "Type",
      dataIndex: "stock_type",
      key: "stock_type",
      inputType: "select",
      required: true,
      width: "8em",
      align: "center",
      options: [
        { value: "STOCK", label: "Stock" },
        { value: "ETF", label: "ETF" },
        { value: "ETC", label: "ETC" },
        { value: "CRYPTO", label: "Crypto" },
      ],
      sorter: createStringSorter("stock_type"),
      showSorterTooltip: false,
      render: (value) => {
        if (!value) return "";
        const color = TAG_COLORS[value] || "#8c8c8c";
        return <Tag color={color}>{value}</Tag>;
      },
    },
    {
      title: "Name",
      dataIndex: "name",
      key: "name",
      inputType: "input",
      required: true,
      width: "12em",
      align: "left",
      sorter: createStringSorter("name"),
      showSorterTooltip: false,
    },
    {
      title: <div>
        Ticker <ToolTipIcon title="from Yahoo Finance" />
        </div>,
      dataIndex: "ticker",
      key: "ticker",
      inputType: "input",
      required: false,
      width: "8em",
      align: "left",
      sorter: createStringSorter("ticker"),
      showSorterTooltip: false,
    },
    {
      title: "ISIN",
      dataIndex: "isin",
      key: "isin",
      inputType: "input",
      required: false,
      width: "10em",
      align: "left",
      sorter: createStringSorter("isin"),
      showSorterTooltip: false,
    },
    {
      title: "Description",
      dataIndex: "description",
      key: "description",
      inputType: "input",
      required: false,
      align: "left",
      sorter: createStringSorter("description"),
      showSorterTooltip: false,
      ellipsis: true,
      render: (text) => (
        <Tooltip title={text} placement="topLeft" overlayStyle={{ maxWidth: 600 }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block" }}>
            {text}
          </span>
        </Tooltip>
      ),
    },
    {
      title: <div style={{ whiteSpace: "nowrap" }}>
        Yahoo <ToolTipIcon title="Green: live price and daily history found on Yahoo Finance, so the asset works with the charts and the other pages. Red: something is missing — hover the icon for details, click it to re-check." />
        </div>,
      key: "yahoo",
      editable: false,
      width: "8em",
      align: "center",
      sorter: (a, b) => yahooRank(yahooStatus[a.id]) - yahooRank(yahooStatus[b.id]),
      showSorterTooltip: false,
      render: (_, record) =>
        record.id ? (
          <YahooBadge
            status={yahooStatus[record.id]}
            onRecheck={() => checkYahoo(record, true)}
          />
        ) : null,
    },
    // {
    //   title: "Country",
    //   dataIndex: "country",
    //   key: "country",
    //   inputType: "input",
    //   required: false,
    //   width: "10em",
    //   align: "left",
    //   sorter: createStringSorter("country"),
    //   showSorterTooltip: false,
    // },
    // {
    //   title: "Sector",
    //   dataIndex: "sector",
    //   key: "sector",
    //   inputType: "input",
    //   required: false,
    //   width: "10em",
    //   align: "left",
    //   sorter: createStringSorter("sector"),
    //   showSorterTooltip: false,
    // },
  ];

  return (
    <div>
      <h1><CategoryIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Assets</h1>
      <div style={{ marginBottom: 16, display: "flex", gap: 8, alignItems: "center" }}>
        <Link to="/etfcountries/">
          <Button icon={<PublicIcon sx={{ fontSize: 16 }} />}>Countries</Button>
        </Link>
        <Link to="/etfsectors/">
          <Button icon={<CategoryIcon sx={{ fontSize: 16 }} />}>Sectors</Button>
        </Link>
      </div>
      <div style={{ display: "inline-block" }}>
      <EditableTable
        columns={columns}
        apiEndpoints={{
          list: API_ENDPOINTS.list,
          create: API_ENDPOINTS.create,
          update: API_ENDPOINTS.update,
          delete: API_ENDPOINTS.delete,
        }}
        initialData={data}
        onDataChange={setData}
        loading={loading}
        showActions={true}
        permissions={{
          canAdd: true,
          canEdit: true,
          canDelete: true,
        }}
        pagination={false}
        showSearchBar={true}
      />
      </div>
    </div>
  );
}
