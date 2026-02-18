import React from "react";
import { useNavigate } from "react-router-dom";
import { useAuthLogin } from "../../hooks/authContext";
import { useLocaleUpdate } from "../../hooks/localeContext";
import { Button, Form, Input, message } from "antd";

const SubmitButton = ({ form }) => {
  const [submittable, setSubmittable] = React.useState(false);

  // Watch all values
  const values = Form.useWatch([], form);
  React.useEffect(() => {
    form
      .validateFields({
        validateOnly: true,
      })
      .then(
        () => {
          setSubmittable(true);
        },
        () => {
          setSubmittable(false);
        }
      );
  }, [values, form]);
  return (
    <Button type="primary" htmlType="submit" disabled={!submittable}>
      Submit
    </Button>
  );
};

function LoginForm() {
  const [errorMessage, contextHolder] = message.useMessage();

  const login = useAuthLogin();
  const navigate = useNavigate();

  const saveLocale = useLocaleUpdate();

  const [form] = Form.useForm();

  const showError = (message) => {
    errorMessage.open({
      type: "error",
      duration: 10,
      content: message,
    });
  };

  const onFinishFailed = (errorInfo) => {
    showError(errorInfo);
  };

  const handleSubmit = (values, form) => {
    login(values)
      .then(() => {
        const savedAuth = JSON.parse(localStorage.getItem("auth"));
        saveLocale(savedAuth.user.language);
        navigate("/portfolioreturn/");
      })
      .catch((err) => {
        if (err.response && err.response.status && err.response.status !== 200)
          showError(err.response.data.detail);
        else if (err.message) showError(err.message);
        else {
          showError("Something when wrong with the login");
        }
      });
  };

  return (
    <>
      {contextHolder}
      <h1>Login</h1>

      <Form
        form={form}
        name="login"
        labelCol={{
          span: 4,
        }}
        wrapperCol={{
          span: 12,
        }}
        style={{
          maxWidth: 600,
        }}
        initialValues={{}}
        onFinish={handleSubmit}
        onFinishFailed={onFinishFailed}
        autoComplete="off"
      >
        {/* <Form.Item align="center">
          <Text type="danger">{error}</Text>
        </Form.Item> */}

        <Form.Item
          label="Username"
          name="username"
          rules={[
            {
              required: true,
              message: "Please input your username!",
            },
          ]}
        >
          <Input />
        </Form.Item>

        <Form.Item
          label="Password"
          name="password"
          rules={[
            {
              required: true,
              message: "Please input your password!",
            },
          ]}
        >
          <Input.Password />
        </Form.Item>

        <Form.Item
          wrapperCol={{
            offset: 4,
            span: 16,
          }}
        >
          <SubmitButton form={form} />
        </Form.Item>
      </Form>
    </>
  );
}
export default LoginForm;
