
import os
import json
import csv
from pathlib import Path

import numpy as np
import tensorflow as tf

from tensorflow.keras import layers, models
from tensorflow.keras.applications import MobileNetV2
from tensorflow.keras.callbacks import (
    EarlyStopping,
    ModelCheckpoint,
    ReduceLROnPlateau
)

from sklearn.metrics import (
    classification_report,
    confusion_matrix
)

# ==================================================
# 1. PROJECT CONFIGURATION
# ==================================================

print("\nCROP DISEASE EARLY WARNING")
print("=" * 60)

SEED = 42

tf.keras.utils.set_random_seed(SEED)

SCRIPT_DIR = Path(__file__).resolve().parent

PROJECT_DIR = SCRIPT_DIR.parents[3]

# Automatically locate dataset folders
DATASET_CANDIDATES = [
    PROJECT_DIR / "dataset" / "dataset",
    PROJECT_DIR / "dataset",
    SCRIPT_DIR.parents[3] / "dataset"
]

DATASET_DIR = None

for candidate in DATASET_CANDIDATES:
    if all(
        (candidate / folder).is_dir()
        for folder in ["train", "validation", "test"]
    ):
        DATASET_DIR = candidate
        break

if DATASET_DIR is None:
    raise FileNotFoundError(
        "Dataset folders not found. Expected train, "
        "validation and test folders."
    )

TRAIN_DIR = DATASET_DIR / "train"
VAL_DIR = DATASET_DIR / "validation"
TEST_DIR = DATASET_DIR / "test"

OUTPUT_DIR = PROJECT_DIR / "outputs"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

IMG_SIZE = (224, 224)
BATCH_SIZE = 32

INITIAL_EPOCHS = 12
FINE_TUNE_EPOCHS = 5

NUM_EXPECTED_CLASSES = 38

print("Project:", PROJECT_DIR)
print("Dataset:", DATASET_DIR)
print("Output:", OUTPUT_DIR)

# ==================================================
# 2. GPU CONFIGURATION
# ==================================================

gpus = tf.config.list_physical_devices("GPU")

if gpus:
    for gpu in gpus:
        try:
            tf.config.experimental.set_memory_growth(
                gpu, True
            )
        except RuntimeError:
            pass

    print("GPU detected:", len(gpus))

else:
    print("GPU not detected. Using CPU.")

print("TensorFlow:", tf.__version__)

# ==================================================
# 3. VERIFY DATASET
# ==================================================

for folder in [TRAIN_DIR, VAL_DIR, TEST_DIR]:

    if not folder.exists():
        raise FileNotFoundError(
            f"Dataset folder missing: {folder}"
        )

    print("Verified:", folder)

# ==================================================
# 4. LOAD DATASETS
# ==================================================

print("\nLoading training dataset...")

train_ds = tf.keras.utils.image_dataset_from_directory(
    TRAIN_DIR,
    image_size=IMG_SIZE,
    batch_size=BATCH_SIZE,
    label_mode="int",
    shuffle=True,
    seed=SEED
)

print("\nLoading validation dataset...")

val_ds = tf.keras.utils.image_dataset_from_directory(
    VAL_DIR,
    image_size=IMG_SIZE,
    batch_size=BATCH_SIZE,
    label_mode="int",
    shuffle=False
)

print("\nLoading testing dataset...")

test_ds = tf.keras.utils.image_dataset_from_directory(
    TEST_DIR,
    image_size=IMG_SIZE,
    batch_size=BATCH_SIZE,
    label_mode="int",
    shuffle=False
)

# ==================================================
# 5. CLASS INFORMATION
# ==================================================

class_names = train_ds.class_names

NUM_CLASSES = len(class_names)

print("\nTotal Classes:", NUM_CLASSES)

if NUM_CLASSES != NUM_EXPECTED_CLASSES:
    raise ValueError(
        f"Expected {NUM_EXPECTED_CLASSES} classes, "
        f"but found {NUM_CLASSES}."
    )

