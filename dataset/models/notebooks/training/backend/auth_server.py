
import os
import json
import hashlib

import firebase_admin
from firebase_admin import credentials, auth, firestore

from flask import Flask, request, jsonify
from flask_cors import CORS
from werkzeug.security import generate_password_hash, check_password_hash
from google.api_core.exceptions import AlreadyExists

app = Flask(__name__)
CORS(app)

# Firebase Admin Initialization
service_account_json = os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON")

if not service_account_json:
    raise RuntimeError(
        "FIREBASE_SERVICE_ACCOUNT_JSON environment variable is missing."
    )

if not firebase_admin._apps:
    service_account_info = json.loads(service_account_json)
    credential = credentials.Certificate(service_account_info)
    firebase_admin.initialize_app(credential)

# Firestore Database
db = firestore.client()
users_collection = db.collection("users")

print("FIREBASE PROJECT:", firebase_admin.get_app().project_id, flush=True)
print("FIRESTORE DATABASE:", db._database_string, flush=True)


@app.route("/auth/login", methods=["POST"])
def login():
    try:
        print("LOGIN REQUEST RECEIVED", flush=True)

        data = request.get_json(silent=True) or {}

        username = str(data.get("name", "")).strip()
        password = str(data.get("password", ""))

        # Validate input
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

        # Generate unique Firestore document ID
        document_id = hashlib.sha256(
            username_key.encode("utf-8")
        ).hexdigest()

        user_ref = users_collection.document(document_id)
        user = user_ref.get()

        # Create new user if not exists
        if not user.exists:
            password_hash = generate_password_hash(password)

            try:
                user_ref.create({
                    "username": username_key,
                    "password_hash": password_hash
                })

                print(
                    "USER CREATED IN FIRESTORE:",
                    username_key,
                    flush=True
                )

            except AlreadyExists:
                # Handle simultaneous account creation
                user = user_ref.get()

                if not user.exists:
                    raise RuntimeError(
                        "Unable to retrieve newly created user."
                    )

                user_data = user.to_dict()

                if not check_password_hash(
                    user_data["password_hash"], password
                ):
                    return jsonify({
                        "success": False,
                        "message": "Incorrect password."
                    }), 401

        else:
            # Existing user password verification
            user_data = user.to_dict()

            if not check_password_hash(
                user_data["password_hash"], password
            ):
                print("INCORRECT PASSWORD", flush=True)

                return jsonify({
                    "success": False,
                    "message": "Incorrect password."
                }), 401

        # Verify Firestore document exists
        saved_user = user_ref.get()

        print(
            "FIRESTORE SAVE CHECK:",
            saved_user.exists,
            flush=True
        )

        if not saved_user.exists:
            raise RuntimeError(
                "User document was not saved in Firestore."
            )

        # Generate Firebase UID
        uid_hash = hashlib.sha256(
            username_key.encode("utf-8")
        ).hexdigest()

        firebase_uid = "cropguard_" + uid_hash[:40]

        # Generate Firebase Custom Token
        custom_token = auth.create_custom_token(
            firebase_uid,
            {"username": username_key}
        )

        print("CUSTOM TOKEN GENERATED SUCCESSFULLY", flush=True)

        return jsonify({
            "success": True,
            "token": custom_token.decode("utf-8"),
            "name": username
        }), 200

    except Exception as error:
        print("AUTHENTICATION ERROR:", repr(error), flush=True)

        return jsonify({
            "success": False,
            "message": "Login failed. Please try again."
        }), 500


@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "success": True,
        "message": "CropGuard authentication server is running."
    }), 200


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5001))

    app.run(
        host="0.0.0.0",
        port=port
    )
