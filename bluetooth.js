
/* =========================================================
   BACKPACK-INATOR
   Bluetooth Low Energy Communication
   bluetooth.js
========================================================= */

"use strict";

/* =========================================================
   CONFIGURATION
========================================================= */

const BLE_SERVICE_UUID =
    "e0262760-08c2-11e1-9073-0e8ac72e1001";

const BLE_CHARACTERISTIC_UUID =
    "e0262760-08c2-11e1-9073-0e8ac72e0001";

const BLE_RESPONSE_TIMEOUT = 15000;
const BLE_MAX_FILE_SIZE = 9999999;

const BLE_ENCODER = new TextEncoder();
const BLE_DECODER = new TextDecoder();

/* =========================================================
   STATE
========================================================= */

let bleDevice = null;
let bleServer = null;
let bleCharacteristic = null;

let bleConnected = false;
let bleConnecting = false;
let bleTransferring = false;

let blePendingResponse = null;
let bleReceivedCSV = null;

let bleReceivedBytes = 0;
let bleReceivedPackets = 0;

/* =========================================================
   INITIALIZATION
========================================================= */

document.addEventListener("DOMContentLoaded", () => {

    document
        .getElementById("bleConnect")
        .addEventListener("click", bleConnect);

    document
        .getElementById("bleDisconnect")
        .addEventListener("click", bleDisconnect);

    document
        .getElementById("bleRetrieve")
        .addEventListener("click", bleRetrieveCSV);

    document
        .getElementById("bleDownload")
        .addEventListener("click", bleDownloadCSV);

    document.getElementById("bleShare").addEventListener("click", bleShareCSV);
    document.getElementById("bleCopy").addEventListener("click", bleCopyCSV);
    bleLog(`Web Share API available: ${typeof navigator.share === "function"}`);
    bleLog(`Clipboard API available: ${typeof navigator.clipboard?.writeText === "function"}`);


    document
        .getElementById("bleClearLog")
        .addEventListener("click", () => {
            document.getElementById("bleLog").textContent = "";
        });

    if (!navigator.bluetooth) {

        bleSetStatus(
            "Bluetooth is not supported by this browser.",
            "error"
        );

        bleLog("Web Bluetooth API unavailable.");
        bleLog("iPhone: open this website using Bluefy.");
        bleLog("Android: open this website using Chrome.");

    } else {

        bleSetStatus("Disconnected");
        bleLog("Web Bluetooth API detected.");
        bleLog("Ready to connect.");

    }

    bleUpdateButtons();
});

/* =========================================================
   USER INTERFACE
========================================================= */

function bleLog(message) {

    const log = document.getElementById("bleLog");

    const time = new Date().toLocaleTimeString();

    log.textContent += `[${time}] ${message}\n`;

    // Prevent the debug console from growing indefinitely.
    if (log.textContent.length > 30000) {
        log.textContent = log.textContent.slice(-20000);
    }

    log.scrollTop = log.scrollHeight;
}

function bleSetStatus(message, type = "") {

    const status = document.getElementById("bleStatus");

    status.textContent = message;
    status.className = `ble-status ${type}`;
}

function bleUpdateButtons() {

    document.getElementById("bleConnect").disabled =
        !navigator.bluetooth ||
        bleConnected ||
        bleConnecting;

    document.getElementById("bleDisconnect").disabled =
        !bleConnected;

    document.getElementById("bleRetrieve").disabled =
        !bleConnected || bleTransferring;

    const exportDisabled = !bleReceivedCSV || bleTransferring;
    for (const id of ["bleDownload", "bleShare", "bleCopy"]) {
        document.getElementById(id).disabled = exportDisabled;
    }
}

function bleUpdateProgress() {

    document.getElementById("bleBytes").textContent =
        bleReceivedBytes.toLocaleString();

    document.getElementById("blePackets").textContent =
        bleReceivedPackets.toLocaleString();
}

/* =========================================================
   CONNECTION
========================================================= */

