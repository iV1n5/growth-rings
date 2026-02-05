import { useAuth, useAuthLogout } from "../../hooks/authContext";
import { Dropdown, Button } from "antd";

export default function KolaLoginButton() {
  const auth = useAuth();
  const logout = useAuthLogout();

  let items = [];

  if (auth) {
    items = [
      // {
      //   key: "1",
      //   label: <Link to={`/auth/user/${auth.user.id}`}>Profile</Link>,
      // },
      {
        key: "2",
        label: (
          <span onClick={logout} style={{ cursor: "pointer" }}>
            Logout
          </span>
        ),
      },
    ];
  }

  return auth && auth.user ? (
    <Dropdown
      menu={{
        items,
      }}
      placement="bottom"
    >
      <Button>{auth.user.first_name}</Button>
    </Dropdown>
  ) : (
    <Button onClick={() => (window.location.href = "/login")}>Login</Button>
  );
}
