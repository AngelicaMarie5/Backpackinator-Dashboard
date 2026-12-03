
// ==========================================
// BACKPACK-INATOR DASHBOARD
// Version 1.1 - Visualization Only
// ==========================================


// ==========================================
// CONFIGURATION
// ==========================================

const ROWS_PER_PAGE = 10;
const MAX_CHART_POINTS = 2000;
const HISTOGRAM_BIN_WIDTH = 2;
const MAX_HISTOGRAM_BINS = 30;


// ==========================================
// GLOBAL VARIABLES
// ==========================================

let measurements = [];
let filteredMeasurements = [];

let weightChart = null;
let distributionChart = null;

let currentPage = 1;
let uploadId = 0;


// ==========================================
// HTML ELEMENTS
// ==========================================

const csvFile = document.getElementById("csvFile");
const fileName = document.getElementById("fileName");
const uploadStatus = document.getElementById("uploadStatus");

const analytics = document.getElementById("analytics");
const emptyState = document.getElementById("emptyState");

const sessionFilter = document.getElementById("sessionFilter");


// ==========================================
// EVENT LISTENERS
// ==========================================

csvFile.addEventListener("change", handleCSVUpload);

sessionFilter.addEventListener("change", filterBySession);

document.getElementById("previousPage")
    .addEventListener("click", previousPage);

document.getElementById("nextPage")
    .addEventListener("click", nextPage);


// ==========================================
// CSV FILE UPLOAD
// ==========================================

function handleCSVUpload(event) {

    const file = event.target.files[0];

    if (!file) {
        return;
    }

    const currentUpload = ++uploadId;

    fileName.textContent = file.name;

    uploadStatus.textContent = "Processing CSV file...";
    uploadStatus.className = "upload-status";

    analytics.hidden = true;
    emptyState.hidden = true;

    if (typeof Papa === "undefined") {

        showError(
            "CSV library could not load. " +
            "Check your internet connection."
        );

        return;
    }

    if (typeof Chart === "undefined") {

        showError(
            "Chart library could not load. " +
            "Check your internet connection."
        );

        return;
    }

    Papa.parse(file, {

        header: true,

        skipEmptyLines: "greedy",

        transformHeader: function (header) {

            return header
                .replace(/^\uFEFF/, "")
                .trim();
        },

        complete: function (results) {

            // Ignore an older upload if a newer
            // file has already been selected.

            if (currentUpload !== uploadId) {
                return;
            }

            processCSV(results);
        },

        error: function (error) {

            if (currentUpload !== uploadId) {
                return;
            }

            showError(error.message);
        }

    });

    // Allow the same file to be uploaded again.

    csvFile.value = "";
}


// ==========================================
// PROCESS CSV DATA
// ==========================================

function processCSV(results) {

    const requiredColumns = [
        "elapsed_ms",
        "weight_lbs"
    ];

    const availableColumns = results.meta.fields || [];

    const validColumns = requiredColumns.every(
        column => availableColumns.includes(column)
    );

    if (!validColumns) {

        showError(
            "Invalid CSV format. Expected columns: " +
            "elapsed_ms, weight_lbs"
        );

        return;
    }

    if (results.errors.some(error => error.type === "Quotes")) {

        showError(
            "The CSV contains malformed quoted fields."
        );

        return;
    }

    const parsedMeasurements = [];

    let previousTime = null;
    let session = 1;
    let skippedRows = 0;

    results.data.forEach(row => {

        const rawTime = String(
            row.elapsed_ms ?? ""
        ).trim();

        const rawWeight = String(
            row.weight_lbs ?? ""
        ).trim();

        if (rawTime === "" || rawWeight === "") {

            skippedRows++;
            return;
        }

        const elapsed = Number(rawTime);
        const weight = Number(rawWeight);

        if (
            !Number.isFinite(elapsed) ||
            !Number.isFinite(weight) ||
            elapsed < 0
        ) {

            skippedRows++;
            return;
        }

        // Detect a possible new recording session.
        // elapsed_ms may reset between recordings.

        if (
            previousTime !== null &&
            elapsed < previousTime
        ) {

            session++;
        }

        parsedMeasurements.push({

            sample_number: parsedMeasurements.length + 1,

            elapsed_ms: elapsed,

            elapsed_seconds: elapsed / 1000,

            weight_lbs: weight,

            session: session

        });

        previousTime = elapsed;
    });

    if (parsedMeasurements.length === 0) {

        showError("No valid measurements were found.");

        return;
    }

    measurements = parsedMeasurements;

    filteredMeasurements = [...measurements];

    currentPage = 1;

    // Populate the recording session dropdown.

    populateSessionFilter();

    // Display upload information.

    uploadStatus.textContent =
        `${measurements.length.toLocaleString()} ` +
        `measurements loaded successfully.`;

    if (skippedRows > 0) {

        uploadStatus.textContent +=
            ` ${skippedRows} invalid rows skipped.`;
    }

    if (session > 1) {

        uploadStatus.textContent +=
            ` ${session} possible recording sessions detected.`;
    }

    uploadStatus.className = "upload-status success";

    analytics.hidden = false;
    emptyState.hidden = true;

    updateDashboard();
}


