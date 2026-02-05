import { Layout } from "antd";
import KolaContent from "../components/layout/KolaContent";
import KolaSidebar from "../components/layout/KolaSidebar";
import { MenuSelectionProvider } from "../hooks/menuContext";

export default function KolaApp() {
  return (
    <Layout>
      <MenuSelectionProvider>
        <KolaSidebar />
        <KolaContent />
      </MenuSelectionProvider>
    </Layout>
  );
}
