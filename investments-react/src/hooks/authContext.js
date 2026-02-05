import axios from "axios";
import { useNavigate } from "react-router-dom";
import React, { useContext, useState } from "react";

const API_URL = process.env.REACT_APP_API_URL || "http://localhost:8000";

const AuthContext = React.createContext();
const AuthUpdateContext = React.createContext();
const AuthLoginContext = React.createContext();
const AuthRegisterContext = React.createContext();
const AuthLogoutContext = React.createContext();

export function useAuth() {
  return useContext(AuthContext);
}

export function useAuthUpdate() {
  return useContext(AuthUpdateContext);
}

export function useAuthLogin() {
  return useContext(AuthLoginContext);
}

export function useAuthRegister() {
  return useContext(AuthRegisterContext);
}

export function useAuthLogout() {
  return useContext(AuthLogoutContext);
}

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => {
    return JSON.parse(localStorage.getItem("auth"));
  });
  const navigate = useNavigate();
  const baseURL = API_URL + "/nala/api";

  // return {
  //   login,
  //   register,
  //   logout,
  //   getAccessToken,
  //   getRefreshToken,
  //   setAuthData,
  // };

  // Login the user
  function login(data) {
    return axios.post(`${baseURL}/auth/login/`, data).then((res) => {
      // Registering the account and tokens in the store
      setAuthData(res.data);
      navigate("/");
    });
    // .catch((err) => {
    //   console.log("catch");
    //   console.log(err);
    // });
  }

  // Register the user
  function register(data) {
    return axios.post(`${baseURL}/auth/register/`, data).then((res) => {
      // Registering the account and tokens in the store
      setAuth(res.data);
      navigate("/");
    });
  }

  // Logout the user
  function logout() {
    localStorage.removeItem("auth");
    setAuth(null);
    navigate("/login");
  }

  // // Get the user
  // function getUser() {
  //   const currentAuth =
  //     auth || JSON.parse(localStorage.getItem("auth")) || null;
  //   if (currentAuth) {
  //     return currentAuth.user;
  //   } else {
  //     return null;
  //   }
  // }

  // // Get the access token
  // function getAccessToken() {
  //   const currentAuth = auth || JSON.parse(localStorage.getItem("auth"));
  //   return currentAuth.access;
  // }

  // // Get the refresh token
  // function getRefreshToken() {
  //   const currentAuth = auth || JSON.parse(localStorage.getItem("auth"));
  //   return currentAuth.refresh;
  // }

  // Set the access, token and user property
  function setAuthData(data) {
    localStorage.setItem("auth", JSON.stringify(data));
    setAuth(data);
  }

  return (
    <AuthContext.Provider value={auth}>
      <AuthUpdateContext.Provider value={setAuthData}>
        <AuthRegisterContext.Provider value={register}>
          <AuthLoginContext.Provider value={login}>
            <AuthLogoutContext.Provider value={logout}>
              {children}
            </AuthLogoutContext.Provider>
          </AuthLoginContext.Provider>
        </AuthRegisterContext.Provider>
      </AuthUpdateContext.Provider>
    </AuthContext.Provider>
  );
}
