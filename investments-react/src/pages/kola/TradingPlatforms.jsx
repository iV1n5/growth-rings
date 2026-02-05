import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter } from "../../utils";
import { Button, Upload } from "antd";
import { UploadOutlined } from "@ant-design/icons";

const API_ENDPOINTS = {
  list: "nala/api/trading-platforms/",
  create: "nala/api/trading-platforms/",
  update: "nala/api/trading-platforms/",
  delete: "nala/api/trading-platforms/",
};

export default function TradingPlatforms() {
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

  const handleLogoUpload = async (file, record) => {
    const formData = new FormData();
    formData.append("logo", file);
    formData.append("name", record.name);

    try {
      await axiosService.patch(
        `${API_ENDPOINTS.update}${record.id}/`,
        formData,
        {
          headers: { "Content-Type": "multipart/form-data" },
        },
      );
      fetchData();
    } catch (error) {
      console.error("Failed to upload logo:", error);
    }
    return false; // Prevent default upload behavior
  };

  const columns = [
    {
      title: "#",
      dataIndex: "index",
      key: "index",
      inputType: "input",
      required: false,
      disabled: true,
      readOnly: true,
      width: "4em",
      align: "center",
      render: (value, record, index) => index + 1,
    },
    // {
    //   title: "Logo",
    //   dataIndex: "logo",
    //   key: "logo",
    //   disabled: true,
    //   required: false,
    //   width: "10em",
    //   align: "center",
    //   render: (value, record) => (
    //     <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
    //       {value ? (
    //         <img
    //           src={value}
    //           alt="Logo"
    //           style={{ maxWidth: "50px", maxHeight: "50px" }}
    //         />
    //       ) : (
    //         ""
    //       )}
    //       <Upload
    //         beforeUpload={(file) => handleLogoUpload(file, record)}
    //         showUploadList={false}
    //         accept="image/*"
    //       >
    //         <Button size="small" icon={<UploadOutlined />} />
    //       </Upload>
    //     </div>
    //   ),
    // },
    {
      title: "Name",
      dataIndex: "name",
      key: "name",
      inputType: "input",
      required: true,
      width: "20em",
      align: "left",
      sorter: createStringSorter("name"),
      showSorterTooltip: false,
    },
  ];

  return (
    <div>
      <h1>Trading Platforms</h1>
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
        style={{ width: "40em" }}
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
  );
}
