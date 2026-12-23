import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth } from "./firebase";
import Login from "./Login";
import "./App.css";


const API_URL = import.meta.env.VITE_API_URL;

function App() {
  const [user, setUser] = useState(null);
const [authLoading, setAuthLoading] = useState(true);

useEffect(() => {
  const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
    setUser(currentUser);
    setAuthLoading(false);
  });

  return () => unsubscribe();
}, []);

  const [activePage, setActivePage] = useState("Dashboard");
  const [selectedFile, setSelectedFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [weather, setWeather] = useState(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState("");
  const [locationName, setLocationName] = useState("Detecting location...");
  const [cityInput, setCityInput] = useState("");
  const [selectedWeatherMetric, setSelectedWeatherMetric] = useState("humidity");
  const [selectedForecastDay, setSelectedForecastDay] = useState(0);

  const totalPredictions = history.length;
  const healthyCount = history.filter(item =>
    item.disease.toLowerCase().includes("healthy")
  ).length;
  const diseasedCount = totalPredictions - healthyCount;
  const latestResult = result || history[0] || null;

      async function loadHistory() {
    setHistoryLoading(true);

    try {
      const response = await fetch(`${API_URL}/history`);
      const responseText = await response.text();

let data;

try {
  data = JSON.parse(responseText);
} catch {
  throw new Error(
    `Server returned invalid response. Status: ${response.status}. Response: ${responseText || "Empty response"}`
  );
}

      if (!response.ok || data.status !== "success") {
        throw new Error(data.message || "Unable to load prediction history.");
      }

      const formattedHistory = Array.isArray(data.history)
        ? data.history.map((item) => ({
            ...item,
            date: item.created_at
              ? new Date(item.created_at).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                  hour12: true,
                })
              : "Date Not Available",
          }))
        : [];

      setHistory(formattedHistory);
    } catch (err) {
      console.error("History error:", err);
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function fetchWeather(latitude, longitude, name) {
    setWeatherLoading(true);
    setWeatherError("");

    try {
      const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`;
      const response = await fetch(weatherUrl);

      if (!response.ok) {
        throw new Error("Unable to retrieve weather data.");
      }

      const data = await response.json();
      setWeather(data);
      setLocationName(name);
    } catch (err) {
      setWeather(null);
      setWeatherError(err.message || "Unable to retrieve weather data.");
    } finally {
      setWeatherLoading(false);
    }
  }

  function getAutomaticWeather() {
    if (!navigator.geolocation) {
      setWeatherError("Location access is not supported by this browser.");
      return;
    }

    setWeatherLoading(true);
    navigator.geolocation.getCurrentPosition(
      position => {
        fetchWeather(
          position.coords.latitude,
          position.coords.longitude,
          "Your Current Location"
        );
      },
      () => {
        setWeatherLoading(false);
        setWeatherError("Location permission was denied.");
      }
    );
  }

  async function searchCity(event) {
    event.preventDefault();

    if (!cityInput.trim()) {
      setWeatherError("Please enter a city name.");
      return;
    }

    setWeatherLoading(true);
    setWeatherError("");

    try {
      const geocodeResponse = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityInput.trim())}&count=1&language=en&format=json`
      );
      const geocodeData = await geocodeResponse.json();

      if (!geocodeData.results?.length) {
        throw new Error("City not found. Try a nearby major city.");
      }

      const place = geocodeData.results[0];
      await fetchWeather(
        place.latitude,
        place.longitude,
        place.name + (place.admin1 ? `, ${place.admin1}` : "")
      );
    } catch (err) {
      setWeatherLoading(false);
      setWeatherError(err.message || "Unable to find that city.");
    }
  }

  function getWeatherDescription(code) {
    if (code === 0) return "Clear sky";
    if (code <= 3) return "Partly cloudy";
    if (code <= 48) return "Foggy";
    if (code <= 57) return "Light drizzle";
    if (code <= 67) return "Rain";
    if (code <= 77) return "Snow";
    if (code <= 82) return "Rain showers";
    if (code <= 99) return "Thunderstorm";
    return "Unknown conditions";
  }

  function getWeatherRisk() {
    if (!weather) return null;

    const humidity = weather.current.relative_humidity_2m;
    const rain = weather.current.precipitation;

    if (humidity >= 85 || rain >= 5) {
      return {
        level: "High",
        message: "High moisture conditions may favor fungal or bacterial leaf diseases. Inspect crops regularly and improve field ventilation."
      };
    }

    if (humidity >= 70 || rain > 0) {
      return {
        level: "Medium",
        message: "Moist conditions are possible. Monitor leaves and avoid excessive overhead watering."
      };
    }

    return {
      level: "Low",
      message: "Current weather indicators do not show elevated moisture risk. Continue routine crop monitoring."
    };
  }

  function getCombinedRisk() {
    const weatherAlert = getWeatherRisk();
    const reasons = [];
    let level = "Low";

    if (weatherAlert?.level === "High") {
      level = "High";
      reasons.push("Current weather conditions indicate high moisture-related disease risk.");
    } else if (weatherAlert?.level === "Medium") {
      level = "Medium";
      reasons.push("Weather conditions indicate moderate moisture-related disease risk.");
    } else if (weatherAlert) {
      reasons.push("Current weather conditions indicate low general disease risk.");
    } else {
      reasons.push("Weather data is unavailable for a complete assessment.");
    }

    if (latestResult) {
      const risk = getRisk(latestResult.confidence, latestResult.disease);
      if (risk === "High Risk") {
        level = "High";
        reasons.push("The latest leaf screening result has high confidence for a disease.");
      } else if (risk === "Medium Risk" && level !== "High") {
        level = "Medium";
        reasons.push("The latest leaf screening result shows a medium disease risk.");
      }
    } else {
      reasons.push("No leaf image has been analyzed yet.");
    }

    return { level, reasons };
  }

  useEffect(() => {
  if (!user) return;

  loadHistory();
  getAutomaticWeather();
}, [user]);

  function handleImageChange(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  setSelectedFile(file);
  setError("");
  setResult(null);

  const reader = new FileReader();
  reader.onload = () => setPreview(reader.result);
  reader.readAsDataURL(file);
}

  async function predictDisease() {
  if (!selectedFile) {
    setError("Please select a crop leaf image first.");
    return;
  }

  setLoading(true);
  setError("");
  setResult(null);

  try {
    const formData = new FormData();
    formData.append("file", selectedFile);

    const response = await fetch(`${API_URL}/predict`, {
      method: "POST",
      body: formData
    });

    const data = await response.json();

    if (!response.ok || data.status !== "success") {
      throw new Error(data.message || "Prediction failed.");
    }

    setResult({
  id: data.id,
  disease: data.disease,
  confidence: data.confidence,
  result_type: data.result_type,
  message: data.message,
  date: new Date().toLocaleString(),
  image: preview
});

await loadHistory();

} catch (err) {
  setError(err.message || "Unable to connect to prediction server.");
} finally {
  setLoading(false);
}
}

  // RISK LEVEL
  function getRisk(confidence, disease, resultType) {
  if (resultType === "unknown") return "Unknown";
  if (disease.toLowerCase().includes("healthy")) return "Healthy";
  if (confidence >= 85) return "High Risk";
  if (confidence >= 60) return "Medium Risk";
  return "Low Risk";
}

  // TREATMENT RECOMMENDATIONS
  function getTreatment(disease) {
    if (disease.toLowerCase().includes("healthy")) {
      return {
        title: "Healthy Crop",
        advice: [
          "Continue regular crop monitoring.",
          "Maintain proper irrigation and soil nutrition.",
          "Inspect leaves regularly for early symptoms."
        ]
      };
    }

    return {
      title: `Recommendations for ${disease.replaceAll("_", " ")}`,
      advice: [
        "Remove severely affected leaves when appropriate.",
        "Avoid excessive moisture on leaf surfaces.",
        "Maintain proper spacing and field ventilation.",
        "Consult a local agricultural expert for confirmed treatment.",
        "Use only locally approved crop protection products as directed."
      ]
    };
  }

  // CLEAR SQLITE HISTORY
  async function clearHistory() {
    const confirmed = window.confirm(
      "Are you sure you want to clear all prediction history?"
    );

    if (!confirmed) return;

    try {
      const response = await fetch(`${API_URL}/history`, {
        method: "DELETE"
      });

      const data = await response.json();

      if (!response.ok || data.status !== "success") {
        throw new Error(data.message || "Unable to clear history");
      }

      setHistory([]);
      setResult(null);
      alert("Prediction history cleared successfully!");
    } catch (err) {
      alert(err.message || "Unable to clear database history.");
    }
  }

  const menuItems = [
    { name: "Dashboard", icon: "▦" },
    { name: "AI Detection", icon: "◎" },
    { name: "Weather", icon: "☀" },
    { name: "Early Warning", icon: "⚠" },
    { name: "Treatment", icon: "✚" },
    { name: "History", icon: "▤" }
  ];

  const recentHistory = history.slice(0, 5);
const weatherRisk = getWeatherRisk();

// INGA ANALYTICS JAVASCRIPT CODE ADD PANNUVOM

  // PREDICTION ANALYTICS

  const diseaseCounts = history.reduce((counts, item) => {
    const disease = (item.disease || "Unknown").replaceAll("_", " ");
    counts[disease] = (counts[disease] || 0) + 1;
    return counts;
  }, {});

  const diseaseAnalytics = Object.entries(diseaseCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  const weeklyAnalytics = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));

    const count = history.filter(item => {
      if (!item.created_at) return false;

      const itemDate = new Date(item.created_at);

      return (
        itemDate.getFullYear() === date.getFullYear() &&
        itemDate.getMonth() === date.getMonth() &&
        itemDate.getDate() === date.getDate()
      );
    }).length;

    return {
      day: date.toLocaleDateString("en-IN", { weekday: "short" }),
      count
    };
  });

  const maxWeeklyCount = Math.max(
    ...weeklyAnalytics.map(item => item.count),
    1
  );

  const healthyPercentage = totalPredictions
    ? Math.round((healthyCount / totalPredictions) * 100)
    : 0;

  const diseasedPercentage = totalPredictions
    ? 100 - healthyPercentage
    : 0;


  // REUSABLE WEATHER DISPLAY
  function WeatherMetrics() {
    if (weatherLoading && !weather) {
      return <p>Fetching live weather data...</p>;
    }

    if (!weather) {
      return (
        <p className="error-message">
          {weatherError || "Weather data is not available."}
        </p>
      );
    }

    const current = weather.current;

    return (
      <>
        <h3>{locationName}</h3>
        <h2 style={{ fontSize: "38px", margin: "12px 0" }}>
          {current.temperature_2m}°C
        </h2>
        <p>{getWeatherDescription(current.weather_code)}</p>

        <div className="stats-grid">
          <div className="stat-card">
            <p>Humidity</p>
            <h2>{current.relative_humidity_2m}%</h2>
          </div>
          <div className="stat-card">
            <p>Rainfall</p>
            <h2>{current.precipitation} mm</h2>
          </div>
          <div className="stat-card">
            <p>Wind Speed</p>
            <h2>{current.wind_speed_10m} km/h</h2>
          </div>
        </div>
      </>
    );
  }