if val_ds.class_names != class_names:
    raise ValueError(
        "Validation class order does not match training."
    )

if test_ds.class_names != class_names:
    raise ValueError(
        "Test class order does not match training."
    )

for index, name in enumerate(class_names):
    print(index, ":", name)

CLASS_PATH = OUTPUT_DIR / "class_names.json"

with open(CLASS_PATH, "w", encoding="utf-8") as file:
    json.dump(class_names, file, indent=4)

# ==================================================
# 6. DATA AUGMENTATION
# ==================================================

data_augmentation = tf.keras.Sequential([
    layers.RandomFlip("horizontal"),
    layers.RandomRotation(0.10),
    layers.RandomZoom(0.10),
    layers.RandomContrast(0.10)
], name="data_augmentation")

# ==================================================
# 7. DATA PIPELINE
# ==================================================

AUTOTUNE = tf.data.AUTOTUNE

train_ds = train_ds.prefetch(AUTOTUNE)
val_ds = val_ds.prefetch(AUTOTUNE)
test_ds = test_ds.prefetch(AUTOTUNE)

# ==================================================
# 8. MOBILENETV2 BASE MODEL
# ==================================================

print("\nLoading MobileNetV2...")

base_model = MobileNetV2(
    input_shape=(224, 224, 3),
    include_top=False,
    weights="imagenet"
)

base_model.trainable = False

# ==================================================
# 9. BUILD CNN MODEL
# ==================================================

inputs = layers.Input(
    shape=(224, 224, 3),
    name="input_image"
)

x = data_augmentation(inputs)

# MobileNetV2 normalization: [-1, 1]
x = layers.Rescaling(
    scale=1.0 / 127.5,
    offset=-1.0,
    name="mobilenet_normalization"
)(x)

x = base_model(x, training=False)

x = layers.GlobalAveragePooling2D()(x)

x = layers.BatchNormalization()(x)

x = layers.Dropout(0.35)(x)

x = layers.Dense(
    256,
    activation="relu"
)(x)

x = layers.Dropout(0.25)(x)

outputs = layers.Dense(
    NUM_CLASSES,
    activation="softmax",
    name="disease_output"
)(x)

model = models.Model(
    inputs=inputs,
    outputs=outputs,
    name="Crop_Disease_CNN"
)

# ==================================================
# 10. COMPILE MODEL
# ==================================================

model.compile(
    optimizer=tf.keras.optimizers.Adam(
        learning_rate=0.001
    ),
    loss="sparse_categorical_crossentropy",
    metrics=["accuracy"]
)

print("\nCNN MODEL SUMMARY")

model.summary()

# ==================================================
# 11. CALLBACKS
# ==================================================

BEST_MODEL_PATH = (
    OUTPUT_DIR / "best_crop_disease_model.keras"
)

callbacks = [
    ModelCheckpoint(
        filepath=str(BEST_MODEL_PATH),
        monitor="val_accuracy",
        save_best_only=True,
        mode="max",
        verbose=1
    ),

    EarlyStopping(
        monitor="val_loss",
        patience=4,
        restore_best_weights=True,
        verbose=1
    ),

    ReduceLROnPlateau(
        monitor="val_loss",
        factor=0.2,
        patience=2,
        min_lr=0.000001,
        verbose=1
    )
]

# ==================================================
# 12. INITIAL TRAINING
# ==================================================

print("\nSTARTING INITIAL CNN TRAINING")
print("=" * 60)

history_initial = model.fit(
    train_ds,
    validation_data=val_ds,
    epochs=INITIAL_EPOCHS,
    callbacks=callbacks
)

# ==================================================
# 13. FINE TUNING
# ==================================================

print("\nSTARTING FINE TUNING")
print("=" * 60)

base_model.trainable = True

# Freeze earlier layers
for layer in base_model.layers[:-30]:
    layer.trainable = False

# Keep BatchNormalization layers frozen
for layer in base_model.layers:

    if isinstance(layer, layers.BatchNormalization):
        layer.trainable = False

