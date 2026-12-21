
import os

DATASET_PATH = r"C:\Users\K.Jeevanantham\Downloads\archive\plantvillage dataset\color"

print("Checking PlantVillage Dataset...\n")

if not os.path.exists(DATASET_PATH):
    print("Dataset path not found!")
else:
    classes = [
        folder for folder in os.listdir(DATASET_PATH)
        if os.path.isdir(os.path.join(DATASET_PATH, folder))
    ]

    print("Dataset found successfully!")
    print("Total Classes:", len(classes))

    for folder in classes:
        folder_path = os.path.join(DATASET_PATH, folder)
        images = [
            f for f in os.listdir(folder_path)
            if f.lower().endswith((".jpg", ".jpeg", ".png"))
        ]
        print(folder, ":", len(images), "images")

    print("\nDataset verification completed!")
