import { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useDispatch } from "react-redux";
import api from "@/common/axios";
import { logout, isTokenValid } from "@/store/auth";

function CheckAuth({ children }) {
  const location = useLocation();
  const dispatch = useDispatch();
  const [loading, setLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const verifyAuth = async () => {
      const token = localStorage.getItem("token") || localStorage.getItem("authToken");

      if (!token || !isTokenValid(token)) {
        dispatch(logout());
        if (!cancelled) {
          setIsAuthenticated(false);
          setLoading(false);
        }
        return;
      }

      try {
        const response = await api.get("/checkauth", {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const isValidAdmin = Boolean(
          response.data?.success && response.data?.user?.role === "admin"
        );
        if (!response.data?.success) {
          dispatch(logout());
        }
        if (!cancelled) {
          setIsAuthenticated(isValidAdmin);
        }
      } catch (error) {
        console.error("Auth check failed:", error);
        dispatch(logout());
        if (!cancelled) {
          setIsAuthenticated(false);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    verifyAuth();

    return () => {
      cancelled = true;
    };
  }, [location.pathname, dispatch]);


  // Show a loading indicator while the auth check is in progress
  if (loading) {
    // console.log("Auth status loading...");
    return (
      <div className="flex justify-center items-center mt-64">
        <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }
  

  // Redirect authenticated users trying to access the login page
  if (isAuthenticated && location.pathname === "/admin/login") {
    return <Navigate to="/admin/dashboard" replace />;
  }

  // Redirect unauthenticated users trying to access admin routes
  if (!isAuthenticated && location.pathname.includes("/admin") && location.pathname !== "/admin/login") {
    return <Navigate to="/admin/login" replace />;
  }

  // Render children when auth is confirmed
  return children;
}

export default CheckAuth;