async function bleConnect() {

    if (!navigator.bluetooth) {
        return;
    }

    if (bleConnecting || bleConnected) {
        return;
    }

    bleConnecting = true;
    bleUpdateButtons();

    try {

        bleSetStatus("Searching for devices...");
        bleLog("Opening Bluetooth device selector.");

        /*
         * acceptAllDevices avoids depending on the
         * advertised name or advertised service list.
         *
         * optionalServices authorizes access to our
         * custom Cordio service.
         */

        bleDevice = await navigator.bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: [BLE_SERVICE_UUID]
        });

        bleLog(
            `Selected device: ${bleDevice.name || "Unnamed device"}`
        );

        bleDevice.addEventListener(
            "gattserverdisconnected",
            bleHandleDisconnection
        );

        bleSetStatus("Connecting...");

        bleServer = await bleDevice.gatt.connect();

        bleLog("GATT connection established.");

        const service =
            await bleServer.getPrimaryService(
                BLE_SERVICE_UUID
            );

        bleLog(`Service found: ${service.uuid}`);

        bleCharacteristic =
            await service.getCharacteristic(
                BLE_CHARACTERISTIC_UUID
            );

        bleLog(
            `Characteristic found: ${bleCharacteristic.uuid}`
        );

        bleLog(
            `Write: ${bleCharacteristic.properties.write}`
        );

        bleLog(
            `Write without response: ${
                bleCharacteristic.properties.writeWithoutResponse
            }`
        );

        bleLog(
            `Notify: ${bleCharacteristic.properties.notify}`
        );

        if (!bleCharacteristic.properties.notify) {
            throw new Error(
                "Characteristic does not support notifications."
            );
        }

        if (
            !bleCharacteristic.properties.write &&
            !bleCharacteristic.properties.writeWithoutResponse
        ) {
            throw new Error(
                "Characteristic does not support writes."
            );
        }

        /*
         * Register the event listener before enabling
         * notifications.
         */

        bleCharacteristic.addEventListener(
            "characteristicvaluechanged",
            bleHandleNotification
        );

        await bleCharacteristic.startNotifications();

        bleLog("Notifications enabled.");

        if (!bleDevice.gatt.connected) {
            throw new Error("Device disconnected during setup.");
        }

        bleConnected = true;

        bleSetStatus(
            `Connected to ${bleDevice.name || "Backpack-Inator"}`,
            "success"
        );

        bleLog("Connection setup complete.");

    } catch (error) {

        bleLog(`Connection error: ${error.message}`);

        bleDisconnect();

        bleSetStatus(
            `Connection failed: ${error.message}`,
            "error"
        );

    } finally {

        bleConnecting = false;
        bleUpdateButtons();
    }
}

/* =========================================================
   DISCONNECTION
========================================================= */

function bleDisconnect() {

    if (bleCharacteristic) {

        bleCharacteristic.removeEventListener(
            "characteristicvaluechanged",
            bleHandleNotification
        );
    }

    if (bleDevice) {

        bleDevice.removeEventListener(
            "gattserverdisconnected",
            bleHandleDisconnection
        );

        if (bleDevice.gatt.connected) {
            bleDevice.gatt.disconnect();
        }
    }

    bleHandleDisconnection();
}

function bleHandleDisconnection() {

    if (bleCharacteristic) {

        bleCharacteristic.removeEventListener(
            "characteristicvaluechanged",
            bleHandleNotification
        );
    }

    if (bleDevice) {

        bleDevice.removeEventListener(
            "gattserverdisconnected",
            bleHandleDisconnection
        );
    }

    if (blePendingResponse) {

        blePendingResponse.reject(
            new Error("Bluetooth disconnected.")
        );
    }

    bleConnected = false;

    bleCharacteristic = null;
    bleServer = null;
    bleDevice = null;

    bleSetStatus("Disconnected");

    bleLog("Bluetooth connection closed.");

    bleUpdateButtons();
}

/* =========================================================
   NOTIFICATION HANDLER
========================================================= */

function bleHandleNotification(event) {

    const value = event.target.value;

    /*
     * Copy the DataView bytes immediately.
     * The original BLE buffer may be reused.
     */

    const bytes = new Uint8Array(
        value.buffer,
        value.byteOffset,
        value.byteLength
    ).slice();

    if (blePendingResponse) {

        blePendingResponse.resolve(bytes);

    } else {

        bleLog(
            `Unexpected notification: ${
                BLE_DECODER.decode(bytes)
            }`
        );
    }
}

/* =========================================================
   SEND COMMAND AND WAIT FOR NOTIFICATION
========================================================= */

