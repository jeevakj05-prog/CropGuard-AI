
import os
import sqlite3
import hashlib

import firebase_admin
from firebase_admin import credentials, auth

from flask import Flask, request, jsonify
from flask_cors import CORS
from werkzeug.security import generate_password_hash, check_password_hash
from pathlib import Path

app = Flask(__name__)
CORS(app)

# Firebase Admin initialization
BASE_DIR = Path(__file__).resolve().parent
SERVICE_ACCOUNT = BASE_DIR / "firebase-service-account.json"

if not firebase_admin._apps:
    credential = credentials.Certificate(str(SERVICE_ACCOUNT))
    firebase_admin.initialize_app(credential)

# User database
INSTANCE_DIR = BASE_DIR / "instance"
INSTANCE_DIR.mkdir(exist_ok=True)

DB_PATH = INSTANCE_DIR / "users.db"


def get_db():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database():
    connection = get_db()

    connection.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)

    connection.commit()
    connection.close()


initialize_database()


@app.route("/auth/login", methods=["POST"])
def login():
    try:
        data = request.get_json(silent=True) or {}

        username = str(data.get("name", "")).strip()
        password = str(data.get("password", ""))

        if not username or not password:
            return jsonify({
                "success": False,
                "message": "Enter your name and password."
            }), 400

        if len(username) < 3 or len(username) > 30:
            return jsonify({
                "success": False,
                "message": "Name must contain 3 to 30 characters."
            }), 400

        if len(password) < 6:
            return jsonify({
                "success": False,
                "message": "Password must contain at least 6 characters."
            }), 400

        username_key = username.casefold()

        connection = get_db()

        user = connection.execute(
            "SELECT * FROM users WHERE username = ?",
            (username_key,)
        ).fetchone()

        # First-time user: create account automatically
        if user is None:
            password_hash = generate_password_hash(password)

            try:
                connection.execute(
                    "INSERT INTO users (username, password_hash) VALUES (?, ?)",
                    (username_key, password_hash)
                )
                connection.commit()

            except sqlite3.IntegrityError:
                connection.close()
                return jsonify({
                    "success": False,
                    "message": "Account already exists. Try logging in again."
                }), 409

        # Existing user: verify password
        elif not check_password_hash(user["password_hash"], password):
            connection.close()
            return jsonify({
                "success": False,
                "message": "Incorrect password."
            }), 401

        connection.close()

        # Create a stable Firebase UID from the username
        uid_hash = hashlib.sha256(
            username_key.encode("utf-8")
        ).hexdigest()

        firebase_uid = "cropguard_" + uid_hash[:40]

        # Generate Firebase custom token
        custom_token = auth.create_custom_token(
            firebase_uid,
            {"username": username_key}
        )

        return jsonify({
            "success": True,
            "token": custom_token.decode("utf-8"),
            "name": username
        }), 200

    except Exception as error:
        print("Authentication error:", error)

        return jsonify({
            "success": False,
            "message": "Login failed. Please try again."
        }), 500


@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "success": True,
        "message": "CropGuard authentication server is running."
    })


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5001, debug=False)