model.compile(
    optimizer=tf.keras.optimizers.Adam(
        learning_rate=0.00001
    ),
    loss="sparse_categorical_crossentropy",
    metrics=["accuracy"]
)

history_fine = model.fit(
    train_ds,
    validation_data=val_ds,
    epochs=FINE_TUNE_EPOCHS,
    callbacks=callbacks
)

# ==================================================
# 14. LOAD BEST MODEL
# ==================================================

print("\nLoading best checkpoint...")

best_model = tf.keras.models.load_model(
    BEST_MODEL_PATH,
    compile=False
)

best_model.compile(
    optimizer=tf.keras.optimizers.Adam(
        learning_rate=0.00001
    ),
    loss="sparse_categorical_crossentropy",
    metrics=["accuracy"]
)

print("Best CNN model loaded successfully!")

# ==================================================
# 15. TEST MODEL
# ==================================================

print("\nEVALUATING TEST DATASET")
print("=" * 60)

test_loss, test_accuracy = best_model.evaluate(
    test_ds,
    verbose=1
)

print("\nFINAL TEST RESULTS")
print("=" * 60)

print(f"Test Loss: {test_loss:.4f}")
print(f"Test Accuracy: {test_accuracy * 100:.2f}%")

# ==================================================
# 16. CLASSIFICATION REPORT
# ==================================================

print("\nGenerating classification report...")

y_true = np.concatenate([
    labels.numpy()
    for images, labels in test_ds
])

predictions = best_model.predict(
    test_ds,
    verbose=1
)

y_pred = np.argmax(predictions, axis=1)

report = classification_report(
    y_true,
    y_pred,
    target_names=class_names,
    zero_division=0
)

print("\nCLASSIFICATION REPORT")
print(report)

with open(
    OUTPUT_DIR / "classification_report.txt",
    "w",
    encoding="utf-8"
) as file:

    file.write(report)

# ==================================================
# 17. CONFUSION MATRIX
# ==================================================

cm = confusion_matrix(
    y_true,
    y_pred,
    labels=np.arange(NUM_CLASSES)
)

np.savetxt(
    OUTPUT_DIR / "confusion_matrix.csv",
    cm,
    delimiter=",",
    fmt="%d"
)

# ==================================================
# 18. SAVE FINAL MODEL
# ==================================================

FINAL_MODEL_PATH = (
    OUTPUT_DIR / "crop_disease_final_model.keras"
)

best_model.save(FINAL_MODEL_PATH)

print("\nModel saved successfully!")

# ==================================================
# 19. SAVE TRAINING HISTORY
# ==================================================

HISTORY_FILE = OUTPUT_DIR / "training_history.csv"

with open(
    HISTORY_FILE,
    "w",
    newline="",
    encoding="utf-8"
) as file:

    writer = csv.writer(file)

    writer.writerow([
        "Phase",
        "Epoch",
        "Accuracy",
        "Validation Accuracy",
        "Loss",
        "Validation Loss"
    ])

    for phase, history in [
        ("Initial", history_initial),
        ("Fine Tuning", history_fine)
    ]:

        for i in range(
            len(history.history["accuracy"])
        ):

            writer.writerow([
                phase,
                i + 1,
                history.history["accuracy"][i],
                history.history["val_accuracy"][i],
                history.history["loss"][i],
                history.history["val_loss"][i]
            ])

# ==================================================
# 20. TRAINING COMPLETED
# ==================================================

print("\n" + "=" * 60)
print("CROP DISEASE CNN TRAINING COMPLETED!")
print("=" * 60)

print("Total Classes:", NUM_CLASSES)

print(
    f"Test Accuracy: {test_accuracy * 100:.2f}%"
)

print("Output Directory:", OUTPUT_DIR)

print("\nGENERATED FILES")

print("1. best_crop_disease_model.keras")
print("2. crop_disease_final_model.keras")
print("3. class_names.json")
print("4. training_history.csv")
print("5. classification_report.txt")
print("6. confusion_matrix.csv")

print("\nREADY FOR BACKEND INTEGRATION!")
