
console.log("CropGuard AI JavaScript Loaded!");

const imageInput = document.getElementById("imageInput");
const preview = document.getElementById("preview");
const result = document.getElementById("result");

imageInput.addEventListener("change", function () {
    const file = this.files[0];

    if (file) {
        preview.src = URL.createObjectURL(file);
        preview.style.display = "block";
    }
});

async function predictDisease() {
    const file = imageInput.files[0];

    if (!file) {
        alert("Please upload a leaf image!");
        return;
    }

    result.style.display = "block";
    result.innerHTML = "Analyzing image...";

    const formData = new FormData();
    formData.append("file", file);

    try {
        const response = await fetch("/predict", {
            method: "POST",
            body: formData
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message);
        }

        result.innerHTML = `
            <h3>Prediction Result</h3>
            <p>Disease: ${data.disease}</p>
            <p>Confidence: ${data.confidence}%</p>
        `;

    } catch (error) {
        result.innerHTML = "Error: " + error.message;
        console.error(error);
    }
}

window.predictDisease = predictDisease;