// ==========================================
// SESSION FILTER
// ==========================================

function populateSessionFilter() {

    sessionFilter.innerHTML = "";

    const allOption = document.createElement("option");

    allOption.value = "all";
    allOption.textContent = "All Sessions";

    sessionFilter.appendChild(allOption);

    const sessions = [
        ...new Set(
            measurements.map(
                measurement => measurement.session
            )
        )
    ];

    sessions.forEach(session => {

        const option = document.createElement("option");

        option.value = String(session);

        option.textContent = `Session ${session}`;

        sessionFilter.appendChild(option);
    });

    sessionFilter.value = "all";

    sessionFilter.disabled = sessions.length <= 1;
}


function filterBySession() {

    const selectedSession = sessionFilter.value;

    if (selectedSession === "all") {

        filteredMeasurements = [...measurements];

    } else {

        filteredMeasurements = measurements.filter(
            measurement =>
                measurement.session === Number(selectedSession)
        );
    }

    currentPage = 1;

    updateDashboard();
}


// ==========================================
// STATISTICAL CALCULATIONS
// ==========================================

function calculateStatistics() {

    const total = filteredMeasurements.length;

    if (total === 0) {
        return null;
    }

    let totalWeight = 0;

    let maximum = -Infinity;
    let minimum = Infinity;

    filteredMeasurements.forEach(measurement => {

        const weight = measurement.weight_lbs;

        totalWeight += weight;

        maximum = Math.max(maximum, weight);

        minimum = Math.min(minimum, weight);
    });

    // Arithmetic mean.

    const average = totalWeight / total;

    // Population variance.

    let squaredDifferences = 0;

    filteredMeasurements.forEach(measurement => {

        const difference =
            measurement.weight_lbs - average;

        squaredDifferences += difference ** 2;
    });

    const variance = squaredDifferences / total;

    // Population standard deviation.

    const standardDeviation = Math.sqrt(variance);

    // Estimated recording duration.

    const duration = calculateRecordingDuration();

    return {

        average: average,

        maximum: maximum,

        minimum: minimum,

        total: total,

        standardDeviation: standardDeviation,

        duration: duration

    };
}


// ==========================================
// RECORDING DURATION
// ==========================================

function calculateRecordingDuration() {

    const sessionRanges = new Map();

    filteredMeasurements.forEach(measurement => {

        const session = measurement.session;

        const time = measurement.elapsed_ms;

        if (!sessionRanges.has(session)) {

            sessionRanges.set(session, {

                minimum: time,

                maximum: time

            });

        } else {

            const range = sessionRanges.get(session);

            range.minimum = Math.min(
                range.minimum,
                time
            );

            range.maximum = Math.max(
                range.maximum,
                time
            );
        }
    });

    let totalDuration = 0;

    sessionRanges.forEach(range => {

        totalDuration +=
            range.maximum - range.minimum;
    });

    return totalDuration;
}