async function bleSendCommand(command) {

    if (!bleConnected || !bleCharacteristic) {
        throw new Error("Bluetooth is not connected.");
    }

    if (blePendingResponse) {
        throw new Error("Another BLE command is pending.");
    }

    const characteristic = bleCharacteristic;

    let pending;

    /*
     * Register the response handler BEFORE writing.
     * The MAX32655 may respond immediately.
     */

    const responsePromise = new Promise((resolve, reject) => {

        let timeout;

        pending = {

            resolve(bytes) {

                clearTimeout(timeout);

                if (blePendingResponse === pending) {
                    blePendingResponse = null;
                }

                resolve(bytes);
            },

            reject(error) {

                clearTimeout(timeout);

                if (blePendingResponse === pending) {
                    blePendingResponse = null;
                }

                reject(error);
            }
        };

        blePendingResponse = pending;

        timeout = setTimeout(() => {

            pending.reject(
                new Error(`Response timeout for ${command}`)
            );

        }, BLE_RESPONSE_TIMEOUT);
    });

    const data = BLE_ENCODER.encode(command);

    if (command !== "NEXT") {
        bleLog(`TX: ${command}`);
    }

    /*
     * Prefer write with response.
     * writeValue is included for older browser APIs.
     */

    const writePromise = (async () => {

        if (
            characteristic.properties.write &&
            typeof characteristic.writeValueWithResponse
                === "function"
        ) {

            await characteristic.writeValueWithResponse(data);

        } else if (
            typeof characteristic.writeValue === "function"
        ) {

            await characteristic.writeValue(data);

        } else if (
            characteristic.properties.writeWithoutResponse &&
            typeof characteristic.writeValueWithoutResponse
                === "function"
        ) {

            await characteristic.writeValueWithoutResponse(data);

        } else {

            throw new Error(
                "No compatible Bluetooth write method."
            );
        }

    })();

    let writeTimeout;

    const writeDeadline = new Promise((_, reject) => {

        writeTimeout = setTimeout(() => {

            reject(new Error(`Write timeout for ${command}`));

        }, BLE_RESPONSE_TIMEOUT);
    });

    try {

        const [, response] = await Promise.all([
            Promise.race([writePromise, writeDeadline]),
            responsePromise
        ]);

        return response;

    } catch (error) {

        if (blePendingResponse === pending) {
            pending.reject(error);
        }

        throw error;

    } finally {

        clearTimeout(writeTimeout);
    }
}

/* =========================================================
   CRC32
========================================================= */

function bleUpdateCRC32(crc, bytes) {

    for (const byte of bytes) {

        crc ^= byte;

        for (let bit = 0; bit < 8; bit++) {

            if (crc & 1) {

                crc = (crc >>> 1) ^ 0xEDB88320;

            } else {

                crc = crc >>> 1;
            }
        }
    }

    return crc >>> 0;
}

function bleFormatCRC32(crc) {

    return (crc >>> 0)
        .toString(16)
        .toUpperCase()
        .padStart(8, "0");
}

/* =========================================================
   RETRIEVE CSV FROM SD CARD
========================================================= */

