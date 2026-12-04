import { Layout, theme } from "antd";
import React, { useRef, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Routes, Route } from "react-router-dom";
import KolaHome from "../../pages/Home";
import Login from "../../components/forms/Login";
import * as KolaPages from "../../pages/kola";

import ProtectedRoute from "../../routers/ProtectedRoutes";
import KolaFooter from "./KolaFooter";
import KolaLogin from "./KolaLoginButton";
import { useMenuSelection } from "../../hooks/menuContext";
import { usePrivacy } from "../../hooks/privacyContext";
import { useUserFilter } from "../../hooks/userFilterContext";
import { Button, Select } from "antd";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import PeopleIcon from "@mui/icons-material/People";

const { Header, Content } = Layout;

export default function KolaContent() {
  const {
    token: { colorBgContainer, colorBgLayout },
  } = theme.useToken();

  const contentRef = useRef(null);
  const location = useLocation();

  const { menuSelection } = useMenuSelection();
  const { privacyMode, togglePrivacy } = usePrivacy();
  const { users, selectedUserIds, setSelectedUserIds } = useUserFilter();

  const routes = [
    {
      path: "/",
      component: KolaHome,
    },
  ];

  useEffect(() => {
    contentRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [location]);

  return (
    <Layout
      style={{
        padding: "0 24px",
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Header
        style={{
          background: colorBgLayout,
          height: 64,
          padding: 0,
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
        }}
      >
        {/* <Watch /> */}

        <div
          className="header-language-login-right"
          style={{ display: "flex", alignItems: "center", gap: 8 }}
        >
          {users.length > 1 && (
            <Select
              mode="multiple"
              value={selectedUserIds}
              onChange={setSelectedUserIds}
              options={users.map((u) => ({ label: u.name, value: u.id }))}
              style={{ minWidth: 150 }}
              maxTagCount="responsive"
              placeholder="All users"
              optionFilterProp="label"
              allowClear
              suffixIcon={<PeopleIcon sx={{ fontSize: 16 }} />}
            />
          )}
          <Button
            icon={
              privacyMode ? (
                <VisibilityOffIcon sx={{ fontSize: 12 }} />
              ) : (
                <VisibilityIcon sx={{ fontSize: 12 }} />
              )
            }
            onClick={togglePrivacy}
          />
          <KolaLogin />
        </div>
      </Header>

      <Content
        ref={contentRef}
        style={{
          padding: "4px 24px 24px 24px",
          margin: 0,
          minHeight: 280,
          background: colorBgContainer,
          flex: 1,
        }}
      >
        <Routes>
          <Route path="/login/" element={<Login />} />

          {routes.map(({ path, component: Component }) => (
            <Route
              key={path}
              path={path}
              element={
                <ProtectedRoute>
                  <Component />
                </ProtectedRoute>
              }
            />
          ))}

          <Route
            path="/wealthprojection/"
            element={
              <ProtectedRoute>
                <KolaPages.WEALTHPROJECTION />
              </ProtectedRoute>
            }
          />
          <Route
            path="/STOCKS/"
            element={
              <ProtectedRoute>
                <KolaPages.STOCKS />
              </ProtectedRoute>
            }
          />
          <Route
            path="/TRADINGPLATFORMS/"
            element={
              <ProtectedRoute>
                <KolaPages.TRADINGPLATFORMS />
              </ProtectedRoute>
            }
          />
          <Route
            path="/MOVEMENTS/"
            element={
              <ProtectedRoute>
                <KolaPages.MOVEMENTS />
              </ProtectedRoute>
            }
          />
          <Route
            path="/PERFORMANCE/"
            element={
              <ProtectedRoute>
                <KolaPages.PERFORMANCE />
              </ProtectedRoute>
            }
          />
          <Route
            path="/SAVINGSPERFORMANCE/"
            element={
              <ProtectedRoute>
                <KolaPages.SAVINGSPERFORMANCE />
              </ProtectedRoute>
            }
          />
          <Route
            path="/SAVINGS/"
            element={
              <ProtectedRoute>
                <KolaPages.SAVINGS />
              </ProtectedRoute>
            }
          />
          <Route
            path="/PORTFOLIO/"
            element={
              <ProtectedRoute>
                <KolaPages.PORTFOLIO />
              </ProtectedRoute>
            }
          />
          <Route
            path="/etfallocation/"
            element={
              <ProtectedRoute>
                <KolaPages.ETFALLOCATION />
              </ProtectedRoute>
            }
          />
          <Route
            path="/etfcountries/"
            element={
              <ProtectedRoute>
                <KolaPages.ETFCOUNTRIES />
              </ProtectedRoute>
            }
          />
          <Route
            path="/etfsectors/"
            element={
              <ProtectedRoute>
                <KolaPages.ETFSECTORS />
              </ProtectedRoute>
            }
          />
          <Route
            path="/stockhistory/"
            element={
              <ProtectedRoute>
                <KolaPages.STOCKHISTORY />
              </ProtectedRoute>
            }
          />
          <Route
            path="/portfolioreturn/"
            element={
              <ProtectedRoute>
                <KolaPages.PORTFOLIORETURN />
              </ProtectedRoute>
            }
          />
          <Route
            path="/portfoliogross/"
            element={
              <ProtectedRoute>
                <KolaPages.PORTFOLIOGROSS />
              </ProtectedRoute>
            }
          />
          <Route
            path="/portfoliovalue/"
            element={
              <ProtectedRoute>
                <KolaPages.PORTFOLIOVALUE />
              </ProtectedRoute>
            }
          />
          <Route
            path="/savingplan/"
            element={
              <ProtectedRoute>
                <KolaPages.SAVINGPLAN />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dataqualitylog/"
            element={
              <ProtectedRoute>
                <KolaPages.DATAQUALITYLOG />
              </ProtectedRoute>
            }
          />
          <Route
            path="/worldevents/"
            element={
              <ProtectedRoute>
                <KolaPages.WORLDEVENTS />
              </ProtectedRoute>
            }
          />
          <Route
            path="/bonds/"
            element={
              <ProtectedRoute>
                <KolaPages.BONDS />
              </ProtectedRoute>
            }
          />
          <Route
            path="/bondpurchases/"
            element={
              <ProtectedRoute>
                <KolaPages.BONDPURCHASES />
              </ProtectedRoute>
            }
          />
          <Route
            path="/bondperformance/"
            element={
              <ProtectedRoute>
                <KolaPages.BONDPERFORMANCE />
              </ProtectedRoute>
            }
          />
          <Route
            path="/bondscreener/"
            element={
              <ProtectedRoute>
                <KolaPages.BONDSCREENER />
              </ProtectedRoute>
            }
          />
        </Routes>
      </Content>
      <KolaFooter />
    </Layout>
  );
}
