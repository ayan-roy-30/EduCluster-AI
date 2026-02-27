import { createBrowserRouter } from "react-router";
import { Root } from "./components/Root";
import { Home } from "./components/Home";
import { NotFound } from "./components/NotFound";

export const router = createBrowserRouter([
  {
    path: "/",
    Component: Root,
    children: [
      { index: true, Component: Home },
      {
        path: "login/teacher",
        lazy: async () => {
          const { TeacherLogin } = await import("./components/TeacherLogin");
          return { Component: TeacherLogin };
        },
      },
      {
        path: "login/student",
        lazy: async () => {
          const { StudentLogin } = await import("./components/StudentLogin");
          return { Component: StudentLogin };
        },
      },
      {
        path: "forgot-password",
        lazy: async () => {
          const { ForgotPassword } = await import("./components/ForgotPassword");
          return { Component: ForgotPassword };
        },
      },
      {
        path: "student",
        lazy: async () => {
          const { ProtectedStudentDashboard } = await import("./components/ProtectedDashboards");
          return { Component: ProtectedStudentDashboard };
        },
      },
      {
        path: "teacher",
        lazy: async () => {
          const { ProtectedTeacherDashboard } = await import("./components/ProtectedDashboards");
          return { Component: ProtectedTeacherDashboard };
        },
      },
      // 404 catch-all — must be last
      {
        path: "*",
        Component: NotFound,
      },
    ],
  },
]);
