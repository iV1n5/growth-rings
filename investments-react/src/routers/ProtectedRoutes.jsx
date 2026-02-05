import { useAuth } from "../hooks/authContext";
import React from "react";
import { Navigate } from "react-router-dom";

function ProtectedRoute({ children }) {
  const auth = useAuth();
  return auth ? <>{children}</> : <Navigate to="/login/" />;
}
export default ProtectedRoute;
