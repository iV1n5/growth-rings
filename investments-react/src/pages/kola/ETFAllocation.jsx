import React, { useState, useCallback, useEffect } from "react";
import axiosService from "../../helpers/axios";
import { Table, Spin } from "antd";

const formatNumber = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString("it-IT", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

const countryCodeToFlag = (code) => {
  if (!code) return "";
  return String.fromCodePoint(
    ...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
  );
};

export default function ETFAllocation() {
  const [countries, setCountries] = useState([]);
  const [continents, setContinents] = useState([]);
  const [sectors, setSectors] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const response = await axiosService.get("nala/api/etf-allocation/");
      setCountries(response.data.countries || []);
      setContinents(response.data.continents || []);
      setSectors(response.data.sectors || []);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const countryColumns = [
    {
      title: "Country",
      dataIndex: "country",
      key: "country",
      width: "10em",
      align: "left",
      render: (value, record) => (
        <span>
          {record.code && (
            <span style={{ marginRight: 6 }}>{countryCodeToFlag(record.code)}</span>
          )}
          {value}
        </span>
      ),
    },
    {
      title: "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "8em",
      align: "right",
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
  ];

  const continentColumns = [
    {
      title: "Continent",
      dataIndex: "continent",
      key: "continent",
      width: "10em",
      align: "left",
    },
    {
      title: "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "8em",
      align: "right",
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
  ];

  const sectorColumns = [
    {
      title: "Sector",
      dataIndex: "sector",
      key: "sector",
      width: "14em",
      align: "left",
    },
    {
      title: "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "8em",
      align: "right",
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
  ];

  return (
    <div>
      <h1>ETF Allocation</h1>
      <Spin spinning={loading}>
        <div style={{ display: "flex", gap: 48, flexWrap: "wrap" }}>
          <div>
            <h3>Countries</h3>
            <Table
              dataSource={countries}
              columns={countryColumns}
              rowKey="country"
              size="small"
              pagination={false}
            />
          </div>
          <div>
            <h3>Continents</h3>
            <Table
              dataSource={continents}
              columns={continentColumns}
              rowKey="continent"
              size="small"
              pagination={false}
            />
          </div>
          <div>
            <h3>Sectors</h3>
            <Table
              dataSource={sectors}
              columns={sectorColumns}
              rowKey="sector"
              size="small"
              pagination={false}
            />
          </div>
        </div>
      </Spin>
    </div>
  );
}
