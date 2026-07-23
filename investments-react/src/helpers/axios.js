import axios from "axios";
import createAuthRefreshInterceptor from "axios-auth-refresh";

const API_URL = process.env.REACT_APP_API_URL || "http://localhost:8000";
// console.log("process.env.REACT_APP_API_URL", process.env.REACT_APP_API_URL);

const axiosService = axios.create({
  baseURL: API_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

axiosService.interceptors.request.use(async (config) => {
  /**
    * Retrieving the access token from the localStorage
    and adding it to the headers of the request.
    * Guard: if there is no "auth" (e.g. after logout) skip adding the header
    * instead of letting JSON.parse throw on null.
    */
  const raw = localStorage.getItem("auth");
  if (raw) {
    const { access } = JSON.parse(raw);
    config.headers.Authorization = `Bearer ${access}`;
  }
  return config;
});

axiosService.interceptors.response.use(
  (res) => Promise.resolve(res),
  (err) => Promise.reject(err),
);

const refreshAuthLogic = async (failedRequest) => {
  const { refresh } = JSON.parse(localStorage.getItem("auth"));
  return axios
    .post(
      // The router is mounted under /nala/api/ (see nala/urls.py):
      // without the "nala" prefix the refresh request always 404'd.
      "/nala/api/auth/refresh/",
      { refresh },
      { baseURL: API_URL },
    )
    .then((resp) => {
      const auth = JSON.parse(localStorage.getItem("auth"));
      auth.access = resp.data.access;
      // ROTATE_REFRESH_TOKENS + BLACKLIST_AFTER_ROTATION are on server-side:
      // the server returns a new refresh token and blacklists the old one, so we
      // must persist it, otherwise the next refresh fails.
      if (resp.data.refresh) auth.refresh = resp.data.refresh;
      localStorage.setItem("auth", JSON.stringify(auth));
      // axios-auth-refresh retries the failed request: hand it the fresh access
      // token (no page reload, so the UI doesn't flicker).
      failedRequest.response.config.headers.Authorization = `Bearer ${resp.data.access}`;
    })
    .catch(() => {
      // Refresh token expired/invalid: session is really over -> back to login.
      localStorage.removeItem("auth");
      window.location.reload();
    });
};

createAuthRefreshInterceptor(axiosService, refreshAuthLogic);
export function fetcher(url) {
  console.log("fetcher");
  console.log(url);
  return axiosService.get(url).then((res) => res.data);
}
export default axiosService;
