
import os
import json
import sqlite3
import hashlib
from pathlib import Path

import firebase_admin
from firebase_admin import credentials, auth

from flask import Flask, request, jsonify
from flask_cors import CORS
from werkzeug.security import generate_password_hash, check_password_hash

app = Flask(__name__)
CORS(app)

# Firebase Admin initialization
service_account_json = os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON")

if not service_account_json:
    raise RuntimeError(
        "FIREBASE_SERVICE_ACCOUNT_JSON environment variable is missing."
    )

if not firebase_admin._apps:
    service_account_info = json.loads(service_account_json)
    credential = credentials.Certificate(service_account_info)
    firebase_admin.initialize_app(credential)

# Database configuration
BASE_DIR = Path(__file__).resolve().parent

DB_PATH = os.environ.get(
    "DATABASE_PATH",
    str(BASE_DIR / "instance" / "users.db")
)

Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)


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

        elif not check_password_hash(user["password_hash"], password):
            connection.close()
            return jsonify({
                "success": False,
                "message": "Incorrect password."
            }), 401

        connection.close()

        uid_hash = hashlib.sha256(
            username_key.encode("utf-8")
        ).hexdigest()

        firebase_uid = "cropguard_" + uid_hash[:40]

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
    port = int(os.environ.get("PORT", 5001))
    app.run(host="0.0.0.0", port=port)
