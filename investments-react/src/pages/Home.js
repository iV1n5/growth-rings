import React from "react";

const backgroundStyle = {
  // backgroundImage: `url(${process.env.PUBLIC_URL}/vegetables.png)`,
  backgroundSize: "cover",
  backgroundPosition: "center",
  backgroundRepeat: "no-repeat",
  minHeight: "50vh",
};
const containerStyle = {
  display: "flex",
  flexDirection: "column",
};

const textStyle = {
  backgroundColor: "rgba(255, 255, 255, 0.7)",
  padding: "20px",
  borderRadius: "10px",
  color: "#666666",
  fontSize: "0.8em",
};

export default function KolaHome() {
  return (
    <div style={containerStyle}>
      <div style={backgroundStyle}></div>
      <div style={{ height: "50px" }}></div>
    </div>
  );
}
