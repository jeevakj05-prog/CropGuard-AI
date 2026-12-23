import os
import json
import sqlite3
import numpy as np
import tensorflow as tf
import urllib.request
import urllib.parse

from pathlib import Path
from datetime import datetime, timezone
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from PIL import Image, UnidentifiedImageError
from io import BytesIO

app = Flask(__name__)
CORS(app)

# PROJECT PATHS
BASE_DIR = Path(__file__).resolve().parents[5]
OUTPUT_DIR = BASE_DIR / "outputs"

MODEL_PATH = OUTPUT_DIR / "best_crop_disease_model.keras"
CLASS_PATH = OUTPUT_DIR / "class_names.json"

WEBSITE_DIR = Path(__file__).resolve().parent / "website"

# SQLITE DATABASE
INSTANCE_DIR = Path(__file__).resolve().parent / "instance"
INSTANCE_DIR.mkdir(exist_ok=True)

DB_PATH = INSTANCE_DIR / "cropguard.db"


def get_db():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database():
    connection = get_db()
    connection.execute("""
        CREATE TABLE IF NOT EXISTS predictions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            disease TEXT NOT NULL,
            confidence REAL NOT NULL,
            created_at TEXT NOT NULL
        )
    """)
    connection.commit()
    connection.close()


initialize_database()
print("SQLite Database Ready:", DB_PATH)


# LOAD CNN MODEL
print("Loading Crop Disease CNN Model...")

if not MODEL_PATH.exists():
    raise FileNotFoundError(f"Model file not found: {MODEL_PATH}")

if not CLASS_PATH.exists():
    raise FileNotFoundError(f"Class file not found: {CLASS_PATH}")

model = tf.keras.models.load_model(
    str(MODEL_PATH),
    compile=False
)

with open(CLASS_PATH, "r", encoding="utf-8") as f:
    class_names = json.load(f)

if not isinstance(class_names, list):
    raise ValueError("class_names.json must contain a list.")

print("CNN Model Loaded Successfully!")
print("Total Classes:", len(class_names))


# WEATHER HELPERS
def fetch_json(url):
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "CropGuardAI/1.0"}
    )

    with urllib.request.urlopen(req, timeout=20) as response:
        return json.loads(response.read().decode("utf-8"))


def get_weather_description(code):
    descriptions = {
        0: "Clear Sky",
        1: "Mainly Clear",
        2: "Partly Cloudy",
        3: "Overcast",
        45: "Fog",
        48: "Depositing Rime Fog",
        51: "Light Drizzle",
        53: "Moderate Drizzle",
        55: "Dense Drizzle",
        61: "Slight Rain",
        63: "Moderate Rain",
        65: "Heavy Rain",
        71: "Slight Snow",
        73: "Moderate Snow",
        75: "Heavy Snow",
        80: "Rain Showers",
        81: "Moderate Rain Showers",
        82: "Violent Rain Showers",
        95: "Thunderstorm",
        96: "Thunderstorm with Hail",
        99: "Severe Thunderstorm"
    }

    return descriptions.get(code, "Weather Unavailable")


def get_crop_weather_risk(temperature, humidity, rainfall):
    risks = []

    if temperature >= 35:
        risks.append("High temperature stress")
    elif temperature >= 30:
        risks.append("Moderate heat conditions")

    if humidity >= 85:
        risks.append("High humidity may favor some fungal diseases")
    elif humidity >= 70:
        risks.append("Monitor humidity-sensitive diseases")

    if rainfall >= 10:
        risks.append("Heavy rainfall: check drainage and waterlogging")

    if not risks:
        return {
            "level": "Low",
            "message": "No major weather-related warning from these readings.",
            "factors": []
        }

    if temperature >= 35 or humidity >= 85 or rainfall >= 10:
        level = "High"
    else:
        level = "Moderate"

    return {
        "level": level,
        "message": "Monitor crops and field conditions.",
        "factors": risks
    }