async function bleRetrieveCSV() {

    if (!bleConnected || bleTransferring) {
        return;
    }

    bleTransferring = true;

    bleReceivedBytes = 0;
    bleReceivedPackets = 0;

    bleUpdateProgress();
    bleUpdateButtons();

    const chunks = [];

    let crc = 0xFFFFFFFF;
    let transferStarted = false;
    let protocolUncertain = false;

    try {

        bleSetStatus("Requesting CSV...");
        bleLog("Starting SD card transfer.");

        /* -------------------------------------------------
           REQUEST FILE
        ------------------------------------------------- */

        protocolUncertain = true;

        const initialResponse =
            await bleSendCommand("GET");

        protocolUncertain = false;

        const initialMessage =
            BLE_DECODER.decode(initialResponse);

        bleLog(`RX: ${initialMessage}`);

        if (initialMessage === "EMPTY") {

            bleSetStatus("No recorded CSV found.");
            bleLog("The SD card does not contain weights.csv.");

            return;
        }

        if (initialMessage === "ERR RECORDING") {

            throw new Error(
                "Stop recording on the backpack before retrieving data."
            );
        }

        if (initialMessage !== "BEGIN") {

            throw new Error(
                `Unable to begin transfer: ${initialMessage}`
            );
        }

        transferStarted = true;

        bleSetStatus("Receiving CSV data...");

        /* -------------------------------------------------
           RECEIVE FILE PACKETS
        ------------------------------------------------- */

        while (true) {

            protocolUncertain = true;

            const packet = await bleSendCommand("NEXT");

            protocolUncertain = false;

            /*
             * Data packets:
             * Byte 0 = ASCII 'D' (0x44)
             * Bytes 1-19 = raw CSV bytes
             */

            if (packet[0] === 0x44) {

                if (packet.length < 2 || packet.length > 20) {
                    throw new Error("Invalid data packet size.");
                }

                const payload = packet.slice(1);

                chunks.push(payload);

                crc = bleUpdateCRC32(crc, payload);

                bleReceivedBytes += payload.length;
                bleReceivedPackets++;

                if (bleReceivedBytes > BLE_MAX_FILE_SIZE) {

                    throw new Error(
                        "Maximum supported file size exceeded."
                    );
                }

                if (bleReceivedPackets % 25 === 0) {

                    bleUpdateProgress();

                    bleLog(
                        `Received ${bleReceivedBytes} bytes`
                    );
                }

                continue;
            }

            /* ---------------------------------------------
               CHECK END-OF-FILE RESPONSE
            --------------------------------------------- */

            const message = BLE_DECODER.decode(packet);

            bleLog(`RX: ${message}`);

            if (message.startsWith("ERR")) {
                throw new Error(message);
            }

            const endMatch = message.match(
                /^END ([0-9A-Fa-f]{8}) ([0-9]+)$/
            );

            if (!endMatch) {

                throw new Error(
                    `Unexpected response: ${message}`
                );
            }

            const expectedCRC = endMatch[1].toUpperCase();

            const expectedBytes = Number(endMatch[2]);

            const calculatedCRC = bleFormatCRC32(
                crc ^ 0xFFFFFFFF
            );

            bleUpdateProgress();

            bleLog(`Expected bytes: ${expectedBytes}`);
            bleLog(`Received bytes: ${bleReceivedBytes}`);

            bleLog(`Expected CRC32: ${expectedCRC}`);
            bleLog(`Calculated CRC32: ${calculatedCRC}`);

            /* ---------------------------------------------
               VERIFY FILE INTEGRITY
            --------------------------------------------- */

            if (expectedBytes !== bleReceivedBytes) {
                throw new Error("File size verification failed.");
            }

            if (expectedCRC !== calculatedCRC) {
                throw new Error("CRC32 verification failed.");
            }

            bleLog("File integrity verified.");

            break;
        }

        /* -------------------------------------------------
           RECONSTRUCT CSV
        ------------------------------------------------- */

        const fileBytes = new Uint8Array(bleReceivedBytes);

        let offset = 0;

        for (const chunk of chunks) {

            fileBytes.set(chunk, offset);

            offset += chunk.length;
        }

        const csvText = new TextDecoder(
            "utf-8",
            { fatal: true }
        ).decode(fileBytes);

        bleLog("CSV reconstructed successfully.");

        /* -------------------------------------------------
           RELEASE SD CARD WITHOUT DELETING FILE
        ------------------------------------------------- */

        protocolUncertain = true;

        const cancelResponse =
            await bleSendCommand("CANCEL");

        protocolUncertain = false;

        const cancelMessage =
            BLE_DECODER.decode(cancelResponse);

        bleLog(`RX: ${cancelMessage}`);

        if (cancelMessage !== "CANCELLED") {

            throw new Error(
                `Could not release transfer: ${cancelMessage}`
            );
        }

        transferStarted = false;

        bleLog("Original SD card file preserved.");

        /* -------------------------------------------------
           SEND CSV TO DASHBOARD
        ------------------------------------------------- */

        if (typeof Papa === "undefined") {
            throw new Error("CSV parser is unavailable.");
        }

        const results = Papa.parse(csvText, {header:false, skipEmptyLines:"greedy"});
        // Preserve the verified original bytes for downloading.
        bleReceivedCSV = fileBytes;

        if (typeof processCSV !== "function") {

            throw new Error(
                "Dashboard processCSV function was not found."
            );
        }

        document.getElementById("fileName").textContent =
            "weights.csv (Bluetooth)";

        /*
         * Use the same processing function as
         * manual CSV uploads.
         */

        ++uploadId;
        if (!processCSV(results)) throw new Error("CSV could not be displayed.");

        bleSetStatus(
            "CSV received and verified.",
            "success"
        );

        bleLog("CSV passed to dashboard.");
        bleLog("Transfer complete.");

    } catch (error) {

        bleLog(`Transfer error: ${error.message}`);

        /*
         * If a response timed out, do not retry NEXT.
         * The firmware may have already advanced
         * its file pointer.
         */

        if (protocolUncertain) {

            bleLog(
                "Protocol state uncertain. Disconnecting."
            );

            bleDisconnect();

        } else if (transferStarted && bleConnected) {

            try {

                const response =
                    await bleSendCommand("CANCEL");

                const message =
                    BLE_DECODER.decode(response);

                bleLog(`Cleanup response: ${message}`);

                if (message !== "CANCELLED") {
                    bleDisconnect();
                }

            } catch (cancelError) {

                bleLog(
                    `Cleanup error: ${cancelError.message}`
                );

                bleDisconnect();
            }
        }

        bleSetStatus(
            `Transfer failed: ${error.message}`,
            "error"
        );

    } finally {

        bleTransferring = false;

        bleUpdateProgress();
        bleUpdateButtons();
    }
}

