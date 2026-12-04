import React, { useState, useMemo, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { Layout, Space, Menu, theme } from "antd";
import { useAuth } from "../../hooks/authContext";
import { useMenuSelection } from "../../hooks/menuContext";

import AccountBalanceIcon from "@mui/icons-material/AccountBalance";
import FormatListNumberedIcon from "@mui/icons-material/FormatListNumbered";
import StorefrontIcon from "@mui/icons-material/Storefront";
import DashboardIcon from "@mui/icons-material/Dashboard";
import SavingsIcon from "@mui/icons-material/Savings";
import PieChartIcon from "@mui/icons-material/PieChart";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import AreaChartIcon from "@mui/icons-material/AreaChart";
import EventRepeatIcon from "@mui/icons-material/EventRepeat";
import PercentIcon from "@mui/icons-material/Percent";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import CategoryIcon from "@mui/icons-material/Category";
import BugReportIcon from "@mui/icons-material/BugReport";
import SsidChartIcon from "@mui/icons-material/SsidChart";
import WarningIcon from "@mui/icons-material/Warning";
import DescriptionIcon from "@mui/icons-material/Description";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";
import LockIcon from "@mui/icons-material/Lock";
import TravelExploreIcon from "@mui/icons-material/TravelExplore";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";

const { Sider } = Layout;

const items = [
  {
    key: "portfolio",
    icon: <DashboardIcon />,
    permission: "",
    label: <Link to="portfolio">Portfolio</Link>,
  },
  {
    key: "wealth-projection",
    icon: <TrendingUpIcon />,
    permission: "",
    label: <Link to="/wealthprojection/">Projection</Link>,
  },
  {
    key: "stocks",
    icon: <StorefrontIcon />,
    permission: "",
    label: "Market",
    children: [
      {
        key: "stocks-list",
        icon: <CategoryIcon />,
        permission: "",
        label: <Link to="stocks">Assets</Link>,
      },
      {
        key: "saving-plan",
        icon: <EventRepeatIcon />,
        permission: "",
        label: <Link to="/savingplan/">Saving Plan</Link>,
      },
      {
        key: "stocks-movements",
        icon: <SwapHorizIcon />,
        permission: "",
        label: <Link to="movements">Movements</Link>,
      },
      {
        key: "stocks-performance",
        icon: <PercentIcon />,
        permission: "",
        label: <Link to="performance">Performance</Link>,
      },
      {
        key: "etf-allocation",
        icon: <PieChartIcon />,
        permission: "",
        label: <Link to="/etfallocation/">Allocation</Link>,
      },
      {
        key: "stock-history",
        icon: <AreaChartIcon />,
        permission: "",
        label: <Link to="/stockhistory/">History €</Link>,
      },
      {
        key: "portfolio-value",
        icon: <SsidChartIcon />,
        permission: "",
        label: <Link to="/portfoliovalue/">Value €</Link>,
      },
      {
        key: "portfolio-gross",
        icon: <ShowChartIcon />,
        permission: "",
        label: <Link to="/portfoliogross/">Return €</Link>,
      },
      {
        key: "portfolio-return",
        icon: <ShowChartIcon />,
        permission: "",
        label: <Link to="/portfolioreturn/">Return %</Link>,
      },
      {
        key: "world-events",
        icon: <WarningIcon />,
        permission: "",
        label: <Link to="/worldevents/">World Events</Link>,
      },
    ],
  },
  {
    key: "bonds",
    icon: <AccountBalanceIcon />,
    permission: "",
    label: "Bonds",
    children: [
      {
        key: "bonds-screener",
        icon: <TravelExploreIcon />,
        permission: "",
        label: <Link to="/bondscreener/">Screener</Link>,
      },
      {
        key: "bonds-catalog",
        icon: <CategoryIcon />,
        permission: "",
        label: <Link to="/bonds/">Catalog</Link>,
      },
      {
        key: "bonds-purchases",
        icon: <ReceiptLongIcon />,
        permission: "",
        label: <Link to="/bondpurchases/">Purchases</Link>,
      },
      {
        key: "bonds-performance",
        icon: <PercentIcon />,
        permission: "",
        label: <Link to="/bondperformance/">Performance</Link>,
      },
    ],
  },
  {
    key: "savings",
    icon: <SavingsIcon />,
    permission: "",
    label: "Saving Accounts",
    children: [
      {
        key: "savings-list",
        icon: <FormatListNumberedIcon />,
        permission: "",
        label: <Link to="savings">All Accounts</Link>,
      },
      {
        key: "savings-performance",
        icon: <PercentIcon />,
        permission: "",
        label: <Link to="savingsperformance">Performance</Link>,
      },
    ],
  },
  {
    key: "stocks-platforms",
    icon: <LockIcon />,
    permission: "",
    label: <Link to="tradingplatforms">Trading Platforms</Link>,
  },
  {
    key: "data-quality-log",
    icon: <BugReportIcon />,
    permission: "",
    label: <Link to="/dataqualitylog/">Data Quality Log</Link>,
  },
];

// Map current URL → (parent submenu key, selected leaf key) so the menu
// stays in sync after a browser refresh or any navigation. Reads the `to`
// prop from each Link label and matches it against location.pathname.
function normalizePath(p) {
  return (p || "").replace(/^\/+|\/+$/g, "").toLowerCase();
}

function findActiveKey(menuItems, pathname) {
  const target = normalizePath(pathname);
  for (const item of menuItems) {
    const to = item.label?.props?.to;
    if (to && normalizePath(to) === target) {
      return { selected: item.key, parent: null };
    }
    if (item.children) {
      for (const child of item.children) {
        const childTo = child.label?.props?.to;
        if (childTo && normalizePath(childTo) === target) {
          return { selected: child.key, parent: item.key };
        }
      }
    }
  }
  return { selected: null, parent: null };
}

function findInNestedArray(array, predicate) {
  // look directly into the array
  let found = array.find((element) => predicate(element));

  // if i don't find the element, i look recursively into the array
  if (!found) {
    for (const element of array) {
      if (element.children) {
        found = findInNestedArray(element.children, predicate);
        if (found) {
          break;
        }
      }
    }
  }

  return found;
}

const KolaSidebar = () => {
  const auth = useAuth();
  const { setMenuSelection } = useMenuSelection();
  const location = useLocation();

  const {
    token: { colorBgContainer },
  } = theme.useToken();

  const { selected, parent } = useMemo(
    () => findActiveKey(items, location.pathname),
    [location.pathname],
  );

  const [openKeys, setOpenKeys] = useState(parent ? [parent] : []);

  // After navigation (incl. browser refresh) auto-open the submenu that
  // contains the current page. The user can still close it manually via
  // onOpenChange afterwards.
  useEffect(() => {
    if (parent) {
      setOpenKeys((prev) => (prev.includes(parent) ? prev : [parent]));
    }
  }, [parent]);

  const updateMenuContext = ({ key }) => {
    const menuItem = findInNestedArray(
      items,
      (element) => element["key"] === key,
    );

    setMenuSelection(menuItem["breadcrumb"] || [{ title: key }]);
  };

  const rootSubmenuKeys = ["stocks", "savings", "bonds"];

  const onOpenChange = (keys) => {
    const latestOpenKey = keys.find((key) => openKeys.indexOf(key) === -1);

    if (latestOpenKey && rootSubmenuKeys.indexOf(latestOpenKey) === -1) {
      // If the new open key is not a root-level menu, add it to openKeys
      setOpenKeys(keys);
    } else {
      // If it's a root-level menu, close others and open only this one
      setOpenKeys(latestOpenKey ? [latestOpenKey] : []);
    }
  };

  const permissions = auth ? auth.permissions : [];

  const allowed_items = items
    .map((item) => {
      // Clone the item to avoid direct mutations
      const newItem = { ...item };

      if (!newItem.children) {
        // For parent items without a 'children' property
        // Allow items with empty permission or if the permission is included in user permissions
        return newItem.permission === "" ||
          permissions.includes(newItem.permission)
          ? newItem
          : null;
      } else {
        // For parent items with 'children', create a new array for the filtered children
        const filteredChildren = newItem.children.filter(
          (child) =>
            child.permission === "" || permissions.includes(child.permission),
        );

        if (filteredChildren.length > 0) {
          // If there are allowed children, update the newItem's children and return newItem
          newItem.children = filteredChildren;
          return newItem;
        } else {
          // If no children are allowed, do not include the parent item
          return null;
        }
      }
    })
    .filter(Boolean); // This removes any null entries, effectively filtering the list

  return (
    <Sider
      breakpoint="lg"
      collapsedWidth="0"
      width={240}
      style={{
        background: colorBgContainer,
      }}
    >
      <Space
        direction="vertical"
        size="large"
        style={{ display: "flex", paddingTop: 24 }}
      >
        <Link to="/">
          <img
            src={"/investments-logo-painting.jpeg"}
            alt="Logo"
            style={{
              height: "172px",
              display: "block",
              marginLeft: "auto",
              marginRight: "auto",
            }}
          />
        </Link>
        <Menu
          mode="inline"
          openKeys={openKeys}
          selectedKeys={selected ? [selected] : []}
          onOpenChange={onOpenChange}
          onSelect={updateMenuContext}
          style={{
            // width: 256,
            height: "100%",
            borderRight: 0,
          }}
          items={allowed_items}
        />
        <div className="sidebar-spacer"></div>
      </Space>
    </Sider>
  );
};
export default KolaSidebar;
