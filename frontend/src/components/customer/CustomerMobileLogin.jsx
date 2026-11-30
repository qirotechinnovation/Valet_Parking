import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getApiBaseUrl } from "../../api/apiConfig";

/**
 * /customer-mobile/:phone
 *
 * Passwordless entry for customers arriving from a phone-based portal link.
 */
function CustomerMobileLogin() {
  const navigate = useNavigate();
  const { phone } = useParams();
  const [error, setError] = useState("");

  useEffect(() => {
    if (!phone) {
      setError("The Customer Portal link does not include a phone number.");
      return;
    }

    // Discard any legacy token query string; phone-only portal links are valid.
    window.history.replaceState({}, document.title, window.location.pathname);

    (async () => {
      try {
        const res = await fetch(`${getApiBaseUrl()}/api/auth/customer-token-login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone }),
        });

        const data = await res.json();

        if (!res.ok || !data.success) {
          setError(data.message || "Unable to open this Customer Portal.");
          return;
        }

        localStorage.setItem("access_token", data.session.access_token);
        localStorage.removeItem("refresh_token");
        localStorage.setItem("user", JSON.stringify(data.user));

        navigate("/customer-dashboard", { replace: true });
      } catch {
        setError("Unable to connect to the server.");
      }
    })();
  }, [phone, navigate]);

  if (error) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#1a0a0e",
          color: "#fff",
          fontFamily: "inherit",
          padding: 24,
        }}
      >
        <div style={{ textAlign: "center", maxWidth: 400 }}>
          <h2 style={{ color: "#c9a94e", marginBottom: 12 }}>Access Error</h2>
          <p style={{ color: "#ccc" }}>{error}</p>
          <p style={{ color: "#ccc", fontSize: 14 }}>
            Please check the phone number in the link or ask the valet to resend it.
          </p>
          <button
            onClick={() => navigate("/")}
            style={{
              marginTop: 20,
              padding: "10px 28px",
              background: "#c9a94e",
              color: "#1a0a0e",
              border: "none",
              borderRadius: 8,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Go to Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#1a0a0e",
        color: "#c9a94e",
        fontFamily: "inherit",
      }}
    >
      <div style={{ textAlign: "center" }}>
        <div
          className="spinner"
          style={{
            width: 40,
            height: 40,
            border: "4px solid rgba(201,169,78,0.2)",
            borderTopColor: "#c9a94e",
            borderRadius: "50%",
            animation: "spin 0.8s linear infinite",
            margin: "0 auto 16px",
          }}
        />
        <p>Signing you in…</p>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    </div>
  );
}

export default CustomerMobileLogin;
