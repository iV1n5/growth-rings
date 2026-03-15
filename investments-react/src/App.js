import { ConfigProvider } from "antd";
import { AuthProvider } from "./hooks/authContext";
import { LocaleProvider } from "./hooks/localeContext";
import { PrivacyProvider } from "./hooks/privacyContext";
import { UserFilterProvider } from "./hooks/userFilterContext";
import { PortfolioFilterProvider } from "./hooks/portfolioFilterContext";

import KolaApp from "./pages/KolaApp";

function App() {
  return (
    <AuthProvider>
      <LocaleProvider>
        <ConfigProvider
          theme={{
            // algorithm: theme.darkAlgorithm,
            token: {
              // // Seed Token
              colorPrimary: "rgb(156, 20, 131)",
              colorSuccess: "darkgreen",

              // borderRadius: 2,
              // // Alias Token
              // colorBgContainer: "#f6ffed",
              // itemSelectedColor: "#638033",
              // itemSelectedBg: "#F6FFE6",
            },
          }}
        >
          <PrivacyProvider>
            <UserFilterProvider>
              <PortfolioFilterProvider>
                <KolaApp />
              </PortfolioFilterProvider>
            </UserFilterProvider>
          </PrivacyProvider>
        </ConfigProvider>
      </LocaleProvider>
    </AuthProvider>
  );
}

export default App;
