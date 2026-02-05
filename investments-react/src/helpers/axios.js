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
    and adding it to the headers of the request
    */
  const { access } = JSON.parse(localStorage.getItem("auth"));
  config.headers.Authorization = `Bearer ${access}`;
  return config;
});

axiosService.interceptors.response.use(
  (res) => Promise.resolve(res),
  (err) => Promise.reject(err)
);

const refreshAuthLogic = async (failedRequest) => {
  const { refresh } = JSON.parse(localStorage.getItem("auth"));
  return axios
    .post(
      "/api/auth/refresh/",
      { refresh: refresh },
      {
        baseURL: API_URL,
        // headers: {
        //   Authorization: `Bearer ${refresh}`,
        // },
      }
    )
    .then((resp) => {
      let auth = JSON.parse(localStorage.getItem("auth"));
      auth.access = resp.data.access;
      localStorage.setItem("auth", JSON.stringify(auth));
    })
    .catch(() => {
      localStorage.removeItem("auth");
    })
    .finally(() => {
      window.location.reload(); // Refresh the page after success or failure so that i can update the auth state. i cannot use the authContext from there as this is a js code out of react components or hooks...
    });
};

createAuthRefreshInterceptor(axiosService, refreshAuthLogic);
export function fetcher(url) {
  console.log("fetcher");
  console.log(url);
  return axiosService.get(url).then((res) => res.data);
}
export default axiosService;