/* =========================================================
   DOWNLOAD RECEIVED CSV
========================================================= */

function bleDownloadCSV() {

    if (!bleReceivedCSV) {
        return;
    }

    const blob = new Blob(
        [bleReceivedCSV],
        { type: "text/csv;charset=utf-8" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = "backpackinator_weights.csv";

    document.body.appendChild(link);

    link.click();

    link.remove();

    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 30000);

    bleLog("CSV download requested.");
}

/* SAVE / SHARE CSV */
async function bleShareCSV() {
    if (!bleReceivedCSV || bleTransferring) return;
    bleLog("CSV share requested.");
    if (typeof navigator.share !== "function") {
        bleLog("Web Share API unavailable.");
        alert("File sharing unavailable. Please use Copy CSV.");
        return;
    }
    try {
        const file = new File([bleReceivedCSV], "backpackinator_weights.csv", {type: "text/csv"});
        const data = {files: [file]};
        bleLog(`CSV file size: ${file.size} bytes`);
        if (typeof navigator.canShare === "function") {
            const supported = navigator.canShare(data);
            bleLog(`CSV file sharing supported: ${supported}`);
            if (!supported) {
                alert("CSV file sharing unavailable. Please use Copy CSV.");
                return;
            }
        }
        await navigator.share(data);
        bleLog("CSV share operation completed.");
    } catch (error) {
        bleLog(`Share error: ${error.name}: ${error.message}`);
        if (error.name !== "AbortError") alert("Unable to share CSV. Please use Copy CSV.");
    }
}

/* COPY CSV */
async function bleCopyCSV() {
    if (!bleReceivedCSV || bleTransferring) return;
    const csvText = BLE_DECODER.decode(bleReceivedCSV);
    bleLog(`CSV copy requested: ${csvText.length} characters.`);
    if (typeof navigator.clipboard?.writeText === "function") {
        try {
            await navigator.clipboard.writeText(csvText);
            bleCopySuccess();
            return;
        } catch (error) {
            bleLog(`Clipboard API failed: ${error.message}`);
        }
    }
    const area = document.createElement("textarea");
    area.value = csvText;
    area.readOnly = true;
    area.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;";
    document.body.appendChild(area);
    try {
        area.focus();
        area.select();
        area.setSelectionRange(0, csvText.length);
        if (!document.execCommand("copy")) throw new Error("Copy command rejected.");
        bleCopySuccess();
    } catch (error) {
        bleLog(`Legacy copy failed: ${error.message}`);
        alert("Unable to copy CSV in this browser.");
    } finally {
        area.remove();
    }
}

function bleCopySuccess() {
    const button = document.getElementById("bleCopy");
    button.textContent = "Copied!";
    bleLog("CSV successfully copied to clipboard.");
    setTimeout(() => { button.textContent = "Copy CSV"; }, 2500);
}