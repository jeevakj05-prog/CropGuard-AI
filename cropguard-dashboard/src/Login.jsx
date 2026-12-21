
import { useState } from "react";
import { signInWithCustomToken, updateProfile } from "firebase/auth";
import { auth } from "./firebase";
import "./Login.css";

// Public cloud authentication API
const AUTH_API = import.meta.env.VITE_AUTH_API_URL;

export default function Login() {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function handleLogin(e) {
    e.preventDefault();
    setMessage("");

    if (!name.trim() || !password) {
      setMessage("Enter your name and password.");
      return;
    }

    if (!AUTH_API) {
      setMessage("Authentication server is not configured.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${AUTH_API}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          name: name.trim(),
          password
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Login failed.");
      }

      const userCredential = await signInWithCustomToken(
        auth,
        data.token
      );

      await updateProfile(userCredential.user, {
        displayName: data.name
      });

    } catch (error) {
      console.error("Login error:", error);
      setMessage(error.message || "Unable to login. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-background-card">
        <div className="login-farm-image">
          <div className="login-overlay"></div>

          <div className="login-card">
            <div className="login-logo">
              <span>🌱</span>
              <div>
                <h2>CropGuard AI</h2>
                <small>Smart Agriculture Platform</small>
              </div>
            </div>

            <h1>Welcome Back</h1>

            <p className="login-subtitle">
              Sign in to monitor and protect your farm.
            </p>

            <form onSubmit={handleLogin}>
              <label>Name</label>

              <input
                type="text"
                placeholder="Enter your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />

              <label>Password</label>

              <input
                type="password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />

              <button
                type="submit"
                className="login-submit"
                disabled={loading}
              >
                {loading ? "Please wait..." : "Login"}
              </button>
            </form>

            {message && (
              <p className="login-message" role="alert">
                {message}
              </p>
            )}

            <p className="login-footer">
              © 2026 CropGuard AI · Smart Farming
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
