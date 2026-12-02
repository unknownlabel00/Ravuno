import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";

// Shoppers on /store/<name> get only the storefront code. Everyone else gets the seller app.
// Each branch is its own download, so a shopper never fetches the seller tools or the charts library.
const storeMatch = window.location.pathname.match(/^\/store\/([a-zA-Z0-9-]+)/);
const root = ReactDOM.createRoot(document.getElementById("root"));
const loading = <div style={{ minHeight: "100vh", background: "#0B0B0C" }} />;
root.render(loading);

if (storeMatch) {
  import("./Storefront").then(({ PublicStorefront }) => {
    root.render(<React.StrictMode><PublicStorefront slug={storeMatch[1]} /></React.StrictMode>);
  });
} else {
  import("./App").then(({ default: App }) => {
    root.render(<React.StrictMode><App /></React.StrictMode>);
  });
}