def get_weather_data(latitude, longitude, location_name):
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "current": (
            "temperature_2m,relative_humidity_2m,"
            "apparent_temperature,precipitation,"
            "weather_code,wind_speed_10m"
        ),
        "daily": (
            "weather_code,temperature_2m_max,"
            "temperature_2m_min,precipitation_sum,"
            "precipitation_probability_max"
        ),
        "forecast_days": 7,
        "timezone": "auto",
        "temperature_unit": "celsius",
        "wind_speed_unit": "kmh",
        "precipitation_unit": "mm"
    }

    url = (
        "https://api.open-meteo.com/v1/forecast?"
        + urllib.parse.urlencode(params)
    )

    data = fetch_json(url)

    current = data.get("current", {})
    daily = data.get("daily", {})

    temperature = current.get("temperature_2m")
    humidity = current.get("relative_humidity_2m")
    rainfall = current.get("precipitation")
    weather_code = current.get("weather_code")

    if temperature is None or humidity is None:
        raise ValueError("Weather data is incomplete for this location.")

    forecast = []

    dates = daily.get("time", [])

    for i, date in enumerate(dates):
        forecast.append({
            "date": date,
            "weather_code": daily["weather_code"][i],
            "condition": get_weather_description(
                daily["weather_code"][i]
            ),
            "max_temperature": daily["temperature_2m_max"][i],
            "min_temperature": daily["temperature_2m_min"][i],
            "rainfall": daily["precipitation_sum"][i],
            "rain_probability": daily["precipitation_probability_max"][i]
        })

    return {
        "status": "success",
        "location": location_name,
        "latitude": latitude,
        "longitude": longitude,
        "timezone": data.get("timezone"),
        "weather_time": current.get("time"),
        "current": {
            "temperature": temperature,
            "feels_like": current.get("apparent_temperature"),
            "humidity": humidity,
            "rainfall": rainfall,
            "wind_speed": current.get("wind_speed_10m"),
            "weather_code": weather_code,
            "condition": get_weather_description(weather_code)
        },
        "crop_weather_risk": get_crop_weather_risk(
            temperature,
            humidity,
            rainfall
        ),
        "forecast": forecast,
        "source": "Open-Meteo"
    }


# API STATUS
@app.route("/api")
def api_status():
    return jsonify({
        "message": "Crop Disease Early Warning API is running",
        "status": "success"
    })


# HEALTH CHECK
@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status": "healthy",
        "classes": len(class_names),
        "database": "connected"
    })


# ==========================================
# CROP DISEASE PREDICTION
# ==========================================

UNKNOWN_THRESHOLD = 60.0



@app.route("/predict", methods=["POST"])
def predict():

    import time
    start_time = time.time()

    print("PREDICT REQUEST RECEIVED", flush=True)

    if "file" not in request.files:
        return jsonify({
            "status": "error",
            "message": "Please upload a leaf image"
        }), 400

    file = request.files["file"]
    connection = None

    try:
        if not file.filename:
            return jsonify({
                "status": "error",
                "message": "Please select an image"
            }), 400

        # Read image
        image_bytes = file.read()

        if not image_bytes:
            return jsonify({
                "status": "error",
                "message": "Uploaded image is empty."
            }), 400

        image = Image.open(
            BytesIO(image_bytes)
        ).convert("RGB")

        image = image.resize((224, 224))

        image_array = np.asarray(
            image,
            dtype=np.float32
        )

        image_array = np.expand_dims(
            image_array,
            axis=0
        )

        print(
            "IMAGE PREPROCESSING COMPLETED:",
            round(time.time() - start_time, 2),
            "seconds",
            flush=True
        )

        # Direct CNN inference
        inference_start = time.time()

        predictions = model(
            image_array,
            training=False
        )

        probabilities = np.asarray(predictions)[0]

        print(
            "MODEL INFERENCE COMPLETED:",
            round(time.time() - inference_start, 2),
            "seconds",
            flush=True
        )

        # Validate output
        if len(probabilities) != len(class_names):
            raise ValueError(
                "Model output does not match class names."
            )

        if not np.all(np.isfinite(probabilities)):
            raise ValueError(
                "Model returned invalid prediction values."
            )

        if np.any(probabilities < 0) or np.any(probabilities > 1):
            raise ValueError(
                "Model returned invalid probability values."
            )

        predicted_index = int(np.argmax(probabilities))

        confidence = float(
            probabilities[predicted_index] * 100
        )

        print(
            "TOP PREDICTION:",
            class_names[predicted_index],
            "CONFIDENCE:",
            round(confidence, 2),
            flush=True
        )

        # Unknown image check
        if confidence < UNKNOWN_THRESHOLD:
            disease_name = "Unknown / Not Supported"
            result_type = "unknown"
            message = (
                "The model is not confident enough to identify "
                "this image. Please upload a clear supported crop leaf image."
            )
        else:
            disease_name = class_names[predicted_index]
            result_type = "known"
            message = "Prediction completed successfully."

        # Save to database
        connection = get_db()

        cursor = connection.execute("""
            INSERT INTO predictions
            (disease, confidence, created_at)
            VALUES (?, ?, ?)
        """, (
            disease_name,
            round(confidence, 2),
            datetime.now(timezone.utc).isoformat()
        ))

        prediction_id = cursor.lastrowid
        connection.commit()

        print(
            "PREDICTION COMPLETED IN:",
            round(time.time() - start_time, 2),
            "seconds",
            flush=True
        )

        return jsonify({
            "status": "success",
            "id": prediction_id,
            "disease": disease_name,
            "confidence": round(confidence, 2),
            "result_type": result_type,
            "message": message
        })

    except (UnidentifiedImageError, OSError):
        return jsonify({
            "status": "error",
            "message": "Invalid image file. Please upload a valid JPG, PNG or WEBP image."
        }), 400

    except Exception as e:
        print(
            "PREDICTION ERROR:",
            repr(e),
            flush=True
        )

        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500

    finally:
        if connection is not None:
            connection.close()