// ==========================================
// UPDATE DASHBOARD
// ==========================================

function updateDashboard() {

    if (filteredMeasurements.length === 0) {
        return;
    }

    const stats = calculateStatistics();

    updateStatisticCards(stats);

    updateWeightChart();

    updateDistributionChart(stats);

    updateMeasurementsTable();
}


// ==========================================
// UPDATE STATISTIC CARDS
// ==========================================

function updateStatisticCards(stats) {

    document.getElementById("averageWeight").textContent =
        stats.average.toFixed(2) + " lbs";

    document.getElementById("maximumWeight").textContent =
        stats.maximum.toFixed(2) + " lbs";

    document.getElementById("minimumWeight").textContent =
        stats.minimum.toFixed(2) + " lbs";

    document.getElementById("standardDeviation").textContent =
        stats.standardDeviation.toFixed(2) + " lbs";

    document.getElementById("totalMeasurements").textContent =
        stats.total.toLocaleString();

    document.getElementById("recordedDuration").textContent =
        formatDuration(stats.duration);
}


// ==========================================
// GROUP MEASUREMENTS BY SESSION
// ==========================================

function groupMeasurementsBySession() {

    const sessionGroups = new Map();

    filteredMeasurements.forEach(measurement => {

        const session = measurement.session;

        if (!sessionGroups.has(session)) {

            sessionGroups.set(session, []);
        }

        sessionGroups.get(session).push(measurement);
    });

    return sessionGroups;
}


// ==========================================
// CHART SAMPLING
// ==========================================

function getChartMeasurements(data, maxPoints) {

    if (data.length <= maxPoints) {

        return data;
    }

    // Preserve the minimum and maximum weight
    // in each group of measurements.
    //
    // This helps retain short weight spikes
    // when displaying large CSV files.

    const sampled = [data[0]];

    const bucketCount = Math.max(
        1,
        Math.floor((maxPoints - 2) / 2)
    );

    const bucketSize = Math.ceil(
        (data.length - 2) / bucketCount
    );

    for (
        let start = 1;
        start < data.length - 1;
        start += bucketSize
    ) {

        const end = Math.min(
            start + bucketSize,
            data.length - 1
        );

        let minimumIndex = start;
        let maximumIndex = start;

        for (let i = start; i < end; i++) {

            if (
                data[i].weight_lbs <
                data[minimumIndex].weight_lbs
            ) {

                minimumIndex = i;
            }

            if (
                data[i].weight_lbs >
                data[maximumIndex].weight_lbs
            ) {

                maximumIndex = i;
            }
        }

        if (minimumIndex === maximumIndex) {

            sampled.push(data[minimumIndex]);

        } else {

            const first = Math.min(
                minimumIndex,
                maximumIndex
            );

            const second = Math.max(
                minimumIndex,
                maximumIndex
            );

            sampled.push(data[first]);
            sampled.push(data[second]);
        }
    }

    sampled.push(data[data.length - 1]);

    return sampled;
}


// ==========================================
// WEIGHT OVER TIME GRAPH
// ==========================================

