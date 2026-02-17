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

export default function ETFAllocation() {
  const [countries, setCountries] = useState([]);
  const [sectors, setSectors] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const response = await axiosService.get("nala/api/etf-allocation/");
      setCountries(response.data.countries || []);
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
      width: "16em",
      align: "left",
    },
    {
      title: "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "10em",
      align: "right",
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
  ];

  const sectorColumns = [
    {
      title: "Sector",
      dataIndex: "sector",
      key: "sector",
      width: "16em",
      align: "left",
    },
    {
      title: "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "10em",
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