# ==========================================
# GET PREDICTION HISTORY
# ==========================================

@app.route("/history", methods=["GET"])
def get_history():

    connection = get_db()

    try:
        records = connection.execute("""
            SELECT * FROM predictions
            ORDER BY id DESC
        """).fetchall()

        history = [
            {
                "id": row["id"],
                "disease": row["disease"],
                "confidence": row["confidence"],
                "created_at": row["created_at"]
            }
            for row in records
        ]

        return jsonify({
            "status": "success",
            "total": len(history),
            "history": history
        })

    finally:
        connection.close()


# CLEAR HISTORY
@app.route("/history", methods=["DELETE"])
def clear_history():

    connection = get_db()

    try:
        connection.execute("DELETE FROM predictions")
        connection.commit()

        return jsonify({
            "status": "success",
            "message": "Prediction history cleared"
        })

    finally:
        connection.close()

# ==========================================
# WEATHER BY CITY NAME
# ==========================================

@app.route("/weather/city", methods=["GET"])
def weather_by_city():

    city = request.args.get("name", "").strip()

    if not city:
        return jsonify({
            "status": "error",
            "message": "Please provide a city name."
        }), 400

    try:
        geocode_url = (
            "https://geocoding-api.open-meteo.com/v1/search?"
            + urllib.parse.urlencode({
                "name": city,
                "count": 1,
                "language": "en",
                "format": "json"
            })
        )

        location_data = fetch_json(geocode_url)
        results = location_data.get("results", [])

        if not results:
            return jsonify({
                "status": "error",
                "message": "City not found. Try another city name."
            }), 404

        place = results[0]

        location_name = ", ".join(
            part for part in [
                place.get("name"),
                place.get("admin1"),
                place.get("country")
            ] if part
        )

        result = get_weather_data(
            place["latitude"],
            place["longitude"],
            location_name
        )

        return jsonify(result)

    except Exception as e:
        return jsonify({
            "status": "error",
            "message": "Unable to fetch weather data: " + str(e)
        }), 502

# ==========================================
# WEATHER BY CURRENT LOCATION COORDINATES
# ==========================================

@app.route("/weather/coordinates", methods=["GET"])
def weather_by_coordinates():

    try:
        latitude = float(request.args.get("latitude"))
        longitude = float(request.args.get("longitude"))

        if not (-90 <= latitude <= 90):
            raise ValueError("Invalid latitude.")

        if not (-180 <= longitude <= 180):
            raise ValueError("Invalid longitude.")

        result = get_weather_data(
            latitude,
            longitude,
            "Current Location"
        )

        return jsonify(result)

    except (TypeError, ValueError) as e:
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 400

    except Exception as e:
        return jsonify({
            "status": "error",
            "message": "Unable to fetch weather data: " + str(e)
        }), 502

# ==========================================
# OLD WEBSITE
# ==========================================

@app.route("/", methods=["GET"])
def home():
    return send_from_directory(
        WEBSITE_DIR,
        "index.html"
    )

@app.route("/<path:filename>")
def website_files(filename):
    return send_from_directory(
        WEBSITE_DIR,
        filename
    )
# ==========================================
# RUN SERVER
# ==========================================

if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=5000,
        debug=False
    )
