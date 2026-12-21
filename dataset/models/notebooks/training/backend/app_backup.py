
import os
import json
import numpy as np
import tensorflow as tf

from pathlib import Path
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from PIL import Image
from io import BytesIO

app = Flask(__name__)
CORS(app)

# Project paths
BASE_DIR = Path(__file__).resolve().parents[5]
OUTPUT_DIR = BASE_DIR / "outputs"
print("BASE DIR:", BASE_DIR)
print("OUTPUT DIR:", OUTPUT_DIR)

MODEL_PATH = OUTPUT_DIR / "best_crop_disease_model.keras"
CLASS_PATH = OUTPUT_DIR / "class_names.json"

IMG_SIZE = (224, 224)

# Load trained model
print("Loading Crop Disease CNN Model...")

model = tf.keras.models.load_model(
    str(MODEL_PATH),
    compile=False
)

with open(CLASS_PATH, "r", encoding="utf-8") as f:
    class_names = json.load(f)

print("CNN Model Loaded Successfully!")
print("Total Classes:", len(class_names))


@app.route("/api", methods=["GET"])
def api_status():
    return jsonify({
        "status": "success",
        "message": "Crop Disease Early Warning API is running"
    })
WEBSITE_DIR = Path(__file__).resolve().parent / "website"

@app.route("/")
def home():
    return send_from_directory(WEBSITE_DIR, "index.html")

@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status": "healthy",
        "classes": len(class_names)
    })


@app.route("/predict", methods=["POST"])
def predict():

    if "file" not in request.files:
        return jsonify({
            "error": "Please upload a leaf image"
        }), 400

    file = request.files["file"]

    try:
        image = Image.open(
            BytesIO(file.read())
        ).convert("RGB")

        image = image.resize(IMG_SIZE)

        image_array = np.array(
            image,
            dtype=np.float32
        )

        image_array = np.expand_dims(
            image_array, axis=0
        )

        # Model prediction
        predictions = model.predict(
            image_array,
            verbose=0
        )

        probabilities = predictions[0]

        predicted_index = int(
            np.argmax(probabilities)
        )

        disease_name = class_names[predicted_index]

        confidence = float(
            probabilities[predicted_index] * 100
        )

        return jsonify({
            "status": "success",
            "disease": disease_name,
            "confidence": round(confidence, 2)
        })

    except Exception as e:

        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500


# ==============================
# CROPGUARD AI WEBSITE
# ==============================

WEBSITE_DIR = Path(__file__).resolve().parent / "website"

@app.route("/")
def home():
    return send_from_directory(WEBSITE_DIR, "index.html")

@app.route("/<path:filename>")
def website_files(filename):
    return send_from_directory(WEBSITE_DIR, filename)

# ==============================
# RUN FLASK SERVER
# ==============================

if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=5000,
        debug=False
    )

   