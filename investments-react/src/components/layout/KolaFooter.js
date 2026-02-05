import { Layout } from "antd";
const { Footer } = Layout;

export default function KolaFooter() {
  return (
    <Footer
      style={{
        display: "flex",
        textAlign: "center",
        alignItems: "center",
        justifyContent: "center",
        height: 48,
        fontSize: "0.8em",
      }}
    >
      {new Date().getFullYear()} © investments

    </Footer>
  );
}
