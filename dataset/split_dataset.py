
import os
import random
import shutil
from pathlib import Path

# Original PlantVillage dataset
SOURCE = Path(
    r"C:\Users\K.Jeevanantham\Downloads\archive\plantvillage dataset\color"
)

# Project dataset folder
BASE = Path(__file__).resolve().parent / "dataset"

SPLITS = {
    "train": 0.70,
    "validation": 0.15,
    "test": 0.15
}

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png"}
random.seed(42)

print("Starting Dataset Splitting...\n")

if not SOURCE.exists():
    raise FileNotFoundError(f"Source dataset not found: {SOURCE}")

# Prevent accidental duplicate copying
for split in SPLITS:
    folder = BASE / split
    if folder.exists() and any(folder.iterdir()):
        raise RuntimeError(
            f"{folder} is not empty. Stop to prevent duplicate data."
        )

classes = [
    folder for folder in SOURCE.iterdir()
    if folder.is_dir()
]

total_images = 0

for class_folder in classes:

    images = [
        file for file in class_folder.iterdir()
        if file.is_file() and file.suffix.lower() in IMAGE_EXTENSIONS
    ]

    random.shuffle(images)

    count = len(images)

    if count < 3:
        print("Skipping:", class_folder.name)
        continue

    train_end = int(count * 0.70)
    val_end = train_end + int(count * 0.15)

    split_data = {
        "train": images[:train_end],
        "validation": images[train_end:val_end],
        "test": images[val_end:]
    }

    for split_name, files in split_data.items():

        destination = BASE / split_name / class_folder.name
        destination.mkdir(parents=True, exist_ok=True)

        for image_file in files:
            shutil.copy2(
                image_file,
                destination / image_file.name
            )

    total_images += count

    print(
        f"{class_folder.name}: "
        f"Train={len(split_data['train'])}, "
        f"Validation={len(split_data['validation'])}, "
        f"Test={len(split_data['test'])}"
    )

print("\nDataset splitting completed!")
print("Total classes:", len(classes))
print("Total images:", total_images)

for split in SPLITS:
    image_count = sum(
        1 for file in (BASE / split).rglob("*")
        if file.is_file() and file.suffix.lower() in IMAGE_EXTENSIONS
    )
    print(f"{split}: {image_count} images")