if (authLoading) {
  return <div style={{
    minHeight: "100vh",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    background: "#071b10",
    color: "white"
  }}>
    Loading CropGuard AI...
  </div>;
}

if (!user) {
  return <Login />;
}
  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-icon">🌱</span>
          <div>
            <h2>CropGuard</h2>
            <small>AI Agriculture</small>
          </div>
        </div>

        <p className="menu-heading">MAIN MENU</p>

        <nav className="side-menu">
          {menuItems.map(item => (
            <button
              key={item.name}
              className={
                activePage === item.name
                  ? "menu-item active"
                  : "menu-item"
              }
              onClick={() => setActivePage(item.name)}
            >
              <span>{item.icon}</span>
              {item.name}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="online-status">
            <span className="status-dot"></span>
            CNN Model Ready
          </div>
          <p>CropGuard AI v1.0</p>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <h1>{activePage}</h1>
            <p>Smart Crop Disease Early Warning System</p>
          </div>

          <div className="profile">
  <span className="profile-icon">👨‍🌾</span>

  <div>
    <strong>{user?.displayName || "Farmer"}</strong>
    <small>Farm Manager</small>
  </div>

  <button
    className="logout-button"
    onClick={async () => {
      try {
        await signOut(auth);
      } catch (error) {
        console.error("Logout failed:", error);
      }
    }}
  >
    ↪ Logout
  </button>
</div>
        </header>

        {/* DASHBOARD */}
        {activePage === "Dashboard" && (
          <>
            <section className="welcome-section">
              <div>
                <h2>Welcome to CropGuard AI 🌿</h2>
                <p>
                  Monitor crop health, detect diseases and protect your farm.
                </p>
              </div>
              <button
                className="primary-button"
                onClick={() => setActivePage("AI Detection")}
              >
                + New Prediction
              </button>
                        </section>

            {/* ANALYTICS CODE HERE */}

            
<section className="dashboard-grid">

  <div
    className="stat-card clickable-card"
    onClick={() => setActivePage("History")}
    title="View prediction history"
  >
    <div className="stat-icon purple">▦</div>
    <p>Total Predictions</p>
    <h2>{totalPredictions}</h2>
    <small>View all recorded predictions →</small>
  </div>

  <div
    className="stat-card clickable-card"
    onClick={() => setActivePage("History")}
    title="View healthy predictions"
  >
    <div className="stat-icon green">✓</div>
    <p>Healthy Crops</p>
    <h2>{healthyCount}</h2>
    <small>View healthy predictions →</small>
  </div>

  <div
    className="stat-card clickable-card"
    onClick={() => setActivePage("History")}
    title="View diseased predictions"
  >
    <div className="stat-icon red">⚠</div>
    <p>Diseases Detected</p>
    <h2>{diseasedCount}</h2>
    <small>View diseased predictions →</small>
  </div>

  <div
    className="stat-card clickable-card"
    onClick={() => setActivePage("AI Detection")}
    title="Open AI Detection"
  >
    <div className="stat-icon orange">◉</div>
    <p>Model Classes</p>
    <h2>38</h2>
    <small>Explore CNN classification →</small>
  </div>

</section>

  {/* ANALYTICS DASHBOARD */}
  <section className="analytics-section">
    <div className="analytics-heading">
      <div>
        <h2>Prediction Analytics</h2>
        <p>Insights from your crop disease predictions</p>
      </div>
      <span className="live-label">● LIVE ANALYTICS</span>
    </div>

    <div className="analytics-grid">

      {/* HEALTHY VS DISEASED */}
      <div className="panel analytics-card">
        <h3>Healthy vs Diseased</h3>
        <p>Overall crop health distribution</p>

        <div
          className="donut-chart"
          style={{
            background: `conic-gradient(
              #38d996 0% ${healthyPercentage}%,
              #ff7070 ${healthyPercentage}% 100%
            )`
          }}
        >
          <div className="donut-center">
            <strong>{totalPredictions}</strong>
            <span>Total</span>
          </div>
        </div>

        <div className="chart-legend">
          <span>🟢 Healthy: {healthyPercentage}%</span>
          <span>🔴 Diseased: {diseasedPercentage}%</span>
        </div>
      </div>

      {/* DISEASE DISTRIBUTION */}
      <div className="panel analytics-card">
        <h3>Disease Distribution</h3>
        <p>Top detected crop diseases</p>

        {diseaseAnalytics.length > 0 ? (
          diseaseAnalytics.map(([disease, count]) => (
            <div className="bar-item" key={disease}>
              <div className="bar-label">
                <span>{disease}</span>
                <strong>{count}</strong>
              </div>

              <div className="bar-track">
                <div
                  className="bar-fill"
                  style={{
                    width: `${(count / totalPredictions) * 100}%`
                  }}
                />
              </div>
            </div>
          ))
        ) : (
          <p>No prediction data available yet.</p>
        )}
      </div>

      {/* WEEKLY PREDICTION TREND */}
      <div className="panel analytics-card weekly-card">
        <h3>Weekly Prediction Trend</h3>
        <p>Predictions recorded over the last 7 days</p>

        <div className="weekly-chart">
          {weeklyAnalytics.map((item, index) => (
            <div className="weekly-column" key={index}>
              <strong>{item.count}</strong>

              <div className="weekly-track">
                <div
                  className="weekly-fill"
                  style={{
                    height: `${(item.count / maxWeeklyCount) * 100}%`
                  }}
                />
              </div>

              <span>{item.day}</span>
            </div>
          ))}
        </div>
      </div>

    </div>
  </section>
            <section className="dashboard-grid">
              <div className="panel detection-panel">
                <div className="panel-heading">
                  <div>
                    <h3>AI Crop Disease Detection</h3>
                    <p>Upload a leaf image to identify crop diseases.</p>
                  </div>
                  <span className="live-label">● AI READY</span>
                </div>

                <div className="upload-area">
                  <div className="upload-symbol">📷</div>
                  <h3>Upload Crop Leaf Image</h3>
                  <p>Choose a clear JPG, PNG or WEBP image.</p>

                  <label className="upload-button">
                    Choose Image
                    <input type="file" accept="image/*" onChange={handleImageChange} />
                  </label>

                  {preview && (
                    <div className="preview-container">
                      <img src={preview} alt="Selected crop leaf" />
                      <p>{selectedFile?.name}</p>
                    </div>
                  )}

                  <button
                    className="primary-button predict-button"
                    onClick={predictDisease}
                    disabled={loading || !selectedFile}
                  >
                    {loading ? "Analyzing Image..." : "🔍 Predict Disease"}
                  </button>

                  {error && <p className="error-message">{error}</p>}

                  
{result && (
  <div className="prediction-result">
    <h3>
      {result.result_type === "unknown"
        ? "Unknown Disease Detection"
        : "Prediction Result"}
    </h3>

    {result.result_type === "unknown" ? (
      <div className="unknown-result">
        <h2>Unknown / Not Supported</h2>
        <p>
          {result.message ||
            "This image is not confidently identified by the trained model."}
        </p>
        <p>Please upload a supported crop leaf image.</p>
      </div>
    ) : (
      <>
        <div className="confidence-section">
          <div className="confidence-header">
            <span>Prediction Confidence</span>
            <strong>{Number(result.confidence).toFixed(2)}%</strong>
          </div>

          <div className="confidence-track">
            <div
              className="confidence-fill"
              style={{
                width: `${Math.min(100, Math.max(0, Number(result.confidence) || 0))}%`
              }}
            />
          </div>
        </div>

        <p>
          Disease: <strong>{result.disease.replaceAll("_", " ")}</strong>
        </p>

        <p>
          Confidence: <strong>{result.confidence}%</strong>
        </p>

        <span className="result-risk">
          {getRisk(result.confidence, result.disease, result.result_type)}
        </span>
      </>
    )}
  </div>
)}

                </div>
              </div>

              <div className="right-column">
                <div className="panel weather-panel">
                  <div className="panel-heading">
                    <h3>Live Weather Monitoring</h3>
                    <span>🌤</span>
                  </div>

                  {weather ? (
                    <>
                      <p>{locationName}</p>
                      <h2>{weather.current.temperature_2m}°C</h2>
                      <p>{getWeatherDescription(weather.current.weather_code)}</p>
                      <div className="weather-metrics">
                        <div>
                          <span>💧 Humidity</span>
                          <strong>{weather.current.relative_humidity_2m}%</strong>
                        </div>
                        <div>
                          <span>🌧 Rainfall</span>
                          <strong>{weather.current.precipitation} mm</strong>
                        </div>
                      </div>
                    </>
                  ) : (
                    <p>{weatherLoading ? "Loading weather..." : weatherError || "Weather unavailable"}</p>
                  )}

                  <button
                    className="text-button"
                    onClick={() => setActivePage("Weather")}
                  >
                    View Weather →
                  </button>
                </div>

                <div className="panel warning-panel">
                  <h3>Early Warning System</h3>
                  <div className="warning-item">
                    <span className="warning-dot orange-dot"></span>
                    <div>
                      <strong>Monitor crop conditions</strong>
                      <p>Upload leaf images for disease screening.</p>
                    </div>
                  </div>
                  <div className="warning-item">
                    <span className="warning-dot green-dot"></span>
                    <div>
                      <strong>Prevention reminder</strong>
                      <p>Inspect crops regularly for visible symptoms.</p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section className="panel history-panel">
              <div className="panel-heading">
                <div>
                  <h3>Recent Prediction History</h3>
                  <p>Your latest crop disease detection results.</p>
                </div>
                <button
                  className="text-button"
                  onClick={() => setActivePage("History")}
                >
                  View All →
                </button>
              </div>
              <HistoryTable items={recentHistory} />
            </section>
          </>
        )}

        {/* AI DETECTION */}
        {activePage === "AI Detection" && (
          <section className="panel page-panel">
            <h2>AI Crop Disease Detection</h2>
            <p>Upload a crop leaf image and analyze it using your trained CNN model.</p>

            <div className="upload-area">
              <div className="upload-symbol">🌿</div>
              <h3>Select Crop Leaf Image</h3>

              <label className="upload-button">
                Browse Image
                <input type="file" accept="image/*" onChange={handleImageChange} />
              </label>

              {preview && (
                <img className="large-preview" src={preview} alt="Leaf preview" />
              )}

              <button
                className="primary-button predict-button"
                onClick={predictDisease}
                disabled={loading || !selectedFile}
              >
                {loading ? "Analyzing..." : "Predict Disease"}
              </button>

              {error && <p className="error-message">{error}</p>}

              {result && (
                <div className="prediction-result">
                  <h3>Prediction Result</h3>
                  <p>Disease: <strong>{result.disease.replaceAll("_", " ")}</strong></p>
                  <p>Confidence: <strong>{result.confidence}%</strong></p>
                  <p>Risk: {getRisk(result.confidence, result.disease)}</p>
                </div>
              )}
            </div>
          </section>
        )}        {/* LIVE WEATHER */}
        {activePage === "Weather" && (
          <section className="panel page-panel">
            <div className="panel-heading">
              <div>
                <h2>Live Weather Monitoring 🌤</h2>
                <p>Interactive weather insights and smart farming guidance.</p>
              </div>
              <span className="live-label">● LIVE API</span>
            </div>

            <div className="panel" style={{ marginTop: "20px" }}>
              <h3>Select Weather Location</h3>
              <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", margin: "15px 0" }}>
                <button className="primary-button" onClick={getAutomaticWeather} disabled={weatherLoading}>
                  📍 Use My Current Location
                </button>
              </div>
              <form onSubmit={searchCity} style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <input
                  type="text"
                  value={cityInput}
                  onChange={e => setCityInput(e.target.value)}
                  placeholder="Enter city name (e.g. Salem)"
                  style={{ flex: "1", minWidth: "180px", padding: "12px", border: "1px solid #ccc", borderRadius: "8px" }}
                />
                <button type="submit" className="primary-button" disabled={weatherLoading}>Search City</button>
              </form>
              {weatherError && <p className="error-message">{weatherError}</p>}
              {weatherLoading && <p>Fetching latest weather information...</p>}

              {weather && (
                <div style={{ marginTop: "20px" }}>
                  <div className="panel-heading">
                    <div>
                      <h3>📍 {locationName}</h3>
                      <p>Weather time: {weather.current.time?.replace("T", " ")}</p>
                    </div>
                    <span className="live-label">● WEATHER DATA</span>
                  </div>

                  <h1 style={{ fontSize: "48px", margin: "20px 0 5px" }}>
                    {weather.current.temperature_2m}°C
                  </h1>
                  <h3>{getWeatherDescription(weather.current.weather_code)}</h3>

                  {/* CLICKABLE WEATHER METRIC CARDS */}
                  <div className="stats-grid" style={{ marginTop: "20px" }}>
                    {[
                      { id: "temperature", title: "🌡 Temperature", value: `${weather.current.temperature_2m}°C`, detail: "Current air temperature. High temperatures can increase crop water demand." },
                      { id: "humidity", title: "💧 Humidity", value: `${weather.current.relative_humidity_2m}%`, detail: "Relative humidity describes moisture in the air. Prolonged high humidity can favor some plant diseases." },
                      { id: "rainfall", title: "🌧 Rainfall", value: `${weather.current.precipitation} mm`, detail: "Current precipitation. Check soil drainage and avoid unnecessary irrigation after rainfall." },
                      { id: "wind", title: "💨 Wind Speed", value: `${weather.current.wind_speed_10m} km/h`, detail: "Wind speed can affect spraying conditions and moisture loss. Follow product label guidance before spraying." }
                    ].map(metric => (
                      <button
                        key={metric.id}
                        type="button"
                        onClick={() => setSelectedWeatherMetric(metric.id)}
                        aria-pressed={selectedWeatherMetric === metric.id}
                        style={{ textAlign: "left", cursor: "pointer", border: selectedWeatherMetric === metric.id ? "2px solid #15945b" : "1px solid #e5e7eb", background: selectedWeatherMetric === metric.id ? "#f0fbf5" : "white", borderRadius: "14px", padding: "18px" }}
                      >
                        <p>{metric.title}</p>
                        <h2>{metric.value}</h2>
                        <small>{selectedWeatherMetric === metric.id ? "Selected · View details below" : "Click for details"}</small>
                      </button>
                    ))}
                  </div>

                  {/* SELECTED WEATHER CARD DETAILS */}
                  {(() => {
                    const metricDetails = {
                      temperature: "Current air temperature. High temperatures can increase crop water demand.",
                      humidity: "Relative humidity describes moisture in the air. Prolonged high humidity can favor some plant diseases.",
                      rainfall: "Current precipitation. Check soil drainage and avoid unnecessary irrigation after rainfall.",
                      wind: "Wind speed can affect spraying conditions and moisture loss. Follow product label guidance before spraying."
                    };

                    const selectedMetric = {
                      temperature: "Temperature",
                      humidity: "Humidity",
                      rainfall: "Rainfall",
                      wind: "Wind Speed"
                    }[selectedWeatherMetric];

                    return (
                      <div className="panel" style={{ marginTop: "12px", background: "#f4faf6" }}>
                        <h3>{selectedMetric} Insight</h3>
                        <p>{metricDetails[selectedWeatherMetric]}</p>
                      </div>
                    );
                  })()}

                  {/* WEATHER RISK CHART */}
                  <div className="panel" style={{ marginTop: "20px" }}>
                    <h3>📊 7-Day Weather Risk Trend</h3>
                    <p>Indicative moisture-risk score calculated from forecast rainfall and current humidity. This is not a disease forecast.</p>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: "10px", alignItems: "end", minHeight: "190px", marginTop: "18px" }}>
                      {weather.daily.time.map((day, index) => {
                        const rain = weather.daily.precipitation_sum[index] || 0;
                        const score = Math.min(100, Math.round((weather.current.relative_humidity_2m * 0.55) + (rain * 12)));
                        return (
                          <div key={day} style={{ textAlign: "center", minWidth: 0 }}>
                            <strong style={{ fontSize: "12px" }}>{score}%</strong>
                            <div title={`${day}: ${score}% indicative score`} style={{ height: "120px", display: "flex", alignItems: "end", justifyContent: "center", background: "#edf3ef", borderRadius: "8px", overflow: "hidden", margin: "6px auto", maxWidth: "42px" }}>
                              <div style={{ width: "100%", height: `${Math.max(5, score)}%`, background: score >= 75 ? "#dc8b43" : score >= 55 ? "#e5bd55" : "#299b69", borderRadius: "6px 6px 0 0" }} />
                            </div>
                            <small>{new Date(`${day}T00:00:00`).toLocaleDateString("en", { weekday: "short" })}</small>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* WEATHER RISK */}
                  {weatherRisk && (
                    <div className="panel warning-panel" style={{ marginTop: "20px" }}>
                      <h3>🌱 General Crop Disease Weather Risk</h3>
                      <h2>{weatherRisk.level} Risk</h2>
                      <p>{weatherRisk.message}</p>
                      <small>This is a general weather-based indicator, not a confirmed disease prediction. Crop type and local disease observations are also important.</small>
                    </div>
                  )}

                  {/* CLICKABLE FORECAST */}
                  <div className="panel" style={{ marginTop: "20px" }}>
                    <h3>📅 Interactive 7-Day Forecast</h3>
                    <p>Choose a day to view its weather details and farming suggestions.</p>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(115px, 1fr))", gap: "10px", marginTop: "15px" }}>
                      {weather.daily.time.map((day, index) => (
                        <button
                          key={day}
                          type="button"
                          onClick={() => setSelectedForecastDay(index)}
                          aria-pressed={selectedForecastDay === index}
                          style={{ padding: "14px 8px", borderRadius: "10px", cursor: "pointer", border: selectedForecastDay === index ? "2px solid #15945b" : "1px solid #e5e7eb", background: selectedForecastDay === index ? "#effaf4" : "white" }}
                        >
                          <strong>{new Date(`${day}T00:00:00`).toLocaleDateString("en", { weekday: "short" })}</strong>
                          <p style={{ margin: "8px 0" }}>{getWeatherDescription(weather.daily.weather_code[index])}</p>
                          <strong>{Math.round(weather.daily.temperature_2m_max[index])}°</strong>
                          <small> / {Math.round(weather.daily.temperature_2m_min[index])}°</small>
                        </button>
                      ))}
                    </div>

                    {/* SELECTED DAY DETAILS AND FARMING SUGGESTIONS */}
                    {(() => {
                      const index = Math.min(selectedForecastDay, weather.daily.time.length - 1);
                      const rain = weather.daily.precipitation_sum[index] || 0;
                      const maxTemp = weather.daily.temperature_2m_max[index];
                      const advice = [];

                      if (rain >= 5) {
                        advice.push("Rain is expected. Check field drainage and postpone irrigation if the soil is already wet.");
                      } else if (rain === 0) {
                        advice.push("No rainfall is forecast. Check soil moisture before deciding whether irrigation is needed.");
                      } else {
                        advice.push("Light rainfall is forecast. Monitor soil moisture and adjust irrigation accordingly.");
                      }

                      if (maxTemp >= 32) {
                        advice.push("High daytime temperature is forecast. Monitor crops for heat stress and water according to crop requirements.");
                      }

                      if (weather.current.relative_humidity_2m >= 80) {
                        advice.push("Current humidity is high. Inspect leaves for symptoms and maintain good field ventilation.");
                      }

                      if (weather.daily.weather_code[index] >= 95) {
                        advice.push("Thunderstorm conditions are forecast. Avoid field work during lightning and secure equipment.");
                      }

                      return (
                        <div className="panel" style={{ marginTop: "16px", background: "#f4faf6" }}>
                          <h3>{new Date(`${weather.daily.time[index]}T00:00:00`).toLocaleDateString("en", { weekday: "long", month: "short", day: "numeric" })} Details</h3>
                          <p><strong>Condition:</strong> {getWeatherDescription(weather.daily.weather_code[index])}</p>
                          <p><strong>Maximum:</strong> {maxTemp}°C · <strong>Minimum:</strong> {weather.daily.temperature_2m_min[index]}°C</p>
                          <p><strong>Expected rainfall:</strong> {rain} mm</p>
                          <h4>🌾 Smart Farming Suggestions</h4>
                          {advice.map((item, adviceIndex) => <p key={adviceIndex}>• {item}</p>)}
                        </div>
                      );
                    })()}
                  </div>

                  {/* FORECAST TABLE */}
                  <div className="panel" style={{ marginTop: "20px" }}>
                    <h3>7-Day Weather Forecast Table</h3>
                    <div className="table-wrapper">
                      <table>
                        <thead><tr><th>Date</th><th>Weather</th><th>Max Temp</th><th>Min Temp</th><th>Rainfall</th></tr></thead>
                        <tbody>
                          {weather.daily.time.map((day, index) => (
                            <tr key={day}>
                              <td>{day}</td>
                              <td>{getWeatherDescription(weather.daily.weather_code[index])}</td>
                              <td>{weather.daily.temperature_2m_max[index]}°C</td>
                              <td>{weather.daily.temperature_2m_min[index]}°C</td>
                              <td>{weather.daily.precipitation_sum[index]} mm</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <p className="weather-note">Weather information is retrieved from Open-Meteo. Forecasts are estimates and may change.</p>
          </section>
        )}        {/* EARLY WARNING */}
        {activePage === "Early Warning" && (
          <section className="panel page-panel">
            <div className="panel-heading">
              <div>
                <h2>Early Warning Center</h2>
                <p>Combined weather monitoring and CNN leaf screening summary.</p>
              </div>
              <span className="live-label">● MONITORING</span>
            </div>

            {(() => {
              const assessment = getCombinedRisk();
              const riskClass = assessment.level.toLowerCase();

              return (
                <div className="panel warning-panel" style={{ marginTop: "18px" }}>
                  <h3>Farm Monitoring Priority</h3>
                  <h2 className={`risk-${riskClass}`}>{assessment.level} Priority</h2>
                  {assessment.reasons.map((reason, index) => (
                    <p key={index}>• {reason}</p>
                  ))}
                </div>
              );
            })()}

            <div className="dashboard-grid" style={{ marginTop: "20px" }}>
              <div className="panel">
                <h3>Weather-Based Alert</h3>
                {weatherLoading && !weather ? (
                  <p>Loading weather information...</p>
                ) : weatherRisk ? (
                  <>
                    <h2>{weatherRisk.level} Risk</h2>
                    <p>{weatherRisk.message}</p>
                    <p><strong>Location:</strong> {locationName || "Not selected"}</p>
                    <p><strong>Humidity:</strong> {weather.current.relative_humidity_2m}%</p>
                    <p><strong>Rainfall:</strong> {weather.current.precipitation} mm</p>
                  </>
                ) : (
                  <p>Weather data unavailable. Open Weather and select a location.</p>
                )}
              </div>

              <div className="panel">
                <h3>CNN Disease Screening Alert</h3>
                {latestResult ? (
                  <>
                    <p><strong>Latest result:</strong> {latestResult.disease.replaceAll("_", " ")}</p>
                    <p><strong>Confidence:</strong> {latestResult.confidence}%</p>
                    <p><strong>Screening status:</strong> {getRisk(latestResult.confidence, latestResult.disease)}</p>
                    <p>Check the plant and nearby leaves for visible symptoms.</p>
                  </>
                ) : (
                  <p>No leaf image has been analyzed yet. Use AI Detection to upload one.</p>
                )}
              </div>
            </div>

            <div className="panel" style={{ marginTop: "20px" }}>
              <h3>Farmer Prevention Checklist</h3>
              <ul className="treatment-list">
                <li>Inspect both sides of leaves and check nearby plants for symptoms.</li>
                <li>Avoid unnecessary overhead watering; water according to crop needs.</li>
                <li>Maintain suitable plant spacing and field ventilation.</li>
                <li>Remove and dispose of affected plant material appropriately when advised for the crop.</li>
                <li>Record field observations and consult an agricultural expert before applying treatment.</li>
              </ul>
            </div>

            <div className="panel history-panel" style={{ marginTop: "20px" }}>
              <div className="panel-heading">
                <div>
                  <h3>Prediction Alert History</h3>
                  <p>Past CNN screening results stored in the database.</p>
                </div>
                <strong>{history.length} Records</strong>
              </div>

              {historyLoading ? (
                <p>Loading prediction history...</p>
              ) : (
                <HistoryTable items={history} />
              )}
            </div>

            <p className="weather-note">
              Important: These are preliminary screening and monitoring indicators, not a validated disease-outbreak forecast or confirmed field diagnosis. Weather risk uses general humidity and rainfall thresholds; actual risk depends on crop, variety, growth stage, pathogen and field conditions.
            </p>
          </section>
        )}

        {/* TREATMENT */}
        {activePage === "Treatment" && (
          <section className="panel page-panel">
            <h2>Treatment & Prevention</h2>
            <p>Recommendations based on your latest prediction.</p>

            {latestResult ? (
              <>
                <h3>{getTreatment(latestResult.disease).title}</h3>
                <ul className="treatment-list">
                  {getTreatment(latestResult.disease).advice.map(
                    (advice, index) => <li key={index}>{advice}</li>
                  )}
                </ul>
              </>
            ) : (
              <p>Make a disease prediction first to see relevant recommendations.</p>
            )}

            <p className="weather-note">
              Recommendations are general guidance. Confirm diagnosis and treatment with a local agricultural expert.
            </p>
          </section>
        )}

        {/* HISTORY */}
        {activePage === "History" && (
          <section className="panel page-panel">
            <div className="panel-heading">
              <div>
                <h2>Prediction History</h2>
                <p>Previously analyzed crop leaf images.</p>
              </div>
              <strong>{totalPredictions} Records</strong>
            </div>

            {historyLoading ? (
              <p>Loading prediction history...</p>
            ) : (
              <HistoryTable items={history} />
            )}

            {history.length > 0 && (
              <button className="clear-button" onClick={clearHistory}>
                Clear History
              </button>
            )}
          </section>
        )}

        <footer className="footer">
          <p>© 2026 CropGuard AI | AI-Powered Smart Agriculture</p>
        </footer>
      </main>
    </div>
  );
}


// HISTORY TABLE
function HistoryTable({ items }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [sort, setSort] = useState("latest");
  const [selectedItem, setSelectedItem] = useState(null);

  const getTimestamp = (dateString) => {
    if (!dateString) return 0;

    const match = dateString.match(
      /^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s*(.*)$/
    );

    if (!match) return new Date(dateString).getTime() || 0;

    const [, day, month, year, time] = match;
    const parsedTime = time.match(
      /(\d{1,2}):(\d{2}):?(\d{2})?\s*(am|pm)?/i
    );

    let hours = 0;
    let minutes = 0;
    let seconds = 0;

    if (parsedTime) {
      hours = Number(parsedTime[1]);
      minutes = Number(parsedTime[2]);
      seconds = Number(parsedTime[3] || 0);

      const period = (parsedTime[4] || "").toLowerCase();

      if (period === "pm" && hours !== 12) hours += 12;
      if (period === "am" && hours === 12) hours = 0;
    }

    return new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
      hours,
      minutes,
      seconds
    ).getTime();
  };

  const filteredItems = (items || [])
    .filter((item) => {
      const disease = (item.disease || "").replaceAll("_", " ");
      const healthy = disease.toLowerCase().includes("healthy");

      const matchesSearch = disease
        .toLowerCase()
        .includes(search.toLowerCase());

      const matchesFilter =
        filter === "All" ||
        (filter === "Healthy" && healthy) ||
        (filter === "Diseased" && !healthy);

      return matchesSearch && matchesFilter;
    })
    .sort((a, b) => {
      const difference =
        getTimestamp(a.date) - getTimestamp(b.date);

      return sort === "latest" ? -difference : difference;
    });

  const exportCSV = () => {
    const headers = ["Disease", "Confidence", "Date & Time", "Status"];

    const rows = filteredItems.map((item) => {
      const disease = (item.disease || "").replaceAll("_", " ");
      const healthy = disease.toLowerCase().includes("healthy");

      return [
        disease,
        `${item.confidence ?? ""}%`,
        item.date || "Date Not Available",
        healthy ? "Healthy" : "Disease Detected"
      ];
    });

    const escapeCSV = (value) =>
      `"${String(value).replaceAll('"', '""')}"`;

    const csvContent = [
      headers,
      ...rows
    ]
      .map((row) => row.map(escapeCSV).join(","))
      .join("\n");

    const blob = new Blob(
      ["\uFEFF" + csvContent],
      { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "CropGuard_Prediction_History.csv";
    link.click();

    URL.revokeObjectURL(url);
  };

  if (!items || items.length === 0) {
    return (
      <p className="empty-history">
        No prediction history yet. Upload a crop image to get started.
      </p>
    );
  }

  return (
    <div className="history-interactive">

      {/* SEARCH AND FILTER */}
      <div className="history-controls">

        <input
          type="text"
          className="history-search"
          placeholder="🔍 Search disease..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <select
          className="history-select"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="All">All Predictions</option>
          <option value="Healthy">Healthy</option>
          <option value="Diseased">Diseased</option>
        </select>

        <select
          className="history-select"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="latest">Latest First</option>
          <option value="oldest">Oldest First</option>
        </select>

        <button
          className="history-export"
          onClick={exportCSV}
          disabled={filteredItems.length === 0}
        >
          ↓ Export CSV
        </button>

      </div>

      <p className="history-count">
        Showing {filteredItems.length} of {items.length} records
      </p>

      {/* HISTORY TABLE */}
      {filteredItems.length === 0 ? (
        <p className="empty-history">
          No matching prediction records found.
        </p>
      ) : (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Disease</th>
                <th>Confidence</th>
                <th>Date & Time</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {filteredItems.map((item, index) => {
                const disease = (item.disease || "Unknown")
                  .replaceAll("_", " ");

                const healthy = disease
                  .toLowerCase()
                  .includes("healthy");

                return (
                  <tr key={item.id || index}>
                    <td>{disease}</td>
                    <td>{item.confidence}%</td>
                    <td>{item.date || "Date Not Available"}</td>

                    <td>
                      <span
                        className={
                          healthy
                            ? "status-badge healthy"
                            : "status-badge diseased"
                        }
                      >
                        {healthy ? "Healthy" : "Disease Detected"}
                      </span>
                    </td>

                    <td>
                      <button
                        className="history-view-button"
                        onClick={() => setSelectedItem(item)}
                      >
                        View Details
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* DETAILS POPUP */}
      {selectedItem && (
        <div
          className="history-modal-overlay"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="history-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="history-modal-close"
              onClick={() => setSelectedItem(null)}
            >
              ✕
            </button>

            <h2>Prediction Details</h2>

            <div className="history-detail-row">
              <span>Disease</span>
              <strong>
                {(selectedItem.disease || "Unknown").replaceAll("_", " ")}
              </strong>
            </div>

            <div className="history-detail-row">
              <span>Confidence</span>
              <strong>{selectedItem.confidence}%</strong>
            </div>

            <div className="history-detail-row">
              <span>Date & Time</span>
              <strong>
                {selectedItem.date || "Date Not Available"}
              </strong>
            </div>

            <div className="history-detail-row">
              <span>Status</span>
              <strong>
                {(selectedItem.disease || "")
                  .toLowerCase()
                  .includes("healthy")
                  ? "Healthy"
                  : "Disease Detected"}
              </strong>
            </div>

            <button
              className="history-close-button"
              onClick={() => setSelectedItem(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
export default App;