function updateWeightChart() {

    if (weightChart !== null) {

        weightChart.destroy();
    }

    const sessionGroups = groupMeasurementsBySession();

    const colors = [
        "#3b82f6",
        "#8b5cf6",
        "#0891b2",
        "#d97706",
        "#16a34a",
        "#475569"
    ];

    const datasets = [];

    sessionGroups.forEach((data, session) => {

        const pointBudget = Math.max(
            4,
            Math.floor(
                MAX_CHART_POINTS *
                data.length /
                filteredMeasurements.length
            )
        );

        const chartMeasurements =
            getChartMeasurements(data, pointBudget);

        const points = chartMeasurements.map(
            measurement => ({

                x: measurement.elapsed_seconds,

                y: measurement.weight_lbs

            })
        );

        const color = colors[
            (session - 1) % colors.length
        ];

        datasets.push({

            label: `Session ${session}`,

            data: points,

            borderColor: color,

            backgroundColor: color + "15",

            borderWidth: 2,

            pointRadius: points.length < 100 ? 2 : 0,

            pointHoverRadius: 5,

            tension: 0,

            fill: false

        });
    });

    const ctx = document.getElementById("weightChart");

    weightChart = new Chart(ctx, {

        type: "line",

        data: {
            datasets: datasets
        },

        options: {

            responsive: true,

            maintainAspectRatio: false,

            animation: false,

            interaction: {

                mode: "nearest",

                intersect: false
            },

            plugins: {

                legend: {

                    display: sessionGroups.size > 1,

                    position: "bottom",

                    labels: {

                        usePointStyle: true,

                        boxWidth: 8
                    }
                },

                tooltip: {

                    callbacks: {

                        title: function (items) {

                            if (items.length === 0) {
                                return "";
                            }

                            return (
                                items[0].parsed.x.toFixed(3) +
                                " seconds"
                            );
                        },

                        label: function (context) {

                            return (
                                context.dataset.label +
                                ": " +
                                context.parsed.y.toFixed(3) +
                                " lbs"
                            );
                        }
                    }
                }
            },

            scales: {

                x: {

                    type: "linear",

                    title: {

                        display: true,

                        text: "Elapsed Time (seconds)"
                    },

                    grid: {

                        display: false
                    },

                    min: 0
                },

                y: {

                    title: {

                        display: true,

                        text: "Weight (lbs)"
                    },

                    beginAtZero: true,

                    grid: {

                        color: "#e2e8f0"
                    }
                }
            }
        }
    });
}


// ==========================================
// WEIGHT DISTRIBUTION HISTOGRAM
// ==========================================

function updateDistributionChart(stats) {

    if (distributionChart !== null) {

        distributionChart.destroy();
    }

    const minimum = stats.minimum;
    const maximum = stats.maximum;

    let binWidth = HISTOGRAM_BIN_WIDTH;

    let lowerBound =
        Math.floor(minimum / binWidth) * binWidth;

    let binCount = Math.max(
        1,
        Math.floor(
            (maximum - lowerBound) / binWidth
        ) + 1
    );

    // Increase the bin width if the weight range
    // would otherwise produce too many bars.

    while (binCount > MAX_HISTOGRAM_BINS) {

        binWidth *= 2;

        lowerBound =
            Math.floor(minimum / binWidth) * binWidth;

        binCount = Math.max(
            1,
            Math.floor(
                (maximum - lowerBound) / binWidth
            ) + 1
        );
    }

    const labels = [];

    const counts = new Array(binCount).fill(0);

    for (let i = 0; i < binCount; i++) {

        const start = lowerBound + i * binWidth;

        const end = start + binWidth;

        labels.push(`${start}–${end}`);
    }

    // Assign each measurement to a weight range.

    filteredMeasurements.forEach(measurement => {

        const index = Math.floor(

            (measurement.weight_lbs - lowerBound) /
            binWidth

        );

        if (index >= 0 && index < binCount) {

            counts[index]++;
        }
    });

    const ctx = document.getElementById(
        "distributionChart"
    );

    distributionChart = new Chart(ctx, {

        type: "bar",

        data: {

            labels: labels,

            datasets: [{

                label: "Measurements",

                data: counts,

                backgroundColor: "#3b82f6",

                borderRadius: 5,

                categoryPercentage: 1.0,

                barPercentage: 0.92

            }]
        },

        options: {

            responsive: true,

            maintainAspectRatio: false,

            animation: false,

            plugins: {

                legend: {

                    display: false
                },

                tooltip: {

                    callbacks: {

                        title: function (items) {

                            if (items.length === 0) {
                                return "";
                            }

                            const index = items[0].dataIndex;

                            const start =
                                lowerBound + index * binWidth;

                            const end = start + binWidth;

                            return (
                                `${start} to less than ${end} lbs`
                            );
                        },

                        label: function (context) {

                            const count = context.raw;

                            const percentage =
                                count / stats.total * 100;

                            return (
                                `${count} measurements ` +
                                `(${percentage.toFixed(1)}%)`
                            );
                        }
                    }
                }
            },

            scales: {

                x: {

                    title: {

                        display: true,

                        text: "Weight Range (lbs)"
                    },

                    grid: {

                        display: false
                    }
                },

                y: {

                    beginAtZero: true,

                    title: {

                        display: true,

                        text: "Measurements"
                    },

                    ticks: {

                        precision: 0
                    },

                    grid: {

                        color: "#e2e8f0"
                    }
                }
            }
        }
    });
}


// ==========================================
// MEASUREMENTS TABLE
// ==========================================

function updateMeasurementsTable() {

    const table = document.getElementById(
        "measurementsTable"
    );

    table.innerHTML = "";

    const totalPages = Math.max(

        1,

        Math.ceil(
            filteredMeasurements.length / ROWS_PER_PAGE
        )
    );

    currentPage = Math.min(currentPage, totalPages);

    const start = (currentPage - 1) * ROWS_PER_PAGE;

    const end = start + ROWS_PER_PAGE;

    const pageMeasurements =
        filteredMeasurements.slice(start, end);

    pageMeasurements.forEach(measurement => {

        const row = document.createElement("tr");

        row.innerHTML = `

            <td>
                ${measurement.sample_number}
            </td>

            <td>
                Session ${measurement.session}
            </td>

            <td>
                ${formatTime(measurement.elapsed_ms)}
            </td>

            <td>
                ${measurement.weight_lbs.toFixed(3)}
            </td>

        `;

        table.appendChild(row);
    });

    document.getElementById("pageInfo").textContent =
        `Page ${currentPage} of ${totalPages}`;

    document.getElementById("previousPage").disabled =
        currentPage === 1;

    document.getElementById("nextPage").disabled =
        currentPage === totalPages;
}


// ==========================================
// PAGINATION
// ==========================================

function previousPage() {

    if (currentPage > 1) {

        currentPage--;

        updateMeasurementsTable();
    }
}


function nextPage() {

    const totalPages = Math.ceil(

        filteredMeasurements.length / ROWS_PER_PAGE

    );

    if (currentPage < totalPages) {

        currentPage++;

        updateMeasurementsTable();
    }
}


// ==========================================
// TIME FORMATTING
// ==========================================

function formatTime(milliseconds) {

    const totalSeconds = Math.floor(
        milliseconds / 1000
    );

    const hours = Math.floor(
        totalSeconds / 3600
    );

    const minutes = Math.floor(
        (totalSeconds % 3600) / 60
    );

    const seconds = totalSeconds % 60;

    const ms = Math.floor(
        milliseconds % 1000
    );

    return (

        String(hours).padStart(2, "0") + ":" +

        String(minutes).padStart(2, "0") + ":" +

        String(seconds).padStart(2, "0") + "." +

        String(ms).padStart(3, "0")

    );
}


// ==========================================
// DURATION FORMATTING
// ==========================================

function formatDuration(milliseconds) {

    const totalSeconds = milliseconds / 1000;

    if (totalSeconds < 60) {

        return totalSeconds.toFixed(1) + " s";
    }

    const hours = Math.floor(
        totalSeconds / 3600
    );

    const minutes = Math.floor(
        (totalSeconds % 3600) / 60
    );

    const seconds = Math.floor(
        totalSeconds % 60
    );

    if (hours > 0) {

        return `${hours}h ${minutes}m ${seconds}s`;
    }

    return `${minutes}m ${seconds}s`;
}


// ==========================================
// ERROR HANDLING
// ==========================================

function showError(message) {

    measurements = [];

    filteredMeasurements = [];

    currentPage = 1;

    if (weightChart !== null) {

        weightChart.destroy();

        weightChart = null;
    }

    if (distributionChart !== null) {

        distributionChart.destroy();

        distributionChart = null;
    }

    uploadStatus.textContent = message;

    uploadStatus.className = "upload-status error";

    analytics.hidden = true;

    emptyState.hidden = false;
}
